import { useState } from 'react'
import type { ScreenProps } from '../model'
import { Empty, Field, Section } from '../components'
import {
  canMoveFolderInto,
  folderChain,
  moveCard,
  moveDeck,
  moveFolder,
} from '../../shared/libraryOps'

export function MoveCardScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'moveCard') return null
  const lib = ctx.library
  const card = lib.cards.find((c) => c.id === route.cardId)
  const [toDeck, setToDeck] = useState(card?.deckId ?? '')
  if (!card) return <Empty>卡片不存在。</Empty>

  return (
    <div className="page move-page">
      <div className="page-head">
        <div>
          <button className="link" onClick={() => ctx.back()}>← 返回</button>
          <h1>移动卡片</h1>
          <p className="muted">{card.front} · 进度和星标会一起保留</p>
        </div>
      </div>
      <Section title="移动到牌组">
        <Field label="目标牌组">
          <select value={toDeck} onChange={(e) => setToDeck(e.target.value)}>
            {lib.decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <button onClick={() => { ctx.updateLibrary((l) => moveCard(l, card.id, toDeck)); ctx.back() }}>移动</button>
      </Section>
    </div>
  )
}

export function MoveItemScreen({ ctx, route }: ScreenProps) {
  if (route?.kind !== 'moveItem') return null
  const lib = ctx.library
  const deckIds = route.deckIds
  const folderIds = route.folderIds
  const movingFolder = folderIds[0]
  const [toFolder, setToFolder] = useState<string>('')

  const candidates = lib.folders.filter((f) => !movingFolder || canMoveFolderInto(lib, movingFolder, f.id))

  function apply() {
    const target = toFolder || null
    ctx.updateLibrary((l) => {
      let next = l
      if (movingFolder) next = moveFolder(next, movingFolder, target)
      for (const id of deckIds) next = moveDeck(next, id, target)
      return next
    })
    ctx.back()
  }

  return (
    <div className="page move-page">
      <div className="page-head">
        <div>
          <button className="link" onClick={() => ctx.back()}>← 返回</button>
          <h1>移动项目</h1>
          <p className="muted">
            {folderIds.length ? `${folderIds.length} 个文件夹` : ''}
            {folderIds.length && deckIds.length ? '、' : ''}
            {deckIds.length ? `${deckIds.length} 个牌组` : ''}
          </p>
        </div>
      </div>
      <Section title="移动到文件夹">
        <Field label="目标（留空 = 首页）">
          <select value={toFolder} onChange={(e) => setToFolder(e.target.value)}>
            <option value="">首页</option>
            {candidates.map((f) => <option key={f.id} value={f.id}>{folderChain(lib, f.id).map((x) => x.name).join('/')}</option>)}
          </select>
        </Field>
        <button onClick={apply}>移动</button>
      </Section>
    </div>
  )
}
