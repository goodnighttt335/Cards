import type { Section } from '../shared/session'
export function SectionSummary({ section, remaining, onContinue, onDone }: { section: Section; remaining: number; onContinue: () => void; onDone: () => void }) {
  return <div className="card"><h2>{remaining ? '本节完成' : '本轮完成'}</h2>
    <p>首次独立答对 {section.first} · 纠错回测通过 {section.retest} · 待巩固 {section.pending}</p>
    <p className="muted">待巩固的词留待后续复习，本次不会无限重考。</p>
    <div className="row">{remaining > 0 && <button onClick={onContinue}>继续下一组</button>}<button onClick={onDone}>先到这里（返回）</button></div>
  </div>
}
