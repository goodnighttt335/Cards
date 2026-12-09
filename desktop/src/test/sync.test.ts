import { applyStudyResult } from '../shared/learning'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Fsrs, Rating } from '../shared/fsrs'
import { defaultSyncMeta, SYNC_FILES, type SyncMeta } from '../shared/syncTypes'
import { defaultSettings } from '../shared/settings'
import { emptyLibrary, setReview, studyDay, type LibraryData } from '../shared/types'
import type { KeyValueFile, Stores } from '../main/store'
import { runSync } from '../main/sync'
import { AudioPack } from '../main/audioPack'
import { syncAudioPack } from '../main/audioSync'

class MemoryFile<T> implements KeyValueFile<T> {
  constructor(private value: T) {}
  get(): T { return this.value }
  set(value: T): void { this.value = value }
  update(fn: (current: T) => T): T { this.value = fn(this.value); return this.value }
}

function makeStores(library: LibraryData, serverUrl: string): Stores {
  const meta: SyncMeta = {
    ...defaultSyncMeta(),
    config: { ...defaultSyncMeta().config, serverUrl, username: 'test', password: 'test' },
  }
  return {
    library: new MemoryFile(library),
    meta: new MemoryFile(meta),
    settings: new MemoryFile(defaultSettings()),
  }
}

const files = new Map<string, Buffer>()
let catalogBodyDownloads = 0
let server: http.Server
let origin: string

function etag(bytes: Buffer): string {
  return `"${bytes.length}-${bytes.subarray(0, 8).toString('hex')}"`
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const name = decodeURIComponent(url.pathname.split('/').pop() ?? '')
    const method = req.method ?? 'GET'

    if (method === 'MKCOL') return void res.writeHead(201).end()
    if (method === 'PROPFIND') return void res.writeHead(207).end()

    if (method === 'PUT') {
      const chunks: Buffer[] = []
      req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
      req.on('end', () => {
        const bytes = Buffer.concat(chunks)
        files.set(name, bytes)
        res.writeHead(201, { ETag: etag(bytes) }).end()
      })
      return
    }
    const bytes = files.get(name)
    if (method === 'HEAD') {
      if (!bytes) return void res.writeHead(404).end()
      // Mimic 坚果云: HEAD omits ETag but exposes Last-Modified, which is enough to skip the GET.
      return void res.writeHead(200, {
        'Content-Length': String(bytes.length),
        'Last-Modified': 'Tue, 08 Dec 2026 10:01:56 GMT',
      }).end()
    }
    if (method === 'GET') {
      if (!bytes) return void res.writeHead(404).end()
      if (req.headers['if-none-match'] === etag(bytes)) {
        return void res.writeHead(304).end()
      }
      if (name === SYNC_FILES.catalog) catalogBodyDownloads += 1
      return void res.writeHead(200, { 'Content-Length': String(bytes.length), ETag: etag(bytes) }).end(bytes)
    }
    res.writeHead(405).end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('无法启动模拟 WebDAV 服务')
  origin = `http://127.0.0.1:${address.port}/`
})

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())))
})

function libraryWithCards(): LibraryData {
  const base = emptyLibrary()
  return {
    ...base,
    decks: [{ id: 'd1', folderId: null, name: 'Words', position: 0 }],
    cards: [
      { id: 'c1', deckId: 'd1', front: 'ねこ', back: '猫', review: { due: 0, stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReview: 0, relearning: false, firstStudyDay: 0 }, starred: false },
      { id: 'c2', deckId: 'd1', front: 'いぬ', back: '狗', review: { due: 0, stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReview: 0, relearning: false, firstStudyDay: 0 }, starred: false },
    ],
  }
}

describe('end-to-end WebDAV sync between two devices', () => {
  it('preserves concurrent recognition and spelling updates through WebDAV and a fresh third device', async () => {
    files.clear()
    const base = libraryWithCards()
    base.decks[0].spellEnabled = true
    base.cards[0].front = 'cat'; base.cards[0].back = '猫'
    const now = Date.now()
    const initial = applyStudyResult(base, { cardId: 'c1', kind: 'recognition' }, Rating.GOOD, Rating.GOOD, now)
    const phone = makeStores(initial, origin)
    await runSync(phone)
    const pc = makeStores(emptyLibrary(), origin)
    await runSync(pc)
    phone.library.set(applyStudyResult(phone.library.get(), { cardId: 'c1', kind: 'recognition' }, Rating.GOOD, Rating.GOOD, now + 86400000))
    pc.library.set(applyStudyResult(pc.library.get(), { cardId: 'c1', kind: 'spelling' }, Rating.AGAIN, Rating.AGAIN, now + 1000))
    const recognition = phone.library.get().cards[0].review
    const spelling = pc.library.get().cards[0].spellReview
    await runSync(pc)
    await runSync(phone)
    const fresh = makeStores(emptyLibrary(), origin)
    await runSync(fresh)
    expect(fresh.library.get().cards[0].review).toEqual(recognition)
    expect(fresh.library.get().cards[0].spellReview).toEqual(spelling)
    expect(fresh.library.get().newCardsStudied).toBe(1) // spelling never consumes another new-word allowance
    expect(fresh.library.get().decks[0].spellEnabled).toBe(true)
  })

  it('uploads, pulls down, and carries a review back to the first device', async () => {
    files.clear()
    const phone = makeStores(libraryWithCards(), origin)
    await runSync(phone)

    expect(files.has(SYNC_FILES.catalog)).toBe(true)
    expect(files.has(SYNC_FILES.progress)).toBe(true)

    const pc = makeStores(emptyLibrary(), origin)
    await runSync(pc)
    expect(pc.library.get().cards.map((c) => c.id).sort()).toEqual(['c1', 'c2'])

    const now = Date.now()
    const card = pc.library.get().cards.find((c) => c.id === 'c1')!
    const next = new Fsrs().next(card.review, Rating.GOOD, now)
    pc.library.set(setReview(pc.library.get(), 'c1', next, studyDay(now)))
    await runSync(pc)

    await runSync(phone)
    const back = phone.library.get().cards.find((c) => c.id === 'c1')!
    expect(back.review.reps).toBe(1)
    expect(back.review.lastReview).toBe(now)
    expect(back.review.due).toBe(next.due)
  })

  it('skips the catalog download when ETag and local hash are unchanged', async () => {
    files.clear()
    const phone = makeStores(libraryWithCards(), origin)
    await runSync(phone)
    const etagBefore = files.get(SYNC_FILES.catalog)?.toString('base64')
    const downloadsBefore = catalogBodyDownloads
    await runSync(phone)
    expect(files.get(SYNC_FILES.catalog)?.toString('base64')).toBe(etagBefore)
    expect(catalogBodyDownloads).toBe(downloadsBefore)
    expect(phone.meta.get().lastSummary).toContain('仅进度')
  })

  it('uploads locally added decks and cards when remote catalog already exists', async () => {
    files.clear()
    const phone = makeStores(libraryWithCards(), origin)
    await runSync(phone)

    const pc = makeStores(emptyLibrary(), origin)
    await runSync(pc)

    const current = pc.library.get()
    pc.library.set({
      ...current,
      decks: [...current.decks, { id: 'd2', folderId: null, name: '新牌组', position: 1 }],
      cards: [...current.cards, { id: 'c3', deckId: 'd2', front: 'cherry', back: '樱桃', review: { ...current.cards[0].review, reps: 0, lapses: 0, lastReview: 0, due: 0, stability: 0, difficulty: 0, relearning: false, firstStudyDay: 0 }, starred: false }],
    })
    await runSync(pc)

    await runSync(phone)
    expect(phone.library.get().cards.map((c) => c.id).sort()).toEqual(['c1', 'c2', 'c3'])
  })

  it('merges audio clips incrementally via audio-manifest and delta packs', async () => {
    files.clear()
    const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-audio-a-'))
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-audio-b-'))
    const packA = new AudioPack(path.join(dirA, 'word-audio.zip'))
    const packB = new AudioPack(path.join(dirB, 'word-audio.zip'))

    const clip1 = `words/${'1'.repeat(64)}.mp3`
    const clip2 = `words/${'2'.repeat(64)}.mp3`
    packA.merge(new Map([[clip1, Buffer.from('audio-1')]]))
    packB.merge(new Map([[clip2, Buffer.from('audio-2')]]))

    const metaA = makeStores(emptyLibrary(), origin).meta
    const metaB = makeStores(emptyLibrary(), origin).meta
    const cfg = { serverUrl: origin, username: 'u', password: 'p', remoteFolder: '' }
    const res1 = await syncAudioPack(cfg, packA, metaA)
    expect(res1).toContain('新增上传 1 条')

    const res2 = await syncAudioPack(cfg, packB, metaB)
    expect(res2).toContain('新增下载 1 条')
    expect(res2).toContain('新增上传 1 条')
    expect(packB.listEntries()).toEqual(new Set([clip1, clip2]))

    const res3 = await syncAudioPack(cfg, packA, metaA)
    expect(res3).toContain('新增下载 1 条')
    expect(packA.listEntries()).toEqual(new Set([clip1, clip2]))

    const res4 = await syncAudioPack(cfg, packA, metaA)
    expect(res4).toContain('离线音频已一致（共 2 条 · 0 B）')
  })
})
