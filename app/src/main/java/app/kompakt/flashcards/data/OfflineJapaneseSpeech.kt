package app.kompakt.flashcards.data

import android.content.Context
import android.media.AudioAttributes
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/** A session-owned TTS client. The first tap starts the engine. */
internal class OfflineJapaneseSpeech(context: Context, private val showError: (String) -> Unit) {
    private val appContext = context.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private var engine: TextToSpeech? = null
    private var ready = false
    private var pending: Pair<String, Locale>? = null
    private var language: Locale = Locale.JAPANESE
    private var request = 0
    private var generation = 0

    fun speak(text: String, locale: Locale = Locale.JAPANESE) {
        pending = text to locale
        if (ready) {
            speakPending()
        } else if (engine == null) {
            val session = ++generation
            engine = TextToSpeech(appContext) { status ->
                main.post { if (generation == session) initialize(status) }
            }
        }
    }

    fun stop() {
        pending = null
        request++
        if (ready) engine?.stop()
    }

    fun close() {
        stop()
        generation++
        engine?.shutdown()
        engine = null
        ready = false
    }

    private fun initialize(status: Int) {
        val tts = engine ?: return
        if (status != TextToSpeech.SUCCESS) {
            failToInitialize("设备没有可用的语音引擎。")
            return
        }
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) = Unit
            override fun onDone(utteranceId: String?) = Unit
            @Deprecated("Android callback for engines that do not send an error code")
            override fun onError(utteranceId: String?) {
                main.post { if (utteranceId == request.toString()) playbackError() }
            }
        })
        ready = true
        speakPending()
    }

    private fun failToInitialize(message: String) {
        val wasRequested = pending != null
        close()
        if (wasRequested) showError(message)
    }

    private fun speakPending() {
        val (text, locale) = pending ?: return
        val tts = engine ?: return
        language = locale
        val voice = tts.voices.orEmpty().firstOrNull {
            it.locale.language == locale.language && !it.isNetworkConnectionRequired &&
                TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty()
        }
        if (voice == null || tts.setVoice(voice) != TextToSpeech.SUCCESS) {
            failToInitialize("未找到${if (locale.language == "ja") "日语" else "英语"}离线语音。请在系统的文字转语音设置中安装对应语音。")
            return
        }
        pending = null
        val utterance = (++request).toString()
        if (engine?.speak(text, TextToSpeech.QUEUE_FLUSH, null, utterance) != TextToSpeech.SUCCESS) {
            playbackError()
        }
    }

    private fun playbackError() {
        close()
        showError("${if (language.language == "ja") "日语" else "英语"}朗读失败，请检查系统中的离线语音。")
    }
}
