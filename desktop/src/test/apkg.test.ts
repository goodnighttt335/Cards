import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import initSqlJs from 'sql.js'
import { buildApkgContents, extractApkgCard, missingApkgDecks } from '../shared/apkg'
import { defaultSettings } from '../shared/settings'
import { NEW_REVIEW, type LibraryData } from '../shared/types'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
import { AudioPack } from '../main/audioPack'
import { importApkg } from '../main/apkgImport'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-apkg-'))
  tempDirs.push(dir)
  return dir
}

describe('apkg import', () => {
  it('extracts JLPT fields, strips HTML and finds audio like Android', () => {
    const card = extractApkgCard(
      ['VocabKanji', 'VocabFurigana', 'VocabDefSC', 'VocabAudio'],
      ['<b>猫</b>', 'ねこ', '<i>cat</i>', '[sound:cat.mp3]'],
    )
    expect(card).toEqual({ front: '猫', back: 'ねこ\ncat', audioFile: 'cat.mp3' })
  })

  it('adds only missing decks, preserving existing deck contents and progress', async () => {
    const library: LibraryData = {
      folders: [], decks: [{ id: 'existing', folderId: null, name: 'Existing', position: 0 }],
      cards: [{ id: 'c', deckId: 'existing', front: 'keep', back: '保留', review: { ...NEW_REVIEW, reps: 4 }, starred: true }],
      newStudyDay: 0, newCardsStudied: 0, newCardsStudiedByDeck: {},
    }
    const contents = await buildApkgContents({
      decks: { '1': 'Existing', '2': 'Parent::New' }, models: { '1': ['Front', 'Back'] },
      rows: [
        { did: '1', mid: '1', flds: 'overwrite\u001fdestroy' },
        { did: '2', mid: '1', flds: 'new word\u001fnew meaning' },
      ], mediaByName: {},
    })
    expect(contents.decks.map((deck) => deck.path)).toEqual(['Existing', 'Parent/New'])
    const missing = missingApkgDecks(library, contents.decks)
    expect(missing.map((deck) => deck.path)).toEqual(['Parent/New'])
    expect(library.decks).toHaveLength(1)
    expect(library.cards[0].review.reps).toBe(4)
  })

  it('reads a real SQLite apkg and imports only missing decks plus audio', async () => {
    const SQL = await initSqlJs()
    const db = new SQL.Database()
    db.run('CREATE TABLE col (decks TEXT, models TEXT); CREATE TABLE cards (id INTEGER, did INTEGER, nid INTEGER); CREATE TABLE notes (id INTEGER, mid INTEGER, flds TEXT)')
    const decks = JSON.stringify({ '1': { name: 'Existing' }, '2': { name: 'Parent::New' } })
    const models = JSON.stringify({ '1': { flds: [{ name: 'Front' }, { name: 'Back' }] } })
    db.run('INSERT INTO col VALUES (?, ?)', [decks, models])
    db.run('INSERT INTO cards VALUES (1, 1, 1), (2, 2, 2)')
    db.run('INSERT INTO notes VALUES (1, 1, ?), (2, 1, ?)', ['overwrite\u001fdestroy', '[sound:new.mp3]new word\u001fnew meaning'])
    const zip = new AdmZip()
    zip.addFile('collection.anki2', Buffer.from(db.export()))
    zip.addFile('media', Buffer.from(JSON.stringify({ '0': 'new.mp3' })))
    zip.addFile('0', Buffer.from('audio'))
    db.close()
    const file = path.join(tempDir(), 'sample.apkg')
    zip.writeZip(file)
    const library: LibraryData = {
      folders: [], decks: [{ id: 'existing', folderId: null, name: 'Existing', position: 0 }],
      cards: [{ id: 'keep', deckId: 'existing', front: 'keep', back: '保留', review: { ...NEW_REVIEW, reps: 7 }, starred: true }],
      newStudyDay: 0, newCardsStudied: 0, newCardsStudiedByDeck: {},
    }
    const pack = new AudioPack(path.join(tempDir(), 'word-audio.zip'))
    const result = await importApkg(file, library, pack)
    expect(result.skippedDecks).toBe(1)
    expect(result.audioClips).toBe(1)
    expect(result.library.decks.map((deck) => deck.name)).toEqual(['Existing', 'New'])
    expect(result.library.cards.find((card) => card.id === 'keep')?.review.reps).toBe(7)
    expect(pack.status().clips).toBe(1)
  })

  it('merges missing audio without replacing an existing recording', () => {
    const file = path.join(tempDir(), 'word-audio.zip')
    const pack = new AudioPack(file)
    expect(pack.merge(new Map([['words/a.mp3', Buffer.from('old')]]))).toBe(0) // invalid names are rejected
    const first = 'words/' + 'a'.repeat(64) + '.mp3'
    const second = 'words/' + 'b'.repeat(64) + '.mp3'
    expect(pack.merge(new Map([[first, Buffer.from('old')]]))).toBe(1)
    expect(pack.merge(new Map([[first, Buffer.from('replacement')], [second, Buffer.from('new')]]))).toBe(1)
    expect(pack.read(first)?.dataUrl).toBe(`data:audio/mpeg;base64,${Buffer.from('old').toString('base64')}`)
    expect(pack.status().clips).toBe(2)
  })
})

describe('new user defaults', () => {
  it('starts with 20 new cards per day', () => {
    expect(defaultSettings().dailyNewLimit).toBe(20)
  })
})
