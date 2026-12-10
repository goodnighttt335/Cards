import { describe, expect, it } from 'vitest'
import { nextDue } from '../shared/libraryOps'
import { emptyLibrary, NEW_REVIEW, type LibraryData } from '../shared/types'
const now = 1700000000000
function library(): LibraryData {
  return { ...emptyLibrary(), decks: [{ id: 'd', name: 'Words', folderId: null, position: 0, spellEnabled: true }],
    cards: [{ id: 'c', deckId: 'd', front: 'cat', back: '猫', starred: false,
      review: { ...NEW_REVIEW, reps: 1, due: now + 86400000 } }] }
}
describe('next actionable review', () => {
  it('distinguishes overdue recognition from a future countdown', () => {
    const lib = library()
    expect(nextDue(lib, new Set(['d']), now)).toBe(now + 86400000)
    lib.cards[0].review.due = now - 60000
    expect(nextDue(lib, new Set(['d']), now)! <= now).toBe(true)
  })
  it('includes enabled spelling even if recognition is not due', () => {
    const lib = library()
    lib.cards[0].spellReview = { ...NEW_REVIEW, due: now + 120000 }
    expect(nextDue(lib, new Set(['d']), now)).toBe(now + 120000)
    lib.cards[0].spellReview.due = 0
    expect(nextDue(lib, new Set(['d']), now)).toBe(0)
    lib.decks[0].spellEnabled = false
    expect(nextDue(lib, new Set(['d']), now)).toBe(now + 86400000)
  })
  it('matches the queue for relearning and skips new or unspellable cards', () => {
    const lib = library()
    lib.cards[0].review.relearning = true
    expect(nextDue(lib, new Set(['d']), now)).toBe(now)
    lib.cards[0].review = { ...NEW_REVIEW }
    expect(nextDue(lib, new Set(['d']), now)).toBeNull()
    lib.cards[0].spellReview = { ...NEW_REVIEW }
    lib.cards[0].front = '不可拼写的卡片'
    expect(nextDue(lib, new Set(['d']), now)).toBeNull()
    expect(nextDue(library(), new Set(['other']), now)).toBeNull()
  })
})
