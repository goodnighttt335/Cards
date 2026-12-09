import type { StudyTask } from '../shared/session'
import type { Rating } from '../shared/fsrs'
import { contextBridge, ipcRenderer } from 'electron'

// The renderer never touches Node directly; it only sees this small, explicit API.
contextBridge.exposeInMainWorld('cards', {
  getLibrary: () => ipcRenderer.invoke('library:get'),
  setLibrary: (library: unknown) => ipcRenderer.invoke('library:set', library),
  rateCard: (cardId: string, rating: number) => ipcRenderer.invoke('library:rate', cardId, rating),
  completeTask: (task: StudyTask, rating: Rating | undefined, outcome: Rating) => ipcRenderer.invoke('library:completeTask', task, rating, outcome),
  toggleStar: (cardId: string) => ipcRenderer.invoke('library:star', cardId),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (settings: unknown) => ipcRenderer.invoke('settings:set', settings),
  getSyncMeta: () => ipcRenderer.invoke('sync:meta'),
  saveSyncConfig: (config: unknown) => ipcRenderer.invoke('sync:config:save', config),
  testSync: () => ipcRenderer.invoke('sync:test'),
  runSync: () => ipcRenderer.invoke('sync:run'),
  syncAudio: () => ipcRenderer.invoke('sync:audio'),
  getAudioStatus: () => ipcRenderer.invoke('audio:status'),
  getAudioCoverage: () => ipcRenderer.invoke('audio:coverage'),
  readAudio: (name: string) => ipcRenderer.invoke('audio:read', name),
  importAudio: () => ipcRenderer.invoke('audio:import'),
  exportAudio: () => ipcRenderer.invoke('audio:export'),
  importFiles: () => ipcRenderer.invoke('files:import'),
  importApkg: () => ipcRenderer.invoke('files:importApkg'),
  importZip: () => ipcRenderer.invoke('files:importZip'),
  exportZip: () => ipcRenderer.invoke('files:exportZip'),
  exportDeck: (deckId: string) => ipcRenderer.invoke('files:exportDeck', deckId),
})
