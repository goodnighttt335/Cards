import { useState } from 'react'
import type { ScreenProps } from '../model'
import { Confirm, Empty, Field, Modal, Section } from '../components'
import {
  addDeck,
  addFolder,
  childFolders,
  countsByDeck,
  deckPath,
  decksIn,
  deleteDeck,
  deleteFolder,
  folderChain,
  isFolderEmpty,
  nameTakenInFolder,
  nextDue,
  orderedDecks,
  orderedFolders,
  renameDeck,
  renameFolder,
  resetDeck,
  resetFolder,
  shiftItem,
  sortByName,
} from '../../shared/libraryOps'
import { isManualFolder } from '../../shared/settings'
import { Fsrs } from '../../shared/fsrs'

export function LibraryScreen({ ctx, route }: ScreenProps) {
  const folderId = route?.kind === 'folder' ? route.id : null
  const lib = ctx.library
  const now = Date.now()
  const manual = isManualFolder(ctx.settings, folderId)
  const folders = orderedFolders(lib, folderId, manual)
  const decks = orderedDecks(lib, folderId, manual)
  const byDeck = countsByDeck(lib, now)
  const chain = folderChain(lib, folderId)
  const allIds = new Set(
    lib.decks
      .filter((d) => {
        if (!folderId) return true
        let cur: string | null | undefined = d.folderId
        for (let i = 0; cur && i < 64; i++) {
          if (cur === folderId) return true
          cur = lib.folders.find((f) => f.id === cur)?.parentId
        }
        return false
      })
      .map((d) => d.id),
  )

  const [dialog, setDialog] = useState<null | { kind: 'newFolder' | 'newDeck' | 'rename'; id?: string }>(null)
  const [draft, setDraft] = useState('')
  const [confirm, setConfirm] = useState<null | { kind: 'deleteFolder' | 'deleteDeck' | 'resetFolder' | 'resetDeck'; id: string }>(null)
  const [error, setError] = useState('')

  function openDialog(kind: 'newFolder' | 'newDeck' | 'rename', id?: string, initial = '') {
    setDraft(initial)
    setDialog({ kind, id })
    setError('')
  }

  function submit() {
    if (!dialog) return
    const name = draft.trim()
    if (!name) return setError('名称不能为空')
    if (nameTakenInFolder(lib, folderId, name, dialog.id)) return setError('这个位置已经有同名项目')
    if (dialog.kind === 'newFolder') ctx.updateLibrary((l) => addFolder(l, folderId, name))
    if (dialog.kind === 'newDeck') {
      ctx.updateLibrary((l) => addDeck(l, folderId, name)[0])
    }
    if (dialog.kind === 'rename') {
      ctx.updateLibrary((l) =>
        dialog.id && l.folders.some((f) => f.id === dialog.id)
          ? renameFolder(l, dialog.id, name)
          : renameDeck(l, dialog.id!, name),
      )
    }
    setDialog(null)
  }

  function runConfirm() {
    if (!confirm) return
    const { kind, id } = confirm
    if (kind === 'deleteFolder') ctx.updateLibrary((l) => deleteFolder(l, id))
    if (kind === 'deleteDeck') ctx.updateLibrary((l) => deleteDeck(l, id))
    if (kind === 'resetFolder') ctx.updateLibrary((l) => resetFolder(l, id))
    if (kind === 'resetDeck') ctx.updateLibrary((l) => resetDeck(l, id))
    setConfirm(null)
    if (folderId && kind === 'deleteFolder') ctx.home()
  }

  function openStudy() {
    if (!allIds.size) return ctx.setInfo('这里还没有卡片')
    const dueIds = lib.cards.filter((c) => allIds.has(c.deckId) && c.review.reps > 0 && c.review.due <= Date.now()).map((c) => c.id)
    ctx.go({ kind: 'study', deckIds: [...allIds], cardIds: dueIds.length ? dueIds : undefined, title: chain.length ? chain[chain.length - 1].name : '全部牌组', filters: { due: false, new: false, starred: false } })
  }

  const due = [...allIds].reduce((n, id) => n + (byDeck[id]?.due ?? 0), 0)
  const fresh = [...allIds].reduce((n, id) => n + (byDeck[id]?.new ?? 0), 0)
  const next = nextDue(lib, allIds)

  return (
    <div className="page library-page">
      <div className="page-head">
        {folderId && (
          <div className="crumbs">
            <button className="link" onClick={() => ctx.home()}>首页</button>
            {chain.map((f) => (
              <span key={f.id}> / <button className="link" onClick={() => ctx.go({ kind: 'folder', id: f.id })}>{f.name}</button></span>
            ))}
          </div>
        )}
        <div className="page-actions">
          {ctx.settings.showPlayButton && (folderId ? true : ctx.settings.showPlayOnHome) && (
            <button onClick={openStudy}>▷ 学习</button>
          )}
          <button onClick={() => ctx.go({ kind: 'today', deckIds: folderId ? [...allIds] : undefined })}>今日已学</button>
          {!folderId && <button onClick={() => ctx.selectTab('sync')}>导入 / 导出</button>}
          {folderId && (
            <button onClick={() => ctx.updateSettings((s) => ({ ...s, manualFolders: s.manualFolders.includes(folderId) ? s.manualFolders.filter((x) => x !== folderId) : [...s.manualFolders, folderId] }))}>
              {manual ? '按名称排序' : '手动排序'}
            </button>
          )}
          {folderId && manual && (
            <>
              <button onClick={() => ctx.updateLibrary((l) => sortByName(l, folderId))}>重置排序</button>
            </>
          )}
          <button onClick={() => openDialog('newFolder')}>＋ 文件夹</button>
          <button onClick={() => openDialog('newDeck')}>＋ 牌组</button>
        </div>
      </div>

      <div className="hint-line">
        {due} 张到期 · {fresh} 张新卡
        {next ? ` · 下次复习 ${Fsrs.formatInterval(Math.max(0, next - now))}` : ''}
      </div>

      {!folders.length && !decks.length && <Empty>这里还是空的。点「＋ 文件夹」或「＋ 牌组」开始吧，也可以到同步页从电脑导入。</Empty>}

      <Section title="文件夹">
        <ul className="item-list">
          {folders.map((f) => {
            const ids = new Set(
              lib.decks
                .filter((d) => {
                  let cur: string | null | undefined = d.folderId
                  for (let i = 0; cur && i < 64; i++) {
                    if (cur === f.id) return true
                    cur = lib.folders.find((x) => x.id === cur)?.parentId
                  }
                  return false
                })
                .map((d) => d.id),
            )
            const c = [...ids].reduce(
              (acc, id) => ({ total: acc.total + (byDeck[id]?.total ?? 0), due: acc.due + (byDeck[id]?.due ?? 0), new: acc.new + (byDeck[id]?.new ?? 0) }),
              { total: 0, due: 0, new: 0 },
            )
            return (
              <li key={f.id} className="item-row">
                <button className="item-main" onClick={() => ctx.go({ kind: 'folder', id: f.id })}>
                  <strong>📁 {f.name}</strong>
                  {ctx.settings.showDeckCount && <span className="muted">{ids.size} 个牌组</span>}
                  {ctx.settings.showCardCount && <span className="muted">{c.total} 张卡片</span>}
                  {ctx.settings.showDueCount && c.due > 0 && <span className="tag">到期 {c.due}</span>}
                  {ctx.settings.showNewCount && c.new > 0 && <span className="tag">新 {c.new}</span>}
                </button>
                <div className="item-tools">
                  {manual && (
                    <>
                      <button className="icon-btn" title="上移" onClick={() => ctx.updateLibrary((l) => shiftItem(l, folderId, f.id, -1))}>↑</button>
                      <button className="icon-btn" title="下移" onClick={() => ctx.updateLibrary((l) => shiftItem(l, folderId, f.id, 1))}>↓</button>
                    </>
                  )}
                  <button className="icon-btn" title="重命名" onClick={() => openDialog('rename', f.id, f.name)}>✎</button>
                  <button className="icon-btn" title="重置进度" onClick={() => setConfirm({ kind: 'resetFolder', id: f.id })}>↺</button>
                  <button className="icon-btn danger" title="删除" onClick={() => setConfirm({ kind: 'deleteFolder', id: f.id })}>×</button>
                </div>
              </li>
            )
          })}
        </ul>
      </Section>

      <Section title="牌组">
        <ul className="item-list">
          {decks.map((d) => {
            const c = byDeck[d.id] ?? { total: 0, due: 0, new: 0 }
            return (
              <li key={d.id} className="item-row">
                <button className="item-main" onClick={() => ctx.go({ kind: 'deck', id: d.id })}>
                  <strong>{d.name}</strong>
                  {ctx.settings.showCardCount && <span className="muted">{c.total} 张卡片</span>}
                  {ctx.settings.showDueCount && c.due > 0 && <span className="tag">到期 {c.due}</span>}
                  {ctx.settings.showNewCount && c.new > 0 && <span className="tag">新 {c.new}</span>}
                </button>
                <div className="item-tools">
                  <button onClick={() => ctx.go({ kind: 'study', deckIds: [d.id], title: d.name, filters: { due: false, new: false, starred: false } })}>学习</button>
                  <button onClick={() => ctx.go({ kind: 'spell', cardIds: lib.cards.filter((x) => x.deckId === d.id).map((x) => x.id), title: `${d.name} · 拼写` })}>拼写</button>
                  <button className="icon-btn" title="重命名" onClick={() => openDialog('rename', d.id, d.name)}>✎</button>
                  {manual && (
                    <>
                      <button className="icon-btn" title="上移" onClick={() => ctx.updateLibrary((l) => shiftItem(l, folderId, d.id, -1))}>↑</button>
                      <button className="icon-btn" title="下移" onClick={() => ctx.updateLibrary((l) => shiftItem(l, folderId, d.id, 1))}>↓</button>
                    </>
                  )}
                  <button className="icon-btn" title="重置进度" onClick={() => setConfirm({ kind: 'resetDeck', id: d.id })}>↺</button>
                  <button className="icon-btn danger" title="删除" onClick={() => setConfirm({ kind: 'deleteDeck', id: d.id })}>×</button>
                </div>
              </li>
            )
          })}
        </ul>
      </Section>

      {dialog && (
        <Modal
          title={dialog.kind === 'newFolder' ? '新建文件夹' : dialog.kind === 'newDeck' ? '新建牌组' : '重命名'}
          onClose={() => setDialog(null)}
          actions={<><button onClick={() => setDialog(null)}>取消</button><button onClick={submit}>保存</button></>}
        >
          <Field label="名称">
            <input autoFocus value={draft} onChange={(e) => { setDraft(e.target.value); setError('') }} onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
          </Field>
          {error && <p className="error">{error}</p>}
        </Modal>
      )}

      {confirm && (
        <Confirm
          message={
            confirm.kind === 'deleteFolder'
              ? '删除这个文件夹会一并删除里面的牌组和卡片，确定吗？'
              : confirm.kind === 'deleteDeck'
                ? '删除这个牌组会一并删除里面的卡片，确定吗？'
                : '把这个范围内的学习进度全部重置，确定吗？'
          }
          onConfirm={runConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
