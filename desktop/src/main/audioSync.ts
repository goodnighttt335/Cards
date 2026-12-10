import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { AUDIO_PACK_FILE } from '../shared/audio'
import { SYNC_FILES, type SyncMeta, type WebDavConfig } from '../shared/syncTypes'
import type { AudioPack } from './audioPack'
import type { KeyValueFile } from './store'
import { ensureFolder, getBytes, headMeta, putBytes, remoteVersion } from './webdav'

interface AudioPackEntry {
  file: string
  size: number
  entries: string[]
}

interface AudioManifest {
  version: number
  packs: AudioPackEntry[]
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function packFileName(entries: string[]): string {
  const hash = createHash('sha256').update(entries.join('\n'), 'utf8').digest('hex').slice(0, 8)
  return `pack-${Date.now()}-${hash}.zip`
}

function decodeManifest(bytes: Buffer): AudioManifest {
  const raw = JSON.parse(gunzipSync(bytes).toString('utf8')) as Partial<AudioManifest>
  const packs = Array.isArray(raw.packs)
    ? raw.packs
        .filter((p): p is AudioPackEntry => Boolean(p && typeof p.file === 'string' && Array.isArray(p.entries)))
        .map((p) => ({
          file: p.file,
          size: typeof p.size === 'number' ? p.size : 0,
          entries: p.entries.filter((e): e is string => typeof e === 'string'),
        }))
    : []
  return { version: 1, packs }
}

function encodeManifest(manifest: AudioManifest): Buffer {
  return gzipSync(Buffer.from(JSON.stringify(manifest), 'utf8'))
}

/**
 * Incremental audio sync (Plan B):
 * - Remote stores `audio-manifest.json.gz` + `audio-packs/pack-*.zip` chunks.
 * - Uses HEAD ETag/Last-Modified + `appliedAudioPacks` so unchanged or already-applied packs are never re-downloaded.
 * - Automatically migrates a legacy `word-audio.zip` if present and no manifest exists yet.
 */
export async function syncAudioPack(
  config: WebDavConfig,
  pack: AudioPack,
  metaStore?: KeyValueFile<SyncMeta>,
): Promise<string> {
  await ensureFolder(config)
  let bytesTransferred = 0
  let downloadedClips = 0
  let uploadedClips = 0

  let localEntries = pack.listEntries()
  const meta = metaStore?.get()
  const applied = localEntries.size > 0 ? new Set(meta?.appliedAudioPacks ?? []) : new Set<string>()

  const manifestHead = await headMeta(config, SYNC_FILES.audioManifest)
  const manifestHeadVersion = manifestHead ? remoteVersion(manifestHead) : null
  if (
    manifestHeadVersion != null &&
    manifestHeadVersion === meta?.audioManifestEtag &&
    localEntries.size === (meta?.audioLocalCount ?? -1)
  ) {
    return localEntries.size === 0
      ? '本地和远端都没有离线音频包。'
      : `离线音频已一致（共 ${localEntries.size} 条 · 0 B）。`
  }

  const manifestGot = await getBytes(config, SYNC_FILES.audioManifest)
  let manifest: AudioManifest
  let manifestDirty = false
  let manifestVersion = manifestHeadVersion ?? manifestGot?.etag ?? null

  if (manifestGot) {
    bytesTransferred += manifestGot.bytes.length
    manifest = decodeManifest(manifestGot.bytes)
  } else {
    manifest = { version: 1, packs: [] }
    // Migrate legacy single word-audio.zip if it exists on the server.
    const legacyMeta = await headMeta(config, AUDIO_PACK_FILE)
    if (legacyMeta) {
      const legacyGot = await getBytes(config, AUDIO_PACK_FILE, 180_000)
      if (legacyGot) {
        bytesTransferred += legacyGot.bytes.length
        downloadedClips += pack.mergeZipBuffer(legacyGot.bytes)
        localEntries = pack.listEntries()
      }
    }
  }

  const remoteEntries = new Set<string>()
  for (const p of manifest.packs) {
    for (const e of p.entries) remoteEntries.add(e)
  }

  // 1. Download only delta packs that are not yet applied and contain entries missing locally.
  const packsToFetch = manifest.packs.filter(
    (p) => !applied.has(p.file) && p.entries.some((e) => !localEntries.has(e)),
  )
  for (const p of packsToFetch) {
    const got = await getBytes(config, `${SYNC_FILES.audioPacksDir}/${p.file}`, 180_000)
    if (!got) continue
    bytesTransferred += got.bytes.length
    downloadedClips += pack.mergeZipBuffer(got.bytes)
    applied.add(p.file)
  }

  // Also mark packs whose entries are already completely present locally so they won't be re-checked.
  for (const p of manifest.packs) {
    if (p.entries.every((e) => localEntries.has(e))) applied.add(p.file)
  }

  if (packsToFetch.length > 0) {
    localEntries = pack.listEntries()
  }

  // 2. Upload only entries present locally that are not yet in any remote pack.
  const missingOnRemote = [...localEntries].filter((e) => !remoteEntries.has(e)).sort()
  if (missingOnRemote.length > 0) {
    const delta = pack.buildDeltaPack(missingOnRemote)
    if (delta.entries.length > 0) {
      const fileName = packFileName(delta.entries)
      await putBytes(config, `${SYNC_FILES.audioPacksDir}/${fileName}`, delta.buffer, 'application/zip', 180_000)
      bytesTransferred += delta.buffer.length
      uploadedClips = delta.entries.length
      manifest.packs.push({ file: fileName, size: delta.buffer.length, entries: delta.entries })
      applied.add(fileName)
      manifestDirty = true
    }
  }

  if (manifestDirty || (!manifestGot && manifest.packs.length > 0)) {
    const encoded = encodeManifest(manifest)
    const putEtag = await putBytes(config, SYNC_FILES.audioManifest, encoded)
    bytesTransferred += encoded.length
    const fresh = await headMeta(config, SYNC_FILES.audioManifest)
    manifestVersion = fresh ? remoteVersion(fresh) : (putEtag ?? manifestVersion)
  }

  metaStore?.update((m) => ({
    ...m,
    audioManifestEtag: manifestVersion,
    audioLocalCount: localEntries.size,
    appliedAudioPacks: [...applied],
  }))

  if (downloadedClips === 0 && uploadedClips === 0) {
    return localEntries.size === 0
      ? '本地和远端都没有离线音频包。'
      : `离线音频已一致（共 ${localEntries.size} 条 · 校验 ${formatSize(bytesTransferred)}）。`
  }

  const parts: string[] = []
  if (downloadedClips > 0) parts.push(`新增下载 ${downloadedClips} 条`)
  if (uploadedClips > 0) parts.push(`新增上传 ${uploadedClips} 条`)
  return `音频同步完成：${parts.join(' · ')}（传输 ${formatSize(bytesTransferred)}）。`
}
