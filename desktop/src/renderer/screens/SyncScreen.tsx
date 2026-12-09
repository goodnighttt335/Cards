import { useState } from 'react'
import type { ScreenProps } from '../model'
import { Field, Section } from '../components'
import type { WebDavConfig } from '../../shared/syncTypes'
import { safeFileName } from '../../shared/importer'

export function SyncScreen({ ctx }: ScreenProps) {
  const [config, setConfig] = useState<WebDavConfig>(ctx.meta.config)
  const [passwordShown, setPasswordShown] = useState(false)

  async function save() {
    await window.cards.saveSyncConfig(config)
    ctx.refreshMeta()
    ctx.setInfo('设置已保存')
  }

  async function runImport(kind: 'files' | 'zip') {
    ctx.setBusy(true)
    ctx.setInfo(kind === 'zip' ? '正在导入 ZIP…' : '正在导入文件…')
    try {
      const result = kind === 'zip' ? await window.cards.importZip() : await window.cards.importFiles()
      if (result.cancelled) return ctx.setInfo('已取消导入')
      if (result.error) return ctx.setInfo(`导入失败：${result.error}`)
      if (!result.report) return ctx.setInfo('没有可导入的牌组文件')
      ctx.updateLibrary(() => result.library)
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
          <button onClick={() => ctx.runSync()} disabled={ctx.busy}>{ctx.busy ? '同步中…' : '立即同步'}</button>
        </div>
      </div>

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

      <Section title="从电脑导入">
        <p className="hint">支持 .txt / .md / .csv / .tsv（front :: back、Tab 分隔、Q: / A: 多行格式，Anki 纯文本导出），文件夹结构会变成牌组文件夹。</p>
        <div className="row">
          <button onClick={() => runImport('files')} disabled={ctx.busy}>选择文件…</button>
          <button onClick={() => runImport('zip')} disabled={ctx.busy}>选择 ZIP…</button>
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
  )
}
