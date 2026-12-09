import { useEffect, useState } from 'react'
import type { ScreenProps } from '../model'
import { Field, Section } from '../components'
import type { WebDavConfig } from '../../shared/syncTypes'
import { safeFileName } from '../../shared/importer'
import { getAudioStatus, invalidateAudioStatus } from '../audio'
import type { AudioCoverage, AudioStatus, ImportResult } from '../api'

export function SyncScreen({ ctx }: ScreenProps) {
  const [config, setConfig] = useState<WebDavConfig>(ctx.meta.config)
  const [passwordShown, setPasswordShown] = useState(false)
  const [audioStatus, setAudioStatus] = useState<AudioStatus | null>(null)
  const [coverage, setCoverage] = useState<AudioCoverage | null>(null)

  useEffect(() => {
    const refresh = () => { void refreshAudio() }
    void refreshAudio()
    window.addEventListener('cards-audio-changed', refresh)
    return () => window.removeEventListener('cards-audio-changed', refresh)
  }, [])

  async function refreshAudio() {
    invalidateAudioStatus()
    try {
      setAudioStatus(await getAudioStatus())
      setCoverage(await window.cards.getAudioCoverage())
    } catch {
      setAudioStatus(null)
      setCoverage(null)
    }
  }

  async function runLibrarySync() {
    ctx.setBusy(true)
    try {
      ctx.setInfo(await window.cards.runSync())
      ctx.refreshMeta()
    } catch (e) {
      ctx.setInfo(String(e))
    } finally {
      ctx.setBusy(false)
    }
  }

  async function runAudioSync() {
    ctx.setBusy(true)
    try {
      ctx.setInfo(await window.cards.syncAudio())
      await refreshAudio()
    } catch (e) {
      ctx.setInfo(String(e))
    } finally {
      ctx.setBusy(false)
    }
  }

  async function importAudio() {
    ctx.setBusy(true)
    try {
      const result = await window.cards.importAudio()
      if (result.cancelled) return ctx.setInfo('已取消音频导入')
      await refreshAudio()
      ctx.setInfo(`已导入 ${result.clips} 条离线录音。`)
    } catch (e) {
      ctx.setInfo(String(e))
    } finally {
      ctx.setBusy(false)
    }
  }

  async function exportAudio() {
    try {
      const result = await window.cards.exportAudio()
      ctx.setInfo(result.cancelled ? '已取消导出' : `音频包已导出到 ${result.path}`)
    } catch (e) {
      ctx.setInfo(String(e))
    }
  }

  async function save() {
    await window.cards.saveSyncConfig(config)
    ctx.refreshMeta()
    ctx.setInfo('设置已保存')
  }

  async function runImport(kind: 'files' | 'zip' | 'apkg') {
    ctx.setBusy(true)
    ctx.setInfo(kind === 'apkg' ? '正在解析 Anki 牌组与音频…' : kind === 'zip' ? '正在导入 ZIP…' : '正在导入文件…')
    try {
      const result: ImportResult | (ImportResult & { audioClips: number; skippedDecks: number }) = kind === 'apkg' ? await window.cards.importApkg() : kind === 'zip' ? await window.cards.importZip() : await window.cards.importFiles()
      if (result.cancelled) return ctx.setInfo('已取消导入')
      if (result.error) return ctx.setInfo(`导入失败：${result.error}`)
      ctx.updateLibrary(() => result.library)
      if (kind === 'apkg') {
        const apkgResult = result as ImportResult & { audioClips: number; skippedDecks: number }
        invalidateAudioStatus()
        await refreshAudio()
        const deckNote = apkgResult.report?.summary ?? `已有 ${apkgResult.skippedDecks} 个牌组，保持不变`
        ctx.setInfo(`apkg 导入完成：${deckNote} · 新增 ${apkgResult.audioClips} 条录音。`)
        return
      }
      if (!result.report) return ctx.setInfo('没有可导入的牌组文件')
      const warnings = result.report.warnings.slice(0, 3).join('；')
      ctx.setInfo(`导入完成：${result.report.summary}${warnings ? ` · 提醒：${warnings}` : ''}`)
    } finally {
      ctx.setBusy(false)
    }
  }

  async function exportAll() {
    ctx.setBusy(true)
    try {
      const result = await window.cards.exportZip()
      ctx.setInfo(result.cancelled ? '已取消导出' : `已导出 ${result.count} 个牌组到 ${result.path}`)
      ctx.refreshMeta()
    } finally {
      ctx.setBusy(false)
    }
  }

  return (
    <div className="page sync-page">
      <div className="page-head">
        <div>
          <h1>同步与导入</h1>
          <p className="muted">与手机版使用同一套 WebDAV 协议：catalog.json.gz + progress.json.gz</p>
        </div>
        <div className="page-actions">
          <button onClick={() => void runLibrarySync()} disabled={ctx.busy}>{ctx.busy ? '同步中…' : '立即同步'}</button>
        </div>
      </div>

      <div className="sync-grid">
      <div className="sync-col">
      <Section title="WebDAV 设置">
        <Field label="服务器地址">
          <input value={config.serverUrl} onChange={(e) => setConfig({ ...config, serverUrl: e.target.value })} />
        </Field>
        <Field label="账号">
          <input value={config.username} onChange={(e) => setConfig({ ...config, username: e.target.value })} />
        </Field>
        <Field label="应用密码">
          <div className="password-row">
            <input type={passwordShown ? 'text' : 'password'} value={config.password} onChange={(e) => setConfig({ ...config, password: e.target.value })} />
            <button onClick={() => setPasswordShown(!passwordShown)}>{passwordShown ? '隐藏' : '显示'}</button>
          </div>
        </Field>
        <Field label="远端目录">
          <input value={config.remoteFolder} onChange={(e) => setConfig({ ...config, remoteFolder: e.target.value })} />
        </Field>
        <div className="row">
          <button onClick={save}>保存</button>
          <button onClick={async () => { try { ctx.setInfo(await window.cards.testSync()) } catch (e) { ctx.setInfo(String(e)) } }}>测试连接</button>
        </div>
        <p className="hint">
          上次同步：{ctx.meta.lastSyncAt ? new Date(ctx.meta.lastSyncAt).toLocaleString() : '从未'}
          {ctx.meta.lastSummary ? ` · ${ctx.meta.lastSummary}` : ''}
        </p>
      </Section>
      </div>

      <div className="sync-col">
      <Section title="从电脑导入">
        <p className="hint">支持 .apkg（Anki 牌组与录音）、.txt / .md / .csv / .tsv（front :: back、Tab 分隔、Q: / A: 多行格式、Anki 纯文本导出），文件夹结构会变成牌组文件夹。</p>
        <p className="hint">导入 .apkg 时：已有牌组保持不变、不覆盖学习进度；缺失牌组才会新建；录音只补充缺失项。</p>
        <div className="row">
          <button onClick={() => runImport('apkg')} disabled={ctx.busy}>选择 apkg…</button>
          <button onClick={() => runImport('files')} disabled={ctx.busy}>选择文件…</button>
          <button onClick={() => runImport('zip')} disabled={ctx.busy}>选择 ZIP…</button>
        </div>
      </Section>

      <Section title="离线语音包">
        <p className="hint">
          与手机版共用 word-audio.zip。播放时优先查找本地录音，没有录音则使用系统日语/英语语音。
          {audioStatus ? ` 当前${audioStatus.exists ? `有 ${audioStatus.clips} 条录音（${(audioStatus.size / 1024 / 1024).toFixed(1)} MB）` : '没有音频包'}。` : ''}
        </p>
        {coverage && (
          <p className="hint">
            词库共 {coverage.cards} 张卡片，其中 {coverage.covered} 张有录音
            {coverage.covered === 0 ? '：当前牌组没有配套录音，只能使用系统语音；若系统未装日语语音就会没有声音。' : '，其余卡片使用系统语音。'}
          </p>
        )}
        <div className="row">
          <button onClick={() => void runAudioSync()} disabled={ctx.busy}>同步离线音频包</button>
          <button onClick={() => void importAudio()} disabled={ctx.busy}>导入音频包…</button>
          <button onClick={() => void exportAudio()} disabled={ctx.busy || !audioStatus?.exists}>导出音频包…</button>
        </div>
      </Section>

      <Section title="导出备份">
        <p className="hint">导出全部卡片为 ZIP（每个牌组一个 -txt 文件），可保存到本机或云盘，也可以导入回手机版。</p>
        <div className="row">
          <button onClick={exportAll} disabled={ctx.busy}>导出全部卡片…</button>
        </div>
        <p className="hint">建议文件名：{safeFileName('Cards', 'zip')}</p>
      </Section>
      </div>
      </div>
    </div>
  )
}
