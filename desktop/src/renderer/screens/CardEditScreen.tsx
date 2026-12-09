import { useState } from 'react'
import type { ScreenProps } from '../model'
import { BackButton, Confirm, Field, Section } from '../components'
import { NEW_REVIEW, newId, type Card } from '../../shared/types'
import { SpeakButton } from '../SpeakButton'

export function CardEditScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'editCard') return null
  const lib = ctx.library
  const card = route.cardId ? lib.cards.find((c) => c.id === route.cardId) : undefined
  const isNew = !card
  const [front, setFront] = useState(card?.front ?? '')
  const [back, setBack] = useState(card?.back ?? '')
  const [deckId, setDeckId] = useState(card?.deckId ?? route.deckId ?? lib.decks[0]?.id ?? '')
  const [starred, setStarred] = useState(card?.starred ?? false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')

  function save() {
    if (!front.trim() || !back.trim()) return setError('正面和背面都要填写')
    if (!deckId) return setError('请先新建一个牌组')
    const next: Card = {
      id: card?.id ?? newId(),
      deckId,
      front: front.trim(),
      back: back.trim(),
      review: card?.review ?? { ...NEW_REVIEW },
      spellReview: card?.spellReview,
      starred,
    }
    ctx.updateLibrary((l) => {
      const cards = isNew ? [...l.cards, next] : l.cards.map((c) => (c.id === next.id ? { ...next, review: c.review, spellReview: c.spellReview } : c))
      return { ...l, cards }
    })
    ctx.back()
  }

  return (
    <div className="page edit-page">
      <div className="page-head">
        <div>
          <BackButton onClick={() => ctx.back()} />
          <h1>{isNew ? '新卡片' : '编辑卡片'}</h1>
        </div>
        <div className="page-actions">
          {!isNew && <button className="danger" onClick={() => setConfirmDelete(true)}>删除</button>}
          <button onClick={save}>保存</button>
        </div>
      </div>

      <Section title="内容">
        <Field label="正面（问题）">
          <textarea rows={4} value={front} onChange={(e) => { setFront(e.target.value); setError('') }} placeholder="例：猫" />
        </Field>
        <Field label="背面（答案）">
          <textarea rows={5} value={back} onChange={(e) => { setBack(e.target.value); setError('') }} placeholder="例：ねこ / cat" />
        </Field>
        <div className="row">
          <SpeakButton card={{ id: card?.id ?? 'preview', deckId, front: front.trim(), back: back.trim(), review: card?.review ?? { ...NEW_REVIEW }, starred }} />
          <p className="hint">支持 **粗体** 和 *斜体*。日语卡片第一行写假名读音，默写会自动识别。</p>
        </div>
      </Section>

      <Section title="设置">
        <Field label="所属牌组">
          <select value={deckId} onChange={(e) => setDeckId(e.target.value)}>
            {lib.decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <label className="switch-row">
          <span>星标（收藏）</span>
          <input type="checkbox" checked={starred} onChange={(e) => setStarred(e.target.checked)} />
        </label>
      </Section>

      {!isNew && card && (
        <p className="hint">
          复习 {card.review.reps} 次 · 失误 {card.review.lapses} 次 · 稳定度 {card.review.stability.toFixed(2)}
          {' · '}下次到期 {new Date(card.review.due).toLocaleString()}
        </p>
      )}
      {error && <p className="error">{error}</p>}

      {confirmDelete && card && (
        <Confirm message="确定删除这张卡片吗？" onCancel={() => setConfirmDelete(false)} onConfirm={() => {
          ctx.updateLibrary((l) => ({ ...l, cards: l.cards.filter((c) => c.id !== card.id) }))
          setConfirmDelete(false)
          ctx.back()
        }} />
      )}
    </div>
  )
}
