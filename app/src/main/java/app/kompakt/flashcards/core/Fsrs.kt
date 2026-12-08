package app.kompakt.flashcards.core

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToLong

/** How well the card was remembered. Values match FSRS grades. */
enum class Rating(val grade: Int) { AGAIN(1), HARD(2), GOOD(3), EASY(4) }

/**
 * FSRS-6 spaced-repetition scheduler with the published default 21 weights —
 * matching the official open-spaced-repetition / Anki algorithm, including
 * same-day (short-term) stability updates and customizable forgetting-curve decay.
 */
class Fsrs(private val targetRetention: Double = 0.9) {

    private val w = doubleArrayOf(
        0.212, 1.2931, 2.3065, 8.2956,
        6.4133, 0.8334, 3.0194, 0.001,
        1.8722, 0.1666, 0.796, 1.4835,
        0.0614, 0.2629, 1.6483, 0.6014,
        1.8729, 0.5425, 0.0912, 0.0658,
        0.1542,
    )
    private val decay = -w[20]
    private val factor = 0.9.pow(1.0 / decay) - 1.0

    fun next(state: ReviewState, rating: Rating, now: Long): ReviewState {
        val g = rating.grade
        val stability: Double
        val difficulty: Double
        if (state.isNew) {
            stability = w[g - 1]
            difficulty = initDifficulty(g, clamp = true)
        } else {
            val elapsedDays = max(0.0, (now - state.lastReview).toDouble() / DAY_MS)
            difficulty = nextDifficulty(state.difficulty, g)
            stability = if (elapsedDays < 1.0) {
                shortTermStability(state.stability, rating)
            } else {
                val r = retrievability(elapsedDays, state.stability)
                if (rating == Rating.AGAIN) {
                    forgetStability(state.difficulty, state.stability, r)
                } else {
                    recallStability(state.difficulty, state.stability, r, g)
                }
            }
        }
        val due = if (rating == Rating.AGAIN) {
            now + RELEARN_DELAY_MS
        } else {
            now + intervalDays(stability) * DAY_MS
        }
        return ReviewState(
            due = due,
            stability = stability,
            difficulty = difficulty,
            reps = state.reps + 1,
            lapses = state.lapses + if (rating == Rating.AGAIN && !state.isNew) 1 else 0,
            lastReview = now,
            relearning = rating == Rating.AGAIN,
            firstStudyDay = if (state.isNew) studyDay(now) else state.firstStudyDay,
        )
    }

    /** Short label for the button hint, e.g. "10 分钟", "4 天", "3 周". */
    fun previewLabel(state: ReviewState, rating: Rating, now: Long): String =
        formatInterval(next(state, rating, now).due - now)

    fun retrievability(elapsedDays: Double, stability: Double): Double =
        (1.0 + factor * elapsedDays / max(STABILITY_MIN, stability)).pow(decay)

    fun intervalDays(stability: Double): Long {
        val days = (stability / factor) * (targetRetention.pow(1.0 / decay) - 1.0)
        return min(MAX_INTERVAL_DAYS, max(1L, days.roundToLong()))
    }

    private fun initDifficulty(g: Int, clamp: Boolean): Double {
        val d = w[4] - exp(w[5] * (g - 1)) + 1.0
        return if (clamp) clampD(d) else d
    }

    private fun nextDifficulty(d: Double, g: Int): Double {
        val arg1 = initDifficulty(Rating.EASY.grade, clamp = false)
        val deltaD = -(w[6] * (g - 3))
        val damped = d + (10.0 - d) * deltaD / 9.0
        return clampD(w[7] * arg1 + (1.0 - w[7]) * damped)
    }

    private fun shortTermStability(s: Double, rating: Rating): Double {
        var inc = exp(w[17] * (rating.grade - 3 + w[18])) * max(STABILITY_MIN, s).pow(-w[19])
        if (rating != Rating.AGAIN) inc = max(inc, 1.0)
        return max(STABILITY_MIN, s * inc)
    }

    private fun recallStability(d: Double, s: Double, r: Double, g: Int): Double {
        val hardPenalty = if (g == 2) w[15] else 1.0
        val easyBonus = if (g == 4) w[16] else 1.0
        return max(
            STABILITY_MIN,
            s * (1.0 + exp(w[8]) * (11.0 - d) * s.pow(-w[9]) * (exp((1.0 - r) * w[10]) - 1.0) * hardPenalty * easyBonus),
        )
    }

    private fun forgetStability(d: Double, s: Double, r: Double): Double {
        val longTerm = w[11] * d.pow(-w[12]) * ((s + 1.0).pow(w[13]) - 1.0) * exp((1.0 - r) * w[14])
        val shortTerm = s / exp(w[17] * w[18])
        return max(STABILITY_MIN, min(longTerm, shortTerm))
    }

    private fun clampD(d: Double) = d.coerceIn(1.0, 10.0)

    companion object {
        private const val STABILITY_MIN = 0.001
        private const val MAX_INTERVAL_DAYS = 36_500L
        const val RELEARN_DELAY_MS = 10 * MINUTE_MS

        fun formatInterval(ms: Long): String {
            val minutes = ms / MINUTE_MS
            val days = (ms.toDouble() / DAY_MS)
            return when {
                minutes < 60 -> "${max(1, minutes)} 分钟"
                days < 1 -> "${minutes / 60} 小时"
                days < 14 -> "${days.roundToLong()} 天"
                days < 60 -> "${(days / 7).roundToLong()} 周"
                days < 365 -> "${(days / 30).roundToLong()} 个月"
                else -> {
                    val years = days / 365
                    if (years < 10) String.format(java.util.Locale.US, "%.1f", years).removeSuffix(".0") + " 年"
                    else "${years.roundToLong()} 年"
                }
            }
        }
    }
}
