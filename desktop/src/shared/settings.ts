// Ported from SettingsStore.kt. Settings are persisted in Electron's userData/settings.json.

export type TextSize = 'small' | 'medium' | 'large'
export type SpellInputMode = 'auto' | 'tiles' | 'keyboard'
export type NavTab = 'library' | 'starred' | 'search' | 'sync' | 'settings'

export interface AppSettings {
  frontSize: TextSize
  backSize: TextSize
  shuffle: boolean
  tabOrder: NavTab[]
  hiddenTabs: NavTab[]
  showNavLabels: boolean
  darkMode: boolean
  manualFolders: string[]
  showShuffleButton: boolean
  showPlayButton: boolean
  showPlayOnHome: boolean
  menuStudy: boolean
  menuPractice: boolean
  showTipsButton: boolean
  showCardCount: boolean
  showDeckCount: boolean
  showNewCount: boolean
  showDueCount: boolean
  studyFullScreen: boolean
  seenStudyTips: boolean
  seenWelcome: boolean
  welcomeVersionSeen: number
  doubleTapPractice: boolean
  leftAlignCards: boolean
  displayScale: number
  displayCustom: boolean
  fullScreenEdit: boolean
  fullScreenStar: boolean
  fullScreenAllCards: boolean
  seededExamples: boolean
  seenPracticeTips: boolean
  seenModesTips: boolean
  backupReminder: boolean
  backupEveryDays: number
  lastBackupAt: number
  backupPromptAt: number
  dailyNewLimit: number
  deckDailyNewLimits: Record<string, number>
  autoPlayAudio: boolean
  spellInputMode: SpellInputMode
  spellShowKanjiHint: boolean
  practiceFilters: { due: boolean; new: boolean; starred: boolean }
}

export const ALL_TABS: NavTab[] = ['library', 'starred', 'search', 'sync', 'settings']

export const TAB_LABELS: Record<NavTab, string> = {
  library: '首页',
  starred: '收藏',
  search: '搜索',
  sync: '同步',
  settings: '设置',
}

export function defaultSettings(): AppSettings {
  return {
    frontSize: 'medium',
    backSize: 'medium',
    shuffle: true,
    tabOrder: ['library', 'starred', 'search', 'sync', 'settings'],
    hiddenTabs: ['sync'],
    showNavLabels: true,
    darkMode: false,
    manualFolders: [],
    showShuffleButton: true,
    showPlayButton: true,
    showPlayOnHome: true,
    menuStudy: true,
    menuPractice: true,
    showTipsButton: true,
    showCardCount: true,
    showDeckCount: true,
    showNewCount: true,
    showDueCount: true,
    studyFullScreen: true,
    seenStudyTips: false,
    seenWelcome: false,
    welcomeVersionSeen: 0,
    doubleTapPractice: true,
    leftAlignCards: false,
    displayScale: 100,
    displayCustom: false,
    fullScreenEdit: false,
    fullScreenStar: false,
    fullScreenAllCards: false,
    seededExamples: true,
    seenPracticeTips: false,
    seenModesTips: false,
    backupReminder: true,
    backupEveryDays: 30,
    lastBackupAt: 0,
    backupPromptAt: 0,
    dailyNewLimit: 20,
    deckDailyNewLimits: {},
    autoPlayAudio: true,
    spellInputMode: 'auto',
    spellShowKanjiHint: false,
    practiceFilters: { due: false, new: false, starred: false },
  }
}

export function visibleTabs(settings: AppSettings): NavTab[] {
  return settings.tabOrder.filter((t) => !settings.hiddenTabs.includes(t))
}

export function dailyNewLimitFor(settings: AppSettings, deckId: string): number {
  return settings.deckDailyNewLimits[deckId] ?? settings.dailyNewLimit
}

export function isManualFolder(settings: AppSettings, folderId: string | null): boolean {
  return settings.manualFolders.includes(folderId ?? '')
}

export function withDeckDailyNewLimit(settings: AppSettings, deckId: string, limit: number | null): AppSettings {
  const deckDailyNewLimits = { ...settings.deckDailyNewLimits }
  if (limit === null) delete deckDailyNewLimits[deckId]
  else deckDailyNewLimits[deckId] = Math.max(0, limit)
  return { ...settings, deckDailyNewLimits }
}

export function withManualFolder(settings: AppSettings, folderId: string | null, manual: boolean): AppSettings {
  const key = folderId ?? ''
  const manualFolders = manual
    ? [...new Set([...settings.manualFolders, key])]
    : settings.manualFolders.filter((f) => f !== key)
  return { ...settings, manualFolders }
}
