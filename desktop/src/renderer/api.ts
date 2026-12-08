import type { LibraryData } from '../shared/types'
import type { SyncMeta, WebDavConfig } from '../shared/syncTypes'

declare global {
  interface Window {
    cards: {
      getLibrary: () => Promise<LibraryData>
      rateCard: (cardId: string, rating: number) => Promise<LibraryData>
      toggleStar: (cardId: string) => Promise<LibraryData>
      getSyncMeta: () => Promise<SyncMeta>
      saveSyncConfig: (config: WebDavConfig) => Promise<SyncMeta>
      testSync: () => Promise<string>
      runSync: () => Promise<string>
    }
  }
}

export type { WebDavConfig, SyncMeta }
