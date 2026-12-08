// Faithful port of app/src/main/java/app/kompakt/flashcards/core/Fsrs.kt (FSRS-6, 21 weights).
// Keeping this platform-free means the same scheduler can be used by the renderer,
// the sync layer, and unit tests.

import { DAY_MS, MINUTE_MS, isNew, studyDay, type ReviewState } from './types'

export const Rating = { AGAIN: 1, HARD: 2, GOOD: 3, EASY: 4 } as const
export type Rating = (typeof Rating)[keyof typeof Rating]

export class Fsrs {
  private readonly w = [
    0.212, 1.2931, 2.3065, 8.2956,
    6.4133, 0.8334, 3.0194, 0.001,
    1.8722, 0.1666, 0.796, 1.4835,
    0.0614, 0.2629, 1.6483, 0.6014,
    1.8729, 0.5425, 0.0912, 0.0658,
    0.1542,
  ]

  private readonly decay: number
  private readonly factor: number

  constructor(private readonly targetRetention = 0.9) {
    this.decay = -this.w[20]
    this.factor = Math.pow(0.9, 1 / this.decay) - 1
  }

  next(state: ReviewState, rating: Rating, now: number): ReviewState {
    const g = rating
    let stability: number
    let difficulty: number
    if (isNew(state)) {
      stability = this.w[g - 1]
      difficulty = this.initDifficulty(g, true)
    } else {
      const elapsedDays = Math.max(0, (now - state.lastReview) / DAY_MS)
      difficulty = this.nextDifficulty(state.difficulty, g)
      stability = elapsedDays < 1
        ? this.shortTermStability(state.stability, rating)
        : rating === Rating.AGAIN
          ? this.forgetStability(state.difficulty, state.stability, this.retrievability(elapsedDays, state.stability))
          : this.recallStability(state.difficulty, state.stability, this.retrievability(elapsedDays, state.stability), g)
    }
    return {
      due: rating === Rating.AGAIN ? now + Fsrs.RELEARN_DELAY_MS : now + this.intervalDays(stability) * DAY_MS,
      stability,
      difficulty,
      reps: state.reps + 1,
      lapses: state.lapses + (rating === Rating.AGAIN && !isNew(state) ? 1 : 0),
      lastReview: now,
      relearning: rating === Rating.AGAIN,
      firstStudyDay: isNew(state) ? studyDay(now) : state.firstStudyDay,
    }
  }

  previewLabel(state: ReviewState, rating: Rating, now: number): string {
    return Fsrs.formatInterval(this.next(state, rating, now).due - now)
  }

  retrievability(elapsedDays: number, stability: number): number {
    return Math.pow(1 + (this.factor * elapsedDays) / Math.max(Fsrs.STABILITY_MIN, stability), this.decay)
  }

  intervalDays(stability: number): number {
    const days = (stability / this.factor) * (Math.pow(this.targetRetention, 1 / this.decay) - 1)
    return Math.min(Fsrs.MAX_INTERVAL_DAYS, Math.max(1, Math.round(days)))
  }

  private initDifficulty(g: number, clamp: boolean): number {
    const d = this.w[4] - Math.exp(this.w[5] * (g - 1)) + 1
    return clamp ? Fsrs.clampD(d) : d
  }

  private nextDifficulty(d: number, g: number): number {
    const arg1 = this.initDifficulty(Rating.EASY, false)
    const deltaD = -(this.w[6] * (g - 3))
    const damped = d + ((10 - d) * deltaD) / 9
    return Fsrs.clampD(this.w[7] * arg1 + (1 - this.w[7]) * damped)
  }

  private shortTermStability(s: number, rating: Rating): number {
    let inc = Math.exp(this.w[17] * (rating - 3 + this.w[18])) * Math.pow(Math.max(Fsrs.STABILITY_MIN, s), -this.w[19])
    if (rating !== Rating.AGAIN) inc = Math.max(inc, 1)
    return Math.max(Fsrs.STABILITY_MIN, s * inc)
  }

  private recallStability(d: number, s: number, r: number, g: number): number {
    const hardPenalty = g === Rating.HARD ? this.w[15] : 1
    const easyBonus = g === Rating.EASY ? this.w[16] : 1
    return Math.max(
      Fsrs.STABILITY_MIN,
      s * (1 + Math.exp(this.w[8]) * (11 - d) * Math.pow(s, -this.w[9]) *
        (Math.exp((1 - r) * this.w[10]) - 1) * hardPenalty * easyBonus),
    )
  }

  private forgetStability(d: number, s: number, r: number): number {
    const longTerm = this.w[11] * Math.pow(d, -this.w[12]) * (Math.pow(s + 1, this.w[13]) - 1) *
      Math.exp((1 - r) * this.w[14])
    const shortTerm = s / Math.exp(this.w[17] * this.w[18])
    return Math.max(Fsrs.STABILITY_MIN, Math.min(longTerm, shortTerm))
  }

  private static clampD(d: number): number {
    return Math.min(10, Math.max(1, d))
  }

  static formatInterval(ms: number): string {
    const minutes = Math.floor(ms / MINUTE_MS)
    const days = ms / DAY_MS
    if (minutes < 60) return `${Math.max(1, minutes)} 分钟`
    if (days < 1) return `${Math.floor(minutes / 60)} 小时`
    if (days < 14) return `${Math.round(days)} 天`
    if (days < 60) return `${Math.round(days / 7)} 周`
    if (days < 365) return `${Math.round(days / 30)} 个月`
    const years = days / 365
    return years < 10
      ? `${years.toFixed(1).replace(/\.0$/, '')} 年`
      : `${Math.round(years)} 年`
  }

  static readonly STABILITY_MIN = 0.001
  static readonly MAX_INTERVAL_DAYS = 36_500
  static readonly RELEARN_DELAY_MS = 10 * MINUTE_MS
}
