import type { StudyTask } from '../shared/session'
import type { Rating } from '../shared/fsrs'
import type { LibraryData } from '../shared/types'
import type { SyncMeta, WebDavConfig } from '../shared/syncTypes'
import type { AppSettings } from '../shared/settings'
import type { ImportReport } from '../shared/importer'

export interface ImportResult {
  library: LibraryData
  report: ImportReport | null
  cancelled: boolean
  error?: string
}

export interface AudioStatus {
  exists: boolean
  clips: number
  size: number
}

export interface AudioCoverage {
  cards: number
  covered: number
  clips: number
}

export interface ExportResult {
  cancelled: boolean
  path?: string
  count?: number
}

declare global {
  interface Window {
    cards: {
      getLibrary: () => Promise<LibraryData>
      setLibrary: (library: LibraryData) => Promise<LibraryData>
      completeTask: (task: StudyTask, rating: Rating | undefined, outcome: Rating) => Promise<LibraryData>
      rateCard: (cardId: string, rating: number) => Promise<LibraryData>
      toggleStar: (cardId: string) => Promise<LibraryData>
      getSettings: () => Promise<AppSettings>
      setSettings: (settings: AppSettings) => Promise<AppSettings>
      getSyncMeta: () => Promise<SyncMeta>
      saveSyncConfig: (config: WebDavConfig) => Promise<SyncMeta>
      testSync: () => Promise<string>
      runSync: () => Promise<string>
      syncAudio: () => Promise<string>
      getAudioStatus: () => Promise<AudioStatus>
      getAudioCoverage: () => Promise<AudioCoverage>
      readAudio: (name: string) => Promise<{ dataUrl: string } | null>
      importAudio: () => Promise<{ cancelled: boolean; clips: number }>
      exportAudio: () => Promise<{ cancelled: boolean; path?: string }>
      importApkg: () => Promise<ImportResult & { audioClips: number; skippedDecks: number }>
      importFiles: () => Promise<ImportResult>
      importZip: () => Promise<ImportResult>
      exportZip: () => Promise<ExportResult>
      exportDeck: (deckId: string) => Promise<ExportResult>
    }
  }
}

export type { WebDavConfig, SyncMeta, AppSettings, ImportReport }
