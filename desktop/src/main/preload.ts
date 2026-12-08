import { contextBridge, ipcRenderer } from 'electron'

// The renderer never touches Node directly; it only sees this small, explicit API.
contextBridge.exposeInMainWorld('cards', {
  getLibrary: () => ipcRenderer.invoke('library:get'),
  rateCard: (cardId: string, rating: number) => ipcRenderer.invoke('library:rate', cardId, rating),
  toggleStar: (cardId: string) => ipcRenderer.invoke('library:star', cardId),
  getSyncMeta: () => ipcRenderer.invoke('sync:meta'),
  saveSyncConfig: (config: unknown) => ipcRenderer.invoke('sync:config:save', config),
  testSync: () => ipcRenderer.invoke('sync:test'),
  runSync: () => ipcRenderer.invoke('sync:run'),
})
