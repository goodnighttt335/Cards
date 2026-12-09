import initSqlJs, { type Database } from 'sql.js'
import AdmZip from 'adm-zip'
import { buildApkgContents, missingApkgDecks } from '../shared/apkg'
import { importFiles, type IncomingFile } from '../shared/importer'
import type { LibraryData } from '../shared/types'
import type { AudioPack } from './audioPack'

export interface ApkgImportResult {
  library: LibraryData
  report: ReturnType<typeof importFiles>[1] | null
  cancelled: boolean
  audioClips: number
  skippedDecks: number
}

function rowsAsObjects(db: Database, sql: string): Record<string, string>[] {
  const result = db.exec(sql)[0]
  if (!result) return []
  return result.values.map((values) => Object.fromEntries(result.columns.map((column, i) => [column, String(values[i] ?? '')])))
}

export async function importApkg(file: string, library: LibraryData, audioPack: AudioPack): Promise<ApkgImportResult> {
  const zip = new AdmZip(file)
  const dbEntry = zip.getEntry('collection.anki21') ?? zip.getEntry('collection.anki2')
  if (!dbEntry) {
    if (zip.getEntry('collection.anki21b')) throw new Error('暂不支持新版 zstd 压缩的 .apkg，请在 Anki 导出时勾选「兼容旧版」。')
    throw new Error('无法识别的 .apkg 文件：缺少牌组数据库。')
  }
  const SQL = await initSqlJs({ locateFile: (name: string) => require.resolve(`sql.js/dist/${name}`) })
  const db: Database = new SQL.Database(dbEntry.getData())
  try {
    const meta = rowsAsObjects(db, 'SELECT decks, models FROM col LIMIT 1')[0]
    if (!meta) throw new Error('Anki 牌组数据库为空。')
    const decks = JSON.parse(meta.decks) as Record<string, { name?: string }>
    const models = JSON.parse(meta.models) as Record<string, { flds?: { name?: string }[] }>
    const deckNames = Object.fromEntries(Object.entries(decks).map(([id, deck]) => [id, deck.name?.trim() ?? '']).filter(([, name]) => name))
    const modelFields = Object.fromEntries(Object.entries(models).map(([id, model]) => [id, (model.flds ?? []).map((field) => field.name ?? '')]))
    const rows = rowsAsObjects(db, 'SELECT c.did, n.mid, n.flds FROM cards c JOIN notes n ON c.nid = n.id ORDER BY c.id') as { did: string; mid: string; flds: string }[]
    const mediaEntry = zip.getEntry('media')
    const mediaJson = mediaEntry ? JSON.parse(mediaEntry.getData().toString('utf8').trim() || '{}') as Record<string, string> : {}
    const mediaByName = Object.fromEntries(Object.entries(mediaJson).map(([id, name]) => [name, id]))
    const contents = await buildApkgContents({ decks: deckNames, models: modelFields, rows, mediaByName })

    // Existing decks are deliberately left untouched; audio is merged independently below.
    const missing = missingApkgDecks(library, contents.decks)
    const files: IncomingFile[] = missing.map((deck) => deck.file)
    const [nextLibrary, report] = files.length ? importFiles(library, files, false, true) : [library, null]
    const sources = new Map<string, Buffer>()
    for (const audio of contents.audio) {
      const entry = zip.getEntry(audio.mediaEntry)
      if (entry && entry.header.size > 0 && entry.header.size <= 1024 * 1024) sources.set(audio.name, entry.getData())
    }
    const audioClips = audioPack.merge(sources)
    return { library: nextLibrary, report, cancelled: false, audioClips, skippedDecks: contents.decks.length - missing.length }
  } finally {
    db.close()
  }
}
