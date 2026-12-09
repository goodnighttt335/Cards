export interface WebDavConfig {
  serverUrl: string
  username: string
  password: string
  remoteFolder: string
}

export const DEFAULT_WEBDAV_CONFIG: WebDavConfig = {
  serverUrl: 'https://dav.jianguoyun.com/dav/',
  username: '',
  password: '',
  remoteFolder: 'CardsSync',
}

export interface SyncMeta {
  config: WebDavConfig
  catalogHash: string | null
  catalogEtag: string | null
  audioManifestEtag?: string | null
  audioLocalCount?: number
  appliedAudioPacks?: string[]
  lastSyncAt: number
  lastSummary: string | null
}

export function defaultSyncMeta(): SyncMeta {
  return {
    config: { ...DEFAULT_WEBDAV_CONFIG },
    catalogHash: null,
    catalogEtag: null,
    audioManifestEtag: null,
    audioLocalCount: 0,
    appliedAudioPacks: [],
    lastSyncAt: 0,
    lastSummary: null,
  }
}

export const SYNC_FILES = {
  catalog: 'catalog.json.gz',
  progress: 'progress.json.gz',
  legacyLibrary: 'library.json',
  audio: 'word-audio.zip',
  audioManifest: 'audio-manifest.json.gz',
  audioPacksDir: 'audio-packs',
} as const
