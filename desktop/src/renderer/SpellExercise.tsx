import { useRef, useState } from 'react'
import type { Card } from '../shared/types'
import { buildSpellTiles, isSpellCorrect, spellPrompt } from '../shared/spelling'
import type { AppSettings } from '../shared/settings'
import { RichText } from './components'
import { playCard } from './audio'

/** Shared by free practice and scheduled spelling; copying a correction is never a pass. */
export function SpellExercise({ card, settings, onWrong, onCorrected, onPass }: {
  card: Card; settings: AppSettings
  onWrong: () => void
  onCorrected: () => void | Promise<void>
  onPass: (usedHint: boolean, easy: boolean) => void | Promise<void>
}) {
  const prompt = spellPrompt(card)!
  const [typed, setTyped] = useState('')
  const [tiles, setTiles] = useState(() => buildSpellTiles(prompt.target, []))
  const [correction, setCorrection] = useState(false)
  const [correct, setCorrect] = useState(false)
  const [hint, setHint] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [mode, setMode] = useState(settings.spellInputMode === 'auto' ? (prompt.isJapanese ? 'tiles' : 'keyboard') : settings.spellInputMode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  function reset() { setTyped(''); setTiles(buildSpellTiles(prompt.target, [])) }
  function wrong() {
    onWrong(); setCorrection(true); setCorrect(false); reset(); setError('请照着正确答案重新拼写，之后会隔开其他词回测。')
  }
  async function finish(easy = false) {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try { if (correction) await onCorrected(); else await onPass(hint, easy) }
    catch (e) { setError(String(e)); lock.current = false; setBusy(false) }
  }
  function check() {
    if (busy) return
    if (correct) { void finish(); return }
    if (!isSpellCorrect(typed, prompt.target)) {
      if (!correction) wrong()
      else setError('还没有拼对，请对照正确答案再试一次。')
    } else if (correction) { void finish() }
    else setCorrect(true)
  }
  return <div className="spell-card">
    <div className="spell-meaning"><RichText text={prompt.meaning} /></div>
    <p>{prompt.isJapanese ? '写出假名读音' : '拼出英文单词'}</p>
    <div className="row">
      <button disabled={busy} onClick={() => { if (!correction) setHint(true); void playCard(card).catch((e) => setError(String(e))) }}>朗读提示</button>
      {settings.spellShowKanjiHint && prompt.kanjiHint && <button disabled={busy} onClick={() => { setHint(true); setShowHint(true) }}>汉字提示</button>}
      <button disabled={busy || correct} onClick={() => { setMode(mode === 'tiles' ? 'keyboard' : 'tiles'); reset() }}>{mode === 'tiles' ? '改用键盘' : '改用拼块'}</button>
    </div>
    {showHint && <p>提示：<RichText text={prompt.kanjiHint!} /></p>}
    {correction && <p><strong>正确拼写：{prompt.target}</strong></p>}
    {mode === 'keyboard' ? <input className="spell-keyboard" autoFocus disabled={correct || busy} value={typed}
      onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); check() } }} placeholder="输入拼写…" /> : <>
      <p className="spell-input">{typed || '…'}</p>
      <div className="spell-tiles">{tiles.map((tile, i) => <button key={i} disabled={correct || busy} onClick={() => { setTyped(typed + tile); setTiles(tiles.filter((_, at) => at !== i)) }}>{tile}</button>)}</div>
      <button disabled={!typed || correct || busy} onClick={() => { const chars = [...typed]; const last = chars.pop()!; setTyped(chars.join('')); setTiles([...tiles, last]) }}>退格</button>
    </>}
    {error && <p role="status">{error}</p>}
    {correct && <p>{hint ? '提示后拼对，稍后还会无提示回测。' : '拼写正确'}</p>}
    <div className="row">
      <button disabled={busy || (!typed && !correct)} onClick={check}>{correction ? '确认纠错' : correct ? '继续（记得）' : '检查'}</button>
      {correct && !hint && <button disabled={busy} onClick={() => void finish(true)}>很熟</button>}
      {!correct && !correction && <button disabled={busy} onClick={wrong}>不会，看答案</button>}
    </div>
  </div>
}
