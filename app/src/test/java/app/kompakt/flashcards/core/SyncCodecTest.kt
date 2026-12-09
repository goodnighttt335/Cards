package app.kompakt.flashcards.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncCodecTest {

    @Test
    fun gzipAndSnapshotCodecsRoundTrip() {
        val library = LibraryData(
            folders = listOf(Folder("f1", null, "英语")),
            decks = listOf(Deck("d1", "f1", "雅思")),
            cards = listOf(
                Card(
                    "c1", "d1", "apple", "苹果",
                    review = ReviewState(due = 5000L, stability = 3.2, difficulty = 4.8, reps = 1, lastReview = 1000L, firstStudyDay = 10L),
                    starred = true,
                ),
                Card("c2", "d1", "banana", "香蕉", review = ReviewState.NEW, starred = false),
            ),
            newStudyDay = 10L,
            newCardsStudied = 1,
            newCardsStudiedByDeck = mapOf("d1" to 1),
        )

        val catalog = library.toCatalogSnapshot()
        val progress = library.toProgressSnapshot()
        // Unstudied & unstarred card c2 should not be included in progress snapshot.
        assertEquals(1, progress.entries.size)
        assertEquals("c1", progress.entries.first().id)

        val decodedCatalog = SyncCodec.decodeCatalog(SyncCodec.gunzip(SyncCodec.gzip(SyncCodec.encodeCatalog(catalog))))
        val decodedProgress = SyncCodec.decodeProgress(SyncCodec.gunzip(SyncCodec.gzip(SyncCodec.encodeProgress(progress))))

        val reassembled = assembleLibrary(decodedCatalog, decodedProgress)
        assertEquals(library, reassembled)
    }

    @Test
    fun splitMergeMatchesFullMerge() {
        val local = LibraryData(
            decks = listOf(Deck("d1", null, "雅思")),
            cards = listOf(
                Card("c1", "d1", "apple", "苹果", ReviewState(due = 2000L, stability = 2.0, difficulty = 5.0, reps = 1, lastReview = 1000L)),
                Card("c2", "d1", "banana", "香蕉", ReviewState.NEW, starred = true),
            ),
            newStudyDay = 20L,
            newCardsStudied = 1,
            newCardsStudiedByDeck = mapOf("d1" to 1),
        )
        val remote = LibraryData(
            decks = listOf(Deck("d1", null, "雅思"), Deck("d2", null, "日语")),
            cards = listOf(
                Card("c1", "d1", "apple", "苹果", ReviewState(due = 9000L, stability = 6.0, difficulty = 4.2, reps = 2, lastReview = 5000L)),
                Card("c3", "d2", "猫", "ねこ", ReviewState(due = 3000L, stability = 1.5, difficulty = 5.0, reps = 1, lastReview = 2000L)),
            ),
            newStudyDay = 20L,
            newCardsStudied = 1,
            newCardsStudiedByDeck = mapOf("d2" to 1),
        )

        val mergedCatalog = mergeCatalog(local.toCatalogSnapshot(), remote.toCatalogSnapshot())
        val mergedProgress = mergeProgress(local.toProgressSnapshot(), remote.toProgressSnapshot())
        val assembled = assembleLibrary(mergedCatalog, mergedProgress)

        assertEquals(3, assembled.cards.size)
        assertEquals(5000L, assembled.cards.first { it.id == "c1" }.review.lastReview)
        assertTrue(assembled.cards.first { it.id == "c2" }.starred)
        assertEquals(2000L, assembled.cards.first { it.id == "c3" }.review.lastReview)
        assertEquals(mapOf("d1" to 1, "d2" to 1), assembled.newCardsStudiedByDeck)
        assertEquals(2, assembled.newCardsStudied)
    }

    @Test
    fun audioManifestRoundTrip() {
        val manifest = AudioManifest(
            packs = listOf(
                AudioPackEntry(
                    file = "pack-123-abcd.zip",
                    size = 1024L,
                    entries = listOf("words/${"a".repeat(64)}.mp3", "words/${"b".repeat(64)}.mp3"),
                ),
            ),
        )
        val decoded = AudioManifestCodec.decode(
            SyncCodec.gunzip(SyncCodec.gzip(AudioManifestCodec.encode(manifest))),
        )
        assertEquals(manifest, decoded)
    }
}
