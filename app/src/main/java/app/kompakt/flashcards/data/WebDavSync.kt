package app.kompakt.flashcards.data

import android.content.Context
import app.kompakt.flashcards.core.AudioManifest
import app.kompakt.flashcards.core.AudioManifestCodec
import app.kompakt.flashcards.core.AudioPackEntry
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
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale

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
                val putEtag = WebDavClient.putBytes(cfg, CATALOG_FILE, catalogBytes)
                WebDavClient.putBytes(cfg, PROGRESS_FILE, progressBytes)
                bytesTransferred += catalogBytes.size + progressBytes.size
                val version = WebDavClient.headMeta(cfg, CATALOG_FILE)?.version ?: putEtag
                saveCatalogState(SyncCodec.catalogHash(finalCatalog), version)

                "首次分片同步完成：共 ${finalData.cards.size} 张（传输 ${formatSize(bytesTransferred)}）"
            } else {
                val cachedHash = prefs.getString(KEY_CATALOG_HASH, null)
                val cachedVersion = prefs.getString(KEY_CATALOG_ETAG, null)
                val remoteVersion = remoteCatalogMeta.version
                val skipCatalog = remoteVersion != null &&
                    remoteVersion == cachedVersion &&
                    localHash == cachedHash

                val finalCatalog: CatalogSnapshot
                var catalogUpdatedFromRemote = false
                if (skipCatalog) {
                    // HEAD alone confirmed the catalog is unchanged. No GET, not even a 304.
                    finalCatalog = localCatalog
                } else {
                    val got = WebDavClient.getBytes(cfg, CATALOG_FILE)
                    val remoteCatalog = if (got != null) {
                        bytesTransferred += got.first.size
                        SyncCodec.decodeCatalog(SyncCodec.gunzip(got.first))
                    } else {
                        CatalogSnapshot()
                    }
                    finalCatalog = mergeCatalog(localCatalog, remoteCatalog)
                    catalogUpdatedFromRemote = finalCatalog != localCatalog
                    var newVersion = remoteVersion ?: got?.second
                    if (finalCatalog != remoteCatalog) {
                        val catalogBytes = SyncCodec.gzip(SyncCodec.encodeCatalog(finalCatalog))
                        bytesTransferred += catalogBytes.size
                        val putEtag = WebDavClient.putBytes(cfg, CATALOG_FILE, catalogBytes)
                        newVersion = WebDavClient.headMeta(cfg, CATALOG_FILE)?.version
                            ?: putEtag
                            ?: newVersion
                    }
                    saveCatalogState(SyncCodec.catalogHash(finalCatalog), newVersion)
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
            WebDavClient.ensureFolder(cfg)
            val pack = OfflineAudioPack(context)

            var localEntries = pack.listEntries()
            val verifiedV2 = prefs.getBoolean(KEY_AUDIO_VERIFIED_V2, false)
            val applied = if (verifiedV2 && localEntries.isNotEmpty()) {
                prefs.getStringSet(KEY_APPLIED_AUDIO_PACKS, emptySet()).orEmpty().toMutableSet()
            } else {
                mutableSetOf()
            }
            val manifestHead = WebDavClient.headMeta(cfg, AUDIO_MANIFEST_FILE)
            val manifestHeadVer = manifestHead?.version
            val cachedVer = if (verifiedV2) prefs.getString(KEY_AUDIO_MANIFEST_ETAG, null) else null
            val cachedCount = if (verifiedV2) prefs.getInt(KEY_AUDIO_LOCAL_COUNT, -1) else -1
            if (manifestHeadVer != null && manifestHeadVer == cachedVer && localEntries.size == cachedCount) {
                return@runCatching if (localEntries.isEmpty()) "本地和远端都没有离线音频包。"
                else "离线音频已一致（共 ${localEntries.size} 条 · 0 B）。"
            }

            var bytesTransferred = 0L
            var downloadedClips = 0
            var uploadedClips = 0

            val manifestPair = WebDavClient.getBytes(cfg, AUDIO_MANIFEST_FILE)
            val packs = mutableListOf<AudioPackEntry>()
            var manifestDirty = false
            var manifestVersion = manifestHeadVer ?: manifestPair?.second

            if (manifestPair != null) {
                bytesTransferred += manifestPair.first.size
                packs += AudioManifestCodec.decode(SyncCodec.gunzip(manifestPair.first)).packs
            } else {
                // Migrate legacy single word-audio.zip if present.
                val legacyMeta = WebDavClient.headMeta(cfg, AUDIO_FILE)
                if (legacyMeta != null) {
                    val temp = File.createTempFile("webdav-legacy-audio-", ".zip", context.cacheDir)
                    try {
                        if (WebDavClient.downloadToFile(cfg, AUDIO_FILE, temp)) {
                            bytesTransferred += temp.length()
                            downloadedClips += pack.mergeFromZip(temp)
                            localEntries = pack.listEntries()
                        }
                    } finally {
                        temp.delete()
                    }
                }
            }

            val remoteEntries = HashSet<String>()
            for (p in packs) remoteEntries += p.entries

            // 1. Download only delta packs that are not yet applied and contain entries missing locally.
            val packsToFetch = packs.filter { p -> p.file !in applied && p.entries.any { it !in localEntries } }
            for (p in packsToFetch) {
                val temp = File.createTempFile("webdav-delta-", ".zip", context.cacheDir)
                try {
                    if (WebDavClient.downloadToFile(cfg, "$AUDIO_PACKS_DIR/${p.file}", temp)) {
                        bytesTransferred += temp.length()
                        downloadedClips += pack.mergeFromZip(temp)
                        applied += p.file
                    }
                } finally {
                    temp.delete()
                }
            }
            for (p in packs) {
                if (p.entries.all { it in localEntries }) applied += p.file
            }
            if (packsToFetch.isNotEmpty()) {
                localEntries = pack.listEntries()
            }

            // 2. Upload only entries present locally that are not yet in any remote pack.
            val missingOnRemote = localEntries.filter { it !in remoteEntries }.sorted()
            if (missingOnRemote.isNotEmpty()) {
                val deltaFile = File.createTempFile("webdav-upload-", ".zip", context.cacheDir)
                try {
                    val written = pack.buildDeltaPack(missingOnRemote, deltaFile)
                    if (written.isNotEmpty()) {
                        val fileName = packFileName(written)
                        WebDavClient.uploadFile(cfg, "$AUDIO_PACKS_DIR/$fileName", deltaFile)
                        val deltaSize = deltaFile.length()
                        bytesTransferred += deltaSize
                        uploadedClips = written.size
                        packs += AudioPackEntry(file = fileName, size = deltaSize, entries = written)
                        applied += fileName
                        manifestDirty = true
                    }
                } finally {
                    deltaFile.delete()
                }
            }

            if (manifestDirty || (manifestPair == null && packs.isNotEmpty())) {
                val manifestBytes = SyncCodec.gzip(AudioManifestCodec.encode(AudioManifest(packs = packs)))
                val putEtag = WebDavClient.putBytes(cfg, AUDIO_MANIFEST_FILE, manifestBytes)
                bytesTransferred += manifestBytes.size
                manifestVersion = WebDavClient.headMeta(cfg, AUDIO_MANIFEST_FILE)?.version ?: putEtag ?: manifestVersion
            }

            prefs.edit().apply {
                if (manifestVersion != null) putString(KEY_AUDIO_MANIFEST_ETAG, manifestVersion) else remove(KEY_AUDIO_MANIFEST_ETAG)
                putInt(KEY_AUDIO_LOCAL_COUNT, localEntries.size)
                putStringSet(KEY_APPLIED_AUDIO_PACKS, applied)
                putBoolean(KEY_AUDIO_VERIFIED_V2, true)
            }.apply()

            when {
                downloadedClips == 0 && uploadedClips == 0 && localEntries.isEmpty() ->
                    "本地和远端都没有离线音频包。"
                downloadedClips == 0 && uploadedClips == 0 ->
                    "离线音频已一致（共 ${localEntries.size} 条 · 校验 ${formatSize(bytesTransferred)}）。"
                else -> {
                    val parts = buildList {
                        if (downloadedClips > 0) add("新增下载 $downloadedClips 条")
                        if (uploadedClips > 0) add("新增上传 $uploadedClips 条")
                    }
                    "音频同步完成：${parts.joinToString(" · ")}（传输 ${formatSize(bytesTransferred)}）。"
                }
            }
        }
    }

    private fun packFileName(entries: List<String>): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(entries.joinToString("\n").toByteArray(StandardCharsets.UTF_8))
        val hash = digest.joinToString("") { "%02x".format(it) }.take(8)
        return "pack-${System.currentTimeMillis()}-$hash.zip"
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
        const val AUDIO_MANIFEST_FILE = "audio-manifest.json.gz"
        const val AUDIO_PACKS_DIR = "audio-packs"
        const val KEY_SERVER = "serverUrl"
        const val KEY_USER = "username"
        const val KEY_PASS = "password"
        const val KEY_FOLDER = "remoteFolder"
        const val KEY_LAST_SYNC_AT = "lastSyncAt"
        const val KEY_LAST_SUMMARY = "lastSummary"
        const val KEY_CATALOG_HASH = "catalogHash"
        const val KEY_CATALOG_ETAG = "catalogEtag"
        const val KEY_AUDIO_MANIFEST_ETAG = "audioManifestEtag"
        const val KEY_AUDIO_LOCAL_COUNT = "audioLocalCount"
        const val KEY_AUDIO_VERIFIED_V2 = "audioVerifiedV2"
        const val KEY_APPLIED_AUDIO_PACKS = "appliedAudioPacks"
    }
}
