import type { Section } from '../shared/session'

export function SectionSummary({
  section,
  remaining,
  onContinue,
  onDone,
  titleOverride,
  extraNote,
  moreLabel,
  onMore,
  doneLabel,
}: {
  section: Section
  remaining: number
  onContinue: () => void
  onDone: () => void
  titleOverride?: string
  extraNote?: string
  moreLabel?: string
  onMore?: () => void
  doneLabel?: string
}) {
  const title = titleOverride ?? (remaining ? '本节完成' : '本轮完成')
  const finishText = doneLabel ?? (remaining ? '先到这里（返回）' : '返回')
  return (
    <div className="card">
      <h2>{title}</h2>
      <p>首次独立答对 {section.first} · 纠错回测通过 {section.retest} · 待巩固 {section.pending}</p>
      {extraNote && <p className="muted">{extraNote}</p>}
      {section.pending > 0 && <p className="muted">待巩固的词留待后续复习，本次不会无限重考。</p>}
      <div className="row">
        {remaining > 0 && <button className="active" onClick={onContinue}>继续下一组</button>}
        {remaining === 0 && moreLabel && onMore && <button className="active" onClick={onMore}>{moreLabel}</button>}
        <button onClick={onDone}>{finishText}</button>
      </div>
    </div>
  )
}
