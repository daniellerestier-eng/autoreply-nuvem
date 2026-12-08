// Ferramentas comuns dos comandos novos: HTTP, audio (ffmpeg), mapas (OpenStreetMap) e geocodificacao.
import { spawn } from 'node:child_process'
import sharp from 'sharp'
import { ffmpeg } from './media/ffmpeg.js'

export const UA = { 'User-Agent': 'AutoReplyBot/3.0 (WhatsApp assistant; contact via app)' }
export const E = msg => Object.assign(new Error(msg), { userMsg: msg })
export const get = (u, ms = 15000, h = {}) => fetch(u, { headers: { ...UA, ...h }, signal: AbortSignal.timeout(ms) })
export const json = async (u, ms) => { const r = await get(u, ms); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return r.json() }
export const buf = async (u, ms = 20000) => { const r = await get(u, ms); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()) }
export const pick = a => a[Math.floor(Math.random() * a.length)]
export const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]] } return a }
export const esc = s => String(s).replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch])
export const FONT = 'DejaVu Sans, Noto Sans, Arial, sans-serif'
export const quoteOr = (ctx, a) => a || (ctx.quoted?.kind === 'text' ? ctx.quoted.text : '')
export const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
export const num = s => { const t = String(s).replace(/[^\d.,-]/g, ''); return +(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t) }
export const brl = v => 'R$ ' + (+v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const wrap = (t, n) => { const out = []; let line = ''; for (const w of String(t).split(/\s+/)) { if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w } else line = (line + ' ' + w).trim() } if (line) out.push(line); return out }
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

// ------------------------------------------------------------------ audio
export const extOf = x => x.kind === 'video' || x.kind === 'gif' ? 'mp4' : /mpeg|mp3/.test(x.mime || '') ? 'mp3' : /mp4|m4a|aac/.test(x.mime || '') ? 'm4a' : /wav/.test(x.mime || '') ? 'wav' : 'ogg'
/** Qualquer audio/video -> nota de voz OGG/Opus (com filtro opcional). */
export const voice = (b, ext, af, pre = [], secs = 600) => ffmpeg([{ buf: b, ext }], [...pre, '-t', String(secs), '-i', '{in0}', '-vn', ...(af ? ['-af', af] : []), '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', '{out}'], 'ogg', 150_000)
/** Gera audio a partir de uma expressao (aevalsrc) -> nota de voz. */
export const synth = (expr, secs) => ffmpeg([], ['-f', 'lavfi', '-i', `aevalsrc='${expr}':s=48000:d=${secs}`, '-af', 'alimiter=limit=0.9', '-ac', '1', '-c:a', 'libopus', '-b:a', '64k', '{out}'], 'ogg', 60_000)
/** Canais e duracao de um audio (le o cabecalho com o ffmpeg). */
export async function probe(b) {
  const exe = (await import('ffmpeg-static')).default
  const err = await new Promise(ok => {
    const p = spawn(exe, ['-hide_banner', '-i', 'pipe:0'], { stdio: ['pipe', 'ignore', 'pipe'] })
    let e = ''; p.stderr.on('data', d => { e += d }); p.on('close', () => ok(e)); p.on('error', () => ok(e))
    p.stdin.on('error', () => {}); p.stdin.end(b)
    setTimeout(() => p.kill('SIGKILL'), 15000)
  })
  const d = err.match(/Duration: (\d+):(\d+):([\d.]+)/), a = err.match(/Audio: [^\n]*?(mono|stereo|5\.1|\d+ channels)/)
  return { dur: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, channels: a ? (a[1] === 'mono' ? 1 : a[1] === 'stereo' ? 2 : 6) : 0 }
}
/** PCM mono float32 (para analisar o audio). */
export async function pcm(b, ext, rate = 11025, secs = 90) {
  const raw = await ffmpeg([{ buf: b, ext }], ['-t', String(secs), '-i', '{in0}', '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '{out}'], 'pcm', 90_000)
  const out = new Float32Array(raw.length >> 2); for (let i = 0; i < out.length; i++) out[i] = raw.readFloatLE(i * 4); return out
}

// ------------------------------------------------------------------ mapas (OpenStreetMap)
export async function geocode(q) {
  const l = await json(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=pt-BR&q=${encodeURIComponent(q)}`)
  if (!l[0]) throw E(`Não achei o lugar "${q}".`)
  return { lat: +l[0].lat, lon: +l[0].lon, name: l[0].display_name }
}
const px = (lat, lon, z) => { const n = 256 * 2 ** z, r = lat * Math.PI / 180; return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n] }
/** Mapa 720x720 com marcadores (e linha opcional). Escolhe o zoom para caber tudo. */
export async function mapImage(points, { zoom, line } = {}) {
  const W = 720, all = [...points, ...(line || [])]
  let z = zoom
  if (!z) { z = 15; for (; z > 2; z--) { const p = all.map(q => px(q.lat, q.lon, z)), xs = p.map(v => v[0]), ys = p.map(v => v[1]); if (Math.max(...xs) - Math.min(...xs) < W - 140 && Math.max(...ys) - Math.min(...ys) < W - 140) break } }
  const pp = all.map(q => px(q.lat, q.lon, z)), cx = (Math.min(...pp.map(v => v[0])) + Math.max(...pp.map(v => v[0]))) / 2, cy = (Math.min(...pp.map(v => v[1])) + Math.max(...pp.map(v => v[1]))) / 2
  const x0 = cx - W / 2, y0 = cy - W / 2, tx0 = Math.floor(x0 / 256), ty0 = Math.floor(y0 / 256), tx1 = Math.floor((x0 + W) / 256), ty1 = Math.floor((y0 + W) / 256), N = 2 ** z
  const tiles = []
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) if (ty >= 0 && ty < N) tiles.push({ tx, ty, p: buf(`https://tile.openstreetmap.org/${z}/${((tx % N) + N) % N}/${ty}.png`).catch(() => null) })
  const comp = []
  for (const t of tiles) { const b = await t.p; if (b) comp.push({ input: b, left: Math.round(t.tx * 256 - x0), top: Math.round(t.ty * 256 - y0) }) }
  const big = await sharp({ create: { width: W + 512, height: W + 512, channels: 3, background: '#aad3df' } }).composite(comp.map(c => ({ ...c, left: c.left + 256, top: c.top + 256 }))).png().toBuffer()
  const base = await sharp(big).extract({ left: 256, top: 256, width: W, height: W }).png().toBuffer()
  const P = (lat, lon) => { const [x, y] = px(lat, lon, z); return [x - x0, y - y0] }
  const svg = `<svg width="${W}" height="${W}" xmlns="http://www.w3.org/2000/svg">${line?.length ? `<polyline points="${line.map(q => P(q.lat, q.lon).join(',')).join(' ')}" fill="none" stroke="#1a73e8" stroke-width="6" stroke-linejoin="round" opacity=".85"/>` : ''}
    ${points.map((q, i) => { const [x, y] = P(q.lat, q.lon); return `<g transform="translate(${x},${y})"><path d="M0 0 C-14 -22 -22 -30 -22 -42 A22 22 0 1 1 22 -42 C22 -30 14 -22 0 0Z" fill="${i ? '#1a73e8' : '#e53935'}" stroke="#fff" stroke-width="3"/><circle cy="-42" r="8" fill="#fff"/>${q.label ? `<text y="-70" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="bold" fill="#111" stroke="#fff" stroke-width="5" paint-order="stroke">${esc(q.label)}</text>` : ''}</g>` }).join('')}
    <text x="${W - 8}" y="${W - 8}" text-anchor="end" font-family="${FONT}" font-size="13" fill="#333" opacity=".8">© OpenStreetMap</text></svg>`
  return sharp(base).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 88 }).toBuffer()
}
export const km = (a, b) => { const R = 6371, dl = (b.lat - a.lat) * Math.PI / 180, dn = (b.lon - a.lon) * Math.PI / 180, x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)) }
