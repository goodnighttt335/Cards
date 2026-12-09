package app.kompakt.flashcards.data

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import app.kompakt.flashcards.core.Card
import app.kompakt.flashcards.core.DeckParser
import app.kompakt.flashcards.core.IncomingFile
import app.kompakt.flashcards.core.offlineAudioEntry
import org.json.JSONObject
import java.io.File
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipFile

/** Result of reading an Anki `.apkg` package: deck files for [LibraryStore] plus imported audio clip count. */
internal data class ApkgImportResult(
    val files: List<IncomingFile>,
    val audioClips: Int,
)

/**
 * Reads an Anki `.apkg` archive directly on-device:
 * - Converts each Anki deck (including `Parent::Child` hierarchy) into an [IncomingFile]
 *   so [LibraryStore.importFiles] updates cards in place and preserves existing review progress.
 * - Extracts referenced word audio clips into [OfflineAudioPack] in the same pass.
 */
internal object ApkgImport {
    private val SOUND_TAG = Regex("""\[sound:([^\]]+)]""", RegexOption.IGNORE_CASE)
    private val HTML_BR = Regex("""<br\s*/?>|</p>|</div>|</li>""", RegexOption.IGNORE_CASE)
    private val HTML_TAG = Regex("""<[^>]+>""")
    private val MULTI_BLANK = Regex("""\n{3,}""")

    fun import(
        context: Context,
        uri: Uri,
        audioPack: OfflineAudioPack,
        existingDeckPaths: Set<String> = emptySet(),
    ): ApkgImportResult {
        val apkgFile = File.createTempFile("import-", ".apkg", context.cacheDir)
        val dbFile = File.createTempFile("anki-", ".sqlite", context.cacheDir)
        try {
            val input = context.contentResolver.openInputStream(uri) ?: error("无法打开所选 .apkg 文件。")
            input.use { source ->
                apkgFile.outputStream().buffered().use { target -> source.copyTo(target) }
            }

            ZipFile(apkgFile).use { zip ->
                val dbEntry = zip.getEntry("collection.anki21")
                    ?: zip.getEntry("collection.anki2")
                    ?: run {
                        if (zip.getEntry("collection.anki21b") != null) {
                            error("暂不支持新版 zstd 压缩的 .apkg，请在 Anki 导出时勾选「兼容旧版」。")
                        }
                        error("无法识别的 .apkg 文件：缺少牌组数据库。")
                    }

                zip.getInputStream(dbEntry).use { src ->
                    dbFile.outputStream().buffered().use { dst -> src.copyTo(dst) }
                }

                val mediaByName = readMediaMap(zip)
                val deckCards = linkedMapOf<String, MutableList<Pair<String, String>>>()
                val audioRefs = linkedMapOf<String, String>() // wordAudioEntry -> media zip entry name

                SQLiteDatabase.openDatabase(dbFile.path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
                    val (decks, models) = readCollectionMeta(db)
                    db.rawQuery(
                        "SELECT c.did, n.mid, n.flds FROM cards c JOIN notes n ON c.nid = n.id ORDER BY c.id",
                        null,
                    ).use { cursor ->
                        while (cursor.moveToNext()) {
                            val deckId = cursor.getLong(0).toString()
                            val modelId = cursor.getLong(1).toString()
                            val rawFields = cursor.getString(2).split('\u001f')
                            val fieldNames = models[modelId].orEmpty()
                            val extracted = extractCard(fieldNames, rawFields) ?: continue
                            val deckPath = (decks[deckId] ?: "Anki").replace("::", "/")
                            deckCards.getOrPut(deckPath) { mutableListOf() }.add(extracted.front to extracted.back)

                            val audioName = extracted.audioFile
                            if (audioName != null) {
                                val mediaEntry = mediaByName[audioName]
                                if (mediaEntry != null) {
                                    val entryPath = Card("", "", extracted.front, extracted.back).offlineAudioEntry()
                                    audioRefs.putIfAbsent(entryPath, mediaEntry)
                                }
                            }
                        }
                    }
                }

                val incomingFiles = deckCards.mapNotNull { (deckPath, cards) ->
                    // apkg import is additive: existing decks and their progress stay untouched.
                    if (cards.isEmpty() || deckPath in existingDeckPaths) null
                    else IncomingFile("$deckPath.txt", DeckParser.format(cards))
                }

                val audioClips = if (audioRefs.isEmpty()) {
                    0
                } else {
                    audioPack.writePack { out, writtenEntries ->
                        out.setLevel(Deflater.NO_COMPRESSION)
                        var written = 0
                        for ((targetEntry, mediaEntry) in audioRefs) {
                            val entry = zip.getEntry(mediaEntry) ?: continue
                            if (entry.size <= 0 || entry.size > 1024L * 1024L) continue
                            if (!writtenEntries.add(targetEntry)) continue
                            out.putNextEntry(ZipEntry(targetEntry))
                            zip.getInputStream(entry).use { it.copyTo(out) }
                            out.closeEntry()
                            written++
                        }
                        written
                    }
                }

                return ApkgImportResult(files = incomingFiles, audioClips = audioClips)
            }
        } finally {
            apkgFile.delete()
            dbFile.delete()
        }
    }

    /** Slash-separated deck paths used to keep apkg imports additive. */
    fun existingDeckPaths(library: app.kompakt.flashcards.core.LibraryData): Set<String> =
        library.decks.mapTo(mutableSetOf()) { deck ->
            val names = mutableListOf<String>()
            var parent = deck.folderId
            while (parent != null) {
                val folder = library.folders.firstOrNull { it.id == parent } ?: break
                names.add(0, folder.name)
                parent = folder.parentId
            }
            (names + deck.name).joinToString("/")
        }

    private fun readMediaMap(zip: ZipFile): Map<String, String> {
        val entry = zip.getEntry("media") ?: return emptyMap()
        val raw = zip.getInputStream(entry).use { it.readBytes().toString(Charsets.UTF_8) }.trim()
        if (!raw.startsWith("{")) return emptyMap()
        val json = JSONObject(raw)
        val map = HashMap<String, String>(json.length())
        for (id in json.keys()) {
            val fileName = json.optString(id)
            if (fileName.isNotEmpty()) map[fileName] = id
        }
        return map
    }

    private fun readCollectionMeta(db: SQLiteDatabase): Pair<Map<String, String>, Map<String, List<String>>> {
        db.rawQuery("SELECT decks, models FROM col LIMIT 1", null).use { cursor ->
            if (!cursor.moveToFirst()) return emptyMap<String, String>() to emptyMap()
            val decksJson = JSONObject(cursor.getString(0))
            val modelsJson = JSONObject(cursor.getString(1))

            val decks = HashMap<String, String>(decksJson.length())
            for (key in decksJson.keys()) {
                val obj = decksJson.optJSONObject(key) ?: continue
                val name = obj.optString("name").trim()
                if (name.isNotEmpty()) decks[key] = name
            }

            val models = HashMap<String, List<String>>(modelsJson.length())
            for (key in modelsJson.keys()) {
                val obj = modelsJson.optJSONObject(key) ?: continue
                val flds = obj.optJSONArray("flds") ?: continue
                val names = List(flds.length()) { i -> flds.optJSONObject(i)?.optString("name").orEmpty() }
                models[key] = names
            }
            return decks to models
        }
    }

    private data class ExtractedCard(val front: String, val back: String, val audioFile: String?)

    private fun extractCard(fieldNames: List<String>, rawFields: List<String>): ExtractedCard? {
        if (rawFields.isEmpty()) return null
        val byName = fieldNames.indices.associate { i -> fieldNames[i] to rawFields.getOrElse(i) { "" } }

        // Dedicated mapping for eggrolls-JLPT10k-style decks.
        if ("VocabKanji" in byName && "VocabFurigana" in byName && "VocabDefSC" in byName) {
            val kanji = cleanText(byName["VocabKanji"].orEmpty())
            val furigana = cleanText(byName["VocabFurigana"].orEmpty())
            val def = cleanText(byName["VocabDefSC"].orEmpty()).ifEmpty { cleanText(byName["VocabDefTC"].orEmpty()) }
            val front = kanji.ifEmpty { furigana }
            if (front.isEmpty()) return null

            val sentKanji = cleanText(byName["SentKanji1"].orEmpty())
            val sentDef = cleanText(byName["SentDefSC1"].orEmpty()).ifEmpty { cleanText(byName["SentDefTC1"].orEmpty()) }
            val backParts = buildList {
                if (furigana.isNotEmpty()) add(furigana)
                if (def.isNotEmpty()) add(def)
                val example = listOf(sentKanji, sentDef).filter { it.isNotEmpty() }.joinToString("\n")
                if (example.isNotEmpty()) {
                    if (isNotEmpty()) add("")
                    add(example)
                }
            }
            val back = backParts.joinToString("\n").trim()
            if (back.isEmpty()) return null
            val audio = firstSound(byName["VocabAudio"].orEmpty()) ?: rawFields.firstNotNullOfOrNull(::firstSound)
            return normalizeForParser(front, back, audio)
        }

        // Generic Anki deck: first non-empty text field = front, remaining text fields = back.
        val textFields = rawFields.map(::cleanText).filter { it.isNotEmpty() }
        if (textFields.size < 2) return null
        val front = textFields.first()
        val back = textFields.drop(1).joinToString("\n")
        val audio = rawFields.firstNotNullOfOrNull(::firstSound)
        return normalizeForParser(front, back, audio)
    }

    private fun normalizeForParser(front: String, back: String, audio: String?): ExtractedCard {
        val normFront = front.split('\n').map { it.trim() }.filter { it.isNotEmpty() }.joinToString("\n")
        val normBack = if (back.contains("::") || back.contains('\t')) {
            back.split('\n').map { it.trim() }.filter { it.isNotEmpty() }.joinToString("\n")
        } else {
            back.trim()
        }
        return ExtractedCard(normFront, normBack, audio)
    }

    private fun firstSound(raw: String): String? = SOUND_TAG.find(raw)?.groupValues?.getOrNull(1)?.trim()?.takeIf { it.isNotEmpty() }

    private fun cleanText(raw: String): String =
        SOUND_TAG.replace(raw, "")
            .replace(HTML_BR, "\n")
            .replace(HTML_TAG, "")
            .replace("&nbsp;", " ")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace(MULTI_BLANK, "\n\n")
            .trim()
}
