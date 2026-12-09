import { useEffect, useMemo, useState } from 'react'
import type { ScreenProps } from '../model'
import { Empty, RichText } from '../components'
import { buildSpellTiles, isSpellCorrect, spellPrompt } from '../../shared/spelling'
import { playCard, stopSpeech } from '../audio'
import { SpeakButton } from '../SpeakButton'

export function SpellQuizScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'spell') return null
  const lib = ctx.library
  const cards = route.cardIds.map((id) => lib.cards.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c)
  const [index, setIndex] = useState(0)
  const [typed, setTyped] = useState('')
  const [tiles, setTiles] = useState<string[]>([])
  const [result, setResult] = useState<null | 'correct' | 'wrong'>(null)
  const [skipped, setSkipped] = useState<string[]>([])
  const [inputMode, setInputMode] = useState(ctx.settings.spellInputMode)

  const eligible = useMemo(
    () => cards.filter((c) => !!spellPrompt(c)),
    [cards],
  )
  const card = eligible[index]
  const prompt = card ? spellPrompt(card) : null

  const poolTargets = useMemo(
    () => eligible.slice(0, 40).map((c) => spellPrompt(c)?.target ?? '').filter(Boolean),
    [eligible],
  )

  useEffect(() => {
    setTiles(prompt ? buildSpellTiles(prompt.target, poolTargets) : [])
    setTyped('')
    setResult(null)
  }, [index, prompt?.target])

  useEffect(() => {
    if (card && ctx.settings.autoPlayAudio) void playCard(card).catch(() => undefined)
    return () => stopSpeech()
  }, [card?.id, ctx.settings.autoPlayAudio])

  function submit() {
    if (!prompt) return
    setResult(isSpellCorrect(typed, prompt.target) ? 'correct' : 'wrong')
  }

  function next() {
    setIndex((i) => i + 1)
    setTyped('')
    setTiles([])
    setResult(null)
  }

  function useTile(tile: string, at: number) {
    setTyped((s) => s + tile)
    setTiles((t) => t.filter((_, i) => i !== at))
  }

  function undo() {
    if (!typed) return
    const last = [...typed].pop() ?? ''
    setTyped([...typed].slice(0, -1).join(''))
    setTiles((t) => [...t, last])
  }

  const mode = inputMode === 'auto' ? (prompt?.isJapanese ? 'tiles' : 'keyboard') : inputMode

  return (
    <div className="page spell-page">
      <div className="page-head">
        <div>
          <button className="link" onClick={() => ctx.back()}>← 返回</button>
          <h1>{route.title}</h1>
          <p className="muted">{Math.min(index + 1, eligible.length)}/{eligible.length} 可拼写 · 跳过 {skipped.length}</p>
        </div>
        <div className="page-actions">
          <button onClick={() => setInputMode(inputMode === 'tiles' ? 'keyboard' : 'tiles')}>
            输入：{mode === 'tiles' ? '拼块' : '键盘'}
          </button>
        </div>
      </div>

      {!eligible.length ? (
        <Empty>这批卡片里没有适合拼写的词（需要日语读音或简单英文单词）。</Empty>
      ) : !card || !prompt ? (
        <Empty>完成！本轮共 {eligible.length} 张，跳过 {skipped.length} 张。</Empty>
      ) : (
        <div className="spell-card">
          <div className="spell-meaning">
            <RichText text={prompt.meaning} />
            <SpeakButton card={card} />
          </div>
          {ctx.settings.spellShowKanjiHint && prompt.kanjiHint && (
            <p className="muted">提示：<RichText text={prompt.kanjiHint} /></p>
          )}
          <p className="muted">{prompt.isJapanese ? '写出假名读音' : '拼出这个英文单词'}</p>

          <div className="spell-input">
            <span className={result === 'correct' ? 'ok' : result === 'wrong' ? 'bad' : ''}>
              {typed || '…'}
            </span>
            {typed && <button className="icon-btn" onClick={undo}>⌫</button>}
          </div>

          {mode === 'tiles' ? (
            <div className="spell-tiles">
              {tiles.map((tile, i) => (
                <button key={`${tile}-${i}`} onClick={() => useTile(tile, i)}>{tile}</button>
              ))}
            </div>
          ) : (
            <input
              className="spell-keyboard"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !result) submit() }}
              placeholder="在这里输入…"
            />
          )}

          {result ? (
            <div className="spell-result">
              <p className={result === 'correct' ? 'ok' : 'bad'}>
                {result === 'correct' ? '正确' : `不对，答案是「${prompt.target}」`}
              </p>
              <div className="row">
                {result === 'wrong' && <button onClick={() => { setTyped(prompt.target); setResult('correct') }}>标记为记住</button>}
                <button onClick={next}>{index + 1 >= eligible.length ? '完成' : '下一张'}</button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button onClick={submit} disabled={!typed}>检查</button>
              <button onClick={() => { setSkipped((s) => [...s, card.id]); next() }}>跳过</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
