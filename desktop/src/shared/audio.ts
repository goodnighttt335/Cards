// Mirrors JapaneseReading.kt and OfflineAudioPack.kt on feat/sync.
import { plainText } from './richText'
import type { Card } from './types'

const kana = /[ぁ-ゖァ-ヺｦ-ﾝ]/
const readingLine = /^[\p{Script=Hiragana}\p{Script=Katakana}A-Za-z0-9\p{P}\p{Zs}ー～〜+]+$/u

/** JLPT cards put the reading first on the back; loanwords may only have a gloss. */
export function japaneseReading(card: Pick<Card, 'front' | 'back'>): string | null {
  const reading = plainText(card.back).split(/\r?\n/)[0].trim()
  if (kana.test(reading) && readingLine.test(reading)) return reading
  const front = plainText(card.front).trim()
  return kana.test(front) ? front : null
}

/** Stable across devices and reimports, even for cards sharing the same written word. */
export async function offlineAudioEntry(card: Pick<Card, 'front' | 'back'>): Promise<string> {
  const bytes = new TextEncoder().encode(`${card.front.trim()}\u0000${card.back.trim()}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `words/${hex}.mp3`
}

export function speechText(card: Pick<Card, 'front' | 'back'>): string {
  return japaneseReading(card) ?? plainText(card.front).trim()
}

export function speechLanguage(card: Pick<Card, 'front' | 'back'>): string {
  if (japaneseReading(card)) return 'ja-JP'
  return /^[A-Za-z][A-Za-z '\-]*$/.test(plainText(card.front).trim()) ? 'en-US' : 'ja-JP'
}

export const AUDIO_PACK_FILE = 'word-audio.zip'
