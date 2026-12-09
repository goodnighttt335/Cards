import { useState } from 'react'
import type { ScreenProps } from '../model'
import { CardDetailModal, Empty, Field, RichText, Section } from '../components'
import { searchLibrary, DEFAULT_SEARCH_SCOPE, type SearchScope } from '../../shared/libraryOps'
import { SpeakButton } from '../SpeakButton'

export function SearchScreen({ ctx }: ScreenProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>(DEFAULT_SEARCH_SCOPE)
  const [detailCardId, setDetailCardId] = useState<string | null>(null)
  const results = searchLibrary(ctx.library, query, scope)
  const detailCard = detailCardId ? ctx.library.cards.find((c) => c.id === detailCardId) : null
  const detailDeck = detailCard ? ctx.library.decks.find((d) => d.id === detailCard.deckId) : null

  return (
    <div className="page search-page">
      <div className="page-head">
        <div>
          <h1>搜索</h1>
          <p className="muted">同时搜索文件夹、牌组名和卡片正反面</p>
        </div>
      </div>

      <Field label="关键词">
        <input autoFocus className="search-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="输入词语…" />
      </Field>

      <div className="filter-bar">
        {([
          ['fronts', '正面'], ['backs', '背面'], ['decks', '牌组名'], ['folders', '文件夹名'],
        ] as const).map(([key, label]) => (
          <label key={key}>
            <input type="checkbox" checked={scope[key]} onChange={(e) => setScope((s) => ({ ...s, [key]: e.target.checked }))} />
            {label}
          </label>
        ))}
      </div>

      {query.trim() && !results.folders.length && !results.decks.length && !results.cards.length && (
        <Empty>没有找到匹配内容。</Empty>
      )}

      {!!results.folders.length && (
        <Section title="文件夹">
          <ul className="item-list compact">
            {results.folders.map((f) => (
              <li key={f.id}><button className="item-main" onClick={() => ctx.go({ kind: 'folder', id: f.id })}>📁 {f.name}</button></li>
            ))}
          </ul>
        </Section>
      )}
      {!!results.decks.length && (
        <Section title="牌组">
          <ul className="item-list compact">
            {results.decks.map((d) => (
              <li key={d.id}><button className="item-main" onClick={() => ctx.go({ kind: 'deck', id: d.id })}>{d.name}</button></li>
            ))}
          </ul>
        </Section>
      )}
      {!!results.cards.length && (
        <Section title={`卡片（最多 200 张，当前 ${results.cards.length}）`}>
          <ul className="item-list compact">
            {results.cards.map((c) => (
              <li key={c.id} className="item-row">
                <button className="item-main" onClick={() => setDetailCardId(c.id)}>
                  <RichText text={c.front} className="card-front" />
                  <RichText text={c.back} className="muted" />
                </button>
                <SpeakButton card={c} />
              </li>
            ))}
          </ul>
        </Section>
      )}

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
