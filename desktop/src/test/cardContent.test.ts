import { describe, expect, it } from 'vitest'
import { englishContent, spellingGloss } from '../shared/cardContent'
import { spellPrompt } from '../shared/spelling'
import { NEW_REVIEW, type Card } from '../shared/types'
const card = (front: string, back: string): Card => ({ id: 'c', deckId: 'd', front, back, review: { ...NEW_REVIEW }, starred: false })
describe('answer-safe spelling prompts', () => {
  it('removes English IPA, grammatical metadata, definitions and example answers', () => {
    const back = '/vəˈraɪ.ə.t̬i/ · noun\n品种，种类；变化，多样化\n\nthe characteristic of often changing:\n\nWe need variety in our meals.'
    expect(spellPrompt(card('variety', back))?.meaning).toBe('品种，种类；变化，多样化')
  })
  it('retains all gloss lines but stops before Japanese examples, with or without blank separators', () => {
    for (const separator of ['\n', '\n\n']) {
      const back = `ちょうみん\n镇上的居民${separator}町民が集まった。\n镇上的居民聚集了。`
      expect(spellPrompt(card('町民', back))?.meaning).toBe('镇上的居民')
    }
    expect(spellingGloss('ねこ\n猫\n家猫\n\n猫がいる。', 'ねこ')).toBe('猫\n家猫')
  })
  it('does not expose the front as a fallback when the card has no gloss', () => {
    expect(spellPrompt(card('町民', 'ちょうみん'))).toBeNull()
    expect(spellingGloss('/kæt/')).toBe('')
  })
})
describe('English answer sections', () => {
  it('separates metadata, primary meaning, English definitions and examples without modifying the card', () => {
    const c = card('variety', '/vəˈraɪ.ə.t̬i/ · noun\n**品种，种类**\n\na different type of something:\nmany types of things:\n\nWe need variety.\nGenetic variety matters.')
    const original = c.back
    expect(englishContent(c)).toEqual({ metadata: '/vəˈraɪ.ə.t̬i/ · noun', meaning: '**品种，种类**', definitions: ['a different type of something:', 'many types of things:'], examples: ['We need variety.', 'Genetic variety matters.'] })
    expect(c.back).toBe(original)
  })
  it('keeps simple and unstructured cards usable', () => {
    expect(englishContent(card('cat', '猫'))?.meaning).toBe('猫')
    expect(englishContent(card('町民', 'ちょうみん\n居民'))).toBeNull()
    expect(englishContent(card('cat', '/kæt/'))).toBeNull()
  })
})
