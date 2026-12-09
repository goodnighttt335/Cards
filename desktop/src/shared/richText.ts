// Ported from RichText.kt. Markers stay in stored text and are only hidden on display.

export interface Span {
  start: number
  end: number
  bold: boolean
  italic: boolean
}

export interface Styled {
  text: string
  spans: Span[]
}

const BOLD = /\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)/gs
const ITALIC = /(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])/gs

export function parseRichText(source: string): Styled {
  if (!source.includes('*')) return { text: source, spans: [] }
  let text = ''
  const spans: Span[] = []

  function italics(segment: string, bold: boolean): void {
    let last = 0
    for (const m of segment.matchAll(ITALIC)) {
      const at = m.index ?? 0
      text += segment.slice(last, at)
      const start = text.length
      text += m[1]
      spans.push({ start, end: text.length, bold, italic: true })
      last = at + m[0].length
    }
    text += segment.slice(last)
  }

  let last = 0
  for (const m of source.matchAll(BOLD)) {
    const at = m.index ?? 0
    italics(source.slice(last, at), false)
    const start = text.length
    italics(m[1], true)
    spans.push({ start, end: text.length, bold: true, italic: false })
    last = at + m[0].length
  }
  italics(source.slice(last), false)
  return { text, spans }
}

export function plainText(source: string): string {
  return parseRichText(source).text
}
