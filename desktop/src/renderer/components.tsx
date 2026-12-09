import type { ReactNode } from 'react'
import { parseRichText } from '../shared/richText'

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
