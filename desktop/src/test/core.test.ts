import { describe, expect, it } from 'vitest'
import {
  assembleLibrary,
  decodeCatalog,
  decodeProgress,
  encodeCatalog,
  encodeProgress,
  toCatalogSnapshot,
  toProgressSnapshot,
} from '../shared/codec'
import { Fsrs, Rating } from '../shared/fsrs'
import { mergeCatalog, mergeProgress } from '../shared/merge'
import {
  DAY_MS,
  LONG_MIN,
  emptyLibrary,
  isDue,
  requeueAgain,
  setReview,
  studyDay,
  studyQueue,
  type LibraryData,
  type ReviewState,
} from '../shared/types'

const NOW = 1_700_000_000_000

function review(overrides: Partial<ReviewState> = {}): ReviewState {
  return { due: 0, stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReview: 0, relearning: false, firstStudyDay: 0, ...overrides }
}

function sampleLibrary(): LibraryData {
  const base = emptyLibrary()
  return {
    ...base,
    folders: [{ id: 'f1', parentId: null, name: 'Examples', position: 0 }],
    decks: [{ id: 'd1', folderId: 'f1', name: 'Words', position: 0 }],
    cards: [
      { id: 'c1', deckId: 'd1', front: '猫', back: 'ねこ / cat', review: review({ reps: 2, due: 1000, lastReview: 900, stability: 3.2 }), starred: true },
      { id: 'c2', deckId: 'd1', front: 'dog', back: '狗', review: review(), starred: false },
    ],
    newStudyDay: studyDay(NOW),
    newCardsStudied: 1,
    newCardsStudiedByDeck: { d1: 1 },
  }
}

describe('sync wire format', () => {
  it('round-trips catalog and progress without losing review state', () => {
    const lib = sampleLibrary()
    const catalog = decodeCatalog(encodeCatalog(toCatalogSnapshot(lib)))
    const progress = decodeProgress(encodeProgress(toProgressSnapshot(lib)))
    const rebuilt = assembleLibrary(catalog, progress)

    expect(rebuilt.cards.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(rebuilt.cards[0].review.stability).toBeCloseTo(3.2)
    expect(rebuilt.cards[0].starred).toBe(true)
    expect(rebuilt.cards[1].review.reps).toBe(0)
    expect(rebuilt.newCardsStudied).toBe(1)
  })

  it('writes the Kotlin Long.MIN_VALUE literal and reads it back', () => {
    const text = encodeProgress(toProgressSnapshot(emptyLibrary()))
    expect(text).toContain('"newStudyDay":-9223372036854775808')
    expect(decodeProgress(text).newStudyDay).toBe(LONG_MIN)
  })

  it('uses the exact Android field names', () => {
    const lib = sampleLibrary()
    expect(encodeCatalog(toCatalogSnapshot(lib))).toContain('"deck":"d1"')
    expect(encodeProgress(toProgressSnapshot(lib))).toContain('"relearn":false')
    expect(encodeProgress(toProgressSnapshot(lib))).toContain('"firstDay":0')
  })
})

describe('merge rules', () => {
  it('unions catalogs by id', () => {
    const local = toCatalogSnapshot(sampleLibrary())
    const remote = {
      folders: [{ id: 'f2', parentId: null, name: 'New', position: 0 }],
      decks: [],
      cards: [{ id: 'c3', deckId: 'd1', front: 'bird', back: '鸟' }],
    }
    const merged = mergeCatalog(local, remote)
    expect(merged.folders.map((f) => f.id)).toEqual(['f1', 'f2'])
    expect(merged.cards.map((c) => c.id)).toEqual(['c1', 'c2', 'c3'])
  })

  it('prefers a studied state over new and the newer review otherwise', () => {
    const old = { id: 'c1', review: review({ reps: 2, lastReview: 100, stability: 1.5 }), starred: false }
    const fresh = { id: 'c1', review: review({ reps: 3, lastReview: 200, stability: 2.5 }), starred: false }
    const progress = { newStudyDay: LONG_MIN, newCardsStudied: 0, newCardsStudiedByDeck: {}, entries: [old] }
    const remote = { ...progress, entries: [fresh] }
    expect(mergeProgress(progress, remote).entries[0].review.reps).toBe(3)

    const unstudied = { ...progress, entries: [{ id: 'c1', review: review(), starred: false }] }
    expect(mergeProgress(unstudied, progress).entries[0].review.reps).toBe(2)
  })

  it('unions stars when both sides have the same lastReview', () => {
    const a = { id: 'c1', review: review({ reps: 1, lastReview: 100 }), starred: true }
    const b = { ...a, starred: false }
    const progress = { newStudyDay: LONG_MIN, newCardsStudied: 0, newCardsStudiedByDeck: {}, entries: [a] }
    expect(mergeProgress(progress, { ...progress, entries: [b] }).entries[0].starred).toBe(true)
  })
})

describe('FSRS-6', () => {
  const fsrs = new Fsrs()

  it('schedules AGAIN ten minutes later and GOOD at least one day later', () => {
    const now = 1_700_000_000_000
    expect(fsrs.next(review(), Rating.AGAIN, now).due - now).toBe(10 * 60_000)
    expect(fsrs.next(review(), Rating.GOOD, now).due - now).toBeGreaterThanOrEqual(DAY_MS)
  })

  it('increases short-term stability for a same-day review', () => {
    const first = fsrs.next(review(), Rating.GOOD, 1_000)
    const again = fsrs.next(first, Rating.EASY, 1_000 + 60_000)
    expect(again.stability).toBeGreaterThan(first.stability)
    expect(again.lastReview).toBe(1_000 + 60_000)
  })

  it('formats intervals the way the Android buttons do', () => {
    expect(Fsrs.formatInterval(10 * 60_000)).toBe('10 分钟')
    expect(Fsrs.formatInterval(2 * DAY_MS)).toBe('2 天')
    expect(Fsrs.formatInterval(21 * DAY_MS)).toBe('3 周')
  })
})

describe('study queue', () => {
  it('puts due cards first and caps new cards', () => {
    const lib = sampleLibrary()
    const c1 = lib.cards[0]
    const c2 = lib.cards[1]
    const queued = studyQueue(lib, new Set(['d1']), 5_000, 1)
    expect(queued.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(isDue(c1, 5_000)).toBe(true)
  })

  it('requeues AGAIN a short distance ahead', () => {
    expect(requeueAgain(['b', 'c', 'd', 'e'], 'a')).toEqual(['b', 'c', 'd', 'a', 'e'])
  })

  it('counts the first studied card toward today', () => {
    const lib = sampleLibrary()
    const next = fsrsNext(lib.cards[1].review)
    const updated = setReview(lib, 'c2', next, studyDay(NOW))
    expect(updated.newCardsStudied).toBe(2)
    expect(updated.newCardsStudiedByDeck.d1).toBe(2)
  })
})

function fsrsNext(state: ReviewState): ReviewState {
  return new Fsrs().next(state, Rating.GOOD, 1_700_000_000_000)
}
