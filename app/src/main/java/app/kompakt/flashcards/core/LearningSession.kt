package app.kompakt.flashcards.core

enum class StudyKind { RECOGNITION, SPELLING }
data class StudyTask(val cardId: String, val kind: StudyKind = StudyKind.RECOGNITION)
data class Attempt(val failures: Int = 0, val hinted: Boolean = false, val submitted: Boolean = false)
data class Section(val first: Int = 0, val retest: Int = 0, val pending: Int = 0) {
    val total: Int get() = first + retest + pending
    val description: String get() = "首次独立答对 $first · 纠错回测通过 $retest · 待巩固 $pending"
}
data class LearningSession(
    val queue: List<StudyTask>,
    val attempts: Map<StudyTask, Attempt> = emptyMap(),
    val section: Section = Section(),
    val paused: Boolean = false,
) {
    val attempt: Attempt get() = attempts[queue.firstOrNull()] ?: Attempt()
    private fun put(a: Attempt) = copy(attempts = attempts + (queue.first() to a))
    private fun finish(pending: Boolean = false): LearningSession {
        val next = when {
            pending -> section.copy(pending = section.pending + 1)
            attempt.failures > 0 || attempt.hinted -> section.copy(retest = section.retest + 1)
            else -> section.copy(first = section.first + 1)
        }
        val rest = queue.drop(1)
        return copy(queue = rest, section = next, paused = next.total >= 10 || rest.isEmpty())
    }
    fun continueSection() = copy(section = Section(), paused = false)
    fun spellingFailed() = put(attempt.copy(failures = attempt.failures + 1))
    fun spellingCorrected(): SessionTransition = if (attempt.failures >= 3) {
        SessionTransition(put(attempt.copy(submitted = true)).finish(true), if (attempt.submitted) null else Rating.AGAIN, true)
    } else SessionTransition(copy(queue = delayTask(queue.drop(1), queue.first())))
    fun spellingPassed(usedHint: Boolean, easy: Boolean = false): SessionTransition {
        val a = attempt
        if (usedHint) return SessionTransition(put(a.copy(hinted = true)).copy(queue = delayTask(queue.drop(1), queue.first())))
        val rating = when {
            a.failures > 0 -> Rating.AGAIN
            a.hinted -> Rating.HARD
            easy -> Rating.EASY
            else -> Rating.GOOD
        }
        return SessionTransition(put(a.copy(submitted = true)).finish(), if (a.submitted) null else rating)
    }
    fun recognitionRated(rating: Rating): SessionTransition {
        val a = attempt
        val next = put(a.copy(failures = a.failures + if (rating == Rating.AGAIN) 1 else 0, submitted = true))
        val result = if (rating == Rating.AGAIN && next.attempt.failures < 3) {
            next.copy(queue = delayTask(queue.drop(1), queue.first(), 3))
        } else next.finish(rating == Rating.AGAIN)
        return SessionTransition(result, if (a.submitted) null else rating, rating == Rating.AGAIN && next.attempt.failures >= 3)
    }
}
data class SessionTransition(val session: LearningSession, val rating: Rating? = null, val pending: Boolean = false)
fun delayTask(queue: List<StudyTask>, task: StudyTask, gap: Int = 4): List<StudyTask> {
    val rest = queue.filterNot { it == task }
    val at = gap.coerceAtMost(rest.size)
    return rest.take(at) + task + rest.drop(at)
}
