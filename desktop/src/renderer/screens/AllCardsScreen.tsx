import { useState } from 'react'
import type { ScreenProps } from '../model'
import { BackButton, CardDetailModal, Confirm, Empty, Field, Modal, RichText } from '../components'
import { deckOf } from '../../shared/libraryOps'
import { newId, NEW_REVIEW, type Card } from '../../shared/types'
import { VirtualCardList } from '../VirtualCardList'
import { SpeakButton } from '../SpeakButton'

export function AllCardsScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'allCards') return null
  const deckId = route.deckId
  const lib = ctx.library
  const deck = deckOf(lib, deckId)
  const cards = lib.cards.filter((c) => c.deckId === deckId)
  const [query, setQuery] = useState('')
  const [newCard, setNewCard] = useState(false)
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [detailCardId, setDetailCardId] = useState<string | null>(null)
  const detailCard = detailCardId ? lib.cards.find((c) => c.id === detailCardId) : null

  const shown = query.trim()
    ? cards.filter((c) => `${c.front}\n${c.back}`.toLowerCase().includes(query.trim().toLowerCase()))
    : cards

  function addCard() {
    if (!front.trim() || !back.trim()) return
    const card: Card = {
      id: newId(), deckId, front: front.trim(), back: back.trim(),
      review: { ...NEW_REVIEW }, starred: false,
    }
    ctx.updateLibrary((l) => ({ ...l, cards: [...l.cards, card] }))
    setFront('')
    setBack('')
    setNewCard(false)
  }

  return (
    <div className="page all-cards-page">
      <div className="page-head">
        <div>
          <BackButton onClick={() => ctx.back()} />
          <h1>{deck?.name ?? '全部卡片'}</h1>
          <p className="muted">共 {cards.length} 张</p>
        </div>
        <div className="page-actions">
          <input className="search-input" placeholder="筛选卡片…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button onClick={() => { setFront(''); setBack(''); setNewCard(true) }}>＋ 新卡片</button>
          <button onClick={() => ctx.exportDeck(deckId)}>导出牌组</button>
        </div>
      </div>

      {!shown.length ? (
        <Empty>{query ? '没有匹配的卡片' : '还没有卡片，点「＋ 新卡片」添加。'}</Empty>
      ) : (
        <VirtualCardList items={shown} itemKey={(c) => c.id}>
          {(c) => (
            <div className="item-row" role="listitem">
              <button className="item-main" onClick={() => setDetailCardId(c.id)}>
                <RichText text={c.front} className="card-front" />
                <RichText text={c.back} className="muted" />
              </button>
              <div className="item-tools">
                <SpeakButton card={c} />
                <button className="icon-btn" onClick={() => ctx.toggleStar(c.id)}>{c.starred ? '★' : '☆'}</button>
                <button className="icon-btn danger" onClick={() => setConfirmDelete(c.id)}>×</button>
              </div>
            </div>
          )}
        </VirtualCardList>
      )}

      {newCard && (
        <Modal title="新卡片" onClose={() => setNewCard(false)} actions={
          <><button onClick={() => setNewCard(false)}>取消</button><button onClick={addCard}>保存</button></>
        }>
          <Field label="正面"><textarea rows={3} value={front} onChange={(e) => setFront(e.target.value)} /></Field>
          <Field label="背面"><textarea rows={4} value={back} onChange={(e) => setBack(e.target.value)} /></Field>
          <p className="hint">可以用 **粗体** 和 *斜体*，第一行的假名读音会被拼写自测识别。</p>
        </Modal>
      )}

      {detailCard && (
        <CardDetailModal
          card={detailCard}
          deckName={deck?.name ?? detailCard.deckId}
          onToggleStar={() => ctx.toggleStar(detailCard.id)}
          onEdit={() => {
            setDetailCardId(null)
            ctx.go({ kind: 'editCard', deckId: detailCard.deckId, cardId: detailCard.id })
          }}
          onClose={() => setDetailCardId(null)}
        />
      )}

      {confirmDelete && (
        <Confirm message="确定删除这张卡片吗？" onCancel={() => setConfirmDelete(null)} onConfirm={() => {
          ctx.updateLibrary((l) => ({ ...l, cards: l.cards.filter((c) => c.id !== confirmDelete) }))
          setConfirmDelete(null)
        }} />
      )}
    </div>
  )
}
