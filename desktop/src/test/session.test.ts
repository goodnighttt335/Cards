import { describe, expect, it } from 'vitest'
import { Rating } from '../shared/fsrs'
import { continueSection, recognitionRated, spellingCorrected, spellingFailed, spellingPassed, startSession } from '../shared/session'
const tasks = (n: number, kind: 'recognition' | 'spelling' = 'spelling') => Array.from({ length: n }, (_, i) => ({ cardId: String(i), kind }))
describe('learning correction loop', () => {
  it('requires correction, delays four other tasks, and records one failure after successful retest', () => {
    let s = spellingFailed(startSession(tasks(6)))
    const correction = spellingCorrected(s)
    expect(correction.rating).toBeUndefined()
    s = correction.session
    expect(s.queue.map((t) => t.cardId)).toEqual(['1', '2', '3', '4', '0', '5'])
    for (let i = 0; i < 4; i++) s = spellingPassed(s, false).session
    const pass = spellingPassed(s, false, true)
    expect(pass.rating).toBe(Rating.AGAIN)
    expect(pass.session.section).toEqual({ first: 4, retest: 1, pending: 0 })
  })
  it('terminates repeatedly failed words after three corrected attempts', () => {
    let s = startSession(tasks(1))
    for (let i = 0; i < 2; i++) s = spellingCorrected(spellingFailed(s)).session
    const last = spellingCorrected(spellingFailed(s))
    expect(last.rating).toBe(Rating.AGAIN)
    expect(last.pending).toBe(true)
    expect(last.session.queue).toHaveLength(0)
    expect(last.session.section.pending).toBe(1)
  })
  it('requires an unhinted retest and caps its grade at Hard', () => {
    const first = spellingPassed(startSession(tasks(1)), true)
    expect(first.rating).toBeUndefined()
    expect(first.session.section.first).toBe(0)
    expect(spellingPassed(first.session, false, true).rating).toBe(Rating.HARD)
  })
  it('updates recognition only on the first classification within a session', () => {
    const fail = recognitionRated(startSession(tasks(1, 'recognition')), Rating.AGAIN)
    expect(fail.rating).toBe(Rating.AGAIN)
    const pass = recognitionRated(fail.session, Rating.GOOD)
    expect(pass.rating).toBeUndefined()
    expect(pass.session.section.retest).toBe(1)
  })
  it('pauses after ten completed tasks and continues with the remaining queue', () => {
    let s = startSession(tasks(11))
    for (let i = 0; i < 10; i++) s = spellingPassed(s, false).session
    expect(s.paused).toBe(true)
    expect(s.section.first).toBe(10)
    expect(continueSection(s).queue).toHaveLength(1)
    expect(continueSection(s).section.first).toBe(0)
  })
})
