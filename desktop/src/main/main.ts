import path from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { Fsrs, Rating } from '../shared/fsrs'
import { setReview, studyDay, toggleStar } from '../shared/types'
import type { WebDavConfig } from '../shared/syncTypes'
import { createStores, type Stores } from './store'
import { runSync } from './sync'
import { testConnection } from './webdav'

let stores: Stores

function registerIpc(): void {
  ipcMain.handle('library:get', () => stores.library.get())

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
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 940,
    height: 660,
    minWidth: 480,
    minHeight: 420,
    title: 'Cards',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.loadFile(path.join(__dirname, '../../renderer/index.html'))
}

app.whenReady().then(() => {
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
