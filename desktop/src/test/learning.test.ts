import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { Fsrs, Rating } from '../shared/fsrs'
import { NEW_REVIEW, DAY_MS, emptyLibrary, type LibraryData } from '../shared/types'
import { applyStudyResult, insertUnlockedTask } from '../shared/learning'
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
