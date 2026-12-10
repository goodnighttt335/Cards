import { describe, expect, it } from 'vitest'
import { formatDeck, parseDeck } from '../shared/deckParser'
import { importFiles } from '../shared/importer'
import {
  addDeck,
  addFolder,
  deleteFolder,
  moveCard,
  moveFolder,
  searchLibrary,
  todayStudied,
} from '../shared/libraryOps'
import { plainText } from '../shared/richText'
import { buildSpellTiles, isSpellCorrect, spellPrompt } from '../shared/spelling'
import { defaultSettings, visibleTabs } from '../shared/settings'
import { emptyLibrary, NEW_REVIEW, studyDay, type Card, type LibraryData } from '../shared/types'
import { japaneseReading, offlineAudioEntry, speechLanguage, speechText } from '../shared/audio'

const NOW = 1_800_000_000_000

function libWithData(): LibraryData {
  let lib = addFolder(emptyLibrary(), null, 'Examples')
  const folder = lib.folders[0]
  const [withDeck, deck] = addDeck(lib, folder.id, 'Words')
  lib = withDeck
  const c1: Card = {
    id: 'c1', deckId: deck.id, front: '猫', back: 'ねこ / cat',
    review: { ...NEW_REVIEW }, starred: true,
  }
  const c2: Card = {
    id: 'c2', deckId: deck.id, front: 'hello', back: '你好',
    review: { ...NEW_REVIEW, reps: 2, lastReview: NOW, firstStudyDay: studyDay(NOW), due: NOW + 1000 },
    starred: false,
  }
  return { ...lib, cards: [c1, c2] }
}

describe('rich text', () => {
  it('strips markers and keeps bold/italic spans', () => {
    expect(plainText('**bold** and *italic*')).toBe('bold and italic')
    const styled = plainText('5 * 3 = 15')
    expect(styled).toBe('5 * 3 = 15')
  })
})

describe('deck text parser', () => {
  it('parses inline, tab, Q:/A: and csv formats', () => {
    expect(parseDeck('a.txt', '猫 :: ねこ\ndog\t狗').cards).toEqual([['猫', 'ねこ'], ['dog', '狗']])
    expect(parseDeck('b.txt', 'Q: 你好\nA: hello\n\nQ: 再见\nA: bye').cards).toEqual([['你好', 'hello'], ['再见', 'bye']])
    expect(parseDeck('c.csv', 'front,back\nhello,你好').cards).toEqual([['hello', '你好']])
  })

  it('round-trips formatted decks', () => {
    const cards: [string, string][] = [['a', 'b'], ['multi\nline', 'answer']]
    expect(parseDeck('x.txt', formatDeck(cards)).cards).toEqual(cards)
  })
})

describe('import files', () => {
  it('creates folders from paths and keeps existing review progress', () => {
    const [lib, report] = importFiles(emptyLibrary(), [
      { path: 'JLPT/N4/Words.txt', content: '猫 :: ねこ\n犬 :: いぬ' },
    ])
    expect(report.decksAdded).toBe(1)
    expect(report.cardsAdded).toBe(2)
    expect(lib.folders.map((f) => f.name)).toEqual(['JLPT', 'N4'])
    expect(lib.decks[0].name).toBe('Words')

    const [updated, second] = importFiles(lib, [
      { path: 'JLPT/N4/Words.txt', content: '猫 :: ねこさん\n鳥 :: とり' },
    ])
    expect(second.cardsChanged).toBe(1)
    expect(second.cardsAdded).toBe(1)
    expect(updated.decks.length).toBe(1)
    // The unchanged card keeps its id.
    expect(updated.cards.find((c) => c.front === '猫')?.id).toBe(lib.cards[0].id)
  })
})

describe('library operations', () => {
  it('searches across folders, decks and card faces', () => {
    const lib = libWithData()
    const result = searchLibrary(lib, '猫')
    expect(result.cards.map((c) => c.front)).toEqual(['猫'])
    expect(searchLibrary(lib, 'Words').decks.length).toBe(1)
    expect(searchLibrary(lib, 'Examples').folders.length).toBe(1)
  })

  it('moves cards with progress and deletes folders recursively', () => {
    const lib = libWithData()
    const target = addDeck(lib, null, 'Another')[1]
    const withTarget: LibraryData = { ...lib, decks: [...lib.decks, target] }
    const moved = moveCard(withTarget, 'c1', target.id)
    expect(moved.cards.find((c) => c.id === 'c1')?.deckId).toBe(target.id)
    expect(moved.cards.find((c) => c.id === 'c1')?.starred).toBe(true)

    const gone = deleteFolder(lib, lib.folders[0].id)
    expect(gone.cards.length).toBe(0)
    expect(gone.decks.length).toBe(0)
  })

  it('refuses moving a folder into itself', () => {
    const lib = libWithData()
    const child = addFolder(lib, lib.folders[0].id, 'Child')
    expect(moveFolder(child, child.folders[0].id, child.folders[1].id).folders[0].parentId).toBeNull()
  })

  it('splits today studied into learned and reviewed', () => {
    const lib = libWithData()
    const today = todayStudied(lib, studyDay(NOW))
    expect(today.learned.map((c) => c.id)).toEqual(['c2'])
    expect(today.reviewed.length).toBe(0)
  })
})

describe('spelling', () => {
  it('extracts kana targets from Japanese cards and words from English cards', () => {
    const lib = libWithData()
    const jp = spellPrompt(lib.cards[0])
    expect(jp?.isJapanese).toBe(true)
    expect(jp?.target).toBe('ねこ')
    const en = spellPrompt(lib.cards[1])
    expect(en?.isJapanese).toBe(false)
    expect(en?.target).toBe('hello')
    expect(isSpellCorrect(' HeLLo ', 'hello')).toBe(true)
    const longEn = spellPrompt({
      ...lib.cards[1],
      back: '/ˈpɑːr.dən/ · verb\n**原谅，宽恕**\n\nto forgive someone.\n\nPardon my ignorance.',
    })
    expect(longEn?.meaning).toBe('/ˈpɑːr.dən/ · verb\n原谅，宽恕')
  })

  it('builds tiles containing the full target', () => {
    const tiles = buildSpellTiles('猫', ['犬'], 4)
    expect(tiles).toContain('猫')
    expect(tiles.length).toBeGreaterThanOrEqual(2)
  })
})

describe('audio', () => {
  it('extracts Japanese readings and chooses matching speech language', () => {
    const card: Card = { id: 'a', deckId: 'd', front: '猫', back: '**ねこ** / cat', review: { ...NEW_REVIEW }, starred: false }
    expect(japaneseReading(card)).toBe('ねこ / cat')
    expect(speechText(card)).toBe('ねこ / cat')
    expect(speechLanguage(card)).toBe('ja-JP')
    expect(speechLanguage({ ...card, front: 'cat', back: '猫' })).toBe('en-US')
  })

  it('uses the Android SHA-256 audio entry format', async () => {
    const card: Card = { id: 'a', deckId: 'd', front: '猫', back: 'ねこ / cat', review: { ...NEW_REVIEW }, starred: false }
    expect(await offlineAudioEntry(card)).toMatch(/^words\/[0-9a-f]{64}\.mp3$/)
    expect(await offlineAudioEntry({ front: ' 猫 ', back: ' ねこ / cat ' })).toBe(await offlineAudioEntry(card))
    expect(await offlineAudioEntry({ ...card, back: '别义' })).not.toBe(await offlineAudioEntry(card))
  })
})

describe('settings', () => {
  it('defaults hide sync but keep home and settings', () => {
    const s = defaultSettings()
    expect(visibleTabs(s)).not.toContain('sync')
    expect(visibleTabs(s)).toContain('library')
    expect(visibleTabs(s)).toContain('settings')
  })
})
