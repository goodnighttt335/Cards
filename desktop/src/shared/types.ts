// Ported from app/src/main/java/app/kompakt/flashcards/core/Model.kt and Library.kt.
// Platform-free: no Android, Electron or Node imports here.

export const MINUTE_MS = 60_000
export const DAY_MS = 86_400_000

/** Stand-in for Kotlin's Long.MIN_VALUE, which JS numbers cannot represent exactly. */
export const LONG_MIN = Number.MIN_SAFE_INTEGER

export interface Folder {
  id: string
  parentId: string | null
  name: string
  position: number
}

export interface Deck {
  spellEnabled?: boolean
  spellChangedAt?: number
  id: string
  folderId: string | null
  name: string
  position: number
}

export interface ReviewState {
  due: number
  stability: number
  difficulty: number
  reps: number
  lapses: number
  lastReview: number
  relearning: boolean
  firstStudyDay: number
}

export const NEW_REVIEW: ReviewState = {
  due: 0,
  stability: 0,
  difficulty: 0,
  reps: 0,
  lapses: 0,
  lastReview: 0,
  relearning: false,
  firstStudyDay: 0,
}

export interface Card {
  id: string
  deckId: string
  front: string
  back: string
  review: ReviewState
  spellReview?: ReviewState | null
  starred: boolean
}

export interface LibraryData {
  folders: Folder[]
  decks: Deck[]
  cards: Card[]
  newStudyDay: number
  newCardsStudied: number
  newCardsStudiedByDeck: Record<string, number>
}

export interface DeckCounts {
  total: number
  due: number
  new: number
}

export function emptyLibrary(): LibraryData {
  return {
    folders: [],
    decks: [],
    cards: [],
    newStudyDay: LONG_MIN,
    newCardsStudied: 0,
    newCardsStudiedByDeck: {},
  }
}

export function newId(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID().replace(/-/g, '').slice(0, 16)
  }
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)
}

export function isNew(review: ReviewState): boolean {
  return review.reps === 0
}

export function studyDay(now: number): number {
  const d = new Date(now)
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
}

export function isDue(card: Card, now: number): boolean {
  return !isNew(card.review) && (card.review.relearning || card.review.due <= now)
}

export function newCardsStudiedOn(library: LibraryData, day: number, deckIds?: Set<string>): number {
  if (library.newStudyDay !== day) return 0
  if (!deckIds) return library.newCardsStudied
  let sum = 0
  for (const id of deckIds) sum += library.newCardsStudiedByDeck[id] ?? 0
  return sum
}

/** Same signature as the Kotlin studyQueue: newLimit is the *remaining* allowance; 0 = all. */
export function studyQueue(
  library: LibraryData,
  deckIds: Set<string>,
  now: number,
  newLimit: number,
  shuffle = false,
): Card[] {
  const inScope = library.cards.filter((c) => deckIds.has(c.deckId))
  const due = inScope.filter((c) => isDue(c, now))
  due.sort((a, b) => {
    if (a.review.relearning !== b.review.relearning) return a.review.relearning ? -1 : 1
    return a.review.due - b.review.due
  })
  const newCards = inScope.filter((c) => isNew(c.review))
  const allowed = newLimit === 0 ? Number.MAX_SAFE_INTEGER : newLimit
  const picked = [...due, ...newCards.slice(0, Math.max(0, allowed))]
  if (!shuffle) return picked
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[picked[i], picked[j]] = [picked[j], picked[i]]
  }
  return picked
}

/** AGAIN re-enters the queue a short distance ahead, as in the Android app. */
export function requeueAgain(remaining: string[], cardId: string): string[] {
  const offset = Math.min(3, remaining.length)
  return [...remaining.slice(0, offset), cardId, ...remaining.slice(offset)]
}

export function counts(library: LibraryData, deckIds: Set<string>, now: number): DeckCounts {
  let total = 0
  let due = 0
  let fresh = 0
  for (const c of library.cards) {
    if (!deckIds.has(c.deckId)) continue
    total++
    if (isNew(c.review)) fresh++
    else if (isDue(c, now)) due++
  }
  return { total, due, new: fresh }
}

/** Mirrors LibraryData.setReview, including the daily-new counter. */
export function setReview(
  library: LibraryData,
  cardId: string,
  review: ReviewState,
  day: number,
): LibraryData {
  const previous = library.cards.find((c) => c.id === cardId)
  if (!previous) return library
  const cards = library.cards.map((c) => (c.id === cardId ? { ...c, review } : c))

  if (isNew(previous.review) && !isNew(review)) {
    const base = library.newStudyDay === day ? library.newCardsStudiedByDeck : {}
    const byDeck = { ...base, [previous.deckId]: (base[previous.deckId] ?? 0) + 1 }
    return {
      ...library,
      cards,
      newStudyDay: day,
      newCardsStudied: newCardsStudiedOn(library, day) + 1,
      newCardsStudiedByDeck: byDeck,
    }
  }
  if (!isNew(previous.review) && isNew(review) && library.newStudyDay === day) {
    const byDeck = {
      ...library.newCardsStudiedByDeck,
      [previous.deckId]: Math.max(0, (library.newCardsStudiedByDeck[previous.deckId] ?? 0) - 1),
    }
    return {
      ...library,
      cards,
      newCardsStudied: Math.max(0, library.newCardsStudied - 1),
      newCardsStudiedByDeck: byDeck,
    }
  }
  return { ...library, cards }
}

export function toggleStar(library: LibraryData, cardId: string): LibraryData {
  return {
    ...library,
    cards: library.cards.map((c) => (c.id === cardId ? { ...c, starred: !c.starred } : c)),
  }
}
