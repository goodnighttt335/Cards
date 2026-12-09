/**
 * 生成桌面端应用图标 build/icon.ico。
 *
 * 不依赖任何图形库：用亚像素采样绘制「两张叠放的记忆卡片」，直接输出
 * 32 位 BMP 条目（<=128px）与 PNG 条目（256px），两者混合是 Windows ICO 的通用做法。
 *
 * 用法：node build/make-icon.js
 */
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const SS = 4 // 每个方向 4 倍超采样，用于抗锯齿

function inRoundRect(px, py, cx, cy, w, h, r, angle) {
  const c = Math.cos(-angle)
  const s = Math.sin(-angle)
  const dx = px - cx
  const dy = py - cy
  const x = dx * c - dy * s
  const y = dx * s + dy * c
  const hw = w / 2
  const hh = h / 2
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  if (ax > hw || ay > hh) return false
  const qx = ax - (hw - r)
  const qy = ay - (hh - r)
  if (qx <= 0 || qy <= 0) return true
  return qx * qx + qy * qy <= r * r
}

/** 把卡片局部坐标映射回全局坐标，便于在卡片上画条纹。 */
function toLocal(px, py, cx, cy, angle) {
  const c = Math.cos(-angle)
  const s = Math.sin(-angle)
  const dx = px - cx
  const dy = py - cy
  return [dx * c - dy * s, dx * s + dy * c]
}

function inLocalRect(lx, ly, x, y, w, h) {
  return lx >= x && lx <= x + w && ly >= y && ly <= y + h
}

function render(size) {
  const out = Buffer.alloc(size * size * 4)
  const bgTop = [0x4f, 0x8c, 0xff]
  const bgBottom = [0x1e, 0x4c, 0xd8]
  const backCard = [0x14, 0x33, 0x84, 1]
  const frontCard = [255, 255, 255, 1]
  const bar = [0x9d, 0xbd, 0xf8]

  const bgR = 0.23 * size
  const backAngle = 0.32
  const frontAngle = -0.15
  const cardW = 0.40 * size
  const cardH = 0.55 * size
  const cardR = 0.05 * size
  const backCx = 0.615 * size
  const backCy = 0.42 * size
  const frontCx = 0.42 * size
  const frontCy = 0.565 * size

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS
          const py = y + (sy + 0.5) / SS

          let cr = 0
          let cg = 0
          let cb = 0
          let ca = 0

          if (inRoundRect(px, py, size / 2, size / 2, 0.98 * size, 0.98 * size, bgR, 0)) {
            const t = py / size
            cr = bgTop[0] + (bgBottom[0] - bgTop[0]) * t
            cg = bgTop[1] + (bgBottom[1] - bgTop[1]) * t
            cb = bgTop[2] + (bgBottom[2] - bgTop[2]) * t
            ca = 1
          }

          if (inRoundRect(px, py, backCx, backCy, cardW, cardH, cardR, backAngle)) {
            const ba = backCard[3]
            cr = cr * (1 - ba) + backCard[0] * ba
            cg = cg * (1 - ba) + backCard[1] * ba
            cb = cb * (1 - ba) + backCard[2] * ba
            ca = ca + ba * (1 - ca)
          }

          if (inRoundRect(px, py, frontCx, frontCy, cardW, cardH, cardR, frontAngle)) {
            cr = frontCard[0]
            cg = frontCard[1]
            cb = frontCard[2]
            ca = 1

            const [lx, ly] = toLocal(px, py, frontCx, frontCy, frontAngle)
            const bars = [
              [-0.13 * size, -0.1 * size, 0.26 * size, 0.035 * size],
              [-0.13 * size, -0.01 * size, 0.21 * size, 0.035 * size],
              [-0.13 * size, 0.08 * size, 0.14 * size, 0.035 * size],
            ]
            for (const [bx, by, bw, bh] of bars) {
              if (inLocalRect(lx, ly, bx, by, bw, bh)) {
                cr = bar[0]
                cg = bar[1]
                cb = bar[2]
              }
            }
          }

          r += cr * ca
          g += cg * ca
          b += cb * ca
          a += ca
        }
      }
      const n = SS * SS
      const i = (y * size + x) * 4
      const alpha = a / n
      out[i] = Math.round(r / n / (alpha || 1) || 0)
      out[i + 1] = Math.round(g / n / (alpha || 1) || 0)
      out[i + 2] = Math.round(b / n / (alpha || 1) || 0)
      out[i + 3] = Math.round(alpha * 255)
    }
  }
  return out
}

// ---- PNG ----
const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---- BMP (ICO 内的 DIB) ----
function encodeBmp(rgba, size) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = ((size - 1 - y) * size + x) * 4
      const dst = (y * size + x) * 4
      pixels[dst] = rgba[src + 2]
      pixels[dst + 1] = rgba[src + 1]
      pixels[dst + 2] = rgba[src]
      pixels[dst + 3] = rgba[src + 3]
    }
  }
  const maskRow = Math.ceil(size / 32) * 4
  const mask = Buffer.alloc(maskRow * size)
  return Buffer.concat([header, pixels, mask])
}

function buildIco(entries) {
  const dir = Buffer.alloc(6 + entries.length * 16)
  dir.writeUInt16LE(0, 0)
  dir.writeUInt16LE(1, 2)
  dir.writeUInt16LE(entries.length, 4)
  let offset = dir.length
  entries.forEach((entry, i) => {
    const at = 6 + i * 16
    dir[at] = entry.size >= 256 ? 0 : entry.size
    dir[at + 1] = entry.size >= 256 ? 0 : entry.size
    dir[at + 2] = 0
    dir[at + 3] = 0
    dir.writeUInt16LE(1, at + 4)
    dir.writeUInt16LE(32, at + 6)
    dir.writeUInt32LE(entry.data.length, at + 8)
    dir.writeUInt32LE(offset, at + 12)
    offset += entry.data.length
  })
  return Buffer.concat([dir, ...entries.map((entry) => entry.data)])
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const entries = sizes.map((size) => {
  const rgba = render(size)
  return { size, data: size >= 256 ? encodePng(rgba, size) : encodeBmp(rgba, size) }
})

const outDir = path.join(__dirname, '..', 'assets')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'icon.ico'), buildIco(entries))
fs.writeFileSync(path.join(outDir, 'icon-256.png'), encodePng(render(256), 256))
console.log(`icon.ico 已生成（${sizes.join('/')}px）`)
