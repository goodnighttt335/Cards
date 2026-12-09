import { Rating, type Rating as Grade } from './fsrs'

export type StudyKind = 'recognition' | 'spelling'
export interface StudyTask { cardId: string; kind: StudyKind }
export interface Attempt { failures: number; hinted: boolean; submitted: boolean }
export interface Section { first: number; retest: number; pending: number }
export interface LearningSession {
  queue: StudyTask[]
  attempts: Record<string, Attempt>
  section: Section
  paused: boolean
}
export interface Transition { session: LearningSession; rating?: Grade; pending?: boolean }
export const taskKey = (t: StudyTask) => `${t.cardId}:${t.kind}`
export const emptySection = (): Section => ({ first: 0, retest: 0, pending: 0 })
export function startSession(queue: StudyTask[]): LearningSession {
  return { queue, attempts: {}, section: emptySection(), paused: false }
}
export function attempt(s: LearningSession): Attempt {
  return s.attempts[taskKey(s.queue[0])] ?? { failures: 0, hinted: false, submitted: false }
}
function put(s: LearningSession, a: Attempt): LearningSession {
  return { ...s, attempts: { ...s.attempts, [taskKey(s.queue[0])]: a } }
}
export function delayTask(queue: StudyTask[], task: StudyTask, gap = 4): StudyTask[] {
  const rest = queue.filter((t) => taskKey(t) !== taskKey(task))
  const at = Math.min(gap, rest.length)
  return [...rest.slice(0, at), task, ...rest.slice(at)]
}
function finish(s: LearningSession, pending = false): LearningSession {
  const a = attempt(s)
  const field = pending ? 'pending' : a.failures > 0 || a.hinted ? 'retest' : 'first'
  const section = { ...s.section, [field]: s.section[field] + 1 }
  const queue = s.queue.slice(1)
  return { ...s, queue, section, paused: section.first + section.retest + section.pending >= 10 || queue.length === 0 }
}
export function continueSection(s: LearningSession): LearningSession {
  return { ...s, section: emptySection(), paused: false }
}
/** Wrong answers are classified once; copying the correction never counts as a pass. */
export function spellingFailed(s: LearningSession): LearningSession {
  const a = attempt(s)
  return put(s, { ...a, failures: a.failures + 1 })
}
export function spellingCorrected(s: LearningSession): Transition {
  const a = attempt(s)
  if (a.failures >= 3) return { session: finish(put(s, { ...a, submitted: true }), true), rating: a.submitted ? undefined : Rating.AGAIN, pending: true }
  return { session: { ...s, queue: delayTask(s.queue.slice(1), s.queue[0]) } }
}
export function spellingPassed(s: LearningSession, usedHint: boolean, easy = false): Transition {
  const a = attempt(s)
  if (usedHint) {
    const next = put(s, { ...a, hinted: true })
    return { session: { ...next, queue: delayTask(s.queue.slice(1), s.queue[0]) } }
  }
  const rating = a.failures > 0 ? Rating.AGAIN : a.hinted ? Rating.HARD : easy ? Rating.EASY : Rating.GOOD
  return { session: finish(put(s, { ...a, submitted: true })), rating: a.submitted ? undefined : rating }
}
export function recognitionRated(s: LearningSession, rating: Grade): Transition {
  const a = attempt(s)
  const next = put(s, { ...a, failures: a.failures + (rating === Rating.AGAIN ? 1 : 0), submitted: true })
  if (rating === Rating.AGAIN && attempt(next).failures < 3) {
    return { session: { ...next, queue: delayTask(s.queue.slice(1), s.queue[0], 3) }, rating: a.submitted ? undefined : rating }
  }
  return { session: finish(next, rating === Rating.AGAIN), rating: a.submitted ? undefined : rating, pending: rating === Rating.AGAIN }
}
