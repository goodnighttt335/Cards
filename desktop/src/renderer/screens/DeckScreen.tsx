import { useEffect, useRef, useState } from 'react'
import type { ScreenProps } from '../model'
import { BackButton, Confirm, Empty, Field, Modal, RichText, useStudyTime } from '../components'
import { buildStudyTasks, deckOf, deckPath, nextDue, remainingNewCards, sessionNewLimit, studyQueueWithFilters, todayStudied } from '../../shared/libraryOps'
import { Fsrs } from '../../shared/fsrs'
import { dailyNewLimitFor, type AppSettings } from '../../shared/settings'
import { spellPrompt } from '../../shared/spelling'
import { isNew, newCardsStudiedOn, studyDay } from '../../shared/types'
import { VirtualCardList } from '../VirtualCardList'
import { SpeakButton } from '../SpeakButton'

export function DeckScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'deck') return null
  const deckId = route.id
  const deck = deckOf(ctx.library, deckId)
  const lib = ctx.library
  const now = useStudyTime()
  const [editing, setEditing] = useState(false)
  const [newLimit, setNewLimit] = useState(String(dailyNewLimitFor(ctx.settings, deckId) || ''))
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    function closeOnOutsideClick(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(false)
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [menu])

  if (!deck) return <Empty>牌组不存在或已被删除。</Empty>

  const cards = lib.cards.filter((c) => c.deckId === deckId)
  const byId = new Map(cards.map((c) => [c.id, c]))
  const ids = new Set([deckId])
  const filters = ctx.settings.practiceFilters
  const day = studyDay(now)
  const deckLimit = dailyNewLimitFor(ctx.settings, deckId)
  const limit = sessionNewLimit(lib, deckLimit, day, ids)
  const newRemaining = remainingNewCards(lib, deckLimit, day, ids)
  const studiedToday = newCardsStudiedOn(lib, day, ids)
  const today = todayStudied(lib, day, ids)
  const todayTotal = today.learned.length + today.reviewed.length
  const hasStudiedToday = todayTotal > 0 || studiedToday > 0
  const studyFilters = { due: false, new: false, starred: false }
  const tasks = buildStudyTasks(lib, ids, now, limit, studyFilters)
  const n = tasks.length
  const spellTasks = tasks.filter((t) => t.kind === 'spelling').length
  const recCards = tasks.filter((t) => t.kind === 'recognition').map((t) => byId.get(t.cardId)).filter((c): c is NonNullable<typeof c> => Boolean(c))
  const dueRecCount = recCards.filter((c) => !isNew(c.review)).length
  const newRecCount = recCards.filter((c) => isNew(c.review)).length
  const goalReached = deckLimit > 0 && newRemaining === 0
  const todayDone = goalReached && dueRecCount === 0 && spellTasks === 0
  const next = cards.length > 0 ? nextDue(lib, ids, now) : null
  const breakdown = [
    newRecCount > 0 ? `新卡 ${newRecCount}` : '',
    dueRecCount > 0 ? `复习 ${dueRecCount}` : '',
    spellTasks > 0 ? `拼写 ${spellTasks}` : '',
  ].filter(Boolean).join(' · ')
  const studyLabel = todayDone && n > 0
    ? `今日已完成 ✓ · 加学 ${n}`
    : todayDone && n === 0
      ? '今日任务已全部完成 ✓'
      : n > 0 && hasStudiedToday
        ? `继续学习 · ${n}`
        : n > 0
          ? `开始学习 · ${n}`
          : '暂无待学卡片'
  const taskSummary = todayDone
    ? [`今日新学 ${studiedToday}/${deckLimit} · 到期已清`, next != null ? (next <= now ? '可以开始复习' : `${Fsrs.formatInterval(next - now)}后复习`) : ''].filter(Boolean).join(' · ')
    : n > 0 && goalReached
      ? [`今日新学已达标（${studiedToday}/${deckLimit}）`, breakdown ? `剩余 ${breakdown}` : ''].filter(Boolean).join(' · ')
      : n > 0 && hasStudiedToday
        ? [deckLimit > 0 ? `今日新学 ${studiedToday}/${deckLimit}` : `今日已学 ${todayTotal}`, breakdown ? `还剩 ${breakdown}` : ''].filter(Boolean).join(' · ')
        : n > 0 && breakdown
          ? `含 ${breakdown}`
          : next != null
            ? next <= now ? '可以开始复习' : `${Fsrs.formatInterval(next - now)}后复习`
            : ''
  const preview = studyQueueWithFilters(lib, ids, now, limit, filters, false)

  function openStudy() {
    ctx.go({ kind: 'study', deckIds: [deckId], title: deck!.name, filters: { due: false, new: false, starred: false } })
  }
  function openPractice() {
    ctx.go({ kind: 'study', deckIds: [deckId], title: `${deck!.name} · 练习`, filters, practice: true })
  }
  function saveLimit() {
    const value = Math.max(0, parseInt(newLimit || '0', 10) || 0)
    ctx.updateSettings((s) => ({
      ...s,
      deckDailyNewLimits: { ...s.deckDailyNewLimits, [deckId]: value },
    }))
    setEditing(false)
  }

  return (
    <div className="page deck-page">
      <div className="page-head">
        <div>
          <BackButton onClick={() => ctx.back()} />
          <h1>{deck.name}</h1>
          <p className="muted">{deckPath(lib, deck)} · {cards.length} 张卡片{taskSummary ? ` · ${taskSummary}` : ''}</p>
        </div>
        <div className="page-actions">
          {ctx.settings.menuStudy && <button className={todayDone ? '' : 'active'} onClick={openStudy} disabled={n === 0}>{studyLabel}</button>}
          {ctx.settings.menuPractice && <button onClick={openPractice}>练习</button>}
          <button onClick={() => ctx.go({ kind: 'allCards', deckId })}>全部卡片</button>
          <button onClick={() => ctx.go({ kind: 'today', deckIds: [deckId], title: `${deck.name} · 今日已学` })}>今日已学</button>
          {ctx.settings.showPlayButton && (
            <div className="dropdown" ref={menuRef}>
              <button aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>▾ 更多</button>
              {menu && (
                <div className="dropdown-menu" role="menu">
                  <button role="menuitem" onClick={() => { ctx.updateLibrary((l) => ({ ...l, decks: l.decks.map((d) => d.id === deckId ? { ...d, spellEnabled: !d.spellEnabled, spellChangedAt: Date.now() } : d) })); setMenu(false) }}>学习中默写：{deck.spellEnabled ? '已开启' : '已关闭'}</button>
                  <button role="menuitem" onClick={() => { ctx.go({ kind: 'spell', cardIds: cards.filter((c) => spellPrompt(c)).map((c) => c.id), title: `${deck.name} · 自由拼写` }); setMenu(false) }}>自由拼写练习</button>
                  <button role="menuitem" onClick={() => { setEditing(true); setMenu(false) }}>每日新卡目标</button>
                  <button role="menuitem" onClick={() => { ctx.exportDeck(deckId); setMenu(false) }}>导出牌组</button>
                  <button role="menuitem" onClick={() => { ctx.updateLibrary((l) => ({ ...l, cards: l.cards.map((c) => c.deckId === deckId ? { ...c, starred: true } : c) })); setMenu(false) }}>全部加星标</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {ctx.settings.showTipsButton && (
        <p className="hint-line">
          学习按 FSRS 排期新卡与到期卡；练习可按到期 / 新卡 / 收藏筛选，不改动学习计划。当前筛选：{describeFilters(filters)}
          {preview.length ? ` · 预览 ${preview.length} 张待练` : ''}
        </p>
      )}

      {!cards.length ? (
        <Empty>这个牌组还没有卡片。点「全部卡片」页右上角添加。</Empty>
      ) : (
        <VirtualCardList items={cards} itemKey={(c) => c.id}>
          {(c) => (
            <div className="item-row" role="listitem">
              <button className="item-main" onClick={() => ctx.go({ kind: 'editCard', deckId, cardId: c.id })}>
                <RichText text={c.front} className="card-front" />
                <RichText text={c.back} className="muted" />
                <span className="muted">{c.review.reps === 0 ? '新卡' : `${c.review.reps} 次复习`}</span>
                {c.starred && <span className="tag">★</span>}
              </button>
              <div className="item-tools">
                <SpeakButton card={c} />
                <button className="icon-btn" title="切换星标" onClick={() => ctx.toggleStar(c.id)}>{c.starred ? '★' : '☆'}</button>
                <button className="icon-btn" title="移动卡片" onClick={() => ctx.go({ kind: 'moveCard', cardId: c.id })}>⇄</button>
                <button className="icon-btn danger" title="删除" onClick={() => setConfirmDelete(c.id)}>×</button>
              </div>
            </div>
          )}
        </VirtualCardList>
      )}

      {confirmDelete && (
        <Confirm message="确定删除这张卡片吗？" onCancel={() => setConfirmDelete(null)} onConfirm={() => {
          ctx.updateLibrary((l) => ({ ...l, cards: l.cards.filter((x) => x.id !== confirmDelete) }))
          setConfirmDelete(null)
        }} />
      )}

      {editing && (
        <Modal title="每日新卡目标" onClose={() => setEditing(false)} actions={
          <>
            <button onClick={() => { setNewLimit(''); ctx.updateSettings((s: AppSettings) => ({ ...s, deckDailyNewLimits: Object.fromEntries(Object.entries(s.deckDailyNewLimits).filter(([k]) => k !== deckId)) })); setEditing(false) }}>跟随全局</button>
            <button onClick={() => setEditing(false)}>取消</button>
            <button onClick={saveLimit}>保存</button>
          </>
        }>
          <Field label="0 = 不限；留空 = 跟随全局设置">
            <input type="number" min="0" value={newLimit} onChange={(e) => setNewLimit(e.target.value)} />
          </Field>
          <p className="hint">该牌组今天已学 {lib.newCardsStudiedByDeck[deckId] ?? 0} 张新卡。</p>
        </Modal>
      )}
    </div>
  )
}

function describeFilters(f: { due: boolean; new: boolean; starred: boolean }): string {
  if (!f.due && !f.new && !f.starred) return '全部'
  return [f.due ? '到期' : '', f.new ? '新卡' : '', f.starred ? '收藏' : ''].filter(Boolean).join(' + ')
}
