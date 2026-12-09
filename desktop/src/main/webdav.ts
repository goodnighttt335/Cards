// Node-side WebDAV client. Same verbs and defaults as WebDavClient.kt on origin/feat/sync.
// Running in Electron's main process means Basic Auth and gzip files are not subject to CORS.

import { Buffer } from 'node:buffer'
import type { WebDavConfig } from '../shared/syncTypes'
import { DEFAULT_WEBDAV_CONFIG } from '../shared/syncTypes'

export interface RemoteMeta {
  size: number
  etag: string | null
  lastModified: string | null
}

export function remoteVersion(meta: RemoteMeta): string | null {
  if (meta.etag) return meta.etag
  return meta.lastModified ? `${meta.lastModified}:${meta.size}` : null
}

function serverBase(config: WebDavConfig): string {
  const raw = (config.serverUrl || DEFAULT_WEBDAV_CONFIG.serverUrl).trim()
  return raw.endsWith('/') ? raw : `${raw}/`
}

function folderUrl(config: WebDavConfig): string {
  const segments = config.remoteFolder.split('/').map((s) => s.trim()).filter(Boolean)
  return `${serverBase(config)}${segments.map(encodeURIComponent).join('/')}${segments.length ? '/' : ''}`
}

function fileUrl(config: WebDavConfig, fileName: string): string {
  const parts = fileName.split('/').map((s) => s.trim()).filter(Boolean)
  return `${folderUrl(config)}${parts.map(encodeURIComponent).join('/')}`
}

function auth(config: WebDavConfig): string {
  return `Basic ${Buffer.from(`${config.username}:${config.password}`, 'utf8').toString('base64')}`
}

function checkAuth(status: number): void {
  if (status === 401 || status === 403) {
    throw new Error(`WebDAV 认证失败（HTTP ${status}），请检查账号和应用密码。`)
  }
}

async function request(
  config: WebDavConfig,
  url: string,
  method: string,
  body?: Uint8Array,
  contentType?: string,
  timeoutMs = 45_000,
): Promise<Response> {
  const headers: Record<string, string> = { Authorization: auth(config) }
  if (contentType) headers['Content-Type'] = contentType
  return fetch(url, {
    method,
    headers,
    body: body ? (new Uint8Array(body)).buffer as ArrayBuffer : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  })
}

export async function ensureFolder(config: WebDavConfig, subPath = ''): Promise<void> {
  const segments = [...config.remoteFolder.split('/'), ...subPath.split('/')].map((s) => s.trim()).filter(Boolean)
  let current = serverBase(config)
  for (const segment of segments) {
    current = `${current}${encodeURIComponent(segment)}/`
    const res = await request(config, current, 'MKCOL')
    checkAuth(res.status)
    // 405 = the collection already exists, which is fine.
    if (!(res.ok || res.status === 405)) {
      throw new Error(`创建远端目录失败（HTTP ${res.status} ${res.statusText}）`)
    }
  }
}

export async function testConnection(config: WebDavConfig): Promise<void> {
  await ensureFolder(config)
  const body = new TextEncoder().encode(
    '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
  )
  const res = await request(config, folderUrl(config), 'PROPFIND', body, 'application/xml; charset=utf-8')
  checkAuth(res.status)
  if (!res.ok) throw new Error(`连接目录失败（HTTP ${res.status} ${res.statusText}）`)
}

export async function headMeta(config: WebDavConfig, fileName: string): Promise<RemoteMeta | null> {
  const res = await request(config, fileUrl(config, fileName), 'HEAD')
  checkAuth(res.status)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`检查 ${fileName} 失败（HTTP ${res.status} ${res.statusText}）`)
  const size = Number(res.headers.get('content-length') ?? '-1')
  return {
    size: Number.isFinite(size) ? size : -1,
    etag: res.headers.get('etag')?.trim() || null,
    lastModified: res.headers.get('last-modified')?.trim() || null,
  }
}

export async function getBytes(
  config: WebDavConfig,
  fileName: string,
  timeoutMs = 45_000,
): Promise<{ bytes: Buffer; etag: string | null } | null> {
  const res = await request(config, fileUrl(config, fileName), 'GET', undefined, undefined, timeoutMs)
  checkAuth(res.status)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`下载 ${fileName} 失败（HTTP ${res.status} ${res.statusText}）`)
  return {
    bytes: Buffer.from(await res.arrayBuffer()),
    etag: res.headers.get('etag')?.trim() || null,
  }
}

export async function putBytes(
  config: WebDavConfig,
  fileName: string,
  bytes: Buffer,
  contentType = 'application/gzip',
  timeoutMs = 45_000,
): Promise<string | null> {
  const parts = fileName.split('/').map((s) => s.trim()).filter(Boolean)
  const subDir = parts.length > 1 ? parts.slice(0, -1).join('/') : ''
  await ensureFolder(config, subDir)
  const res = await request(config, fileUrl(config, fileName), 'PUT', bytes, contentType, timeoutMs)
  checkAuth(res.status)
  if (!res.ok) throw new Error(`上传 ${fileName} 失败（HTTP ${res.status} ${res.statusText}）`)
  return res.headers.get('etag')?.trim() || null
}
