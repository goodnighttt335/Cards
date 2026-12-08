import { useEffect, useMemo, useState } from 'react'
import { Fsrs, Rating } from '../shared/fsrs'
import { counts, requeueAgain, studyQueue, type LibraryData } from '../shared/types'
import type { SyncMeta, WebDavConfig } from '../shared/syncTypes'

type Tab = 'decks' | 'settings'

const RATING_BUTTONS: { rating: Rating; label: string }[] = [
  { rating: Rating.AGAIN, label: '重来' },
  { rating: Rating.HARD, label: '困难' },
  { rating: Rating.GOOD, label: '记得' },
  { rating: Rating.EASY, label: '很熟' },
]

export default function App() {
  const [library, setLibrary] = useState<LibraryData | null>(null)
  const [meta, setMeta] = useState<SyncMeta | null>(null)
  const [tab, setTab] = useState<Tab>('decks')
  const [deckId, setDeckId] = useState<string | null>(null)
  const [queue, setQueue] = useState<string[]>([])
  const [sessionTotal, setSessionTotal] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [config, setConfig] = useState<WebDavConfig>({
    serverUrl: 'https://dav.jianguoyun.com/dav/',
    username: '',
    password: '',
    remoteFolder: 'CardsSync',
  })

  const fsrs = useMemo(() => new Fsrs(), [])

  useEffect(() => {
    Promise.all([window.cards.getLibrary(), window.cards.getSyncMeta()])
      .then(([lib, m]) => {
        setLibrary(lib)
        setMeta(m)
        setConfig(m.config)
      })
      .catch((e) => setInfo(String(e)))
  }, [])

  async function syncNow() {
    setBusy(true)
    setInfo('正在同步…')
    try {
      const summary = await window.cards.runSync()
      const [lib, m] = await Promise.all([window.cards.getLibrary(), window.cards.getSyncMeta()])
      setLibrary(lib)
      setMeta(m)
      setInfo(summary)
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  function startDeck(id: string) {
    if (!library) return
    const cards = studyQueue(library, new Set([id]), Date.now(), 0, false)
    setQueue(cards.map((c) => c.id))
    setSessionTotal(cards.length)
    setDeckId(id)
    setRevealed(false)
    setInfo('')
  }

  async function rate(rating: Rating) {
    if (!library || queue.length === 0) return
    const currentId = queue[0]
    try {
      const updated = await window.cards.rateCard(currentId, rating)
      setLibrary(updated)
      const remaining = queue.slice(1)
      setQueue(rating === Rating.AGAIN ? requeueAgain(remaining, currentId) : remaining)
      setRevealed(false)
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e))
    }
  }

  async function star() {
    if (!library || queue.length === 0) return
    try {
      setLibrary(await window.cards.toggleStar(queue[0]))
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e))
    }
  }

  const activeDeck = library?.decks.find((d) => d.id === deckId)
  const currentCard = library && queue.length ? library.cards.find((c) => c.id === queue[0]) : undefined
  const now = Date.now()

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">Cards <span>桌面版 · 原型</span></div>
        <nav>
          <button className={tab === 'decks' ? 'active' : ''} onClick={() => { setTab('decks'); setDeckId(null) }}>牌组</button>
          <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>设置</button>
          <button onClick={syncNow} disabled={busy}>{busy ? '同步中…' : '同步'}</button>
        </nav>
      </header>

      {info && <div className="notice">{info}</div>}

      {tab === 'settings' ? (
        <main className="settings">
          <h1>WebDAV 同步</h1>
          <p className="hint">与手机版 feat/sync 分支使用同一套协议：catalog.json.gz + progress.json.gz。</p>
          <label>服务器地址<input value={config.serverUrl} onChange={(e) => setConfig({ ...config, serverUrl: e.target.value })} /></label>
          <label>账号<input value={config.username} onChange={(e) => setConfig({ ...config, username: e.target.value })} /></label>
          <label>应用密码<input type="password" value={config.password} onChange={(e) => setConfig({ ...config, password: e.target.value })} /></label>
          <label>远端目录<input value={config.remoteFolder} onChange={(e) => setConfig({ ...config, remoteFolder: e.target.value })} /></label>
          <div className="row">
            <button onClick={async () => {
              const m = await window.cards.saveSyncConfig(config)
              setMeta(m)
              setInfo('设置已保存')
            }}>保存</button>
            <button onClick={async () => {
              try { setInfo(await window.cards.testSync()) } catch (e) { setInfo(String(e)) }
            }}>测试连接</button>
            <button onClick={syncNow} disabled={busy}>立即同步</button>
          </div>
          <p className="hint">上次同步：{meta?.lastSyncAt ? new Date(meta.lastSyncAt).toLocaleString() : '从未'}</p>
          {meta?.lastSummary && <p className="hint">{meta.lastSummary}</p>}
        </main>
      ) : deckId ? (
        <main className="study">
          <div className="study-head">
            <button onClick={() => { setDeckId(null); setQueue([]) }}>← 牌组</button>
            <span>{activeDeck?.name ?? deckId}　{queue.length}/{sessionTotal}</span>
            <button onClick={star}>{currentCard?.starred ? '★' : '☆'}</button>
          </div>
          {currentCard ? (
            <>
              <div className="card">
                <div className="front">{currentCard.front}</div>
                {revealed && <div className="back">{currentCard.back}</div>}
              </div>
              {!revealed ? (
                <button className="reveal" onClick={() => setRevealed(true)}>显示答案</button>
              ) : (
                <div className="ratings">
                  {RATING_BUTTONS.map(({ rating, label }) => (
                    <button key={rating} onClick={() => rate(rating)}>
                      {label}<small>{fsrs.previewLabel(currentCard.review, rating, now)}</small>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="empty">这一轮完成了，可以同步进度。</div>
          )}
        </main>
      ) : (
        <main className="decks">
          <h1>牌组</h1>
          {!library || library.decks.length === 0 ? (
            <p className="hint">词库为空。先点右上角「同步」，把手机上的牌组拉下来。</p>
          ) : (
            <ul>
              {library.decks.map((deck) => {
                const c = counts(library, new Set([deck.id]), now)
                return (
                  <li key={deck.id}>
                    <button onClick={() => startDeck(deck.id)}>
                      <strong>{deck.name}</strong>
                      <span>共 {c.total} · 待学 {c.due} · 新卡 {c.new}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="hint">原型范围：词库同步、FSRS 排期、四档评分、星标。暂不含导入、音频和拼写自测。</p>
        </main>
      )}
    </div>
  )
}
