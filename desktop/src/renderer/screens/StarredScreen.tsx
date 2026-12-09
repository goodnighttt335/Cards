import { useState } from 'react'
import type { ScreenProps } from '../model'
import { CardDetailModal, Empty, RichText, Section } from '../components'
import { starredCards } from '../../shared/libraryOps'
import { SpeakButton } from '../SpeakButton'

export function StarredScreen({ ctx }: ScreenProps) {
  const lib = ctx.library
  const cards = starredCards(lib)
  const ids = cards.map((c) => c.id)
  const [detailCardId, setDetailCardId] = useState<string | null>(null)
  const detailCard = detailCardId ? lib.cards.find((c) => c.id === detailCardId) : null
  const detailDeck = detailCard ? lib.decks.find((d) => d.id === detailCard.deckId) : null

  return (
    <div className="page starred-page">
      <div className="page-head">
        <div>
          <h1>收藏</h1>
          <p className="muted">共 {cards.length} 张星标卡片</p>
        </div>
        <div className="page-actions">
          {cards.length > 0 && (
            <>
              <button onClick={() => ctx.go({ kind: 'study', deckIds: [...new Set(cards.map((c) => c.deckId))], cardIds: ids, title: '收藏 · 练习', practice: true, filters: { due: false, new: false, starred: false } })}>练习</button>
              <button onClick={() => ctx.go({ kind: 'spell', cardIds: ids, title: '收藏 · 拼写' })}>拼写自测</button>
            </>
          )}
        </div>
      </div>

      <Section title="星标卡片">
        {!cards.length ? (
          <Empty>还没有星标卡片。在学习或卡片列表里点 ☆ 收藏。</Empty>
        ) : (
          <ul className="item-list">
            {cards.map((c) => {
              const deck = lib.decks.find((d) => d.id === c.deckId)
              return (
                <li key={c.id} className="item-row">
                  <button className="item-main" onClick={() => setDetailCardId(c.id)}>
                    <RichText text={c.front} className="card-front" />
                    <RichText text={c.back} className="muted" />
                    <span className="muted">{deck?.name ?? c.deckId}</span>
                  </button>
                  <div className="item-tools">
                    <SpeakButton card={c} />
                    <button className="icon-btn" title="取消星标" onClick={() => ctx.toggleStar(c.id)}>★</button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      {detailCard && (
        <CardDetailModal
          card={detailCard}
          deckName={detailDeck?.name ?? detailCard.deckId}
          onToggleStar={() => ctx.toggleStar(detailCard.id)}
          onEdit={() => {
            setDetailCardId(null)
            ctx.go({ kind: 'editCard', deckId: detailCard.deckId, cardId: detailCard.id })
          }}
          onClose={() => setDetailCardId(null)}
        />
      )}
    </div>
  )
}
