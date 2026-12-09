package app.kompakt.flashcards.data

import android.content.Context
import android.net.Uri
import java.io.DataInputStream
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

/** Stores one pack in private storage. Only the requested recording is decompressed. */
internal class OfflineAudioPack(private val context: Context) {
    private val file = File(context.filesDir, "word-audio.zip")

    fun import(uri: Uri): Int {
        val temp = File.createTempFile("word-audio-", ".zip", context.filesDir)
        try {
            val input = context.contentResolver.openInputStream(uri) ?: error("无法打开音频包。")
            input.use { source ->
                temp.outputStream().buffered().use { target ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val count = source.read(buffer)
                        if (count < 0) break
                        total += count
                        require(total <= MAX_PACK_BYTES) { "音频包超过 128 MB。" }
                        target.write(buffer, 0, count)
                    }
                }
            }
            val count = ZipFile(temp).use { zip ->
                require(zip.getEntry("cards-audio-v1") != null) { "请选择 Cards 离线音频包。" }
                val entries = mutableSetOf<String>()
                for (entry in zip.entries()) {
                    if (!wordEntry.matches(entry.name)) continue
                    require(entry.size in 1..MAX_CLIP_BYTES && entries.add(entry.name)) { "音频包中有无效的录音。" }
                }
                require(entries.isNotEmpty()) { "音频包中没有录音。" }
                entries.size
            }
            Files.move(temp.toPath(), file.toPath(), REPLACE_EXISTING, ATOMIC_MOVE)
            return count
        } finally {
            temp.delete()
        }
    }

    /** Atomically writes new clips from [writeEntries], preserving existing clips not overwritten. */
    fun writePack(writeEntries: (ZipOutputStream, MutableSet<String>) -> Int): Int {
        val temp = File.createTempFile("word-audio-", ".zip", context.filesDir)
        try {
            var count = 0
            val writtenNames = HashSet<String>()
            ZipOutputStream(temp.outputStream().buffered()).use { zip ->
                zip.putNextEntry(ZipEntry("cards-audio-v1"))
                zip.write('1'.code)
                zip.closeEntry()
                count = writeEntries(zip, writtenNames)
                if (count > 0 && file.isFile) {
                    runCatching {
                        ZipFile(file).use { existing ->
                            for (entry in existing.entries()) {
                                if (!wordEntry.matches(entry.name) || entry.name in writtenNames) continue
                                zip.putNextEntry(ZipEntry(entry.name))
                                existing.getInputStream(entry).use { it.copyTo(zip) }
                                zip.closeEntry()
                            }
                        }
                    }
                }
            }
            if (count > 0) {
                Files.move(temp.toPath(), file.toPath(), REPLACE_EXISTING, ATOMIC_MOVE)
            }
            return count
        } finally {
            temp.delete()
        }
    }

    fun hasPack(): Boolean = file.isFile

    fun listEntries(): Set<String> {
        if (!file.isFile) return emptySet()
        return runCatching {
            ZipFile(file).use { zip ->
                val result = HashSet<String>()
                for (entry in zip.entries()) {
                    if (wordEntry.matches(entry.name) && entry.size in 1..MAX_CLIP_BYTES) {
                        result += entry.name
                    }
                }
                result
            }
        }.getOrDefault(emptySet())
    }

    fun buildDeltaPack(entries: List<String>, dest: File): List<String> {
        require(file.isFile) { "本地没有音频包。" }
        val written = mutableListOf<String>()
        ZipFile(file).use { existing ->
            ZipOutputStream(dest.outputStream().buffered()).use { out ->
                out.putNextEntry(ZipEntry("cards-audio-v1"))
                out.write('1'.code)
                out.closeEntry()
                for (name in entries) {
                    if (!wordEntry.matches(name)) continue
                    val entry = existing.getEntry(name) ?: continue
                    if (entry.size !in 1..MAX_CLIP_BYTES) continue
                    val data = runCatching { existing.getInputStream(entry).use { it.readBytes() } }.getOrNull() ?: continue
                    if (data.isEmpty() || data.size > MAX_CLIP_BYTES) continue
                    out.putNextEntry(ZipEntry(name))
                    out.write(data)
                    out.closeEntry()
                    written += name
                }
            }
        }
        return written
    }

    fun mergeFromZip(source: File): Int {
        require(source.length() <= MAX_PACK_BYTES) { "音频包超过 512 MB。" }
        val existingNames = listEntries()
        return ZipFile(source).use { incoming ->
            writePack { out, written ->
                var added = 0
                for (entry in incoming.entries()) {
                    if (!wordEntry.matches(entry.name) || entry.name in existingNames) continue
                    if (entry.size !in 1..MAX_CLIP_BYTES || !written.add(entry.name)) continue
                    val data = runCatching { incoming.getInputStream(entry).use { it.readBytes() } }.getOrNull() ?: continue
                    if (data.isEmpty() || data.size > MAX_CLIP_BYTES) continue
                    out.putNextEntry(ZipEntry(entry.name))
                    out.write(data)
                    out.closeEntry()
                    added++
                }
                added
            }
        }
    }

    fun hasClip(name: String): Boolean {
        if (!file.isFile) return false
        return runCatching {
            ZipFile(file).use { zip ->
                val entry = zip.getEntry(name) ?: return@use false
                entry.size in 1..MAX_CLIP_BYTES
            }
        }.getOrDefault(false)
    }

    fun clipCount(): Int {
        if (!file.isFile) return 0
        return runCatching {
            ZipFile(file).use { zip ->
                var count = 0
                for (entry in zip.entries()) {
                    if (wordEntry.matches(entry.name) && entry.size in 1..MAX_CLIP_BYTES) count++
                }
                count
            }
        }.getOrDefault(0)
    }

    fun readClip(name: String): ByteArray? {
        if (!file.isFile) return null
        return ZipFile(file).use { zip ->
            val entry = zip.getEntry(name) ?: return null
            check(entry.size in 1..MAX_CLIP_BYTES)
            ByteArray(entry.size.toInt()).also { clip ->
                DataInputStream(zip.getInputStream(entry)).use {
                    it.readFully(clip)
                    check(it.read() == -1)
                }
            }
        }
    }

    private companion object {
        const val MAX_PACK_BYTES = 512L * 1024 * 1024
        const val MAX_CLIP_BYTES = 1024L * 1024
        val wordEntry = Regex("words/[0-9a-f]{64}\\.mp3")
    }
}
