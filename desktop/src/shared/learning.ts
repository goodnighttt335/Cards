import { Fsrs, Rating, type Rating as Grade } from './fsrs'
import { DAY_MS, NEW_REVIEW, isNew, orderByDueBuckets, setReview, shuffleItems, studyDay, type Card, type LibraryData } from './types'
import { spellPrompt } from './spelling'
import { delayTask, type StudyTask } from './session'

/** Interleave due spelling within the due-review section, keeping new cards after all due reviews. */
export function interleaveSpelling(
  lib: LibraryData,
  recognition: Card[],
  deckIds: Set<string>,
  now: number,
  shuffle = false,
  random: () => number = Math.random,
): StudyTask[] {
  const enabled = new Set(lib.decks.filter((d) => deckIds.has(d.id) && d.spellEnabled).map((d) => d.id))
  const spells = orderByDueBuckets(
    lib.cards.filter((c) => enabled.has(c.deckId) && c.spellReview && c.spellReview.due <= now && spellPrompt(c)),
    (c) => c.spellReview!,
    now,
    shuffle,
    random,
  )
  const dueTasks: StudyTask[] = recognition.filter((c) => !isNew(c.review)).map((c) => ({ cardId: c.id, kind: 'recognition' }))
  const newTasks: StudyTask[] = recognition.filter((c) => isNew(c.review)).map((c) => ({ cardId: c.id, kind: 'recognition' }))
  for (const [i, c] of spells.entries()) {
    const sibling = dueTasks.findIndex((t) => t.cardId === c.id && t.kind === 'recognition')
    if (sibling >= 0) dueTasks.splice(sibling, 1)
    const at = Math.min(dueTasks.length, i * 3)
    dueTasks.splice(at, 0, { cardId: c.id, kind: 'spelling' })
    if (sibling >= 0) dueTasks.splice(Math.min(dueTasks.length, at + 5), 0, { cardId: c.id, kind: 'recognition' })
  }
  return [...dueTasks, ...newTasks]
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

/** Reshuffle a study queue in-place by stage: relearning -> shuffled overdue -> shuffled dueToday -> shuffled new. */
export function reshuffleStudyQueue(
  lib: LibraryData,
  queue: StudyTask[],
  now: number,
  random: () => number = Math.random,
): StudyTask[] {
  const byId = new Map(lib.cards.map((c) => [c.id, c]))
  const relearning: StudyTask[] = []
  const overdue: StudyTask[] = []
  const dueToday: StudyTask[] = []
  const fresh: StudyTask[] = []
  for (const t of queue) {
    const card = byId.get(t.cardId)
    if (t.kind === 'recognition' && card && isNew(card.review)) {
      fresh.push(t)
      continue
    }
    const r = t.kind === 'spelling' ? card?.spellReview : card?.review
    if (r?.relearning) relearning.push(t)
    else if (r && now - r.due >= DAY_MS) overdue.push(t)
    else dueToday.push(t)
  }
  return [
    ...relearning,
    ...shuffleItems(overdue, random),
    ...shuffleItems(dueToday, random),
    ...shuffleItems(fresh, random),
  ]
}
