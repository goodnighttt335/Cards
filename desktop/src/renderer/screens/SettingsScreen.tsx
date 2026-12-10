import type { ScreenProps } from '../model'
import { Field, Section, Switch } from '../components'
import {
  ALL_TABS,
  TAB_LABELS,
  visibleTabs,
  type NavTab,
  type SpellInputMode,
  type TextSize,
} from '../../shared/settings'

export function SettingsScreen({ ctx }: ScreenProps) {
  const s = ctx.settings
  const set = (patch: Partial<typeof s>) => ctx.updateSettings((old) => ({ ...old, ...patch }))

  function toggleTab(tab: NavTab) {
    if (tab === 'library' || tab === 'settings') return
    const hidden = s.hiddenTabs.includes(tab)
      ? s.hiddenTabs.filter((t) => t !== tab)
      : [...s.hiddenTabs, tab]
    set({ hiddenTabs: hidden })
  }

  function moveTab(tab: NavTab, delta: number) {
    const order = [...s.tabOrder]
    const at = order.indexOf(tab)
    const to = at + delta
    if (at < 0 || to < 0 || to >= order.length) return
    ;[order[at], order[to]] = [order[to], order[at]]
    set({ tabOrder: order })
  }

  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <h1>设置</h1>
          <p className="muted">设置保存在本机，随 WebDAV 同步的只有词库和进度</p>
        </div>
      </div>

      <Section title="显示">
        <Field label="正面字号">
          <select value={s.frontSize} onChange={(e) => set({ frontSize: e.target.value as TextSize })}>
            <option value="small">小</option><option value="medium">中</option><option value="large">大</option>
          </select>
        </Field>
        <Field label="背面字号">
          <select value={s.backSize} onChange={(e) => set({ backSize: e.target.value as TextSize })}>
            <option value="small">小</option><option value="medium">中</option><option value="large">大</option>
          </select>
        </Field>
        <Field label="界面缩放">
          <div className="row">
            <button onClick={() => set({ displayScale: Math.max(80, s.displayScale - 5), displayCustom: true })}>−</button>
            <span>{s.displayScale}%</span>
            <button onClick={() => set({ displayScale: Math.min(150, s.displayScale + 5), displayCustom: true })}>＋</button>
            <button onClick={() => set({ displayScale: 100, displayCustom: false })}>重置</button>
          </div>
        </Field>
        <Switch label="深色模式" checked={s.darkMode} onChange={(v) => set({ darkMode: v })} />
        <Switch label="卡片文字左对齐" checked={s.leftAlignCards} onChange={(v) => set({ leftAlignCards: v })} />
        <Switch label="底部导航显示文字" checked={s.showNavLabels} onChange={(v) => set({ showNavLabels: v })} />
      </Section>

      <Section title="学习与练习">
        <Switch label="打乱学习顺序" checked={s.shuffle} onChange={(v) => set({ shuffle: v })} />
        <p className="hint">先复习到期旧词再学新词；开启后在各阶段内打乱顺序，并从全部未学新词中随机抽取今日额度。</p>
        <Switch label="显示重排按钮" checked={s.showShuffleButton} onChange={(v) => set({ showShuffleButton: v })} />
        <Switch label="显示 ▷ 学习菜单" checked={s.showPlayButton} onChange={(v) => set({ showPlayButton: v })} />
        <Switch label="首页也显示 ▷ 菜单" checked={s.showPlayOnHome} onChange={(v) => set({ showPlayOnHome: v })} />
        <Switch label="菜单里的「学习」" checked={s.menuStudy} onChange={(v) => set({ menuStudy: v })} />
        <Switch label="菜单里的「练习」" checked={s.menuPractice} onChange={(v) => set({ menuPractice: v })} />
        <Switch label="显示学习提示" checked={s.showTipsButton} onChange={(v) => set({ showTipsButton: v })} />
        <Switch label="翻面后 / 拼写开始时自动朗读" checked={s.autoPlayAudio} onChange={(v) => set({ autoPlayAudio: v })} />
        <p className="hint">优先播放与手机端共享的离线录音；没有录音时使用系统语音。Windows 可在「设置 → 时间和语言 → 语音」中添加日语或英语语音包。</p>
        <Field label={`每日新卡目标（0 = 不限，当前 ${s.dailyNewLimit}）`}>
          <input type="number" min="0" value={s.dailyNewLimit} onChange={(e) => set({ dailyNewLimit: Math.max(0, parseInt(e.target.value || '0', 10)) })} />
        </Field>
        <p className="hint">单个牌组可以单独覆盖，在牌组页「▾ 更多 → 每日新卡目标」里设置。</p>
      </Section>

      <Section title="默写">
        <Field label="输入方式">
          <select value={s.spellInputMode} onChange={(e) => set({ spellInputMode: e.target.value as SpellInputMode })}>
            <option value="auto">自动（英语键盘 / 日语拼块）</option>
            <option value="tiles">点选拼块</option>
            <option value="keyboard">键盘输入</option>
          </select>
        </Field>
        <Switch label="允许汉字提示" checked={s.spellShowKanjiHint} onChange={(v) => set({ spellShowKanjiHint: v })} />
      </Section>

      <Section title="列表显示">
        <Switch label="显示卡片数量" checked={s.showCardCount} onChange={(v) => set({ showCardCount: v })} />
        <Switch label="显示牌组数量" checked={s.showDeckCount} onChange={(v) => set({ showDeckCount: v })} />
        <Switch label="显示「N 新」" checked={s.showNewCount} onChange={(v) => set({ showNewCount: v })} />
        <Switch label="显示「N 到期」" checked={s.showDueCount} onChange={(v) => set({ showDueCount: v })} />
      </Section>

      <Section title="底部导航">
        <p className="hint">首页和设置不可隐藏。可调整顺序或隐藏不常用的入口。</p>
        {ALL_TABS.map((tab) => (
          <div key={tab} className="nav-row">
            <span>{TAB_LABELS[tab]}</span>
            <div className="row">
              <button className="icon-btn" disabled={tab === 'library' || tab === 'settings'} onClick={() => moveTab(tab, -1)}>↑</button>
              <button className="icon-btn" disabled={tab === 'library' || tab === 'settings'} onClick={() => moveTab(tab, 1)}>↓</button>
              <Switch label="显示" checked={visibleTabs(s).includes(tab)} onChange={() => toggleTab(tab)} />
            </div>
          </div>
        ))}
      </Section>

      <Section title="备份提醒">
        <Switch label="定期提醒导出备份" checked={s.backupReminder} onChange={(v) => set({ backupReminder: v })} />
        <Field label="提醒间隔">
          <select value={s.backupEveryDays} onChange={(e) => set({ backupEveryDays: parseInt(e.target.value, 10) })}>
            <option value={14}>每两周</option>
            <option value={30}>每月</option>
          </select>
        </Field>
        <p className="hint">上次导出：{s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString() : '从未'}</p>
      </Section>
    </div>
  )
}
