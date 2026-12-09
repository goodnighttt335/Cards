import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppContext, Route } from './model'
import { TAB_LABELS, visibleTabs, type AppSettings, type NavTab } from '../shared/settings'
import { defaultSyncMeta, type SyncMeta } from '../shared/syncTypes'
import { defaultSettings } from '../shared/settings'
import { emptyLibrary, type LibraryData } from '../shared/types'
import { LibraryScreen } from './screens/LibraryScreen'
import { DeckScreen } from './screens/DeckScreen'
import { StudyScreen } from './screens/StudyScreen'
import { SpellQuizScreen } from './screens/SpellQuizScreen'
import { AllCardsScreen } from './screens/AllCardsScreen'
import { TodayScreen } from './screens/TodayScreen'
import { StarredScreen } from './screens/StarredScreen'
import { SearchScreen } from './screens/SearchScreen'
import { CardEditScreen } from './screens/CardEditScreen'
import { MoveCardScreen, MoveItemScreen } from './screens/MoveScreens'
import { SyncScreen } from './screens/SyncScreen'
import { invalidateAudioStatus } from './audio'
import { SettingsScreen } from './screens/SettingsScreen'

export default function App() {
  const [library, setLibrary] = useState<LibraryData>(emptyLibrary)
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
  const [meta, setMeta] = useState<SyncMeta>(defaultSyncMeta)
  const [tab, setTab] = useState<NavTab>('library')
  const [stack, setStack] = useState<Route[]>([])
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')

  const libraryRef = useRef(library)
  const settingsRef = useRef(settings)
  libraryRef.current = library
  settingsRef.current = settings

  useEffect(() => {
    Promise.all([window.cards.getLibrary(), window.cards.getSettings(), window.cards.getSyncMeta()])
      .then(([lib, s, m]) => {
        setLibrary(lib)
        libraryRef.current = lib
        const merged = { ...defaultSettings(), ...s }
        setSettings(merged)
        settingsRef.current = merged
        setMeta(m)
      })
      .catch((e) => setInfo(`加载失败：${e}`))
  }, [])

  useEffect(() => {
    document.documentElement.style.fontSize = `${Math.round((settings.displayScale / 100) * 16)}px`
    document.documentElement.classList.toggle('dark', settings.darkMode)
  }, [settings.displayScale, settings.darkMode])

  useEffect(() => {
    if (!info || /失败|错误/.test(info)) return
    const id = window.setTimeout(() => setInfo(''), 4500)
    return () => window.clearTimeout(id)
  }, [info])

  const refreshMeta = useCallback(async () => {
    setMeta(await window.cards.getSyncMeta())
  }, [])

  const ctx: AppContext = {
    library,
    settings,
    meta,
    tab,
    route: stack[stack.length - 1] ?? null,
    busy,
    info,
    go: (route) => setStack((s) => [...s, route]),
    back: () => setStack((s) => s.slice(0, -1)),
    home: () => { setStack([]); setTab('library') },
    selectTab: (next) => { setStack([]); setTab(next) },
    updateLibrary: (fn) => {
      const next = fn(libraryRef.current)
      libraryRef.current = next
      setLibrary(next)
      window.cards.setLibrary(next).catch((e) => setInfo(String(e)))
    },
    updateSettings: (fn) => {
      const next = fn(settingsRef.current)
      settingsRef.current = next
      setSettings(next)
      window.cards.setSettings(next).catch((e) => setInfo(String(e)))
    },
    completeTask: async (task, rating, outcome) => {
      const next = await window.cards.completeTask(task, rating, outcome)
      libraryRef.current = next
      setLibrary(next)
      return next
    },
    rateCard: async (cardId, rating) => {
      const next = await window.cards.rateCard(cardId, rating)
      libraryRef.current = next
      setLibrary(next)
    },
    toggleStar: async (cardId) => {
      const next = await window.cards.toggleStar(cardId)
      libraryRef.current = next
      setLibrary(next)
    },
    runSync: async () => {
      setBusy(true)
      setInfo('正在同步…')
      try {
        const summary = await window.cards.runSync()
        invalidateAudioStatus()
        window.dispatchEvent(new Event('cards-audio-changed'))
        const [lib, m] = await Promise.all([window.cards.getLibrary(), window.cards.getSyncMeta()])
        libraryRef.current = lib
        setLibrary(lib)
        setMeta(m)
        setInfo(summary)
      } catch (e) {
        setInfo(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
      }
    },
    exportDeck: async (deckId) => {
      const result = await window.cards.exportDeck(deckId)
      setInfo(result.cancelled ? '已取消导出' : `已导出到 ${result.path}`)
    },
    setInfo,
    setBusy,
    refreshMeta,
  }

  const route = ctx.route
  const tabs = visibleTabs(settings)

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => ctx.home()}>Cards <span>桌面版</span></button>
        <nav>
          {tabs.map((t) => (
            <button key={t} className={tab === t && !route ? 'active' : ''} onClick={() => ctx.selectTab(t)}>
              {settings.showNavLabels ? TAB_LABELS[t] : t === 'library' ? '⌂' : t === 'starred' ? '★' : t === 'search' ? '⌕' : t === 'sync' ? '⇅' : '⚙'}
            </button>
          ))}
          <button onClick={() => ctx.runSync()} disabled={busy}>{busy ? '同步中…' : '同步'}</button>
        </nav>
      </header>

      {info && (
        <div className={`notice${/失败|错误/.test(info) ? ' error-toast' : ''}`} role="status">
          <span>{info}</span>
          <button type="button" className="notice-close" aria-label="关闭提示" onClick={() => setInfo('')}>×</button>
        </div>
      )}

      <main>
        {stack.map((entry, index) => entry.kind === 'study' ? (
          <div key={index} hidden={entry !== route}><StudyScreen ctx={ctx} route={entry} /></div>
        ) : null)}
        {route?.kind !== 'study' && <ScreenFor ctx={ctx} tab={tab} route={route} />}
      </main>
    </div>
  )
}

function ScreenFor({ ctx, tab, route }: { ctx: AppContext; tab: NavTab; route: Route | null }) {
  if (route) {
    switch (route.kind) {
      case 'folder': return <LibraryScreen ctx={ctx} route={route} />
      case 'deck': return <DeckScreen ctx={ctx} route={route} />
      case 'study': return <StudyScreen ctx={ctx} route={route} />
      case 'spell': return <SpellQuizScreen ctx={ctx} route={route} />
      case 'allCards': return <AllCardsScreen ctx={ctx} route={route} />
      case 'today': return <TodayScreen ctx={ctx} route={route} />
      case 'editCard': return <CardEditScreen ctx={ctx} route={route} />
      case 'moveCard': return <MoveCardScreen ctx={ctx} route={route} />
      case 'moveItem': return <MoveItemScreen ctx={ctx} route={route} />
    }
  }
  switch (tab) {
    case 'library': return <LibraryScreen ctx={ctx} />
    case 'starred': return <StarredScreen ctx={ctx} />
    case 'search': return <SearchScreen ctx={ctx} />
    case 'sync': return <SyncScreen ctx={ctx} />
    case 'settings': return <SettingsScreen ctx={ctx} />
  }
}
