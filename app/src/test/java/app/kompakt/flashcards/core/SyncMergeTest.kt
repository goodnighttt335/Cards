package app.kompakt.flashcards.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncMergeTest {

    @Test
    fun mergesDisjointDecksFoldersAndCards() {
        val local = LibraryData(
            folders = listOf(Folder("f1", null, "英语")),
            decks = listOf(Deck("d1", "f1", "雅思")),
            cards = listOf(Card("c1", "d1", "apple", "苹果")),
        )
        val remote = LibraryData(
            folders = listOf(Folder("f2", null, "日语")),
            decks = listOf(Deck("d2", "f2", "N2")),
            cards = listOf(Card("c2", "d2", "猫", "ねこ")),
        )
        val res = mergeLibraries(local, remote)
        assertEquals(2, res.merged.folders.size)
        assertEquals(2, res.merged.decks.size)
        assertEquals(2, res.merged.cards.size)
        assertEquals(1, res.addedFromRemote)
        assertEquals(1, res.localOnlyOrNewer)
    }

    @Test
    fun studiedStateBeatsUnstudiedState() {
        val unstudied = Card("c1", "d1", "apple", "苹果", review = ReviewState.NEW)
        val studied = Card(
            "c1", "d1", "apple", "苹果",
            review = ReviewState(due = 2000L, stability = 3.0, difficulty = 5.0, reps = 1, lastReview = 1000L, firstStudyDay = 10L),
            starred = true,
        )
        val res = mergeLibraries(
            local = LibraryData(decks = listOf(Deck("d1", null, "雅思")), cards = listOf(unstudied)),
            remote = LibraryData(decks = listOf(Deck("d1", null, "雅思")), cards = listOf(studied)),
        )
        assertEquals(1, res.merged.cards.first().review.reps)
        assertTrue(res.merged.cards.first().starred)
        assertEquals(1, res.updatedFromRemote)
    }

    @Test
    fun newerLastReviewWins() {
        val older = Card(
            "c1", "d1", "apple", "苹果",
            review = ReviewState(due = 2000L, stability = 3.0, difficulty = 5.0, reps = 1, lastReview = 1000L),
        )
        val newer = Card(
            "c1", "d1", "apple", "苹果",
            review = ReviewState(due = 9000L, stability = 7.0, difficulty = 4.5, reps = 2, lastReview = 5000L),
        )
        val res = mergeLibraries(
            local = LibraryData(cards = listOf(older)),
            remote = LibraryData(cards = listOf(newer)),
        )
        assertEquals(5000L, res.merged.cards.first().review.lastReview)
        assertEquals(2, res.merged.cards.first().review.reps)
    }

    @Test
    fun mergesSameDayCountsTakingMaxPerDeck() {
        val local = LibraryData(
            newStudyDay = 100L,
            newCardsStudied = 5,
            newCardsStudiedByDeck = mapOf("d1" to 5),
        )
        val remote = LibraryData(
            newStudyDay = 100L,
            newCardsStudied = 3,
            newCardsStudiedByDeck = mapOf("d1" to 2, "d2" to 3),
        )
        val res = mergeLibraries(local, remote)
        assertEquals(100L, res.merged.newStudyDay)
        assertEquals(mapOf("d1" to 5, "d2" to 3), res.merged.newCardsStudiedByDeck)
        assertEquals(8, res.merged.newCardsStudied)
    }
}
