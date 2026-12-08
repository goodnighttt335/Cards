package app.kompakt.flashcards.data

import android.content.Context
import app.kompakt.flashcards.core.LibraryCodec
import app.kompakt.flashcards.core.mergeLibraries
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.zip.ZipFile

data class WebDavStatus(
    val config: WebDavConfig = WebDavConfig(),
    val lastSyncAt: Long = 0L,
    val lastSummary: String? = null,
)

class WebDavSyncStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("cards_webdav", Context.MODE_PRIVATE)
    private val _status = MutableStateFlow(read())
    val status: StateFlow<WebDavStatus> = _status

    fun updateConfig(config: WebDavConfig) {
        val normalized = config.copy(
            serverUrl = config.serverUrl.trim().ifEmpty { WebDavConfig.DEFAULT_SERVER_URL },
            username = config.username.trim(),
            remoteFolder = config.remoteFolder.trim().trim('/').ifEmpty { WebDavConfig.DEFAULT_FOLDER },
        )
        prefs.edit()
            .putString(KEY_SERVER, normalized.serverUrl)
            .putString(KEY_USER, normalized.username)
            .putString(KEY_PASS, normalized.password)
            .putString(KEY_FOLDER, normalized.remoteFolder)
            .apply()
        _status.value = _status.value.copy(config = normalized)
    }

    fun recordSync(summary: String) {
        val now = System.currentTimeMillis()
        prefs.edit()
            .putLong(KEY_LAST_SYNC_AT, now)
            .putString(KEY_LAST_SUMMARY, summary)
            .apply()
        _status.value = _status.value.copy(lastSyncAt = now, lastSummary = summary)
    }

    private fun read(): WebDavStatus = WebDavStatus(
        config = WebDavConfig(
            serverUrl = prefs.getString(KEY_SERVER, null) ?: WebDavConfig.DEFAULT_SERVER_URL,
            username = prefs.getString(KEY_USER, null) ?: "",
            password = prefs.getString(KEY_PASS, null) ?: "",
            remoteFolder = prefs.getString(KEY_FOLDER, null) ?: WebDavConfig.DEFAULT_FOLDER,
        ),
        lastSyncAt = prefs.getLong(KEY_LAST_SYNC_AT, 0L),
        lastSummary = prefs.getString(KEY_LAST_SUMMARY, null),
    )

    suspend fun testConnection(config: WebDavConfig): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            require(config.isConfigured) { "请先填写服务器地址、账号和应用密码。" }
            WebDavClient.testConnection(config)
            "连接成功，远端目录已就绪。"
        }
    }

    suspend fun syncLibrary(store: LibraryStore): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val cfg = _status.value.config
            require(cfg.isConfigured) { "请先配置 WebDAV 账号与密码。" }
            val local = store.data.value
            WebDavClient.ensureFolder(cfg)
            val remoteText = WebDavClient.getText(cfg, LIBRARY_FILE)
            val summary = if (remoteText == null) {
                WebDavClient.putText(cfg, LIBRARY_FILE, LibraryCodec.encode(local))
                "首次同步完成：已上传 ${local.cards.size} 张卡片。"
            } else {
                val remote = LibraryCodec.decode(remoteText)
                val result = mergeLibraries(local, remote)
                if (result.merged != local) {
                    store.update { current ->
                        // Re-merge against the latest local snapshot in case the user studied mid-sync.
                        if (current == local) result.merged else mergeLibraries(current, result.merged).merged
                    }
                }
                val finalData = store.data.value
                if (finalData != remote) {
                    WebDavClient.putText(cfg, LIBRARY_FILE, LibraryCodec.encode(finalData))
                }
                buildString {
                    append("同步完成：")
                    val parts = buildList {
                        if (result.addedFromRemote > 0) add("新增 ${result.addedFromRemote} 张")
                        if (result.updatedFromRemote > 0) add("更新进度 ${result.updatedFromRemote} 张")
                        if (result.localOnlyOrNewer > 0) add("上传 ${result.localOnlyOrNewer} 张")
                    }
                    if (parts.isEmpty()) append("两端已一致（共 ${finalData.cards.size} 张）")
                    else append(parts.joinToString(" · "))
                }
            }
            recordSync(summary)
            summary
        }
    }

    suspend fun syncAudioPack(context: Context): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val cfg = _status.value.config
            require(cfg.isConfigured) { "请先配置 WebDAV 账号与密码。" }
            val audioFile = File(context.filesDir, AUDIO_FILE)
            WebDavClient.ensureFolder(cfg)
            val remoteSize = WebDavClient.headSize(cfg, AUDIO_FILE)
            when {
                remoteSize == null && !audioFile.exists() ->
                    "本地和远端都没有离线音频包。"
                remoteSize == null && audioFile.exists() -> {
                    WebDavClient.uploadFile(cfg, AUDIO_FILE, audioFile)
                    "已上传离线音频包（${formatMb(audioFile.length())}）。"
                }
                remoteSize != null && !audioFile.exists() -> {
                    downloadAndInstallAudio(cfg, context, audioFile)
                }
                remoteSize != null && audioFile.exists() -> {
                    val localSize = audioFile.length()
                    if (remoteSize == localSize) {
                        "离线音频包大小一致（${formatMb(localSize)}），无需重传。"
                    } else if (localSize > remoteSize) {
                        WebDavClient.uploadFile(cfg, AUDIO_FILE, audioFile)
                        "已用本地音频包更新远端（${formatMb(localSize)}）。"
                    } else {
                        downloadAndInstallAudio(cfg, context, audioFile)
                    }
                }
                else -> "离线音频无需同步。"
            }
        }
    }

    private fun downloadAndInstallAudio(cfg: WebDavConfig, context: Context, dest: File): String {
        val temp = File.createTempFile("webdav-audio-", ".zip", context.filesDir)
        try {
            val downloaded = WebDavClient.downloadToFile(cfg, AUDIO_FILE, temp)
            require(downloaded) { "远端未找到离线音频包。" }
            val count = ZipFile(temp).use { zip ->
                require(zip.getEntry("cards-audio-v1") != null) { "远端音频包格式无效。" }
                zip.entries().asSequence().count { !it.isDirectory && it.name != "cards-audio-v1" }
            }
            Files.move(temp.toPath(), dest.toPath(), REPLACE_EXISTING, ATOMIC_MOVE)
            return "已下载离线音频包（$count 条录音）。"
        } finally {
            temp.delete()
        }
    }

    private fun formatMb(bytes: Long): String = String.format(java.util.Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0))

    private companion object {
        const val LIBRARY_FILE = "library.json"
        const val AUDIO_FILE = "word-audio.zip"
        const val KEY_SERVER = "serverUrl"
        const val KEY_USER = "username"
        const val KEY_PASS = "password"
        const val KEY_FOLDER = "remoteFolder"
        const val KEY_LAST_SYNC_AT = "lastSyncAt"
        const val KEY_LAST_SUMMARY = "lastSummary"
    }
}
