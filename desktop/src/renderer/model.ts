import type { StudyTask } from '../shared/session'
import type { Rating } from '../shared/fsrs'
import type { LibraryData } from '../shared/types'
import type { AppSettings, NavTab } from '../shared/settings'
import type { SyncMeta } from '../shared/syncTypes'
import type { PracticeFilter } from '../shared/libraryOps'

export type Route =
  | { kind: 'folder'; id: string }
  | { kind: 'deck'; id: string }
  | { kind: 'study'; deckIds: string[]; title: string; filters: PracticeFilter; cardIds?: string[]; practice?: boolean }
  | { kind: 'allCards'; deckId: string }
  | { kind: 'today'; deckIds?: string[]; title?: string }
  | { kind: 'spell'; cardIds: string[]; title: string }
  | { kind: 'editCard'; deckId: string | null; cardId: string | null }
  | { kind: 'moveCard'; cardId: string }
  | { kind: 'moveItem'; deckIds: string[]; folderIds: string[] }

export interface AppContext {
  library: LibraryData
  settings: AppSettings
  meta: SyncMeta
  tab: NavTab
  route: Route | null
  busy: boolean
  info: string
  go: (route: Route) => void
  back: () => void
  home: () => void
  selectTab: (tab: NavTab) => void
  updateLibrary: (fn: (lib: LibraryData) => LibraryData) => void
  updateSettings: (fn: (settings: AppSettings) => AppSettings) => void
  completeTask: (task: StudyTask, rating: Rating | undefined, outcome: Rating) => Promise<LibraryData>
  rateCard: (cardId: string, rating: number) => Promise<void>
  toggleStar: (cardId: string) => Promise<void>
  runSync: () => Promise<void>
  exportDeck: (deckId: string) => Promise<void>
  setInfo: (message: string) => void
  setBusy: (busy: boolean) => void
  refreshMeta: () => Promise<void>
}

export interface ScreenProps {
  ctx: AppContext
  route?: Route
}
