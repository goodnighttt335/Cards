import { englishContent } from '../../shared/cardContent'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ScreenProps } from '../model'
import { BackButton, Empty, RichText } from '../components'
import { Fsrs, Rating } from '../../shared/fsrs'
import { ALL_FILTERS, buildStudyTasks, practiceCards, remainingNewCards, sessionNewLimit, type PracticeFilter } from '../../shared/libraryOps'
import { dailyNewLimitFor } from '../../shared/settings'
import { newCardsStudiedOn, studyDay, type Card } from '../../shared/types'
import { continueSection, recognitionRated, spellingCorrected, spellingFailed, spellingPassed, startSession, type LearningSession, type Transition } from '../../shared/session'
import { insertUnlockedTask, reshuffleStudyQueue } from '../../shared/learning'
import { spellPrompt } from '../../shared/spelling'
import { SectionSummary } from '../SectionSummary'
import { SpellExercise } from '../SpellExercise'
import { playCard, stopSpeech } from '../audio'
import { SpeakButton } from '../SpeakButton'

export function StudyScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'study') return null
  const { deckIds, title, filters, cardIds, practice } = route
  const ids = new Set(deckIds)
  function buildQueue() {
    const lib = ctx.library, now = Date.now()
    if (cardIds || practice) {
      const list = cardIds ?? practiceCards(lib, ids, filters ?? ALL_FILTERS, now).map((c) => c.id)
      return list.filter((id) => lib.cards.some((c) => c.id === id)).map((cardId) => ({ cardId, kind: 'recognition' as const }))
    }
    const limit = sessionNewLimit(lib, dailyNewLimitFor(ctx.settings, deckIds[0] ?? ''), studyDay(now), ids)
    return buildStudyTasks(lib, ids, now, limit, filters ?? ALL_FILTERS, ctx.settings.shuffle)
  }
  const fsrs = useMemo(() => new Fsrs(), [])
  const [session, setSession] = useState(() => startSession(buildQueue()))
  const latest = useRef(session); latest.current = session
  const [turn, setTurn] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [activeFilters, setActiveFilters] = useState<PracticeFilter>(filters ?? ALL_FILTERS)
  const [audioHint, setAudioHint] = useState('')
  const [saving, setSaving] = useState(false)
  const lock = useRef(false)
  const task = session.queue[0]
  const card = task && ctx.library.cards.find((c) => c.id === task.cardId)
  function advance(next: LearningSession) {
    latest.current = next; setSession(next); setRevealed(false); setTurn((n) => n + 1)
  }
  function restart() {
    const nextQueue = (cardIds || practice)
      ? shuffle(session.queue)
      : reshuffleStudyQueue(ctx.library, session.queue, Date.now())
    advance({ ...session, queue: nextQueue })
  }
  function applyFilters() {
    const list = practiceCards(ctx.library, ids, activeFilters, Date.now()).map((c) => ({ cardId: c.id, kind: 'recognition' as const }))
    advance(startSession(ctx.settings.shuffle ? shuffle(list) : list)); setFiltersOpen(false)
  }
  useEffect(() => {
    setAudioHint('')
    if (ctx.route === route && revealed && card && task?.kind === 'recognition' && ctx.settings.autoPlayAudio) {
      void playCard(card).catch((e) => setAudioHint(String(e)))
    }
    return () => stopSpeech()
  }, [card?.id, task?.kind, revealed, ctx.settings.autoPlayAudio, ctx.route])
  useEffect(() => {
    if (task && (!card || (task.kind === 'spelling' && !spellPrompt(card)))) {
      const queue = session.queue.slice(1)
      advance({ ...session, queue, paused: !queue.length })
    }
  }, [card?.id, task?.kind, turn])
  async function commit(transition: Transition, outcome: Rating) {
    if (!card || !task || lock.current) return
    lock.current = true; setSaving(true)
    try {
      let next = transition.session
      if (!practice) {
        const updated = await ctx.completeTask(task, transition.rating, outcome)
        const queue = task.kind === 'recognition'
          ? insertUnlockedTask(next.queue, card, updated.cards.find((c) => c.id === card.id), Date.now()) : next.queue
        next = { ...next, queue }
      }
      advance(next)
    } catch (e) { ctx.setInfo(`保存学习进度失败：${e}`); throw e }
    finally { lock.current = false; setSaving(false) }
  }
  async function rate(rating: Rating) {
    if (!card || lock.current) return
    try { await commit(recognitionRated(latest.current, rating), rating) } catch { /* Keep current card for retry. */ }
  }
  useEffect(() => () => {
    if (practice) return
    const state = latest.current
    for (const t of state.queue) {
      const a = state.attempts[`${t.cardId}:${t.kind}`]
      if (t.kind === 'spelling' && a?.failures && !a.submitted) {
        void ctx.completeTask(t, Rating.AGAIN, Rating.AGAIN).catch((e) => ctx.setInfo(`保存默写进度失败：${e}`))
      }
    }
  }, [])
  async function leave() {
    if (lock.current) return
    lock.current = true; setSaving(true)
    try {
      if (!practice) {
        for (const t of session.queue) {
          const a = session.attempts[`${t.cardId}:${t.kind}`]
          if (t.kind === 'spelling' && a?.failures && !a.submitted) {
            await ctx.completeTask(t, Rating.AGAIN, Rating.AGAIN)
            latest.current = { ...latest.current, attempts: { ...latest.current.attempts, [`${t.cardId}:${t.kind}`]: { ...a, submitted: true } } }
          }
        }
      }
      ctx.back()
    } catch (e) { ctx.setInfo(`保存学习进度失败：${e}`) }
    finally { lock.current = false; setSaving(false) }
  }
  return <div className="page study-page">
    <div className="page-head"><div><BackButton onClick={() => void leave()} /><h1>{title}{practice ? ' · 自由练习' : ''}</h1>
      <p className="muted">剩余 {session.queue.length} 项{task?.kind === 'spelling' ? ' · 默写' : ' · 认词'}</p></div>
      <div className="page-actions">
        {practice && <button onClick={() => setFiltersOpen(!filtersOpen)}>筛选</button>}
        {ctx.settings.showShuffleButton && <button disabled={saving} onClick={restart}>重排</button>}
        {card && task.kind === 'recognition' && <button disabled={saving} onClick={() => ctx.go({ kind: 'editCard', deckId: card.deckId, cardId: card.id })}>编辑</button>}
        {card && <button disabled={saving} className="icon-btn" title="星标" onClick={() => ctx.toggleStar(card.id)}>{card.starred ? '★' : '☆'}</button>}
      </div>
    </div>
    {filtersOpen && <div className="filter-bar">{(['due', 'new', 'starred'] as const).map((key) => <label key={key}>
      <input type="checkbox" checked={activeFilters[key]} onChange={(e) => setActiveFilters((f) => ({ ...f, [key]: e.target.checked }))} />
      {key === 'due' ? '到期' : key === 'new' ? '新卡' : '收藏'}</label>)}<button onClick={applyFilters}>应用</button></div>}
    {session.paused ? (() => {
      const now = Date.now(), day = studyDay(now)
      const targetTotal = deckIds.reduce((sum, id) => sum + dailyNewLimitFor(ctx.settings, id), 0)
      const newRemaining = remainingNewCards(ctx.library, targetTotal, day, ids)
      const studiedToday = newCardsStudiedOn(ctx.library, day, ids)
      const goalReached = !practice && targetTotal > 0 && newRemaining === 0
      const nextBatch = session.queue.length === 0 && !practice ? buildQueue().length : 0
      return (
        <SectionSummary
          section={session.section}
          remaining={session.queue.length}
          onContinue={() => advance(continueSection(session))}
          onDone={() => void leave()}
          titleOverride={session.queue.length === 0 && goalReached ? '今日目标已达成 ✓' : undefined}
          extraNote={session.queue.length === 0 && goalReached
            ? nextBatch > 0
              ? `今日新学已达标（${studiedToday}/${targetTotal} 张），是否继续加学下一批？`
              : `今日新学已达标（${studiedToday}/${targetTotal} 张）。`
            : undefined}
          moreLabel={session.queue.length === 0 && nextBatch > 0
            ? goalReached ? `继续加学下一批 · ${nextBatch}` : `继续学习 · ${nextBatch}`
            : undefined}
          onMore={session.queue.length === 0 && nextBatch > 0 ? restart : undefined}
        />
      )
    })() : !card ?
      <Empty>当前没有待学任务。</Empty> : task.kind === 'spelling' ?
      <SpellExercise key={turn} card={card} settings={ctx.settings}
        onWrong={() => { const next = spellingFailed(latest.current); latest.current = next; setSession(next) }}
        onCorrected={() => commit(spellingCorrected(latest.current), Rating.AGAIN)}
        onPass={(hint, easy) => { const result = spellingPassed(latest.current, hint, easy); return commit(result, result.rating ?? Rating.GOOD) }} /> :
      <CardView card={card} revealed={revealed} onReveal={() => setRevealed(true)} fsrs={fsrs} onRate={rate} settings={ctx.settings} />}
    {audioHint && <p className="hint-line">{audioHint}</p>}
  </div>
}

function CardView({
  card,
  revealed,
  onReveal,
  fsrs,
  onRate,
  settings,
}: {
  card: Card
  revealed: boolean
  onReveal: () => void
  fsrs: Fsrs
  onRate: (rating: Rating) => void
  settings: { frontSize: string; backSize: string; leftAlignCards: boolean }
}) {
  const size = (s: string) => s === 'large' ? '28px' : s === 'small' ? '19px' : '24px'
  return (
    <div className={`study-card ${settings.leftAlignCards ? 'left' : ''}`} onClick={() => !revealed && onReveal()}>
      <div className="study-scroll" role="region" aria-label="卡片内容" tabIndex={0}>
      <div className="card-face" style={{ fontSize: size(settings.frontSize) }}>
        <RichText text={card.front} />
        <SpeakButton card={card} className="card-speak" />
      </div>
      {revealed && (
        <div className="card-face back" style={{ fontSize: size(settings.backSize) }}>
          <StudyAnswer card={card} />
        </div>
      )}
      </div>
      {!revealed ? (
        <button className="reveal" onClick={(e) => { e.stopPropagation(); onReveal() }}>显示答案</button>
      ) : (
        <div className="ratings">
          {([
            [Rating.AGAIN, '重来'],
            [Rating.HARD, '困难'],
            [Rating.GOOD, '记得'],
            [Rating.EASY, '很熟'],
          ] as const).map(([rating, label]) => (
            <button key={rating} onClick={(e) => { e.stopPropagation(); onRate(rating) }}>
              {label}
              <small>{fsrs.previewLabel(card.review, rating, Date.now())}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function StudyAnswer({ card }: { card: Card }) {
  const content = englishContent(card)
  if (!content) return <RichText text={card.back} />
  return <div className="english-answer">
    {content.metadata && <div className="english-metadata"><RichText text={content.metadata} /></div>}
    <div className="english-meaning"><RichText text={content.meaning} /></div>
    {content.definitions.length > 0 && <details className="english-definitions">
      <summary>英文释义 · {content.definitions.length} 条</summary>
      <ol>{content.definitions.map((line, i) => <li key={i}><RichText text={line} /></li>)}</ol>
    </details>}
    {content.examples.length > 0 && <section className="english-examples" aria-label="例句">
      <h2>例句</h2>
      {content.examples.map((line, i) => <p key={i} className="english-example"><RichText text={line} /></p>)}
    </section>}
  </div>
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
