import { plainText } from './richText'
import type { Card } from './types'

const PHONETIC = /^(?:\/[^/\n]+\/|\[[^\]\n]+\])\s*[·・•]?\s*/
const PART_OF_SPEECH = /^(?:(?:n|v|vt|vi|adj|adv|prep|pron|conj|int|num|aux)\.|noun\b|verb\b|adjective\b|adverb\b|exclamation\b)[\s,/.·-]*/i
const META_ONLY = /^[A-Za-z\s,/.·()-]+$/
const KANA = /[ぁ-ゖァ-ヺｦ-ﾝ]/

/** Display-only extraction: never rewrite card text or invalidate its audio hash. */
export function spellingGloss(back: string, reading?: string): string {
  const block = plainText(back).trim().split(/\n\s*\n/, 1)[0] ?? ''
  const lines: string[] = []
  for (const raw of block.split('\n')) {
    let line = raw.trim()
    if (!line) continue
    if (line === reading) {
      const inlineGloss = /^[ぁ-ゖァ-ヺー\s]+[/／]\s*([A-Za-z].*)$/.exec(line)?.[1]
      if (inlineGloss) lines.push(inlineGloss)
      continue
    }
    if (/^(?:例句|例文|examples?)\s*[:：]/i.test(line) || (reading && KANA.test(line))) break
    const phonetic = PHONETIC.test(line)
    line = line.replace(PHONETIC, '')
    if (phonetic && META_ONLY.test(line)) continue
    line = line.replace(PART_OF_SPEECH, '').trim()
    if (line) lines.push(line)
  }
  return lines.join('\n')
}

export interface EnglishContent {
  metadata: string
  meaning: string
  definitions: string[]
  examples: string[]
}
export function englishContent(card: Card): EnglishContent | null {
  const word = plainText(card.front).trim()
  if (!/^[A-Za-z][A-Za-z0-9' -]{0,29}$/.test(word)) return null
  const blocks = card.back.trim().split(/\n\s*\n/)
  const head = blocks[0].split('\n').map((l) => l.trim()).filter(Boolean)
  const metadata = head.filter((l) => PHONETIC.test(plainText(l))).join('\n')
  const meaning = head.filter((l) => !PHONETIC.test(plainText(l))).join('\n')
  if (!meaning) return null // Unstructured cards retain their original rendering.
  const rest = blocks.slice(1).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean))
  const last = rest[rest.length - 1]
  const examples = last && (rest.length > 1 || last.some((l) => plainText(l).toLowerCase().includes(word.toLowerCase()))) ? rest.pop()! : []
  return { metadata, meaning, definitions: rest.flat(), examples }
}
