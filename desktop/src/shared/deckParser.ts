// Ported from DeckParser.kt. Turns plain-text deck files into cards and back.

export interface ParseResult {
  cards: [string, string][]
  warnings: string[]
}

export const SUPPORTED_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'text', 'csv', 'tsv'])

export function isSupported(fileName: string): boolean {
  const ext = fileName.includes('.') ? fileName.substring(fileName.lastIndexOf('.') + 1).toLowerCase() : ''
  return SUPPORTED_EXTENSIONS.has(ext) && !fileName.startsWith('.')
}

const Q_PREFIX = /^(q|question|front)\s*[:：](?![:：])\s?/i
const A_PREFIX = /^(a|answer|back)\s*[:：](?![:：])\s?/i
const LIST_MARKER = /^([-*+•]|\d+[.)])\s+/
const FRONT_HEADERS = new Set(['front', 'question', 'q', 'term', 'word', 'prompt'])
const BACK_HEADERS = new Set(['back', 'answer', 'a', 'definition', 'meaning', 'response'])

export function parseDeck(fileName: string, raw: string): ParseResult {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return fileName.toLowerCase().endsWith('.csv') ? parseCsv(fileName, text) : parseText(fileName, text)
}

function addInline(t: string, fileName: string, lineNo: number, cards: [string, string][], warnings: string[]): void {
  let pair: [string, string] | null = null
  if (t.includes('::')) {
    const stripped = t.replace(LIST_MARKER, '')
    const at = stripped.indexOf('::')
    pair = [stripped.slice(0, at).trim(), stripped.slice(at + 2).trim()]
  } else if (t.includes('\t')) {
    const at = t.indexOf('\t')
    pair = [t.slice(0, at).trim(), t.slice(at + 1).trim()]
  } else {
    warnings.push(`${fileName} 第 ${lineNo} 行已跳过：「${t.slice(0, 40)}」缺少 :: 或 Q:/A:`)
  }
  if (pair) {
    if (!pair[0] || !pair[1]) warnings.push(`${fileName} 第 ${lineNo} 行已跳过：卡片有一面为空`)
    else cards.push(pair)
  }
}

function parseText(fileName: string, text: string): ParseResult {
  const cards: [string, string][] = []
  const warnings: string[] = []
  let front: string[] | null = null
  let back: string[] | null = null
  let field = 0
  let blockStart = 0
  let blankInAnswer = false

  function flush(): void {
    if (field !== 0) {
      const f = (front ?? []).join('\n').trim()
      const b = (back ?? []).join('\n').trim()
      if (!f) warnings.push(`${fileName} 第 ${blockStart} 行：卡片缺少正面`)
      else if (!b) warnings.push(`${fileName} 第 ${blockStart} 行：「${f.slice(0, 40)}」缺少答案（请添加 A: 行）`)
      else cards.push([f, b])
    }
    front = null
    back = null
    field = 0
    blankInAnswer = false
  }

  text.split('\n').forEach((raw, index) => {
    const lineNo = index + 1
    const t = raw.trim()
    const qMatch = Q_PREFIX.exec(t)
    const aMatch = A_PREFIX.exec(t)
    if (blankInAnswer && t) {
      const startsNew = !!qMatch || !!aMatch || t.includes('::') || t.includes('\t') || t.startsWith('#') || t.startsWith('//')
      if (startsNew) flush()
      else {
        back!.push('', t)
        blankInAnswer = false
        return
      }
    }
    if (!t && field === 2) blankInAnswer = true
    else if (!t) flush()
    else if (qMatch) {
      flush()
      front = [t.slice(qMatch[0].length).trim()]
      field = 1
      blockStart = lineNo
    } else if (aMatch && field === 1) {
      back = [t.slice(aMatch[0].length).trim()]
      field = 2
    } else if (aMatch) warnings.push(`${fileName} 第 ${lineNo} 行：A: 前面缺少 Q:`)
    else if (field === 2 && t.includes('::')) {
      flush()
      addInline(t, fileName, lineNo, cards, warnings)
    } else if (field === 1) front!.push(t)
    else if (field === 2) back!.push(t)
    else if (t.startsWith('#') || t.startsWith('//')) return
    else addInline(t, fileName, lineNo, cards, warnings)
  })
  flush()
  return { cards, warnings }
}

function readCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else inQuotes = false
      } else cell += c
    } else if (c === '"') inQuotes = true
    else if (c === delimiter) {
      row.push(cell)
      cell = ''
    } else if (c === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

function parseCsv(fileName: string, text: string): ParseResult {
  const first = text.split('\n')[0] ?? ''
  const delimiter = (first.match(/;/g) ?? []).length > (first.match(/,/g) ?? []).length ? ';' : ','
  const rows = readCsv(text, delimiter)
  const cards: [string, string][] = []
  const warnings: string[] = []
  rows.forEach((cells, i) => {
    const c = cells.map((v) => v.trim())
    if (c.every((v) => !v)) return
    if (
      i === 0 &&
      c.length >= 2 &&
      FRONT_HEADERS.has(c[0].toLowerCase()) &&
      BACK_HEADERS.has(c[1].toLowerCase())
    ) return
    if (c.length < 2 || !c[0] || !c[1]) warnings.push(`${fileName} 第 ${i + 1} 行已跳过：前两列都需要填写文字`)
    else cards.push([c[0], c[1]])
  })
  return { cards, warnings }
}

function noBlankLines(s: string): string {
  return s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
}

export function formatDeck(cards: [string, string][]): string {
  let out = ''
  for (const [front, back] of cards) {
    const simple = !front.includes('\n') && !back.includes('\n') && !front.includes('::')
    if (simple) out += `${front} :: ${back}\n`
    else {
      if (out && !out.endsWith('\n\n')) out += '\n'
      out += `Q: ${noBlankLines(front)}\n`
      out += `A: ${back.includes('::') || back.includes('\t') ? noBlankLines(back) : back}\n\n`
    }
  }
  return out
}
