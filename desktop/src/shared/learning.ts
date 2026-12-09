import { Fsrs, Rating, type Rating as Grade } from './fsrs'
import { DAY_MS, NEW_REVIEW, setReview, studyDay, type Card, type LibraryData } from './types'
import { spellPrompt } from './spelling'
import { delayTask, type StudyTask } from './session'

/** Interleave due spelling with the existing recognition queue without changing new-word quotas. */
export function interleaveSpelling(lib: LibraryData, recognition: Card[], deckIds: Set<string>, now: number): StudyTask[] {
  const enabled = new Set(lib.decks.filter((d) => deckIds.has(d.id) && d.spellEnabled).map((d) => d.id))
  const spells = lib.cards.filter((c) => enabled.has(c.deckId) && c.spellReview && c.spellReview.due <= now && spellPrompt(c))
    .sort((a, b) => a.spellReview!.due - b.spellReview!.due)
  let tasks: StudyTask[] = recognition.map((c) => ({ cardId: c.id, kind: 'recognition' }))
  for (const [i, c] of spells.entries()) {
    const sibling = tasks.findIndex((t) => t.cardId === c.id && t.kind === 'recognition')
    if (sibling >= 0) tasks.splice(sibling, 1)
    const at = Math.min(tasks.length, i * 3)
    tasks.splice(at, 0, { cardId: c.id, kind: 'spelling' })
    if (sibling >= 0) tasks.splice(Math.min(tasks.length, at + 5), 0, { cardId: c.id, kind: 'recognition' })
  }
  return tasks
}
/** A newly unlocked track is untested: do not fabricate a successful FSRS review. */
export function applyStudyResult(lib: LibraryData, task: StudyTask, rating: Grade | undefined, outcome: Grade, now: number): LibraryData {
  const card = lib.cards.find((c) => c.id === task.cardId)
  if (!card) return lib
  if (task.kind === 'spelling') {
    if (rating === undefined || !card.spellReview) return lib
    const review = new Fsrs().next(card.spellReview, rating, now)
    return { ...lib, cards: lib.cards.map((c) => c.id === card.id ? { ...c, spellReview: review } : c) }
  }
  let next = rating === undefined ? lib : setReview(lib, card.id, new Fsrs().next(card.review, rating, now), studyDay(now))
  if (outcome !== Rating.AGAIN && card.spellReview == null && lib.decks.some((d) => d.id === card.deckId && d.spellEnabled) && spellPrompt(card)) {
    const spellReview = { ...NEW_REVIEW, due: outcome === Rating.EASY ? now + DAY_MS : now }
    next = { ...next, cards: next.cards.map((c) => c.id === card.id ? { ...c, spellReview } : c) }
  }
  return next
}
export function insertUnlockedTask(queue: StudyTask[], before: Card, after: Card | undefined, now: number): StudyTask[] {
  if (before.spellReview != null || !after?.spellReview || after.spellReview.due > now) return queue
  return delayTask(queue, { cardId: before.id, kind: 'spelling' })
}
