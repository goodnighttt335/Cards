// Ported from Spelling.kt and JapaneseReading.kt on origin/feat/sync.

import { plainText } from './richText'
import type { Card } from './types'

export interface SpellPrompt {
  target: string
  meaning: string
  kanjiHint: string | null
  isJapanese: boolean
}

const ASCII_WORD = /^[A-Za-z][A-Za-z0-9' -]{0,29}$/
const KANA = /[ぁ-ゖァ-ヺｦ-ﾝ]/
const READING_LINE = /^[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Latin}\p{N}\p{P}\p{Zs}ー～〜+]+$/u
const KANA_CLEAN = /[^ぁ-ゖァ-ヺー]/g

const HIRAGANA_POOL = [
  ...'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもらりるれろやゆよわん'.split(''),
  'が', 'ぎ', 'ぐ', 'だ', 'ば', 'ゃ', 'ゅ', 'ょ', 'っ', 'ー',
]
const KATAKANA_POOL = [
  ...'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモラリルレロン'.split(''),
  'ー', 'ッ', 'ャ', 'ュ', 'ョ',
]
const LATIN_POOL = 'abcdefghijklmnopqrstuvwxyz'.split('')

function japaneseReading(card: Card): string | null {
  const first = plainText(card.back).split('\n')[0]?.trim() ?? ''
  if (KANA.test(first) && READING_LINE.test(first)) return first
  const front = plainText(card.front).trim()
  return KANA.test(front) ? front : null
}

export function spellPrompt(card: Card): SpellPrompt | null {
  const reading = japaneseReading(card)
  if (reading) {
    const target = reading.replace(KANA_CLEAN, '')
    if (!target || target.length > 20) return null
    const lines = plainText(card.back).split('\n').map((l) => l.trim()).filter(Boolean)
    const meaningLines = lines[0] === reading ? lines.slice(1) : lines
    const meaning = meaningLines.slice(0, 2).join('\n') || plainText(card.front).trim()
    const front = plainText(card.front).trim()
    return {
      target,
      meaning,
      kanjiHint: front && front !== target ? front : null,
      isJapanese: true,
    }
  }
  const front = plainText(card.front).trim()
  if (ASCII_WORD.test(front)) {
    const firstBlock = plainText(card.back).trim().split(/\n\s*\n/, 2)[0] ?? ''
    const meaning = firstBlock
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join('\n')
    if (meaning) return { target: front, meaning, kanjiHint: null, isJapanese: false }
  }
  return null
}

export function isSpellCorrect(input: string, target: string): boolean {
  return input.trim().toLowerCase() === target.trim().toLowerCase()
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function buildSpellTiles(
  target: string,
  poolTargets: string[] = [],
  distractorCount = 4,
): string[] {
  const chars = [...target].map((c) => c)
  const hasKatakana = [...target].some((c) => c >= '\u30A0' && c <= '\u30FF')
  const hasHiragana = [...target].some((c) => c >= '\u3040' && c <= '\u309F')
  const fallback = hasKatakana && !hasHiragana ? KATAKANA_POOL : hasHiragana ? HIRAGANA_POOL : LATIN_POOL
  const candidates: string[] = []
  for (const other of poolTargets) {
    for (const ch of other) {
      if (!chars.includes(ch) && !candidates.includes(ch)) candidates.push(ch)
    }
  }
  for (const ch of shuffle(fallback)) {
    if (candidates.length >= distractorCount * 3) break
    if (!chars.includes(ch) && !candidates.includes(ch)) candidates.push(ch)
  }
  const distractors = shuffle(candidates).slice(0, distractorCount)
  return shuffle([...chars, ...distractors])
}
