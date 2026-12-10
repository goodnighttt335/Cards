package app.kompakt.flashcards.data

import java.util.Locale
import app.kompakt.flashcards.core.RichText
import android.content.Context
import android.media.AudioAttributes
import android.media.MediaDataSource
import android.media.MediaPlayer
import app.kompakt.flashcards.core.Card
import app.kompakt.flashcards.core.offlineAudioEntry
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Plays local recordings first, using system speech when the card has no recording. */
internal class OfflineCardPlayback(
    context: Context,
    private val scope: CoroutineScope,
    private val showError: (String) -> Unit,
) {
    private val pack = OfflineAudioPack(context.applicationContext)
    private val speech = OfflineJapaneseSpeech(context, showError)
    private var lookup: Job? = null
    private var player: MediaPlayer? = null

    fun hasPack(): Boolean = pack.hasPack()

    suspend fun hasClip(card: Card): Boolean = withContext(Dispatchers.IO) {
        pack.hasClip(card.offlineAudioEntry())
    }

    fun play(card: Card, reading: String?) {
        stop()
        lookup = scope.launch {
            val result = withContext(Dispatchers.IO) { runCatching { pack.readClip(card.offlineAudioEntry()) } }
            result.fold(
                onSuccess = { clip ->
                    when {
                        clip != null -> playClip(clip)
                        reading != null -> speech.speak(reading)
                        Regex("^[A-Za-z][A-Za-z0-9' -]{0,29}$").matches(RichText.plain(card.front).trim()) ->
                            speech.speak(RichText.plain(card.front).trim(), Locale.US)
                        else -> showError("该卡片没有本地录音。")
                    }
                },
                onFailure = { showError("无法读取本地录音，请重新导入音频包。") },
            )
        }
    }

    fun stop() {
        lookup?.cancel()
        lookup = null
        releasePlayer()
        speech.stop()
    }

    fun close() {
        stop()
        speech.close()
    }

    private fun playClip(clip: ByteArray) {
        val playing = MediaPlayer()
        player = playing
        val prepared = runCatching {
            playing.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            playing.setDataSource(ClipSource(clip))
            playing.setOnPreparedListener {
                if (it === player && runCatching { it.start() }.isFailure) playbackError()
            }
            playing.setOnCompletionListener { if (it === player) releasePlayer() }
            playing.setOnErrorListener { failedPlayer, _, _ ->
                if (failedPlayer === player) playbackError()
                true
            }
            playing.prepareAsync()
        }
        if (prepared.isFailure) playbackError()
    }

    private fun playbackError() {
        releasePlayer()
        showError("无法播放本地录音。")
    }

    private fun releasePlayer() {
        player?.release()
        player = null
    }

    private class ClipSource(private val clip: ByteArray) : MediaDataSource() {
        override fun getSize(): Long = clip.size.toLong()

        override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
            if (size == 0) return 0
            if (position < 0 || position >= clip.size) return -1
            val start = position.toInt()
            val count = minOf(size, clip.size - start)
            clip.copyInto(buffer, offset, start, start + count)
            return count
        }

        override fun close() = Unit
    }
}
