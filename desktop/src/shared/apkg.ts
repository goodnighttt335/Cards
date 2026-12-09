// Anki field extraction mirrors ApkgImport.kt on feat/sync.
import { formatDeck } from './deckParser'
import { offlineAudioEntry } from './audio'
import type { LibraryData } from './types'

export interface ApkgDeck {
  /** Slash-separated Anki deck path, for example Parent/Child. */
  path: string
  file: { path: string; content: string }
  cards: [string, string][]
}

export interface ApkgAudio {
  name: string
  mediaEntry: string
}

export interface ApkgContents {
  decks: ApkgDeck[]
  audio: ApkgAudio[]
}

export function apkgDeckPath(lib: { decks: { folderId: string | null; name: string }[]; folders: { id: string; parentId: string | null; name: string }[] }, deck: { folderId: string | null; name: string }): string {
  const names: string[] = []
  let parent = deck.folderId
  for (let i = 0; parent && i < 64; i++) {
    const folder = lib.folders.find((f) => f.id === parent)
    if (!folder) break
    names.unshift(folder.name)
    parent = folder.parentId
  }
  return [...names, deck.name].join('/')
}

/** Deck import is additive: a same-path deck is never overwritten by apkg import. */
export function missingApkgDecks(library: LibraryData, decks: ApkgDeck[]): ApkgDeck[] {
  const existingPaths = new Set(library.decks.map((deck) => apkgDeckPath(library, deck)))
  return decks.filter((deck) => !existingPaths.has(deck.path))
}

const SOUND_TAG = /\[sound:([^\]]+)]/gi
const HTML_BR = /<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi
const HTML_TAG = /<[^>]+>/g

function firstSound(raw: string): string | null {
  return /\[sound:([^\]]+)]/i.exec(raw)?.[1]?.trim() || null
}

function cleanText(raw: string): string {
  return raw
    .replace(SOUND_TAG, '')
    .replace(HTML_BR, '\n')
    .replace(HTML_TAG, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim()
}

function normalize(front: string, back: string): [string, string] {
  return [
    front.split('\n').map((s) => s.trim()).filter(Boolean).join('\n'),
    back.includes('::') || back.includes('\t')
      ? back.split('\n').map((s) => s.trim()).filter(Boolean).join('\n')
      : back.trim(),
  ]
}

export function extractApkgCard(fieldNames: string[], rawFields: string[]): { front: string; back: string; audioFile: string | null } | null {
  if (!rawFields.length) return null
  const byName = Object.fromEntries(fieldNames.map((name, i) => [name, rawFields[i] ?? '']))
  if ('VocabKanji' in byName && 'VocabFurigana' in byName && 'VocabDefSC' in byName) {
    const front = cleanText(byName.VocabKanji) || cleanText(byName.VocabFurigana)
    const definition = cleanText(byName.VocabDefSC) || cleanText(byName.VocabDefTC ?? '')
    if (!front) return null
    const example = [cleanText(byName.SentKanji1 ?? ''), cleanText(byName.SentDefSC1 ?? '') || cleanText(byName.SentDefTC1 ?? '')].filter(Boolean).join('\n')
    const back = [cleanText(byName.VocabFurigana), definition, example ? `\n${example}` : ''].filter(Boolean).join('\n').trim()
    if (!back) return null
    const [nFront, nBack] = normalize(front, back)
    return { front: nFront, back: nBack, audioFile: firstSound(byName.VocabAudio ?? '') ?? rawFields.map(firstSound).find(Boolean) ?? null }
  }
  const textFields = rawFields.map(cleanText).filter(Boolean)
  if (textFields.length < 2) return null
  const [front, back] = normalize(textFields[0], textFields.slice(1).join('\n'))
  return { front, back, audioFile: rawFields.map(firstSound).find(Boolean) ?? null }
}

export async function buildApkgContents(options: {
  decks: Record<string, string>
  models: Record<string, string[]>
  rows: { did: string; mid: string; flds: string }[]
  mediaByName: Record<string, string>
}): Promise<ApkgContents> {
  const grouped = new Map<string, [string, string][]>()
  const audioByName = new Map<string, ApkgAudio>()
  for (const row of options.rows) {
    const card = extractApkgCard(options.models[row.mid] ?? [], row.flds.split('\u001f'))
    if (!card) continue
    const deckPath = (options.decks[row.did] ?? 'Anki').replace(/::/g, '/')
    grouped.set(deckPath, [...(grouped.get(deckPath) ?? []), [card.front, card.back]])
    if (card.audioFile) {
      const mediaEntry = options.mediaByName[card.audioFile]
      if (mediaEntry) {
        const name = await offlineAudioEntry(card)
        if (!audioByName.has(name)) audioByName.set(name, { name, mediaEntry })
      }
    }
  }
  return {
    decks: [...grouped].map(([path, cards]) => ({ path, cards, file: { path: `${path}.txt`, content: formatDeck(cards) } })),
    audio: [...audioByName.values()],
  }
}
