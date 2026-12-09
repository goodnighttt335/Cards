import { useEffect, useState, type ReactNode } from 'react'
import { parseRichText } from '../shared/richText'
import type { Card } from '../shared/types'
import { SpeakButton } from './SpeakButton'

/** 页面左上角的统一返回入口，比裸文字链接更像原生客户端。 */
export function BackButton({ onClick, label = '返回' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="back-btn" onClick={onClick}>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
        <path d="M15 4.5 7.5 12 15 19.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{label}</span>
    </button>
  )
}

export function RichText({ text, className = '' }: { text: string; className?: string }) {
  const { text: plain, spans } = parseRichText(text)
  if (!spans.length) return <span className={className}>{plain}</span>
  const pieces: ReactNode[] = []
  let cursor = 0
  spans.forEach((span, i) => {
    if (span.start > cursor) pieces.push(plain.slice(cursor, span.start))
    const content = plain.slice(span.start, span.end)
    pieces.push(
      <strong key={`b${i}`} style={{ fontWeight: span.bold ? 700 : 400, fontStyle: span.italic ? 'italic' : 'normal' }}>
        {content}
      </strong>,
    )
    cursor = span.end
  })
  if (cursor < plain.length) pieces.push(plain.slice(cursor))
  return <span className={className}>{pieces}</span>
}

export function Modal({
  title,
  children,
  onClose,
  actions,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  actions?: ReactNode
}) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  )
}

export function Confirm({
  message,
  onConfirm,
  onCancel,
}: {
  message: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      title="请确认"
      onClose={onCancel}
      actions={
        <>
          <button onClick={onCancel}>取消</button>
          <button className="danger" onClick={onConfirm}>确定</button>
        </>
      }
    >
      <p>{message}</p>
    </Modal>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <label className="switch-row">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}

/** 整分钟对齐的当前时间戳，让到期复习计数和按钮状态自动刷新。 */
export function useStudyTime(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let timer = 0
    const schedule = () => {
      const delay = Math.max(1000, 60_000 - (Date.now() % 60_000))
      timer = window.setTimeout(() => {
        setNow(Date.now())
        schedule()
      }, delay)
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [])
  return now
}

export function CardDetailModal({
  card,
  deckName,
  onToggleStar,
  onEdit,
  onClose,
}: {
  card: Card
  deckName: string
  onToggleStar: () => void
  onEdit: () => void
  onClose: () => void
}) {
  return (
    <Modal
      title="卡片预览"
      onClose={onClose}
      actions={
        <>
          <button onClick={onToggleStar}>{card.starred ? '★ 取消收藏' : '☆ 收藏'}</button>
          <button onClick={onEdit}>编辑</button>
          <button className="active" onClick={onClose}>关闭</button>
        </>
      }
    >
      <div className="card-detail">
        <div className="card-detail-meta muted">{deckName} · 认词复习 {card.review.reps} 次</div>
        {card.spellReview && <p className="muted">默写：{card.spellReview.reps ? `${card.spellReview.reps} 次考核 · ${card.spellReview.relearning ? '待巩固' : '已安排复习'}` : '已解锁，尚未考核'} · 下次 {new Date(card.spellReview.due).toLocaleString('zh-CN')}</p>}
        <div className="card-detail-front"><RichText text={card.front} /><SpeakButton card={card} /></div>
        <div className="card-detail-back"><RichText text={card.back} /></div>
      </div>
    </Modal>
  )
}
