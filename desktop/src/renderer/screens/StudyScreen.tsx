import { useEffect, useMemo, useState } from 'react'
import type { ScreenProps } from '../model'
import { BackButton, Empty, RichText } from '../components'
import { Fsrs, Rating } from '../../shared/fsrs'
import {
  ALL_FILTERS,
  practiceCards,
  studyQueueWithFilters,
  type PracticeFilter,
} from '../../shared/libraryOps'
import { requeueAgain } from '../../shared/types'
import { sessionNewLimit } from '../../shared/libraryOps'
import { dailyNewLimitFor } from '../../shared/settings'
import { studyDay, type Card } from '../../shared/types'
import { playCard, stopSpeech } from '../audio'
import { SpeakButton } from '../SpeakButton'

export function StudyScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'study') return null
  const { deckIds, title, filters, cardIds, practice } = route
  const ids = new Set(deckIds)
  const lib = ctx.library
  const now = Date.now()
  const fsrs = useMemo(() => new Fsrs(), [])
  const [queue, setQueue] = useState<string[]>(() => buildQueue())
  const [total, setTotal] = useState(() => queue.length)
  const [revealed, setRevealed] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [activeFilters, setActiveFilters] = useState<PracticeFilter>(filters ?? ALL_FILTERS)
  const [audioHint, setAudioHint] = useState('')

  function buildQueue(): string[] {
    if (cardIds) return cardIds
    const limit = sessionNewLimit(lib, dailyNewLimitFor(ctx.settings, deckIds[0] ?? ''), studyDay(now), ids)
    return studyQueueWithFilters(lib, ids, now, limit, filters ?? ALL_FILTERS, ctx.settings.shuffle).map((c) => c.id)
  }

  function restart() {
    const next = buildQueue()
    setQueue(next)
    setTotal(next.length)
    setRevealed(false)
  }

  function applyFilters() {
    const cards = practiceCards(lib, ids, activeFilters, now)
    const list = cards.map((c) => c.id)
    setQueue(ctx.settings.shuffle ? shuffle(list) : list)
    setTotal(list.length)
    setRevealed(false)
    setFiltersOpen(false)
  }

  const currentId = queue[0]
  const card = currentId ? lib.cards.find((c) => c.id === currentId) : undefined

  useEffect(() => {
    setAudioHint('')
    if (revealed && card && ctx.settings.autoPlayAudio) {
      void playCard(card).catch((e) => setAudioHint(e instanceof Error ? e.message : String(e)))
    }
    return () => stopSpeech()
  }, [card?.id, revealed, ctx.settings.autoPlayAudio])

  async function rate(rating: Rating) {
    if (!card) return
    await ctx.rateCard(card.id, rating)
    if (rating === Rating.AGAIN) setQueue((q) => requeueAgain(q.slice(1), card.id))
    else setQueue((q) => q.slice(1))
    setRevealed(false)
  }

  return (
    <div className="page study-page">
      <div className="page-head">
        <div>
          <BackButton onClick={() => ctx.back()} />
          <h1>{title}{practice ? ' · 练习' : ''}</h1>
          <p className="muted">{queue.length}/{total} 待学</p>
        </div>
        <div className="page-actions">
          {practice && <button onClick={() => setFiltersOpen(!filtersOpen)}>筛选</button>}
          {ctx.settings.showShuffleButton && <button onClick={restart}>重排</button>}
          {card && <button onClick={() => ctx.go({ kind: 'editCard', deckId: card.deckId, cardId: card.id })}>编辑</button>}
          {card && <button className="icon-btn" title="星标" onClick={() => ctx.toggleStar(card.id)}>{card.starred ? '★' : '☆'}</button>}
        </div>
      </div>

      {filtersOpen && (
        <div className="filter-bar">
          {(['due', 'new', 'starred'] as const).map((key) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={activeFilters[key]}
                onChange={(e) => setActiveFilters((f) => ({ ...f, [key]: e.target.checked }))}
              />
              {key === 'due' ? '到期' : key === 'new' ? '新卡' : '收藏'}
            </label>
          ))}
          <button onClick={applyFilters}>应用</button>
          <button onClick={() => { setActiveFilters(ALL_FILTERS); setFiltersOpen(false); restart() }}>全部</button>
        </div>
      )}

      {ctx.settings.showTipsButton && !ctx.settings.seenStudyTips && (
        <p className="hint-line">点卡片或「显示答案」翻面，再选 重来 / 困难 / 记得 / 很熟。按钮下方是 FSRS 预览的下次间隔。</p>
      )}

      {!card ? (
        <Empty>这一轮完成了，可以同步进度或换个筛选条件继续。</Empty>
      ) : (
        <CardView card={card} revealed={revealed} onReveal={() => setRevealed(true)} fsrs={fsrs} onRate={rate} settings={ctx.settings} />
      )}
      {audioHint && <p className="hint-line audio-hint">{audioHint}</p>}
    </div>
  )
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
      <div className="card-face" style={{ fontSize: size(settings.frontSize) }}>
        <RichText text={card.front} />
        <SpeakButton card={card} className="card-speak" />
      </div>
      {revealed && (
        <div className="card-face back" style={{ fontSize: size(settings.backSize) }}>
          <RichText text={card.back} />
        </div>
      )}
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

function shuffle<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
