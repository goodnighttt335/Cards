import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import AdmZip from 'adm-zip'
import { AUDIO_PACK_FILE } from '../shared/audio'

const MAX_PACK_BYTES = 512 * 1024 * 1024
const MAX_CLIP_BYTES = 1024 * 1024
const WORD_ENTRY = /^words\/[0-9a-f]{64}\.mp3$/

/** Lazy ZIP reader: opening the index does not decompress every recording. */
export class AudioPack {
  private zip: AdmZip | null = null
  private loaded = false

  constructor(public readonly file = path.join(app.getPath('userData'), AUDIO_PACK_FILE)) {}

  private open(): AdmZip | null {
    if (this.loaded) return this.zip
    this.loaded = true
    if (!fs.existsSync(this.file)) return null
    try {
      this.zip = new AdmZip(this.file)
    } catch {
      this.zip = null
    }
    return this.zip
  }

  status(): { exists: boolean; clips: number; size: number } {
    const zip = this.open()
    if (!zip) return { exists: false, clips: 0, size: 0 }
    const entries = zip.getEntries().filter((e) => WORD_ENTRY.test(e.entryName) && e.header.size > 0 && e.header.size <= MAX_CLIP_BYTES)
    return { exists: true, clips: entries.length, size: fs.statSync(this.file).size }
  }

  listEntries(): Set<string> {
    const zip = this.open()
    if (!zip) return new Set()
    const set = new Set<string>()
    for (const entry of zip.getEntries()) {
      if (WORD_ENTRY.test(entry.entryName) && entry.header.size > 0 && entry.header.size <= MAX_CLIP_BYTES) {
        set.add(entry.entryName)
      }
    }
    return set
  }

  buildDeltaPack(entries: string[]): { buffer: Buffer; entries: string[] } {
    const zip = this.open()
    if (!zip) throw new Error('本地没有音频包。')
    const delta = new AdmZip()
    delta.addFile('cards-audio-v1', Buffer.from('1'))
    const written: string[] = []
    for (const name of entries) {
      if (!WORD_ENTRY.test(name)) continue
      const entry = zip.getEntry(name)
      if (!entry) continue
      const data = entry.getData()
      if (data.length > 0 && data.length <= MAX_CLIP_BYTES) {
        delta.addFile(name, data)
        written.push(name)
      }
    }
    return { buffer: delta.toBuffer(), entries: written }
  }

  mergeZipBuffer(bytes: Buffer): number {
    if (bytes.length > MAX_PACK_BYTES) throw new Error('音频分包超过 512 MB。')
    const incoming = new AdmZip(bytes)
    const sources = new Map<string, Buffer>()
    for (const entry of incoming.getEntries()) {
      if (!WORD_ENTRY.test(entry.entryName)) continue
      const data = entry.getData()
      if (data.length > 0 && data.length <= MAX_CLIP_BYTES) sources.set(entry.entryName, data)
    }
    return this.merge(sources)
  }

  read(name: string): { dataUrl: string } | null {
    if (!WORD_ENTRY.test(name)) return null
    const zip = this.open()
    const entry = zip?.getEntry(name)
    if (!entry || entry.header.size <= 0 || entry.header.size > MAX_CLIP_BYTES) return null
    const data = entry.getData()
    if (data.length > MAX_CLIP_BYTES) throw new Error('音频文件超过 1 MB。')
    return { dataUrl: `data:audio/mpeg;base64,${data.toString('base64')}` }
  }

  import(source: string): number {
    if (fs.statSync(source).size > MAX_PACK_BYTES) throw new Error('音频包超过 128 MB。')
    const zip = new AdmZip(source)
    if (!zip.getEntry('cards-audio-v1')) throw new Error('请选择 Cards 离线音频包（word-audio.zip）。')
    const names = zip.getEntries().filter((e) => WORD_ENTRY.test(e.entryName)).map((e) => e.entryName)
    if (!names.length) throw new Error('音频包中没有录音。')
    if (new Set(names).size !== names.length) throw new Error('音频包中有重复的录音。')
    if (names.some((name) => {
      const entry = zip.getEntry(name)!
      return entry.header.size <= 0 || entry.header.size > MAX_CLIP_BYTES
    })) throw new Error('音频包中有无效的录音。')
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp-${process.pid}`
    try {
      fs.copyFileSync(source, temp)
      fs.renameSync(temp, this.file)
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    }
    this.zip = null
    this.loaded = false
    return names.length
  }

  /** Adds missing recordings without replacing any existing clip. */
  merge(sources: Map<string, Buffer>): number {
    const existing = this.open()
    if (sources.size > 50_000) throw new Error('音频条目过多。')
    const next = new AdmZip()
    next.addFile('cards-audio-v1', Buffer.from('1'))
    let written = 0
    for (const [name, data] of sources) {
      if (!WORD_ENTRY.test(name) || existing?.getEntry(name)) continue
      if (!data.length || data.length > MAX_CLIP_BYTES) continue
      next.addFile(name, data)
      written++
    }
    if (existing) {
      for (const entry of existing.getEntries()) {
        if (!WORD_ENTRY.test(entry.entryName)) continue
        const data = entry.getData()
        if (data.length > 0 && data.length <= MAX_CLIP_BYTES) next.addFile(entry.entryName, data)
      }
    }
    if (!written) return 0
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp-${process.pid}`
    try {
      next.writeZip(temp)
      fs.renameSync(temp, this.file)
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    }
    this.zip = null
    this.loaded = false
    return written
  }

  writeFile(destination: string): void {
    if (!this.open()) throw new Error('本地没有音频包，请先导入或同步。')
    fs.copyFileSync(this.file, destination)
  }
}
