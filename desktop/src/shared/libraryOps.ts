import { spellPrompt } from './spelling'
import { interleaveSpelling } from './learning'
// Ported from Library.kt on origin/feat/sync. Platform-free library operations
// shared by the renderer UI and unit tests.

import { plainText } from './richText'
import {
  buildOrderedQueue,
  isDue,
  isNew,
  newCardsStudiedOn,
  newId,
  studyDay,
  type Card,
  type Deck,
  type Folder,
  type LibraryData,
  type ReviewState,
} from './types'

export interface DeckCounts {
  total: number
  due: number
  new: number
}

export interface SearchScope {
  fronts: boolean
  backs: boolean
  decks: boolean
  folders: boolean
}

export interface SearchResults {
  folders: Folder[]
  decks: Deck[]
  cards: Card[]
}

export interface TodayStudied {
  learned: Card[]
  reviewed: Card[]
}

export const DEFAULT_SEARCH_SCOPE: SearchScope = {
  fronts: true,
  backs: true,
  decks: true,
  folders: true,
}

const ci = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })

function cleanName(name: string): string {
  const cleaned = name.trim().replace(/\//g, '-')
  return cleaned || 'Untitled'
}

export function childFolders(lib: LibraryData, parentId: string | null): Folder[] {
  return lib.folders.filter((f) => f.parentId === parentId).sort((a, b) => ci(a.name, b.name))
}

export function decksIn(lib: LibraryData, folderId: string | null): Deck[] {
  return lib.decks.filter((d) => d.folderId === folderId).sort((a, b) => ci(a.name, b.name))
}

export function folderOf(lib: LibraryData, id: string | null): Folder | null {
  return id ? lib.folders.find((f) => f.id === id) ?? null : null
}

export function deckOf(lib: LibraryData, id: string): Deck | null {
  return lib.decks.find((d) => d.id === id) ?? null
}

export function cardsOf(lib: LibraryData, deckId: string): Card[] {
  return lib.cards.filter((c) => c.deckId === deckId)
}

export function folderChain(lib: LibraryData, folderId: string | null): Folder[] {
  const chain: Folder[] = []
  let current = folderOf(lib, folderId)
  for (let i = 0; current && i < 64; i++) {
    chain.unshift(current)
    current = folderOf(lib, current.parentId)
  }
  return chain
}

export function deckPath(lib: LibraryData, deck: Deck): string {
  return [...folderChain(lib, deck.folderId).map((f) => f.name), deck.name].join('/')
}

export function descendantFolderIds(lib: LibraryData, folderId: string | null): Set<string | null> {
  const result = new Set<string | null>([folderId])
  let frontier: (string | null)[] = [folderId]
  while (frontier.length) {
    const next = lib.folders
      .filter((f) => frontier.includes(f.parentId) && !result.has(f.id))
      .map((f) => f.id)
    next.forEach((id) => result.add(id))
    frontier = next
  }
  return result
}

export function decksUnder(lib: LibraryData, folderId: string | null): Deck[] {
  const ids = descendantFolderIds(lib, folderId)
  return lib.decks.filter((d) => ids.has(d.folderId))
}

export function countsForDeckIds(lib: LibraryData, ids: Set<string>, now: number): DeckCounts {
  let total = 0
  let due = 0
  let fresh = 0
  for (const c of lib.cards) {
    if (!ids.has(c.deckId)) continue
    total++
    if (isNew(c.review)) fresh++
    else if (isDue(c, now)) due++
  }
  return { total, due, new: fresh }
}

export function countsByDeck(lib: LibraryData, now: number): Record<string, DeckCounts> {
  const totals: Record<string, [number, number, number]> = {}
  for (const c of lib.cards) {
    const a = totals[c.deckId] ?? [0, 0, 0]
    a[0]++
    if (isNew(c.review)) a[2]++
    else if (isDue(c, now)) a[1]++
    totals[c.deckId] = a
  }
  return Object.fromEntries(
    lib.decks.map((d) => {
      const a = totals[d.id] ?? [0, 0, 0]
      return [d.id, { total: a[0], due: a[1], new: a[2] }]
    }),
  )
}

/** Earliest actionable review across both tracks; overdue/relearning means ready now. */
export function nextDue(lib: LibraryData, ids: Set<string>, now = Date.now()): number | null {
  const spellingDecks = new Set(lib.decks.filter((d) => ids.has(d.id) && d.spellEnabled).map((d) => d.id))
  let next: number | null = null
  for (const card of lib.cards) {
    if (!ids.has(card.deckId)) continue
    if (!isNew(card.review)) {
      const due = card.review.relearning ? now : card.review.due
      next = next === null ? due : Math.min(next, due)
    }
    if (spellingDecks.has(card.deckId) && card.spellReview && spellPrompt(card)) {
      next = next === null ? card.spellReview.due : Math.min(next, card.spellReview.due)
    }
  }
  return next
}

export interface PracticeFilter {
  due: boolean
  new: boolean
  starred: boolean
}

export const ALL_FILTERS: PracticeFilter = { due: false, new: false, starred: false }

function matchesFilters(card: Card, filters: PracticeFilter, now: number): boolean {
  if (!filters.due && !filters.new && !filters.starred) return true
  return (
    (filters.due && isDue(card, now)) ||
    (filters.new && isNew(card.review)) ||
    (filters.starred && card.starred)
  )
}

export function practiceCards(
  lib: LibraryData,
  ids: Set<string>,
  filters: PracticeFilter,
  now: number,
): Card[] {
  return lib.cards.filter((c) => ids.has(c.deckId) && matchesFilters(c, filters, now))
}

export function studyQueueWithFilters(
  lib: LibraryData,
  ids: Set<string>,
  now: number,
  newLimit: number,
  filters: PracticeFilter,
  shuffle = false,
  random: () => number = Math.random,
): Card[] {
  return buildOrderedQueue(practiceCards(lib, ids, filters, now), now, newLimit, shuffle, random)
}

export function isFolderEmpty(lib: LibraryData, folderId: string): boolean {
  return !lib.folders.some((f) => f.parentId === folderId) && !lib.decks.some((d) => d.folderId === folderId)
}

export function starredCards(lib: LibraryData): Card[] {
  return lib.cards.filter((c) => c.starred)
}

export function moveCard(lib: LibraryData, cardId: string, toDeckId: string): LibraryData {
  const card = lib.cards.find((c) => c.id === cardId)
  if (!card || card.deckId === toDeckId || !lib.decks.some((d) => d.id === toDeckId)) return lib
  return {
    ...lib,
    cards: [...lib.cards.filter((c) => c.id !== cardId), { ...card, deckId: toDeckId }],
  }
}

export function searchLibrary(
  lib: LibraryData,
  query: string,
  scope: SearchScope = DEFAULT_SEARCH_SCOPE,
  cardLimit = 200,
): SearchResults {
  const q = query.trim()
  if (!q) return { folders: [], decks: [], cards: [] }
  const hit = (s: string) => plainText(s).toLowerCase().includes(q.toLowerCase())
  return {
    folders: scope.folders ? lib.folders.filter((f) => hit(f.name)).sort((a, b) => ci(a.name, b.name)) : [],
    decks: scope.decks ? lib.decks.filter((d) => hit(d.name)).sort((a, b) => ci(a.name, b.name)) : [],
    cards: lib.cards
      .filter((c) => (scope.fronts && hit(c.front)) || (scope.backs && hit(c.back)))
      .slice(0, cardLimit),
  }
}

export function nameTakenInFolder(
  lib: LibraryData,
  parentId: string | null,
  name: string,
  exceptId?: string,
): boolean {
  const n = name.trim().toLowerCase()
  return (
    lib.folders.some((f) => f.parentId === parentId && f.id !== exceptId && f.name.toLowerCase() === n) ||
    lib.decks.some((d) => d.folderId === parentId && d.id !== exceptId && d.name.toLowerCase() === n)
  )
}

export function nextPosition(lib: LibraryData, parentId: string | null): number {
  const positions = [
    ...lib.folders.filter((f) => f.parentId === parentId).map((f) => f.position),
    ...lib.decks.filter((d) => d.folderId === parentId).map((d) => d.position),
  ]
  return positions.length ? Math.max(...positions) + 1 : 0
}

export function addFolder(lib: LibraryData, parentId: string | null, name: string): LibraryData {
  const folder: Folder = { id: newId(), parentId, name: cleanName(name), position: nextPosition(lib, parentId) }
  return { ...lib, folders: [...lib.folders, folder] }
}

export function addDeck(lib: LibraryData, folderId: string | null, name: string): [LibraryData, Deck] {
  const deck: Deck = { id: newId(), folderId, name: cleanName(name), position: nextPosition(lib, folderId) }
  return [{ ...lib, decks: [...lib.decks, deck] }, deck]
}

export function renameFolder(lib: LibraryData, id: string, name: string): LibraryData {
  return { ...lib, folders: lib.folders.map((f) => (f.id === id ? { ...f, name: cleanName(name) } : f)) }
}

export function renameDeck(lib: LibraryData, id: string, name: string): LibraryData {
  return { ...lib, decks: lib.decks.map((d) => (d.id === id ? { ...d, name: cleanName(name) } : d)) }
}

export function moveDeck(lib: LibraryData, deckId: string, toFolderId: string | null): LibraryData {
  if (toFolderId && !lib.folders.some((f) => f.id === toFolderId)) return lib
  const pos = nextPosition(lib, toFolderId)
  return {
    ...lib,
    decks: lib.decks.map((d) => (d.id === deckId ? { ...d, folderId: toFolderId, position: pos } : d)),
  }
}

export function canMoveFolderInto(lib: LibraryData, folderId: string, toParentId: string | null): boolean {
  return (
    toParentId === null ||
    (!descendantFolderIds(lib, folderId).has(toParentId) && lib.folders.some((f) => f.id === toParentId))
  )
}

export function moveFolder(lib: LibraryData, folderId: string, toParentId: string | null): LibraryData {
  if (!canMoveFolderInto(lib, folderId, toParentId)) return lib
  const pos = nextPosition(lib, toParentId)
  return {
    ...lib,
    folders: lib.folders.map((f) => (f.id === folderId ? { ...f, parentId: toParentId, position: pos } : f)),
  }
}

export function deleteFolder(lib: LibraryData, id: string): LibraryData {
  const ids = descendantFolderIds(lib, id)
  const deckIds = new Set(lib.decks.filter((d) => ids.has(d.folderId)).map((d) => d.id))
  return {
    ...lib,
    folders: lib.folders.filter((f) => !ids.has(f.id)),
    decks: lib.decks.filter((d) => !deckIds.has(d.id)),
    cards: lib.cards.filter((c) => !deckIds.has(c.deckId)),
  }
}

export function deleteDeck(lib: LibraryData, id: string): LibraryData {
  return { ...lib, decks: lib.decks.filter((d) => d.id !== id), cards: lib.cards.filter((c) => c.deckId !== id) }
}

export function upsertCard(lib: LibraryData, card: Card): LibraryData {
  return lib.cards.some((c) => c.id === card.id)
    ? { ...lib, cards: lib.cards.map((c) => (c.id === card.id ? card : c)) }
    : { ...lib, cards: [...lib.cards, card] }
}

export function deleteCard(lib: LibraryData, id: string): LibraryData {
  return { ...lib, cards: lib.cards.filter((c) => c.id !== id) }
}

export function resetDeck(lib: LibraryData, deckId: string): LibraryData {
  const fresh: ReviewState = {
    due: 0, stability: 0, difficulty: 0, reps: 0, lapses: 0,
    lastReview: 0, relearning: false, firstStudyDay: 0,
  }
  return { ...lib, cards: lib.cards.map((c) => (c.deckId === deckId ? { ...c, review: fresh, spellReview: null } : c)) }
}

export function resetFolder(lib: LibraryData, folderId: string | null): LibraryData {
  const ids = new Set(decksUnder(lib, folderId).map((d) => d.id))
  const fresh: ReviewState = {
    due: 0, stability: 0, difficulty: 0, reps: 0, lapses: 0,
    lastReview: 0, relearning: false, firstStudyDay: 0,
  }
  return { ...lib, cards: lib.cards.map((c) => (ids.has(c.deckId) ? { ...c, review: fresh, spellReview: null } : c)) }
}

export function orderedFolders(lib: LibraryData, parentId: string | null, manual: boolean): Folder[] {
  if (!manual) return childFolders(lib, parentId)
  return lib.folders
    .filter((f) => f.parentId === parentId)
    .sort((a, b) => a.position - b.position || ci(a.name, b.name))
}

export function orderedDecks(lib: LibraryData, folderId: string | null, manual: boolean): Deck[] {
  if (!manual) return decksIn(lib, folderId)
  return lib.decks
    .filter((d) => d.folderId === folderId)
    .sort((a, b) => a.position - b.position || ci(a.name, b.name))
}

export function shiftItem(lib: LibraryData, parentId: string | null, itemId: string, delta: number): LibraryData {
  const fs = orderedFolders(lib, parentId, true).map((f) => f.id)
  const ds = orderedDecks(lib, parentId, true).map((d) => d.id)
  const fi = fs.indexOf(itemId)
  const di = ds.indexOf(itemId)
  if (fi >= 0) {
    const target = fi + delta
    if (target < 0 || target >= fs.length) return lib
    ;[fs[fi], fs[target]] = [fs[target], fs[fi]]
    return {
      ...lib,
      folders: lib.folders.map((f) => ({ ...f, position: fs.indexOf(f.id) })),
    }
  }
  if (di >= 0) {
    const target = di + delta
    if (target < 0 || target >= ds.length) return lib
    ;[ds[di], ds[target]] = [ds[target], ds[di]]
    return {
      ...lib,
      decks: lib.decks.map((d) => ({ ...d, position: ds.indexOf(d.id) })),
    }
  }
  return lib
}

export function sortByName(lib: LibraryData, parentId: string | null): LibraryData {
  const fPos = new Map(childFolders(lib, parentId).map((f, i) => [f.id, i]))
  const dPos = new Map(decksIn(lib, parentId).map((d, i) => [d.id, i]))
  return {
    ...lib,
    folders: lib.folders.map((f) => (fPos.has(f.id) ? { ...f, position: fPos.get(f.id)! } : f)),
    decks: lib.decks.map((d) => (dPos.has(d.id) ? { ...d, position: dPos.get(d.id)! } : d)),
  }
}

export function todayStudied(lib: LibraryData, day: number, deckIds?: Set<string>): TodayStudied {
  const studied = lib.cards
    .filter(
      (c) =>
        (!deckIds || deckIds.has(c.deckId)) &&
        !isNew(c.review) &&
        studyDay(c.review.lastReview) === day,
    )
    .sort((a, b) => b.review.lastReview - a.review.lastReview)
  const learned: Card[] = []
  const reviewed: Card[] = []
  for (const card of studied) {
    const r = card.review
    const isLearned = r.firstStudyDay === day || (r.firstStudyDay === 0 && r.reps === 1 && r.lapses === 0)
    ;(isLearned ? learned : reviewed).push(card)
  }
  return { learned, reviewed }
}

export function remainingNewCards(lib: LibraryData, limit: number, day: number, ids?: Set<string>): number {
  if (limit === 0) return Number.MAX_SAFE_INTEGER
  if (!ids) return Math.max(0, limit - newCardsStudiedOn(lib, day))
  let sum = 0
  for (const id of ids) {
    const perDeck = limit
    sum += Math.max(0, perDeck - newCardsStudiedOn(lib, day, new Set([id])))
  }
  return sum
}

export function sessionNewLimit(lib: LibraryData, limit: number, day: number, ids?: Set<string>): number {
  if (limit === 0) return Number.MAX_SAFE_INTEGER
  const remaining = remainingNewCards(lib, limit, day, ids)
  if (remaining === Number.MAX_SAFE_INTEGER || remaining > 0) return remaining
  return ids ? ids.size * limit : limit
}

export function buildStudyTasks(
  lib: LibraryData,
  ids: Set<string>,
  now: number,
  newLimit: number,
  filters: PracticeFilter,
  shuffle = false,
  random: () => number = Math.random,
) {
  return interleaveSpelling(lib, studyQueueWithFilters(lib, ids, now, newLimit, filters, shuffle, random), ids, now, shuffle, random)
}
