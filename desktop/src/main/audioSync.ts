import fs from 'node:fs'
import { AUDIO_PACK_FILE } from '../shared/audio'
import type { WebDavConfig } from '../shared/syncTypes'
import type { AudioPack } from './audioPack'
import { getBytes, headMeta, putBytes } from './webdav'

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Same size-based policy as Android's syncAudioPack; no reupload when unchanged. */
export async function syncAudioPack(config: WebDavConfig, pack: AudioPack): Promise<string> {
  const local = pack.status()
  const remote = await headMeta(config, AUDIO_PACK_FILE)
  if (!remote && !local.exists) return '本地和远端都没有离线音频包。'
  if (!remote && local.exists) {
    await putBytes(config, AUDIO_PACK_FILE, fs.readFileSync(pack.file), 'application/zip', 180_000)
    return `已上传离线音频包（${formatSize(local.size)}）。`
  }
  if (remote && !local.exists) {
    const got = await getBytes(config, AUDIO_PACK_FILE, 180_000)
    if (!got) throw new Error('远端音频包下载失败。')
    if (got.bytes.length > 128 * 1024 * 1024) throw new Error('远端音频包超过 128 MB。')
    const temp = `${pack.file}.sync-${process.pid}`
    try {
      fs.writeFileSync(temp, got.bytes)
      const count = pack.import(temp)
      return `已下载离线音频包（${count} 条录音）。`
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    }
  }
  if (remote && remote.size === local.size) return `离线音频包大小一致（${formatSize(local.size)}），无需重传。`
  if (remote && local.size > remote.size) {
    await putBytes(config, AUDIO_PACK_FILE, fs.readFileSync(pack.file), 'application/zip', 180_000)
    return `已用本地音频包更新远端（${formatSize(local.size)}）。`
  }
  const got = await getBytes(config, AUDIO_PACK_FILE, 180_000)
  if (!got) throw new Error('远端音频包下载失败。')
  if (got.bytes.length > 128 * 1024 * 1024) throw new Error('远端音频包超过 128 MB。')
  const temp = `${pack.file}.sync-${process.pid}`
  try {
    fs.writeFileSync(temp, got.bytes)
    const count = pack.import(temp)
    return `已下载离线音频包（${count} 条录音）。`
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
}
