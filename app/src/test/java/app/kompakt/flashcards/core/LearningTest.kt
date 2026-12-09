package app.kompakt.flashcards.core

import org.junit.Assert.*
import org.junit.Test

class LearningTest {
    private val now = 1700000000000L
    private val task = StudyTask("0")
    private fun library(enabled: Boolean = true) = LibraryData(
        decks = listOf(Deck("d", null, "Words", spellEnabled = enabled)),
        cards = (0 until 7).map { Card("$it", "d", "cat", "猫") })
    @Test fun disabledDeckKeepsOriginalSelection() {
        val lib = library(false)
        assertEquals(lib.studyQueue(setOf("d"), now, 2).map { StudyTask(it.id) }, lib.studyTasks(setOf("d"), now, 2))
        assertNull(lib.applyStudyResult(task, Rating.GOOD, Rating.GOOD, now).cards[0].spellReview)
    }
    @Test fun successfulRecognitionUnlocksUntestedSpellingFourTasksLater() {
        val lib = library()
        val updated = lib.applyStudyResult(task, Rating.GOOD, Rating.GOOD, now)
        assertEquals(0, updated.cards[0].spellReview!!.reps)
        assertEquals(1, updated.newCardsStudied)
        val queue = lib.studyTasks(setOf("d"), now, 7).drop(1)
        assertEquals(StudyTask("0", StudyKind.SPELLING), insertUnlockedTask(queue, lib.cards[0], updated.cards[0], now)[4])
    }
    @Test fun recognitionFailureAndRetestOnlyCommitOnce() {
        val failed = library().applyStudyResult(task, Rating.AGAIN, Rating.AGAIN, now)
        assertNull(failed.cards[0].spellReview)
        val passed = failed.applyStudyResult(task, null, Rating.GOOD, now + 10000)
        assertEquals(1, passed.cards[0].review.reps)
        assertEquals(0, passed.cards[0].spellReview!!.reps)
    }
    @Test fun easyUnlocksTomorrowWithoutFabricatingAReview() {
        val lib = library().applyStudyResult(task, Rating.EASY, Rating.EASY, now)
        assertEquals(ReviewState.NEW.copy(due = now + DAY_MS), lib.cards[0].spellReview)
    }
    @Test fun spellingCorrectionChangesOnlyItsOwnTrackAndNotNewCount() {
        val lib = library().applyStudyResult(task, Rating.GOOD, Rating.GOOD, now)
        val spell = StudyTask("0", StudyKind.SPELLING)
        val retest = LearningSession(listOf(spell)).spellingFailed().spellingCorrected().session.spellingPassed(false)
        val updated = lib.applyStudyResult(spell, retest.rating, Rating.AGAIN, now + 60000)
        assertEquals(lib.cards[0].review, updated.cards[0].review)
        assertEquals(1, updated.cards[0].spellReview!!.reps)
        assertTrue(updated.cards[0].spellReview!!.relearning)
        assertEquals(1, updated.newCardsStudied)
    }
    @Test fun spellingOnlyDueStillBuildsATask() {
        val lib = library().applyStudyResult(task, Rating.GOOD, Rating.GOOD, now).let { it.copy(cards = it.cards.take(1)) }
        assertEquals(listOf(StudyTask("0", StudyKind.SPELLING)), lib.studyTasks(setOf("d"), now, 1))
    }
    @Test fun sharedWireFixtureRoundTrips() {
        val text = javaClass.getResource("/learning-progress.json")!!.readText()
        assertEquals(Json.parse(text), Json.parse(SyncCodec.encodeProgress(SyncCodec.decodeProgress(text))))
    }
    @Test fun legacyLocalAndProgressDataRemainReadable() {
        val old = """{"version":1,"decks":[{"id":"d","name":"Words"}],"cards":[{"id":"0","deck":"d","front":"cat","back":"猫","reps":3,"last":100}]}"""
        val lib = LibraryCodec.decode(old)
        assertEquals(3, lib.cards[0].review.reps)
        assertNull(lib.cards[0].spellReview)
        assertFalse(lib.decks[0].spellEnabled)
        assertFalse(LibraryCodec.encode(lib).contains("spellReview"))
        val progress = SyncCodec.decodeProgress("""{"entries":[{"id":"0","reps":3,"last":100}]}""")
        assertEquals(3, progress.entries[0].review.reps)
        assertNull(progress.entries[0].spellReview)
    }
    @Test fun localAndSyncRoundTripBothTracks() {
        val lib = library().applyStudyResult(task, Rating.GOOD, Rating.GOOD, now)
        assertEquals(lib, LibraryCodec.decode(LibraryCodec.encode(lib)))
        assertEquals(lib, assembleLibrary(SyncCodec.decodeCatalog(SyncCodec.encodeCatalog(lib.toCatalogSnapshot())), SyncCodec.decodeProgress(SyncCodec.encodeProgress(lib.toProgressSnapshot()))))
    }
    @Test fun separateUpdatesMergeInBothPathsAndSwitchCanBeDisabled() {
        val base = library().applyStudyResult(task, Rating.GOOD, Rating.GOOD, now)
        val pc = base.applyStudyResult(StudyTask("0", StudyKind.SPELLING), Rating.AGAIN, Rating.AGAIN, now + 1000)
        val phone = base.applyStudyResult(task, Rating.GOOD, Rating.GOOD, now + DAY_MS)
        val merged = mergeLibraries(phone, pc).merged
        assertEquals(phone.cards[0].review, merged.cards[0].review)
        assertEquals(pc.cards[0].spellReview, merged.cards[0].spellReview)
        val progress = mergeProgress(phone.toProgressSnapshot(), pc.toProgressSnapshot())
        assertEquals(pc.cards[0].spellReview, progress.entries[0].spellReview)
        assertEquals(phone.cards[0].review, progress.entries[0].review)
        val off = base.copy(decks = listOf(base.decks[0].copy(spellEnabled = false, spellChangedAt = now + 1)))
        assertFalse(mergeCatalog(base.toCatalogSnapshot(), off.toCatalogSnapshot()).decks[0].spellEnabled)
    }
}
