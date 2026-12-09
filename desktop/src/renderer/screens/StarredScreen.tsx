import type { ScreenProps } from '../model'
import { Empty, RichText, Section } from '../components'
import { starredCards } from '../../shared/libraryOps'
import { SpeakButton } from '../SpeakButton'

export function StarredScreen({ ctx }: ScreenProps) {
  const lib = ctx.library
  const cards = starredCards(lib)
  const ids = cards.map((c) => c.id)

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
              <button onClick={() => ctx.go({ kind: 'study', deckIds: [...new Set(cards.map((c) => c.deckId))], cardIds: ids, title: '收藏 · 学习', filters: { due: false, new: false, starred: false } })}>学习</button>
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
                  <button className="item-main" onClick={() => ctx.go({ kind: 'editCard', deckId: c.deckId, cardId: c.id })}>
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
    </div>
  )
}
