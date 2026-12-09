import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { emptyLibrary, type LibraryData } from '../shared/types'
import { defaultSyncMeta, type SyncMeta } from '../shared/syncTypes'
import { defaultSettings, type AppSettings } from '../shared/settings'

export class JsonFile<T> {
  constructor(
    private readonly file: string,
    private readonly fallback: () => T,
  ) {}

  get(): T {
    try {
      if (fs.existsSync(this.file)) {
        return JSON.parse(fs.readFileSync(this.file, 'utf8')) as T
      }
    } catch (error) {
      console.error(`[cards] 读取 ${path.basename(this.file)} 失败，将使用默认值`, error)
    }
    return this.fallback()
  }

  set(value: T): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(value, (key, entry) => key === 'spellReview' && entry == null ? undefined : entry), 'utf8')
    fs.renameSync(tmp, this.file)
  }

  update(fn: (current: T) => T): T {
    const next = fn(this.get())
    this.set(next)
    return next
  }
}

export interface KeyValueFile<T> {
  get(): T
  set(value: T): void
  update(fn: (current: T) => T): T
}

export interface Stores {
  library: KeyValueFile<LibraryData>
  meta: KeyValueFile<SyncMeta>
  settings: KeyValueFile<AppSettings>
}

/** Created after app.whenReady() so Electron's userData path is safe to use. */
export function createStores(): Stores {
  const dir = app.getPath('userData')
  return {
    library: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    meta: new JsonFile(path.join(dir, 'sync.json'), defaultSyncMeta),
    settings: new JsonFile(path.join(dir, 'settings.json'), defaultSettings),
  }
}
