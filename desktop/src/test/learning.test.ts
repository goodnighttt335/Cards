import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { Fsrs, Rating } from '../shared/fsrs'
import { NEW_REVIEW, DAY_MS, emptyLibrary, type LibraryData } from '../shared/types'
import { applyStudyResult, insertUnlockedTask, reshuffleStudyQueue } from '../shared/learning'
import { buildStudyTasks, studyQueueWithFilters, ALL_FILTERS } from '../shared/libraryOps'
import { decodeProgress, encodeProgress, decodeCatalog, encodeCatalog, toCatalogSnapshot, toProgressSnapshot, assembleLibrary } from '../shared/codec'
import { mergeLibraries, mergeProgress, mergeCatalog } from '../shared/merge'
import { spellingFailed, spellingCorrected, spellingPassed, startSession } from '../shared/session'
const now = 1700000000000
const task = { cardId: '0', kind: 'recognition' as const }
function library(enabled = true): LibraryData {
  return { ...emptyLibrary(), decks: [{ id: 'd', name: 'Words', folderId: null, position: 0, spellEnabled: enabled }],
    cards: Array.from({ length: 7 }, (_, i) => ({ id: String(i), deckId: 'd', front: 'cat', back: '猫', review: { ...NEW_REVIEW }, starred: false })) }
}
describe('dual-track learning', () => {
  it('keeps disabled deck selection identical to recognition-only selection', () => {
    const lib = library(false)
    expect(buildStudyTasks(lib, new Set(['d']), now, 2, ALL_FILTERS)).toEqual(studyQueueWithFilters(lib, new Set(['d']), now, 2, ALL_FILTERS).map((c) => ({ cardId: c.id, kind: 'recognition' })))
    expect(applyStudyResult(lib, task, Rating.GOOD, Rating.GOOD, now).cards[0].spellReview).toBeUndefined()
  })
  it('unlocks spelling without inventing a review, four tasks after recognition', () => {
    const lib = library()
    const updated = applyStudyResult(lib, task, Rating.GOOD, Rating.GOOD, now)
    expect(updated.cards[0].spellReview?.reps).toBe(0)
    expect(updated.newCardsStudied).toBe(1)
    const queue = buildStudyTasks(lib, new Set(['d']), now, 7, ALL_FILTERS).slice(1)
    const next = insertUnlockedTask(queue, lib.cards[0], updated.cards[0], now)
    expect(next[4]).toEqual({ cardId: '0', kind: 'spelling' })
  })
  it('Again does not unlock; a subsequent successful retest can unlock without a second recognition review', () => {
    const failed = applyStudyResult(library(), task, Rating.AGAIN, Rating.AGAIN, now)
    expect(failed.cards[0].spellReview).toBeUndefined()
    const passed = applyStudyResult(failed, task, undefined, Rating.GOOD, now + 10000)
    expect(passed.cards[0].review.reps).toBe(1)
    expect(passed.cards[0].spellReview?.reps).toBe(0)
  })
  it('Easy unlocks untested spelling due tomorrow', () => {
    const result = applyStudyResult(library(), task, Rating.EASY, Rating.EASY, now)
    expect(result.cards[0].spellReview).toEqual({ ...NEW_REVIEW, due: now + DAY_MS })
  })
  it('a spelling correction and retest change only spelling, once, without counting a second new word', () => {
    let lib = applyStudyResult(library(), task, Rating.GOOD, Rating.GOOD, now)
    const recognition = lib.cards[0].review
    const spell = { ...task, kind: 'spelling' as const }
    let s = spellingCorrected(spellingFailed(startSession([spell]))).session
    const pass = spellingPassed(s, false)
    lib = applyStudyResult(lib, spell, pass.rating, Rating.AGAIN, now + 60000)
    expect(lib.cards[0].review).toEqual(recognition)
    expect(lib.cards[0].spellReview?.reps).toBe(1)
    expect(lib.cards[0].spellReview?.relearning).toBe(true)
    expect(lib.newCardsStudied).toBe(1)
  })
  it('offers spelling when recognition is not due', () => {
    const lib = applyStudyResult(library(), task, Rating.GOOD, Rating.GOOD, now)
    const single = { ...lib, cards: [lib.cards[0]] }
    expect(buildStudyTasks(single, new Set(['d']), now, 1, ALL_FILTERS)).toEqual([{ cardId: '0', kind: 'spelling' }])
  })
  it('orders relearning, overdue, dueToday, then random-sampled new cards when shuffle is on', () => {
    let seed = 42
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const base: LibraryData = {
      ...emptyLibrary(),
      decks: [{ id: 'd', name: 'Words', folderId: null, position: 0, spellEnabled: true }],
      cards: [
        { id: 'today-1', deckId: 'd', front: 't1', back: '1', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 1000, relearning: false } },
        { id: 'today-2', deckId: 'd', front: 't2', back: '2', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 500, relearning: false } },
        { id: 'over-1', deckId: 'd', front: 'o1', back: '3', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 3 * DAY_MS, relearning: false } },
        { id: 'over-2', deckId: 'd', front: 'o2', back: '4', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 2 * DAY_MS, relearning: false } },
        { id: 're-2', deckId: 'd', front: 'r2', back: '5', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 200, relearning: true } },
        { id: 're-1', deckId: 'd', front: 'r1', back: '6', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 400, relearning: true } },
        ...Array.from({ length: 10 }, (_, i) => ({
          id: `new-${i}`,
          deckId: 'd',
          front: `n${i}`,
          back: `新${i}`,
          starred: false,
          review: { ...NEW_REVIEW },
        })),
      ],
    }
    const queued = studyQueueWithFilters(base, new Set(['d']), now, 3, ALL_FILTERS, true, rand)
    const ids = queued.map((c) => c.id)
    expect(ids.slice(0, 2)).toEqual(['re-1', 're-2'])
    expect(new Set(ids.slice(2, 4))).toEqual(new Set(['over-1', 'over-2']))
    expect(new Set(ids.slice(4, 6))).toEqual(new Set(['today-1', 'today-2']))
    const newIds = ids.slice(6)
    expect(newIds).toHaveLength(3)
    expect(newIds.every((id) => id.startsWith('new-'))).toBe(true)
    expect(newIds).not.toEqual(['new-0', 'new-1', 'new-2'])
  })
  it('keeps due spelling tasks before new cards even when due recognition is small', () => {
    const base: LibraryData = {
      ...emptyLibrary(),
      decks: [{ id: 'd', name: 'Words', folderId: null, position: 0, spellEnabled: true }],
      cards: [
        { id: 's1', deckId: 'd', front: 'cat', back: '猫', starred: false, review: { ...NEW_REVIEW, reps: 1, due: now + DAY_MS }, spellReview: { ...NEW_REVIEW, reps: 1, due: now - 2000 } },
        { id: 's2', deckId: 'd', front: 'dog', back: '狗', starred: false, review: { ...NEW_REVIEW, reps: 1, due: now + DAY_MS }, spellReview: { ...NEW_REVIEW, reps: 1, due: now - 1000 } },
        { id: 'due-r', deckId: 'd', front: 'bird', back: '鸟', starred: false, review: { ...NEW_REVIEW, reps: 1, due: now - 1000 } },
        { id: 'new-1', deckId: 'd', front: 'fish', back: '鱼', starred: false, review: { ...NEW_REVIEW } },
        { id: 'new-2', deckId: 'd', front: 'frog', back: '蛙', starred: false, review: { ...NEW_REVIEW } },
      ],
    }
    const tasks = buildStudyTasks(base, new Set(['d']), now, 2, ALL_FILTERS, false)
    const firstNewIdx = tasks.findIndex((t) => t.cardId.startsWith('new-'))
    expect(firstNewIdx).toBe(3)
    expect(tasks.slice(0, 3).filter((t) => t.kind === 'spelling')).toHaveLength(2)
    expect(tasks.slice(3)).toEqual([
      { cardId: 'new-1', kind: 'recognition' },
      { cardId: 'new-2', kind: 'recognition' },
    ])
  })
  it('reshuffleStudyQueue keeps relearning first and new cards after all due reviews', () => {
    let seed = 99
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const base: LibraryData = {
      ...emptyLibrary(),
      decks: [{ id: 'd', name: 'Words', folderId: null, position: 0, spellEnabled: true }],
      cards: [
        { id: 're', deckId: 'd', front: 'r', back: '1', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 100, relearning: true } },
        { id: 'over', deckId: 'd', front: 'o', back: '2', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 2 * DAY_MS } },
        { id: 'today', deckId: 'd', front: 't', back: '3', starred: false, review: { ...NEW_REVIEW, reps: 2, due: now - 500 } },
        { id: 'new-1', deckId: 'd', front: 'n1', back: '4', starred: false, review: { ...NEW_REVIEW } },
        { id: 'new-2', deckId: 'd', front: 'n2', back: '5', starred: false, review: { ...NEW_REVIEW } },
      ],
    }
    const initial = buildStudyTasks(base, new Set(['d']), now, 2, ALL_FILTERS, false)
    const reshuffled = reshuffleStudyQueue(base, initial, now, rand)
    expect(reshuffled[0].cardId).toBe('re')
    expect(reshuffled[1].cardId).toBe('over')
    expect(reshuffled[2].cardId).toBe('today')
    expect(new Set(reshuffled.slice(3).map((t) => t.cardId))).toEqual(new Set(['new-1', 'new-2']))
  })
})
describe('dual-track compatibility', () => {
  it('reads the exact same compact fixture as Android and preserves it on write', () => {
    const text = fs.readFileSync(new URL('../../../app/src/test/resources/learning-progress.json', import.meta.url), 'utf8')
    expect(JSON.parse(encodeProgress(decodeProgress(text)))).toEqual(JSON.parse(text))
  })
  it('reads old data and omits absent optional tracks on write', () => {
    const old = decodeProgress('{"version":1,"entries":[{"id":"c","reps":3,"last":100}]}')
    expect(old.entries[0].review.reps).toBe(3)
    expect(old.entries[0].spellReview).toBeNull()
    expect(encodeProgress(old)).not.toContain('spellReview')
  })
  it('round-trips untested spelling and the deck switch, including a later disable', () => {
    const lib = applyStudyResult(library(), task, Rating.GOOD, Rating.GOOD, now)
    const rebuilt = assembleLibrary(decodeCatalog(encodeCatalog(toCatalogSnapshot(lib))), decodeProgress(encodeProgress(toProgressSnapshot(lib))))
    expect(rebuilt.cards[0].spellReview).toEqual(lib.cards[0].spellReview)
    const off = { ...lib, decks: [{ ...lib.decks[0], spellEnabled: false, spellChangedAt: now + 1 }] }
    expect(mergeCatalog(toCatalogSnapshot(lib), toCatalogSnapshot(off)).decks[0].spellEnabled).toBe(false)
  })
  it('merges recognition and spelling independently in both progress and whole-library paths', () => {
    const base = applyStudyResult(library(), task, Rating.GOOD, Rating.GOOD, now)
    const pc = applyStudyResult(base, { ...task, kind: 'spelling' }, Rating.AGAIN, Rating.AGAIN, now + 1000)
    const phone = applyStudyResult(base, task, Rating.GOOD, Rating.GOOD, now + DAY_MS)
    const merged = mergeLibraries(phone, pc)
    const wire = mergeProgress(toProgressSnapshot(phone), toProgressSnapshot(pc))
    expect(merged.cards[0].review).toEqual(phone.cards[0].review)
    expect(merged.cards[0].spellReview).toEqual(pc.cards[0].spellReview)
    expect(wire.entries[0].spellReview).toEqual(pc.cards[0].spellReview)
    expect(wire.entries[0].review).toEqual(phone.cards[0].review)
  })
})
