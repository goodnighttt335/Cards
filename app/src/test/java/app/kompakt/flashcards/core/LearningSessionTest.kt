package app.kompakt.flashcards.core

import org.junit.Assert.*
import org.junit.Test

class LearningSessionTest {
    private fun tasks(n: Int, kind: StudyKind = StudyKind.SPELLING) = (0 until n).map { StudyTask("$it", kind) }
    @Test fun correctionDelaysFourAndCommitsOnceAfterRetest() {
        val correction = LearningSession(tasks(6)).spellingFailed().spellingCorrected()
        assertNull(correction.rating)
        var s = correction.session
        assertEquals(listOf("1", "2", "3", "4", "0", "5"), s.queue.map { it.cardId })
        repeat(4) { s = s.spellingPassed(false).session }
        val pass = s.spellingPassed(false, true)
        assertEquals(Rating.AGAIN, pass.rating)
        assertEquals(Section(first = 4, retest = 1), pass.session.section)
    }
    @Test fun threeFailuresBecomePending() {
        var s = LearningSession(tasks(1))
        repeat(2) { s = s.spellingFailed().spellingCorrected().session }
        val last = s.spellingFailed().spellingCorrected()
        assertEquals(Rating.AGAIN, last.rating)
        assertTrue(last.pending)
        assertTrue(last.session.queue.isEmpty())
        assertEquals(1, last.session.section.pending)
    }
    @Test fun hintedSuccessRequiresIndependentRetest() {
        val hinted = LearningSession(tasks(1)).spellingPassed(true)
        assertNull(hinted.rating)
        assertEquals(0, hinted.session.section.first)
        assertEquals(Rating.HARD, hinted.session.spellingPassed(false, true).rating)
    }
    @Test fun recognitionClassificationIsSubmittedOnlyOnce() {
        val fail = LearningSession(tasks(1, StudyKind.RECOGNITION)).recognitionRated(Rating.AGAIN)
        assertEquals(Rating.AGAIN, fail.rating)
        val pass = fail.session.recognitionRated(Rating.GOOD)
        assertNull(pass.rating)
        assertEquals(1, pass.session.section.retest)
    }
    @Test fun tenCompletionsPauseAtSectionBoundary() {
        var s = LearningSession(tasks(11))
        repeat(10) { s = s.spellingPassed(false).session }
        assertTrue(s.paused)
        assertEquals(10, s.section.first)
        assertEquals(1, s.continueSection().queue.size)
        assertEquals(Section(), s.continueSection().section)
    }
}
