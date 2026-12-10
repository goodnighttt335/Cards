import { useEffect, useRef, useState } from 'react'
import type { Card } from '../shared/types'
import { buildSpellTiles, isSpellCorrect, spellPrompt } from '../shared/spelling'
import type { AppSettings } from '../shared/settings'
import { RichText } from './components'
import { playCard, stopSpeech } from './audio'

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
  const [answerVisible, setAnswerVisible] = useState(false)
  const [correct, setCorrect] = useState(false)
  const [hint, setHint] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [mode, setMode] = useState(settings.spellInputMode === 'auto' ? (prompt.isJapanese ? 'tiles' : 'keyboard') : settings.spellInputMode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const pronounced = useRef(false)
  useEffect(() => () => stopSpeech(), [])
  function success() {
    setCorrect(true); setError('')
    if (!pronounced.current) {
      pronounced.current = true
      void playCard(card, setError).catch((e) => setError(String(e)))
    }
  }

  function beginInput(value: string) {
    setTyped(value)
    if (value.length > 0) { setAnswerVisible(false); setShowHint(false) }
  }
  function reset() { setTyped(''); setTiles(buildSpellTiles(prompt.target, [])) }
  function wrong() {
    onWrong(); setCorrection(true); setAnswerVisible(true); setShowHint(false); setCorrect(false); reset()
    setError('先记住正确拼写，开始作答后答案会隐藏；纠错完成后还会延迟回测。')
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
      else { setAnswerVisible(true); setError('还没有拼对，请再记一次；继续输入后答案会隐藏。') }
    } else success()
  }

  return (
    <div className="spell-card">
      <div className="spell-meaning"><RichText text={prompt.meaning} /></div>
      <p className="muted spell-sub">{prompt.isJapanese ? '写出假名读音' : '拼出英文单词'}</p>

      <div className="spell-tools">
        <button disabled={busy} onClick={() => { if (!correct && !correction) setHint(true); void playCard(card).catch((e) => setError(String(e))) }}>朗读</button>
        {settings.spellShowKanjiHint && prompt.kanjiHint && (
          <button className={showHint ? 'active' : ''} disabled={busy} onClick={() => { setHint(true); setShowHint(true) }}>汉字提示</button>
        )}
        <button disabled={busy || correct} onClick={() => { setMode(mode === 'tiles' ? 'keyboard' : 'tiles'); reset() }}>
          {mode === 'tiles' ? '改用键盘' : '改用拼块'}
        </button>
      </div>

      {showHint && prompt.kanjiHint && <p className="spell-hint">提示：<RichText text={prompt.kanjiHint} /></p>}

      {(correction || correct) && (
        <div className={`spell-feedback ${correction ? 'bad-box' : 'ok-box'}`} role="status">
          {correction && !correct ? (
            <>
              <div className="spell-target">{answerVisible ? `正确拼写：${prompt.target}` : '答案已隐藏，请凭记忆拼写'}</div>
              {!answerVisible && <button type="button" disabled={busy} onClick={() => setAnswerVisible(true)}>再看答案</button>}
              {error && <div className="muted">{error}</div>}
            </>
          ) : (
            <div className="ok">{correction ? '✓ 纠错完成，稍后回测' : hint ? '✓ 提示后拼对（稍后无提示回测）' : '✓ 拼写正确'}</div>
          )}
        </div>
      )}

      {mode === 'keyboard' ? (
        <>
          <input
            className="spell-keyboard"
            autoFocus
            disabled={correct || busy}
            value={typed}
            onChange={(e) => beginInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); check() } }}
            placeholder="输入拼写（回车检查）…"
          />

        </>
      ) : (
        <>
          <div className="spell-input">
            <div className="spell-slot-items">
              {!typed ? <span className="muted">点击下方拼块</span> : [...typed].map((ch, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="spell-picked-chip"
                  disabled={correct || busy}
                  onClick={() => {
                    const chars = [...typed]
                    const [removed] = chars.splice(idx, 1)
                    setTyped(chars.join(''))
                    setTiles([...tiles, removed])
                  }}
                >
                  {ch}
                </button>
              ))}
            </div>
            {typed && !correct && (
              <button
                type="button"
                className="icon-btn"
                title="退格"
                disabled={busy}
                onClick={() => {
                  const chars = [...typed]
                  const last = chars.pop()!
                  setTyped(chars.join(''))
                  setTiles([...tiles, last])
                }}
              >
                ⌫
              </button>
            )}
          </div>
          <div className="spell-tiles">
            {tiles.map((tile, i) => (
              <button key={i} disabled={correct || busy} onClick={() => { beginInput(typed + tile); setTiles(tiles.filter((_, at) => at !== i)) }}>
                {tile}
              </button>
            ))}
          </div>
        </>
      )}

      {error && (!correction || correct) && <p className="error" role="status">{error}</p>}
      <div className="spell-actions">
        {!correct && !correction && <button disabled={busy} onClick={wrong}>不会，看答案</button>}
        {correct && !correction && !hint && <button disabled={busy} onClick={() => void finish(true)}>很熟</button>}
        <button className="active" disabled={busy || (!typed && !correct)} onClick={check}>
          {correct ? (correction ? '稍后回测' : hint ? '下一题' : '下一题（记得）') : correction ? '确认纠错' : '检查'}
        </button>
      </div>
    </div>
  )
}
