// Orchestrates the same two-file sync flow as WebDavSync.kt on origin/feat/sync.
// Deliberately skips legacy library.json migration and word-audio.zip for this first prototype.

import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import {
  assembleLibrary,
  decodeCatalog,
  decodeProgress,
  encodeCatalog,
  encodeProgress,
  toCatalogSnapshot,
  toProgressSnapshot,
  type CatalogSnapshot,
} from '../shared/codec'
import { mergeCatalog, mergeLibraries, mergeProgress } from '../shared/merge'
import { SYNC_FILES } from '../shared/syncTypes'
import type { Stores } from './store'
import { ensureFolder, getBytes, headMeta, putBytes, remoteVersion } from './webdav'

export function catalogHash(catalog: CatalogSnapshot): string {
  return createHash('sha256').update(encodeCatalog(catalog), 'utf8').digest('hex')
}

function zip(text: string): Buffer {
  return gzipSync(Buffer.from(text, 'utf8'))
}

function unzip(bytes: Buffer): string {
  return gunzipSync(bytes).toString('utf8')
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export async function runSync(stores: Stores): Promise<string> {
  const meta = stores.meta.get()
  const cfg = meta.config
  if (!cfg.username.trim() || !cfg.password.trim()) {
    throw new Error('请先在设置里填写 WebDAV 账号和应用密码。')
  }
  await ensureFolder(cfg)

  const local = stores.library.get()
  const localCatalog = toCatalogSnapshot(local)
  const localProgress = toProgressSnapshot(local)
  const localHash = catalogHash(localCatalog)
  const remoteCatalogMeta = await headMeta(cfg, SYNC_FILES.catalog)

  let bytesTransferred = 0
  let finalCatalog: CatalogSnapshot
  let catalogUpdatedFromRemote = false
  let catalogNeedsUpload = false
  let skipCatalog = false
  let newVersion: string | null = meta.catalogEtag

  if (!remoteCatalogMeta) {
    // First sync from this device: publish the local catalog and progress.
    const catalogBytes = zip(encodeCatalog(localCatalog))
    const progressBytes = zip(encodeProgress(localProgress))
    bytesTransferred += catalogBytes.length + progressBytes.length
    const putEtag = await putBytes(cfg, SYNC_FILES.catalog, catalogBytes)
    await putBytes(cfg, SYNC_FILES.progress, progressBytes)
    const fresh = await headMeta(cfg, SYNC_FILES.catalog)
    newVersion = fresh ? remoteVersion(fresh) : (putEtag ?? null)
    finalCatalog = localCatalog
  } else {
    const cachedVersion = meta.catalogEtag
    const remoteVersionValue = remoteVersion(remoteCatalogMeta)
    skipCatalog =
      remoteVersionValue != null &&
      remoteVersionValue === cachedVersion &&
      meta.catalogHash === localHash

    if (skipCatalog) {
      // HEAD alone confirmed the catalog is unchanged. No GET, not even a 304.
      finalCatalog = localCatalog
    } else {
      const got = await getBytes(cfg, SYNC_FILES.catalog)
      const remoteCatalog = got
        ? decodeCatalog(unzip(got.bytes))
        : { folders: [], decks: [], cards: [] }
      if (got) bytesTransferred += got.bytes.length
      finalCatalog = mergeCatalog(localCatalog, remoteCatalog)
      const encodedFinal = encodeCatalog(finalCatalog)
      catalogUpdatedFromRemote = encodedFinal !== encodeCatalog(localCatalog)
      catalogNeedsUpload = !got || encodedFinal !== encodeCatalog(remoteCatalog)
      newVersion = remoteVersionValue ?? got?.etag ?? newVersion
      if (catalogNeedsUpload) {
        const out = zip(encodedFinal)
        bytesTransferred += out.length
        const putEtag = await putBytes(cfg, SYNC_FILES.catalog, out)
        const fresh = await headMeta(cfg, SYNC_FILES.catalog)
        newVersion = fresh ? remoteVersion(fresh) : (putEtag ?? newVersion)
      }
    }
  }

  stores.meta.update((m) => ({ ...m, catalogHash: catalogHash(finalCatalog), catalogEtag: newVersion }))

  const gotProgress = await getBytes(cfg, SYNC_FILES.progress)
  if (gotProgress) bytesTransferred += gotProgress.bytes.length
  const remoteProgress = gotProgress ? decodeProgress(unzip(gotProgress.bytes)) : null
  const finalProgress = remoteProgress ? mergeProgress(localProgress, remoteProgress) : localProgress
  if (!remoteProgress || encodeProgress(finalProgress) !== encodeProgress(remoteProgress)) {
    const out = zip(encodeProgress(finalProgress))
    bytesTransferred += out.length
    await putBytes(cfg, SYNC_FILES.progress, out)
  }

  const merged = assembleLibrary(finalCatalog, finalProgress)
  if (JSON.stringify(merged) !== JSON.stringify(local)) {
    stores.library.set(mergeLibraries(local, merged))
  }

  const tag = skipCatalog ? '仅进度' : (catalogUpdatedFromRemote || catalogNeedsUpload) ? '含词库更新' : '含词库'
  const summary = `同步完成：${merged.cards.length} 张卡片（${tag} · 传输 ${formatSize(bytesTransferred)}）`
  stores.meta.update((m) => ({ ...m, lastSyncAt: Date.now(), lastSummary: summary }))
  return summary
}
