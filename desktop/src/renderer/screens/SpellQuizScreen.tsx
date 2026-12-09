import { useRef, useState } from 'react'
import type { ScreenProps } from '../model'
import { BackButton, Empty } from '../components'
import { spellPrompt } from '../../shared/spelling'
import { continueSection, spellingCorrected, spellingFailed, spellingPassed, startSession } from '../../shared/session'
import { SpellExercise } from '../SpellExercise'
import { SectionSummary } from '../SectionSummary'

/** Free spelling practice shares the correction loop, but never changes scheduled reviews. */
export function SpellQuizScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'spell') return null
  const [session, setSession] = useState(() => startSession(route.cardIds.filter((id) => {
    const c = ctx.library.cards.find((c) => c.id === id)
    return c && spellPrompt(c)
  }).map((cardId) => ({ cardId, kind: 'spelling' as const }))))
  const [turn, setTurn] = useState(0)
  const latest = useRef(session); latest.current = session
  const task = session.queue[0]
  const card = task && ctx.library.cards.find((c) => c.id === task.cardId)
  function advance(next: typeof session) { latest.current = next; setSession(next); setTurn((n) => n + 1) }
  return <div className="page spell-page"><BackButton onClick={ctx.back} /><h1>{route.title} · 自由练习</h1>
    <p className="muted">剩余 {session.queue.length} 项 · 不改变复习排期</p>
    {session.paused ? <SectionSummary section={session.section} remaining={session.queue.length} onContinue={() => advance(continueSection(session))} onDone={ctx.back} /> : card ?
      <SpellExercise key={turn} card={card} settings={ctx.settings}
        onWrong={() => { const next = spellingFailed(latest.current); latest.current = next; setSession(next) }}
        onCorrected={() => advance(spellingCorrected(latest.current).session)}
        onPass={(hint, easy) => advance(spellingPassed(latest.current, hint, easy).session)} /> : <Empty>没有可用于拼写的单词。</Empty>}
  </div>
}
