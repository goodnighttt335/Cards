import { useState } from 'react'
import type { ScreenProps } from '../model'
import { Empty, Modal, RichText, Section } from '../components'
import { todayStudied } from '../../shared/libraryOps'
import { studyDay } from '../../shared/types'
import { SpeakButton } from '../SpeakButton'

export function TodayScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'today') return null
  const lib = ctx.library
  const day = studyDay(Date.now())
  const ids = route.deckIds ? new Set(route.deckIds) : undefined
  const { learned, reviewed } = todayStudied(lib, day, ids)
  const title = route.title ?? '今日已学'
  const [detailCardId, setDetailCardId] = useState<string | null>(null)
  const detailCard = detailCardId ? lib.cards.find((c) => c.id === detailCardId) : null
  const detailDeck = detailCard ? lib.decks.find((d) => d.id === detailCard.deckId) : null

  function editCard(cardId: string) {
    const card = lib.cards.find((c) => c.id === cardId)
    if (!card) return
    setDetailCardId(null)
    ctx.go({ kind: 'editCard', deckId: card.deckId, cardId: card.id })
  }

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
        <CardList ids={learned.map((c) => c.id)} ctx={ctx} onReview={setDetailCardId} onEdit={editCard} />
      </Section>
      <Section title={`复习（${reviewed.length}）`}>
        <CardList ids={reviewed.map((c) => c.id)} ctx={ctx} onReview={setDetailCardId} onEdit={editCard} />
      </Section>
      <p className="hint">按本机日期统计；跨设备同步后，手机上今天已学的卡片也会显示在这里。</p>

      {detailCard && (
        <Modal
          title="卡片回顾"
          onClose={() => setDetailCardId(null)}
          actions={
            <>
              <button onClick={() => ctx.toggleStar(detailCard.id)}>{detailCard.starred ? '★ 取消收藏' : '☆ 收藏'}</button>
              <button onClick={() => editCard(detailCard.id)}>编辑</button>
              <button className="active" onClick={() => setDetailCardId(null)}>关闭</button>
            </>
          }
        >
          <div className="card-detail">
            <div className="card-detail-meta muted">{detailDeck?.name ?? detailCard.deckId} · 今天复习 {detailCard.review.reps} 次</div>
            <div className="card-detail-front"><RichText text={detailCard.front} /><SpeakButton card={detailCard} /></div>
            <div className="card-detail-back"><RichText text={detailCard.back} /></div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function CardList({
  ids,
  ctx,
  onReview,
  onEdit,
}: {
  ids: string[]
  ctx: import('../model').AppContext
  onReview: (cardId: string) => void
  onEdit: (cardId: string) => void
}) {
  if (!ids.length) return <Empty>无</Empty>
  return (
    <ul className="item-list compact">
      {ids.map((id) => {
        const card = ctx.library.cards.find((c) => c.id === id)
        if (!card) return null
        const deck = ctx.library.decks.find((d) => d.id === card.deckId)
        return (
          <li key={id} className="item-row">
            <button className="item-main" onClick={() => onReview(card.id)} title="查看卡片">
              <RichText text={card.front} className="card-front" />
              <span className="muted">{deck?.name ?? card.deckId} · {card.review.reps} 次</span>
            </button>
            <div className="item-tools">
              <SpeakButton card={card} />
              <button className="icon-btn" title="编辑卡片" aria-label={`编辑卡片 ${card.front}`} onClick={() => onEdit(card.id)}>→</button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
