package app.kompakt.flashcards.core

import org.junit.Assert.*
import org.junit.Test

class ReviewTimingTest {
    private val now = 1700000000000L
    private fun library() = LibraryData(decks = listOf(Deck("d", null, "Words", spellEnabled = true)),
        cards = listOf(Card("c", "d", "cat", "猫", review = ReviewState(reps = 1, due = now + DAY_MS))))
    @Test fun overdueAndFutureRecognitionAreDistinct() {
        val lib = library()
        assertEquals(now + DAY_MS, lib.nextDue(setOf("d"), now))
        val overdue = lib.copy(cards = listOf(lib.cards[0].copy(review = lib.cards[0].review.copy(due = now - MINUTE_MS))))
        assertTrue(overdue.nextDue(setOf("d"), now)!! <= now)
    }
    @Test fun enabledSpellingParticipatesEvenBeforeItsFirstTest() {
        val lib = library().let { it.copy(cards = listOf(it.cards[0].copy(spellReview = ReviewState(due = now + 120000)))) }
        assertEquals(now + 120000, lib.nextDue(setOf("d"), now))
        val due = lib.copy(cards = listOf(lib.cards[0].copy(spellReview = ReviewState.NEW)))
        assertEquals(0L, due.nextDue(setOf("d"), now))
        assertEquals(now + DAY_MS, due.copy(decks = listOf(Deck("d", null, "Words"))).nextDue(setOf("d"), now))
    }
    @Test fun matchesRelearningAndExcludesUnscheduledCards() {
        val lib = library().let { it.copy(cards = listOf(it.cards[0].copy(review = it.cards[0].review.copy(relearning = true)))) }
        assertEquals(now, lib.nextDue(setOf("d"), now))
        val fresh = lib.copy(cards = listOf(Card("c", "d", "cat", "猫")))
        assertNull(fresh.nextDue(setOf("d"), now))
        val unsupported = fresh.copy(cards = listOf(Card("c", "d", "不可拼写的卡片", "释义", spellReview = ReviewState.NEW)))
        assertNull(unsupported.nextDue(setOf("d"), now))
        assertNull(lib.nextDue(setOf("other"), now))
    }
}
