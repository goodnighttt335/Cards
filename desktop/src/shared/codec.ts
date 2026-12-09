// Wire format ported from SyncCodec.kt on branch origin/feat/sync.
// The JSON field names MUST stay byte-for-byte compatible with the Android app.

import {
  LONG_MIN,
  NEW_REVIEW,
  isNew,
  type Card,
  type Deck,
  type Folder,
  type LibraryData,
  type ReviewState,
} from './types'

const VERSION = 1
const MIN_LONG_TOKEN = '__KOTLIN_LONG_MIN__'
const KOTLIN_LONG_MIN = '-9223372036854775808'

export interface CatalogCard {
  id: string
  deckId: string
  front: string
  back: string
}

export interface CatalogSnapshot {
  folders: Folder[]
  decks: Deck[]
  cards: CatalogCard[]
}

export interface ProgressEntry {
  id: string
  review: ReviewState
  starred: boolean
  spellReview?: ReviewState | null
}

export interface ProgressSnapshot {
  newStudyDay: number
  newCardsStudied: number
  newCardsStudiedByDeck: Record<string, number>
  entries: ProgressEntry[]
}

export function toCatalogSnapshot(library: LibraryData): CatalogSnapshot {
  return {
    folders: library.folders,
    decks: library.decks,
    cards: library.cards.map((c) => ({ id: c.id, deckId: c.deckId, front: c.front, back: c.back })),
  }
}

export function toProgressSnapshot(library: LibraryData): ProgressSnapshot {
  return {
    newStudyDay: library.newStudyDay,
    newCardsStudied: library.newCardsStudied,
    newCardsStudiedByDeck: library.newCardsStudiedByDeck,
    entries: library.cards
      .filter((c) => !isNew(c.review) || c.starred || c.spellReview != null)
      .map((c) => ({ id: c.id, review: c.review, starred: c.starred, spellReview: c.spellReview })),
  }
}

export function encodeCatalog(catalog: CatalogSnapshot): string {
  return JSON.stringify({
    version: VERSION,
    folders: catalog.folders.map((f) => ({ id: f.id, parent: f.parentId, name: f.name, pos: f.position })),
    decks: catalog.decks.map((d) => ({ id: d.id, folder: d.folderId, name: d.name, pos: d.position, ...(d.spellEnabled ? { spell: true } : {}), ...(d.spellChangedAt ? { spellAt: d.spellChangedAt } : {}) })),
    cards: catalog.cards.map((c) => ({ id: c.id, deck: c.deckId, front: c.front, back: c.back })),
  })
}

export function decodeCatalog(text: string): CatalogSnapshot {
  const root = JSON.parse(text) as Record<string, unknown>
  const list = (key: string): Record<string, unknown>[] =>
    Array.isArray(root[key]) ? (root[key] as Record<string, unknown>[]) : []
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    folders: list('folders').map((f) => ({
      id: str(f.id),
      parentId: typeof f.parent === 'string' ? f.parent : null,
      name: str(f.name),
      position: num(f.pos),
    })),
    decks: list('decks').map((d) => ({
      id: str(d.id),
      spellEnabled: d.spell === true,
      spellChangedAt: num(d.spellAt),
      folderId: typeof d.folder === 'string' ? d.folder : null,
      name: str(d.name),
      position: num(d.pos),
    })),
    cards: list('cards').map((c) => ({
      id: str(c.id),
      deckId: str(c.deck),
      front: str(c.front),
      back: str(c.back),
    })),
  }
}

export function encodeProgress(progress: ProgressSnapshot): string {
  const raw = JSON.stringify({
    version: VERSION,
    newStudyDay: progress.newStudyDay === LONG_MIN ? MIN_LONG_TOKEN : progress.newStudyDay,
    newCardsStudied: progress.newCardsStudied,
    newCardsStudiedByDeck: progress.newCardsStudiedByDeck,
    entries: progress.entries.map((e) => {
      const r = e.review
      return {
        id: e.id,
        due: r.due,
        s: r.stability,
        d: r.difficulty,
        reps: r.reps,
        lapses: r.lapses,
        last: r.lastReview,
        relearn: r.relearning,
        firstDay: r.firstStudyDay,
        star: e.starred,
        ...(e.spellReview ? { spellReview: encodeReview(e.spellReview) } : {}),
      }
    }),
  })
  // JSON has no 64-bit integers; emit the exact literal Kotlin's serializer would write.
  return raw.replace(`"${MIN_LONG_TOKEN}"`, KOTLIN_LONG_MIN)
}

function normalizeLong(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n <= -9e15) return LONG_MIN
  return n
}

export function decodeProgress(text: string): ProgressSnapshot {
  const root = JSON.parse(text) as Record<string, unknown>
  const entries = Array.isArray(root.entries) ? (root.entries as Record<string, unknown>[]) : []
  const byDeckRaw = (root.newCardsStudiedByDeck ?? {}) as Record<string, unknown>
  const byDeck: Record<string, number> = {}
  for (const [k, v] of Object.entries(byDeckRaw)) {
    if (typeof v === 'number' && Number.isFinite(v)) byDeck[k] = Math.max(0, Math.round(v))
  }
  return {
    newStudyDay: normalizeLong(root.newStudyDay),
    newCardsStudied: Math.max(0, Number(root.newCardsStudied) || 0),
    newCardsStudiedByDeck: byDeck,
    entries: entries.map((e) => ({
      id: String(e.id ?? ''),
      review: {
        due: normalizeLong(e.due),
        stability: Number(e.s) || 0,
        difficulty: Number(e.d) || 0,
        reps: Number(e.reps) || 0,
        lapses: Number(e.lapses) || 0,
        lastReview: normalizeLong(e.last),
        relearning: e.relearn === true,
        firstStudyDay: normalizeLong(e.firstDay),
      },
      starred: e.star === true,
      spellReview: decodeReview(e.spellReview),
    })),
  }
}

export function assembleLibrary(catalog: CatalogSnapshot, progress: ProgressSnapshot): LibraryData {
  const byId = new Map(progress.entries.map((e) => [e.id, e]))
  const cards: Card[] = catalog.cards.map((c) => {
    const p = byId.get(c.id)
    return {
      id: c.id,
      deckId: c.deckId,
      front: c.front,
      back: c.back,
      review: p?.review ?? { ...NEW_REVIEW },
      starred: p?.starred ?? false,
      spellReview: p?.spellReview ?? null,
    }
  })
  return {
    folders: catalog.folders,
    decks: catalog.decks,
    cards,
    newStudyDay: progress.newStudyDay,
    newCardsStudied: progress.newCardsStudied,
    newCardsStudiedByDeck: progress.newCardsStudiedByDeck,
  }
}

function encodeReview(r: ReviewState) {
  return { due: r.due, s: r.stability, d: r.difficulty, reps: r.reps, lapses: r.lapses, last: r.lastReview, relearn: r.relearning, firstDay: r.firstStudyDay }
}
function decodeReview(value: unknown): ReviewState | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Record<string, unknown>
  return { due: normalizeLong(r.due), stability: Number(r.s) || 0, difficulty: Number(r.d) || 0,
    reps: Number(r.reps) || 0, lapses: Number(r.lapses) || 0, lastReview: normalizeLong(r.last),
    relearning: r.relearn === true, firstStudyDay: normalizeLong(r.firstDay) }
}
