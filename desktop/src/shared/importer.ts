// Ported from Library.kt importFiles / export. Files from a computer become folders/decks.

import { formatDeck, isSupported, parseDeck } from './deckParser'
import {
  deckPath,
  descendantFolderIds,
  nextPosition,
} from './libraryOps'
import { isNew, newId, type Card, type Folder, type LibraryData, type ReviewState } from './types'

export interface IncomingFile {
  path: string
  content: string
}

export interface ImportReport {
  decksAdded: number
  decksUpdated: number
  decksRemoved: number
  cardsAdded: number
  cardsChanged: number
  cardsRemoved: number
  cardsTotal: number
  filesIgnored: string[]
  warnings: string[]
  summary: string
}

export interface AnkiDeck {
  folders: string[]
  name: string
  cards: [string, string][]
}

const normalizeKey = (front: string) => front.trim().replace(/\s+/g, ' ').toLowerCase()

function splitDeckPath(path: string): [string[], string] | null {
  const parts = path.replace(/\\/g, '/').split('/').map((s) => s.trim()).filter((s) => s && s !== '.')
  if (!parts.length || parts.some((p) => p.startsWith('.') || p === '..')) return null
  const file = parts[parts.length - 1]
  if (!isSupported(file)) return null
  const name = file.substring(0, file.lastIndexOf('.')).trim()
  return name ? [parts.slice(0, -1), name] : null
}

/** "Anki Notes in Plain Text" exports: one file may hold several sub-decks. */
export function looksLikeAnki(fileName: string, content: string): boolean {
  return fileName.toLowerCase().endsWith('.txt') && /^#separator:semicolon/im.test(content)
}

export function parseAnki(fileName: string, content: string): { decks: AnkiDeck[]; warnings: string[] } {
  const warnings: string[] = []
  const decks: AnkiDeck[] = []
  let current: AnkiDeck | null = null
  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  for (const line of lines) {
    if (line.startsWith('#separator:') || line.startsWith('#html:') || line.startsWith('#columns:') || line.startsWith('#note:')) continue
    const subdeck = /^#deck:(.+)$/i.exec(line)
    if (subdeck) {
      const names = subdeck[1].trim().split('::').map((s) => s.trim()).filter(Boolean)
      current = { folders: names.slice(0, -1), name: names[names.length - 1] || fileName, cards: [] }
      decks.push(current)
      continue
    }
    if (line.startsWith('#')) {
      const note = /^#\s*note type:?\s*(.+)$/i.exec(line)
      if (note) continue
      continue
    }
    if (!current) current = { folders: [], name: fileName.replace(/\.[^.]+$/, ''), cards: [] }
    if (!line.trim()) continue
    const cells = line.split(';').map((s) => s.trim())
    if (cells.length < 2 || !cells[0] || !cells[1]) {
      warnings.push(`${fileName}：跳过无法解析的 Anki 行「${line.slice(0, 40)}」`)
      continue
    }
    current.cards.push([cells[0], cells[1]])
  }
  if (!decks.length && current) decks.push(current)
  return { decks, warnings }
}

export function importFiles(
  lib: LibraryData,
  files: IncomingFile[],
  mirror = false,
  appendOnly = false,
): [LibraryData, ImportReport] {
  const folders = [...lib.folders]
  const decksList = [...lib.decks]
  const cardsByDeck = new Map<string, Card[]>()
  for (const deck of lib.decks) cardsByDeck.set(deck.id, lib.cards.filter((c) => c.deckId === deck.id))
  const warnings: string[] = []
  const ignored: string[] = []

  const parsedByDeck = new Map<string, { folderNames: string[]; deckName: string; cards: [string, string][] }>()
  for (const file of files) {
    const split = splitDeckPath(file.path)
    if (!split) {
      ignored.push(file.path)
      continue
    }
    const [folderNames, deckName] = split
    const fileName = file.path.substring(file.path.lastIndexOf('/') + 1)
    if (looksLikeAnki(fileName, file.content)) {
      const anki = parseAnki(fileName, file.content)
      warnings.push(...anki.warnings)
      for (const deck of anki.decks) {
        const key = JSON.stringify([[...folderNames, ...deck.folders], deck.name])
        const entry = parsedByDeck.get(key) ?? { folderNames: [...folderNames, ...deck.folders], deckName: deck.name, cards: [] }
        entry.cards.push(...deck.cards)
        parsedByDeck.set(key, entry)
      }
      continue
    }
    const result = parseDeck(fileName, file.content)
    warnings.push(...result.warnings)
    const key = JSON.stringify([folderNames, deckName])
    const entry = parsedByDeck.get(key) ?? { folderNames, deckName, cards: [] }
    entry.cards.push(...result.cards)
    parsedByDeck.set(key, entry)
  }

  function positionIn(parentId: string | null): number {
    return nextPosition({ ...lib, folders, decks: decksList }, parentId)
  }

  function folderIdFor(names: string[]): string | null {
    let parent: string | null = null
    for (const name of names) {
      const existing = folders.find((f) => f.parentId === parent && f.name.toLowerCase() === name.toLowerCase())
      if (existing) parent = existing.id
      else {
        const folder: Folder = { id: newId(), parentId: parent, name, position: positionIn(parent) }
        folders.push(folder)
        parent = folder.id
      }
    }
    return parent
  }

  let decksAdded = 0
  let decksUpdated = 0
  let cardsAdded = 0
  let cardsChanged = 0
  let cardsRemoved = 0
  let cardsTotal = 0
  const touched = new Set<string>()

  for (const entry of parsedByDeck.values()) {
    const folderId = folderIdFor(entry.folderNames)
    let deck = decksList.find((d) => d.folderId === folderId && d.name.toLowerCase() === entry.deckName.toLowerCase())
    if (!deck) {
      deck = { id: newId(), folderId, name: entry.deckName, position: positionIn(folderId) }
      decksList.push(deck)
      decksAdded++
    } else decksUpdated++
    touched.add(deck.id)

    const existing = cardsByDeck.get(deck.id) ?? []
    const pool = new Map<string, Card[]>()
    for (const card of existing) {
      const key = normalizeKey(card.front)
      pool.set(key, [...(pool.get(key) ?? []), card])
    }
    const updated = new Map<string, Card>()
    const result: Card[] = []
    for (const [front, back] of entry.cards) {
      const key = normalizeKey(front)
      const list = pool.get(key) ?? []
      const match = list.shift()
      if (match) {
        if (match.front !== front || match.back !== back) cardsChanged++
        const card = { ...match, front, back }
        updated.set(match.id, card)
        result.push(card)
      } else {
        cardsAdded++
        result.push({
          id: newId(), deckId: deck.id, front, back,
          review: { due: 0, stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReview: 0, relearning: false, firstStudyDay: 0 } as ReviewState,
          starred: false,
        })
      }
    }
    const finalCards = appendOnly
      ? [...existing.map((c) => updated.get(c.id) ?? c), ...result.filter((c) => !updated.has(c.id))]
      : result
    if (!appendOnly) cardsRemoved += existing.filter((c) => !updated.has(c.id)).length
    cardsTotal += finalCards.length
    cardsByDeck.set(deck.id, finalCards)
  }

  let decksRemoved = 0
  if (mirror) {
    const gone = decksList.filter((d) => !touched.has(d.id))
    decksRemoved = gone.length
    gone.forEach((d) => { cardsRemoved += cardsByDeck.get(d.id)?.length ?? 0 })
    for (const d of gone) {
      const at = decksList.indexOf(d)
      if (at >= 0) decksList.splice(at, 1)
    }
    let pruned = true
    while (pruned) {
      const empty = folders.filter((f) => !decksList.some((d) => d.folderId === f.id) && !folders.some((x) => x.parentId === f.id))
      pruned = empty.length > 0
      empty.forEach((f) => {
        const at = folders.indexOf(f)
        if (at >= 0) folders.splice(at, 1)
      })
    }
  }

  const nextLib: LibraryData = {
    ...lib,
    folders,
    decks: decksList,
    cards: decksList.flatMap((d) => cardsByDeck.get(d.id) ?? []),
  }
  const summaryParts = [`${decksAdded + decksUpdated} 个牌组，${cardsTotal} 张卡片`]
  if (cardsAdded) summaryParts.push(`新增 ${cardsAdded} 张`)
  if (cardsChanged) summaryParts.push(`更新 ${cardsChanged} 张`)
  if (cardsRemoved) summaryParts.push(`移除 ${cardsRemoved} 张`)
  if (decksRemoved) summaryParts.push(`移除 ${decksRemoved} 个牌组`)
  const report: ImportReport = {
    decksAdded, decksUpdated, decksRemoved, cardsAdded, cardsChanged,
    cardsRemoved, cardsTotal, filesIgnored: ignored, warnings,
    summary: summaryParts.join(' · '),
  }
  return [nextLib, report]
}

export function deckText(lib: LibraryData, deckId: string): string {
  const deck = lib.decks.find((d) => d.id === deckId)
  if (!deck) return ''
  return formatDeck(lib.cards.filter((c) => c.deckId === deckId).map((c) => [c.front, c.back]))
}

export function libraryAsFiles(lib: LibraryData): IncomingFile[] {
  return lib.decks.map((deck) => ({ path: `${deckPath(lib, deck)}.txt`, content: deckText(lib, deck.id) }))
}

export function safeFileName(name: string, extension: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, '-').trim()
  return `${clean || 'Cards'}.${extension}`
}
