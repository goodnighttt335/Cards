package app.kompakt.flashcards.core

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

data class CatalogCard(
    val id: String,
    val deckId: String,
    val front: String,
    val back: String,
)

data class CatalogSnapshot(
    val folders: List<Folder> = emptyList(),
    val decks: List<Deck> = emptyList(),
    val cards: List<CatalogCard> = emptyList(),
)

data class ProgressEntry(
    val id: String,
    val review: ReviewState = ReviewState.NEW,
    val starred: Boolean = false,
)

data class ProgressSnapshot(
    val newStudyDay: Long = Long.MIN_VALUE,
    val newCardsStudied: Int = 0,
    val newCardsStudiedByDeck: Map<String, Int> = emptyMap(),
    val entries: List<ProgressEntry> = emptyList(),
)

fun LibraryData.toCatalogSnapshot(): CatalogSnapshot = CatalogSnapshot(
    folders = folders,
    decks = decks,
    cards = cards.map { CatalogCard(it.id, it.deckId, it.front, it.back) },
)

fun LibraryData.toProgressSnapshot(): ProgressSnapshot = ProgressSnapshot(
    newStudyDay = newStudyDay,
    newCardsStudied = newCardsStudied,
    newCardsStudiedByDeck = newCardsStudiedByDeck,
    entries = cards
        .filter { !it.review.isNew || it.starred }
        .map { ProgressEntry(it.id, it.review, it.starred) },
)

fun mergeCatalog(local: CatalogSnapshot, remote: CatalogSnapshot): CatalogSnapshot {
    val localFolderIds = local.folders.mapTo(HashSet()) { it.id }
    val mergedFolders = local.folders + remote.folders.filter { it.id !in localFolderIds }

    val localDeckIds = local.decks.mapTo(HashSet()) { it.id }
    val mergedDecks = local.decks + remote.decks.filter { it.id !in localDeckIds }

    val localCardIds = local.cards.mapTo(HashSet()) { it.id }
    val mergedCards = local.cards + remote.cards.filter { it.id !in localCardIds }

    return CatalogSnapshot(
        folders = mergedFolders,
        decks = mergedDecks,
        cards = mergedCards,
    )
}

fun mergeProgress(local: ProgressSnapshot, remote: ProgressSnapshot): ProgressSnapshot {
    val localById = local.entries.associateBy { it.id }
    val remoteById = remote.entries.associateBy { it.id }

    val mergedEntries = mutableListOf<ProgressEntry>()
    for (le in local.entries) {
        val re = remoteById[le.id]
        mergedEntries += if (re == null) le else mergeProgressEntry(le, re)
    }
    for (re in remote.entries) {
        if (re.id !in localById) mergedEntries += re
    }

    val (day, byDeck, total) = when {
        local.newStudyDay > remote.newStudyDay ->
            Triple(local.newStudyDay, local.newCardsStudiedByDeck, local.newCardsStudied)
        remote.newStudyDay > local.newStudyDay ->
            Triple(remote.newStudyDay, remote.newCardsStudiedByDeck, remote.newCardsStudied)
        else -> {
            val map = LinkedHashMap(local.newCardsStudiedByDeck)
            for ((deckId, count) in remote.newCardsStudiedByDeck) {
                map[deckId] = maxOf(map[deckId] ?: 0, count)
            }
            val sum = maxOf(local.newCardsStudied, remote.newCardsStudied, map.values.sum())
            Triple(local.newStudyDay, map, sum)
        }
    }

    return ProgressSnapshot(
        newStudyDay = day,
        newCardsStudied = total,
        newCardsStudiedByDeck = byDeck,
        entries = mergedEntries,
    )
}

private fun mergeProgressEntry(local: ProgressEntry, remote: ProgressEntry): ProgressEntry {
    val lr = local.review
    val rr = remote.review
    val preferRemote = when {
        lr.isNew && !rr.isNew -> true
        !lr.isNew && rr.isNew -> false
        rr.lastReview != lr.lastReview -> rr.lastReview > lr.lastReview
        rr.reps != lr.reps -> rr.reps > lr.reps
        rr.lapses != lr.lapses -> rr.lapses > lr.lapses
        else -> false
    }
    val winnerReview = if (preferRemote) rr else lr
    val starred = if (lr.lastReview == rr.lastReview) local.starred || remote.starred
    else if (preferRemote) remote.starred else local.starred
    return ProgressEntry(id = local.id, review = winnerReview, starred = starred)
}

fun assembleLibrary(catalog: CatalogSnapshot, progress: ProgressSnapshot): LibraryData {
    val progressById = progress.entries.associateBy { it.id }
    val cards = catalog.cards.map { c ->
        val p = progressById[c.id]
        Card(
            id = c.id,
            deckId = c.deckId,
            front = c.front,
            back = c.back,
            review = p?.review ?: ReviewState.NEW,
            starred = p?.starred ?: false,
        )
    }
    return LibraryData(
        folders = catalog.folders,
        decks = catalog.decks,
        cards = cards,
        newStudyDay = progress.newStudyDay,
        newCardsStudied = progress.newCardsStudied,
        newCardsStudiedByDeck = progress.newCardsStudiedByDeck,
    )
}

object SyncCodec {
    private const val VERSION = 1

    fun encodeCatalog(catalog: CatalogSnapshot): String = Json.stringify(
        mapOf(
            "version" to VERSION,
            "folders" to catalog.folders.map { mapOf("id" to it.id, "parent" to it.parentId, "name" to it.name, "pos" to it.position) },
            "decks" to catalog.decks.map { mapOf("id" to it.id, "folder" to it.folderId, "name" to it.name, "pos" to it.position) },
            "cards" to catalog.cards.map { mapOf("id" to it.id, "deck" to it.deckId, "front" to it.front, "back" to it.back) },
        ),
    )

    @Suppress("UNCHECKED_CAST")
    fun decodeCatalog(text: String): CatalogSnapshot {
        val root = Json.parse(text) as Map<String, Any?>
        fun list(key: String) = (root[key] as? List<Map<String, Any?>>).orEmpty()
        fun Map<String, Any?>.str(k: String) = this[k] as? String
        fun Map<String, Any?>.long(k: String) = (this[k] as? Number)?.toLong() ?: 0L
        return CatalogSnapshot(
            folders = list("folders").map {
                Folder(it.str("id")!!, it.str("parent"), it.str("name").orEmpty(), it.long("pos").toInt())
            },
            decks = list("decks").map {
                Deck(it.str("id")!!, it.str("folder"), it.str("name").orEmpty(), it.long("pos").toInt())
            },
            cards = list("cards").map {
                CatalogCard(it.str("id")!!, it.str("deck")!!, it.str("front").orEmpty(), it.str("back").orEmpty())
            },
        )
    }

    fun encodeProgress(progress: ProgressSnapshot): String = Json.stringify(
        mapOf(
            "version" to VERSION,
            "newStudyDay" to progress.newStudyDay,
            "newCardsStudied" to progress.newCardsStudied,
            "newCardsStudiedByDeck" to progress.newCardsStudiedByDeck,
            "entries" to progress.entries.map {
                val r = it.review
                mapOf(
                    "id" to it.id,
                    "due" to r.due, "s" to r.stability, "d" to r.difficulty,
                    "reps" to r.reps, "lapses" to r.lapses, "last" to r.lastReview,
                    "relearn" to r.relearning, "firstDay" to r.firstStudyDay,
                    "star" to it.starred,
                )
            },
        ),
    )

    @Suppress("UNCHECKED_CAST")
    fun decodeProgress(text: String): ProgressSnapshot {
        val root = Json.parse(text) as Map<String, Any?>
        fun list(key: String) = (root[key] as? List<Map<String, Any?>>).orEmpty()
        fun Map<String, Any?>.str(k: String) = this[k] as? String
        fun Map<String, Any?>.long(k: String) = (this[k] as? Number)?.toLong() ?: 0L
        fun Map<String, Any?>.dbl(k: String) = (this[k] as? Number)?.toDouble() ?: 0.0
        val byDeck = (root["newCardsStudiedByDeck"] as? Map<String, Any?>).orEmpty()
            .mapNotNull { (k, v) -> (v as? Number)?.toInt()?.coerceAtLeast(0)?.let { k to it } }
            .toMap()
        return ProgressSnapshot(
            newStudyDay = (root["newStudyDay"] as? Number)?.toLong() ?: Long.MIN_VALUE,
            newCardsStudied = (root["newCardsStudied"] as? Number)?.toInt()?.coerceAtLeast(0) ?: 0,
            newCardsStudiedByDeck = byDeck,
            entries = list("entries").map {
                ProgressEntry(
                    id = it.str("id")!!,
                    review = ReviewState(
                        due = it.long("due"), stability = it.dbl("s"), difficulty = it.dbl("d"),
                        reps = it.long("reps").toInt(), lapses = it.long("lapses").toInt(),
                        lastReview = it.long("last"), relearning = it["relearn"] == true,
                        firstStudyDay = it.long("firstDay"),
                    ),
                    starred = it["star"] == true,
                )
            },
        )
    }

    fun catalogHash(catalog: CatalogSnapshot): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(encodeCatalog(catalog).toByteArray(StandardCharsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun gzip(text: String): ByteArray {
        val out = ByteArrayOutputStream()
        GZIPOutputStream(out).use { it.write(text.toByteArray(StandardCharsets.UTF_8)) }
        return out.toByteArray()
    }

    fun gunzip(bytes: ByteArray): String =
        GZIPInputStream(ByteArrayInputStream(bytes)).bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
}

data class AudioPackEntry(
    val file: String,
    val size: Long,
    val entries: List<String>,
)

data class AudioManifest(
    val version: Int = 1,
    val packs: List<AudioPackEntry> = emptyList(),
)

object AudioManifestCodec {
    private const val VERSION = 1

    fun encode(manifest: AudioManifest): String = Json.stringify(
        mapOf(
            "version" to VERSION,
            "packs" to manifest.packs.map { p ->
                mapOf("file" to p.file, "size" to p.size, "entries" to p.entries)
            },
        ),
    )

    @Suppress("UNCHECKED_CAST")
    fun decode(text: String): AudioManifest {
        val root = Json.parse(text) as Map<String, Any?>
        val packs = (root["packs"] as? List<Map<String, Any?>>).orEmpty().mapNotNull { p ->
            val file = p["file"] as? String ?: return@mapNotNull null
            val size = (p["size"] as? Number)?.toLong() ?: 0L
            val entries = (p["entries"] as? List<Any?>).orEmpty().mapNotNull { it as? String }
            AudioPackEntry(file = file, size = size, entries = entries)
        }
        return AudioManifest(version = VERSION, packs = packs)
    }
}
