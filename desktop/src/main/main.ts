import path from 'node:path'
import fs from 'node:fs'
import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron'
import AdmZip from 'adm-zip'
import { Fsrs, Rating } from '../shared/fsrs'
import { setReview, studyDay, toggleStar, type LibraryData } from '../shared/types'
import type { WebDavConfig } from '../shared/syncTypes'
import type { AppSettings } from '../shared/settings'
import { createStores, type Stores } from './store'
import { runSync } from './sync'
import { testConnection } from './webdav'
import {
  deckText,
  importFiles,
  libraryAsFiles,
  safeFileName,
  type ImportReport,
  type IncomingFile,
} from '../shared/importer'

let stores: Stores

const SUPPORTED = ['txt', 'md', 'markdown', 'text', 'csv', 'tsv']

function registerIpc(): void {
  ipcMain.handle('library:get', () => stores.library.get())
  ipcMain.handle('library:set', (_event, library: LibraryData) => {
    stores.library.set(library)
    return library
  })

  ipcMain.handle('library:rate', (_event, cardId: string, rating: number) => {
    const now = Date.now()
    const library = stores.library.get()
    const card = library.cards.find((c) => c.id === cardId)
    if (!card) throw new Error(`找不到卡片 ${cardId}`)
    const next = new Fsrs().next(card.review, rating as Rating, now)
    const updated = setReview(library, cardId, next, studyDay(now))
    stores.library.set(updated)
    return updated
  })

  ipcMain.handle('library:star', (_event, cardId: string) => {
    const updated = toggleStar(stores.library.get(), cardId)
    stores.library.set(updated)
    return updated
  })

  ipcMain.handle('settings:get', () => stores.settings.get())
  ipcMain.handle('settings:set', (_event, settings: AppSettings) => {
    stores.settings.set(settings)
    return settings
  })

  ipcMain.handle('sync:meta', () => stores.meta.get())
  ipcMain.handle('sync:config:save', (_event, config: WebDavConfig) => {
    stores.meta.update((m) => ({ ...m, config }))
    return stores.meta.get()
  })
  ipcMain.handle('sync:test', async () => {
    await testConnection(stores.meta.get().config)
    return '连接成功，远端目录已就绪。'
  })
  ipcMain.handle('sync:run', () => runSync(stores))

  ipcMain.handle('files:import', async (): Promise<{ library: LibraryData; report: ImportReport | null; cancelled: boolean }> => {
    const result = await dialog.showOpenDialog({
      title: '导入牌组文件（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '牌组文件', extensions: SUPPORTED },
        { name: '所有文件', extensions: ['*'] },
      ],
    })
    if (result.canceled || !result.filePaths.length) {
      return { library: stores.library.get(), report: null, cancelled: true }
    }
    const files: IncomingFile[] = result.filePaths.map((p) => ({
      path: path.basename(p),
      content: fs.readFileSync(p, 'utf8'),
    }))
    const [next, report] = importFiles(stores.library.get(), files)
    stores.library.set(next)
    return { library: next, report, cancelled: false }
  })

  ipcMain.handle('files:importZip', async (): Promise<{ library: LibraryData; report: ImportReport | null; cancelled: boolean; error?: string }> => {
    const result = await dialog.showOpenDialog({
      title: '导入牌组 ZIP 压缩包',
      properties: ['openFile'],
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
    })
    if (result.canceled || !result.filePaths.length) {
      return { library: stores.library.get(), report: null, cancelled: true }
    }
    try {
      const zip = new AdmZip(result.filePaths[0])
      const files: IncomingFile[] = zip.getEntries()
        .filter((e) => !e.isDirectory && SUPPORTED.includes(e.entryName.substring(e.entryName.lastIndexOf('.') + 1).toLowerCase()))
        .map((e) => ({
          path: e.entryName.replace(/^Cards\//i, ''),
          content: e.getData().toString('utf8'),
        }))
      const [next, report] = importFiles(stores.library.get(), files)
      stores.library.set(next)
      return { library: next, report, cancelled: false }
    } catch (error) {
      return { library: stores.library.get(), report: null, cancelled: false, error: String(error) }
    }
  })

  ipcMain.handle('files:exportZip', async (): Promise<{ cancelled: boolean; path?: string; count?: number }> => {
    const result = await dialog.showSaveDialog({
      title: '导出全部卡片',
      defaultPath: safeFileName('Cards', 'zip'),
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
    })
    if (result.canceled || !result.filePath) return { cancelled: true }
    const library = stores.library.get()
    const zip = new AdmZip()
    for (const file of libraryAsFiles(library)) {
      zip.addFile(file.path, Buffer.from(file.content, 'utf8'))
    }
    zip.writeZip(result.filePath)
    stores.settings.update((s) => ({ ...s, lastBackupAt: Date.now() }))
    return { cancelled: false, path: result.filePath, count: library.decks.length }
  })

  ipcMain.handle('files:exportDeck', async (_event, deckId: string): Promise<{ cancelled: boolean; path?: string }> => {
    const library = stores.library.get()
    const deck = library.decks.find((d) => d.id === deckId)
    if (!deck) return { cancelled: true }
    const result = await dialog.showSaveDialog({
      title: `导出牌组：${deck.name}`,
      defaultPath: safeFileName(deck.name, 'txt'),
      filters: [{ name: '文本文件', extensions: ['txt'] }],
    })
    if (result.canceled || !result.filePath) return { cancelled: true }
    fs.writeFileSync(result.filePath, deckText(library, deckId), 'utf8')
    return { cancelled: false, path: result.filePath }
  })
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 640,
    minHeight: 480,
    title: 'Cards',
    // 桌面端不应出现 File/Edit/View/Window/Help 这类网页式菜单栏
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.loadFile(path.join(__dirname, '../../renderer/index.html'))
}

app.whenReady().then(() => {
  // 彻底移除默认菜单栏（autoHideMenuBar 只是隐藏，按 Alt 还会弹出）
  Menu.setApplicationMenu(null)
  stores = createStores()
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
