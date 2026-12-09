import type { ScreenProps } from '../model'
import { Empty, RichText, Section } from '../components'
import { todayStudied } from '../../shared/libraryOps'
import { studyDay } from '../../shared/types'

export function TodayScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'today') return null
  const lib = ctx.library
  const day = studyDay(Date.now())
  const ids = route.deckIds ? new Set(route.deckIds) : undefined
  const { learned, reviewed } = todayStudied(lib, day, ids)
  const title = route.title ?? '今日已学'

  return (
    <div className="page today-page">
      <div className="page-head">
        <div>
          <button className="link" onClick={() => ctx.back()}>← 返回</button>
          <h1>{title}</h1>
          <p className="muted">今天共 {learned.length + reviewed.length} 张 · 新学 {learned.length} · 复习 {reviewed.length}</p>
        </div>
      </div>

      {!learned.length && !reviewed.length && <Empty>今天还没有学习记录。</Empty>}

      <Section title={`新学（${learned.length}）`}>
        <CardList ids={learned.map((c) => c.id)} ctx={ctx} />
      </Section>
      <Section title={`复习（${reviewed.length}）`}>
        <CardList ids={reviewed.map((c) => c.id)} ctx={ctx} />
      </Section>
      <p className="hint">按本机日期统计；跨设备同步后，手机上今天已学的卡片也会显示在这里。</p>
    </div>
  )
}

function CardList({ ids, ctx }: { ids: string[]; ctx: import('../model').AppContext }) {
  if (!ids.length) return <Empty>无</Empty>
  return (
    <ul className="item-list compact">
      {ids.map((id) => {
        const card = ctx.library.cards.find((c) => c.id === id)
        if (!card) return null
        const deck = ctx.library.decks.find((d) => d.id === card.deckId)
        return (
          <li key={id} className="item-row">
            <button className="item-main" onClick={() => ctx.go({ kind: 'editCard', deckId: card.deckId, cardId: card.id })}>
              <RichText text={card.front} className="card-front" />
              <span className="muted">{deck?.name ?? card.deckId} · {card.review.reps} 次</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
