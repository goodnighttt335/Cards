package app.kompakt.flashcards.data

import android.content.Context
import app.kompakt.flashcards.core.CatalogSnapshot
import app.kompakt.flashcards.core.LibraryCodec
import app.kompakt.flashcards.core.ProgressSnapshot
import app.kompakt.flashcards.core.SyncCodec
import app.kompakt.flashcards.core.assembleLibrary
import app.kompakt.flashcards.core.mergeCatalog
import app.kompakt.flashcards.core.mergeLibraries
import app.kompakt.flashcards.core.mergeProgress
import app.kompakt.flashcards.core.toCatalogSnapshot
import app.kompakt.flashcards.core.toProgressSnapshot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.Locale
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
        val prev = _status.value.config
        val normalized = config.copy(
            serverUrl = config.serverUrl.trim().ifEmpty { WebDavConfig.DEFAULT_SERVER_URL },
            username = config.username.trim(),
            remoteFolder = config.remoteFolder.trim().trim('/').ifEmpty { WebDavConfig.DEFAULT_FOLDER },
        )
        val endpointChanged = prev.serverUrl != normalized.serverUrl || prev.remoteFolder != normalized.remoteFolder
        prefs.edit().apply {
            putString(KEY_SERVER, normalized.serverUrl)
            putString(KEY_USER, normalized.username)
            putString(KEY_PASS, normalized.password)
            putString(KEY_FOLDER, normalized.remoteFolder)
            if (endpointChanged) {
                remove(KEY_CATALOG_HASH)
                remove(KEY_CATALOG_ETAG)
            }
        }.apply()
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
            WebDavClient.ensureFolder(cfg)

            val local = store.data.value
            val localCatalog = local.toCatalogSnapshot()
            val localProgress = local.toProgressSnapshot()
            val localHash = SyncCodec.catalogHash(localCatalog)

            var bytesTransferred = 0L
            val remoteCatalogMeta = WebDavClient.headMeta(cfg, CATALOG_FILE)

            val summary = if (remoteCatalogMeta == null) {
                // First time using split format: migrate legacy library.json if present.
                val legacyText = WebDavClient.getText(cfg, LEGACY_LIBRARY_FILE)
                val merged = if (legacyText != null) {
                    bytesTransferred += legacyText.toByteArray().size
                    val remoteLegacy = LibraryCodec.decode(legacyText)
                    mergeLibraries(local, remoteLegacy).merged
                } else {
                    local
                }
                if (merged != local) {
                    store.update { current ->
                        if (current == local) merged else mergeLibraries(current, merged).merged
                    }
                }
                val finalData = store.data.value
                val finalCatalog = finalData.toCatalogSnapshot()
                val finalProgress = finalData.toProgressSnapshot()

                val catalogBytes = SyncCodec.gzip(SyncCodec.encodeCatalog(finalCatalog))
                val progressBytes = SyncCodec.gzip(SyncCodec.encodeProgress(finalProgress))
                val etag = WebDavClient.putBytes(cfg, CATALOG_FILE, catalogBytes)
                    ?: WebDavClient.headMeta(cfg, CATALOG_FILE)?.etag
                WebDavClient.putBytes(cfg, PROGRESS_FILE, progressBytes)
                bytesTransferred += catalogBytes.size + progressBytes.size
                saveCatalogState(SyncCodec.catalogHash(finalCatalog), etag)

                "首次分片同步完成：共 ${finalData.cards.size} 张（传输 ${formatSize(bytesTransferred)}）"
            } else {
                val cachedHash = prefs.getString(KEY_CATALOG_HASH, null)
                val cachedEtag = prefs.getString(KEY_CATALOG_ETAG, null)
                val useConditional = cachedEtag != null && cachedHash == localHash
                val catalogResult = if (useConditional) {
                    WebDavClient.getBytesIfChanged(cfg, CATALOG_FILE, cachedEtag)
                } else {
                    WebDavClient.getBytes(cfg, CATALOG_FILE)?.let {
                        ConditionalBytes(false, it.first, it.second)
                    }
                }

                val finalCatalog: CatalogSnapshot
                var catalogUpdatedFromRemote = false
                val skipCatalog = catalogResult?.notModified == true
                if (skipCatalog) {
                    // 304: the server confirmed the catalog is unchanged, no body was downloaded.
                    finalCatalog = localCatalog
                } else {
                    val remoteBytes = catalogResult?.bytes
                    val remoteCatalog = if (remoteBytes != null) {
                        bytesTransferred += remoteBytes.size
                        SyncCodec.decodeCatalog(SyncCodec.gunzip(remoteBytes))
                    } else {
                        CatalogSnapshot()
                    }
                    finalCatalog = mergeCatalog(localCatalog, remoteCatalog)
                    catalogUpdatedFromRemote = finalCatalog != localCatalog
                    var newEtag = catalogResult?.etag ?: cachedEtag ?: remoteCatalogMeta.etag
                    if (finalCatalog != remoteCatalog) {
                        val catalogBytes = SyncCodec.gzip(SyncCodec.encodeCatalog(finalCatalog))
                        bytesTransferred += catalogBytes.size
                        newEtag = WebDavClient.putBytes(cfg, CATALOG_FILE, catalogBytes)
                            ?: WebDavClient.headMeta(cfg, CATALOG_FILE)?.etag
                    }
                    saveCatalogState(SyncCodec.catalogHash(finalCatalog), newEtag)
                }

                val remoteProgressPair = WebDavClient.getBytes(cfg, PROGRESS_FILE)
                val remoteProgress: ProgressSnapshot? = remoteProgressPair?.let { (bytes, _) ->
                    bytesTransferred += bytes.size
                    SyncCodec.decodeProgress(SyncCodec.gunzip(bytes))
                }
                val finalProgress = if (remoteProgress == null) {
                    localProgress
                } else {
                    mergeProgress(localProgress, remoteProgress)
                }

                if (remoteProgress == null || finalProgress != remoteProgress) {
                    val progressBytes = SyncCodec.gzip(SyncCodec.encodeProgress(finalProgress))
                    bytesTransferred += progressBytes.size
                    WebDavClient.putBytes(cfg, PROGRESS_FILE, progressBytes)
                }

                val merged = assembleLibrary(finalCatalog, finalProgress)
                val localChanged = merged != local
                if (localChanged) {
                    store.update { current ->
                        if (current == local) merged else mergeLibraries(current, merged).merged
                    }
                }
                val tag = if (skipCatalog) "仅进度" else "含词库"
                if (!localChanged && !catalogUpdatedFromRemote && remoteProgress == finalProgress) {
                    "两端已一致（$tag · 传输 ${formatSize(bytesTransferred)}）"
                } else {
                    "同步完成（$tag · 传输 ${formatSize(bytesTransferred)}）"
                }
            }
            recordSync(summary)
            summary
        }
    }

    private fun saveCatalogState(hash: String, etag: String?) {
        prefs.edit().apply {
            putString(KEY_CATALOG_HASH, hash)
            if (etag != null) putString(KEY_CATALOG_ETAG, etag) else remove(KEY_CATALOG_ETAG)
        }.apply()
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

    private fun formatSize(bytes: Long): String = when {
        bytes < 1024L -> "$bytes B"
        bytes < 1024L * 1024L -> String.format(Locale.US, "%.1f KB", bytes / 1024.0)
        else -> formatMb(bytes)
    }

    private fun formatMb(bytes: Long): String = String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0))

    private companion object {
        const val CATALOG_FILE = "catalog.json.gz"
        const val PROGRESS_FILE = "progress.json.gz"
        const val LEGACY_LIBRARY_FILE = "library.json"
        const val AUDIO_FILE = "word-audio.zip"
        const val KEY_SERVER = "serverUrl"
        const val KEY_USER = "username"
        const val KEY_PASS = "password"
        const val KEY_FOLDER = "remoteFolder"
        const val KEY_LAST_SYNC_AT = "lastSyncAt"
        const val KEY_LAST_SUMMARY = "lastSummary"
        const val KEY_CATALOG_HASH = "catalogHash"
        const val KEY_CATALOG_ETAG = "catalogEtag"
    }
}
