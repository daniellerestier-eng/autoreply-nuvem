// Figurinhas do WhatsApp: 512x512 WebP com nome do pacote (EXIF), estaticas ou animadas.
import sharp from 'sharp'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ffmpeg } from './ffmpeg.js'

sharp.cache(false); sharp.concurrency(1) // pouca memoria no plano gratis
const FONT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'Anton-Regular.ttf')
const S = 512
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 }

const escXml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]))

/** Texto estilo meme: letras brancas grossas com contorno preto. Retorna PNG transparente S x h. */
export async function memeLayer(text, { size = S, color = '#ffffff' } = {}) {
  const t = String(text ?? '').trim().toUpperCase().slice(0, 80)
  if (!t) return null
  const pt = t.length < 12 ? 64 : t.length < 24 ? 50 : t.length < 40 ? 40 : 32
  const mk = col => sharp({ text: { text: `<span foreground="${col}">${escXml(t)}</span>`, font: `Anton ${pt}`, fontfile: FONT, width: size - 40, align: 'centre', rgba: true, dpi: 72 } }).png().toBuffer({ resolveWithObject: true })
  const [fg, bg] = await Promise.all([mk(color), mk('#000000')])
  const { width: w, height: h } = fg.info
  const pad = 8, W = w + pad * 2, H = h + pad * 2
  const ring = []
  for (let a = 0; a < 16; a++) ring.push({ input: bg.data, left: pad + Math.round(Math.cos(a * Math.PI / 8) * 5), top: pad + Math.round(Math.sin(a * Math.PI / 8) * 5) })
  return sharp({ create: { width: W, height: H, channels: 4, background: CLEAR } })
    .composite([...ring, { input: fg.data, left: pad, top: pad }]).png().toBuffer()
}

/** Camada de texto do tamanho da figurinha (topo e/ou rodape). */
async function textOverlay(top, bottom) {
  const layers = []
  for (const [txt, where] of [[top, 'top'], [bottom, 'bottom']]) {
    const l = await memeLayer(txt); if (!l) continue
    const m = await sharp(l).metadata()
    const w = Math.min(m.width, S), h = Math.min(m.height, Math.round(S * 0.42))
    const img = await sharp(l).resize(w, h, { fit: 'inside' }).toBuffer()
    const mm = await sharp(img).metadata()
    layers.push({ input: img, left: Math.round((S - mm.width) / 2), top: where === 'top' ? 6 : S - mm.height - 6 })
  }
  if (!layers.length) return null
  return sharp({ create: { width: S, height: S, channels: 4, background: CLEAR } }).composite(layers).png().toBuffer()
}

const circleMask = () => Buffer.from(`<svg width="${S}" height="${S}"><circle cx="${S / 2}" cy="${S / 2}" r="${S / 2}" fill="#fff"/></svg>`)

/** Imagem qualquer -> figurinha estatica 512x512 preenchendo o quadrado (corte inteligente).
 *  opts: top, bottom, round, full (sem cortar, com bordas transparentes), trim (recorte sem fundo), pack, author */
export async function imageSticker(buf, opts = {}) {
  let img = sharp(buf, { animated: false }).rotate()
  if (opts.trim) img = sharp(await img.png().toBuffer()).trim({ threshold: 1 })
  const fill = !opts.full && !opts.trim
  let base = await img.resize(S, S, { fit: fill || opts.round ? 'cover' : 'contain', position: fill ? sharp.strategy.attention : 'centre', background: CLEAR, kernel: 'lanczos3' })
    .sharpen({ sigma: 0.5 }).ensureAlpha().png().toBuffer()
  if (opts.round) base = await sharp(base).composite([{ input: circleMask(), blend: 'dest-in' }]).png().toBuffer()
  const txt = await textOverlay(opts.top, opts.bottom)
  if (txt) base = await sharp(base).composite([{ input: txt }]).png().toBuffer()
  let webp
  for (const q of [92, 82, 70, 56, 40]) { webp = await sharp(base).webp({ quality: q, alphaQuality: 90, effort: 5, smartSubsample: true }).toBuffer(); if (webp.length < 98_000) break }
  return addExif(webp, opts)
}

/** Video / GIF -> figurinha animada 512x512 preenchendo o quadrado.
 *  Rapido: o video original (as vezes HD) e decodificado UMA vez para um 512x512 leve; as tentativas
 *  de tamanho trabalham nesse arquivo pequeno, e a qualidade da 2a tentativa e calculada pelo tamanho da 1a.
 *  Sem som: ate 10 s e 500 KB (limite do WhatsApp). Com som (opts.maxBytes 1 MB): mais qualidade. */
export async function videoSticker(buf, ext = 'mp4', opts = {}) {
  const max = opts.maxBytes || 495_000, secs = Math.min(opts.maxSec || 10, 10), fps = 15
  const fit = opts.full ? `scale=${S}:${S}:force_original_aspect_ratio=decrease:flags=bicubic,scale=trunc(iw/2)*2:trunc(ih/2)*2`
    : `scale=${S}:${S}:force_original_aspect_ratio=increase:flags=bicubic,crop=${S}:${S}`
  const [small, txt] = await Promise.all([
    ffmpeg([{ buf, ext }], ['-t', String(secs), '-i', '{in0}', '-an', '-sn', '-vf', `fps=${fps},${fit}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '15', '-pix_fmt', 'yuv420p', '{out}'], 'mp4', 180_000),
    textOverlay(opts.top, opts.bottom)
  ])
  const inputs = [{ buf: small, ext: 'mp4' }]
  if (txt) inputs.push({ buf: txt, ext: 'png' })
  if (opts.round) inputs.push({ buf: await sharp(circleMask()).png().toBuffer(), ext: 'png' })
  const enc = async (q, f = fps, dur = secs) => {
    let chain = `[0:v]${f < fps ? `fps=${f},` : ''}format=rgba${opts.full ? `,pad=${S}:${S}:(ow-iw)/2:(oh-ih)/2:color=0x00000000` : ''}[v]`, last = 'v'
    if (opts.round) { const m = txt ? 2 : 1; chain += `;[${m}:v]format=gray[mk];[${last}][mk]alphamerge[r]`; last = 'r' }
    if (txt) { chain += `;[${last}][1:v]overlay=0:0[t]`; last = 't' }
    return ffmpeg(inputs, ['-t', String(dur), '-i', '{in0}', ...(txt ? ['-i', '{in1}'] : []), ...(opts.round ? ['-i', txt ? '{in2}' : '{in1}'] : []),
      '-filter_complex', chain, '-map', `[${last}]`, '-an', '-loop', '0', '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', String(q), '-compression_level', '2', '-vsync', '0', '{out}'], 'webp', 120_000)
  }
  // amostra de 2 s para achar a qualidade certa antes da codificacao completa (evita refazer o video inteiro)
  const fit2 = (q, size, k) => Math.max(8, Math.min(80, Math.round(q - 22 * Math.log2(size / (max * k)))))
  let q = max > 600_000 ? 72 : 62
  if (secs > 3) {
    const probe = await enc(q, fps, 2)
    const est = probe.length * secs / 2
    if (est > max * 0.92 || est < max * 0.45) q = fit2(q, est, 0.8)
  }
  let out = await enc(q)
  for (let i = 0; out.length > max && i < 2; i++) {
    q = Math.max(8, fit2(q, out.length, 0.85) - 3)
    out = i === 0 ? await enc(q) : await enc(Math.max(8, q - 6), 10, Math.min(secs, 7))
  }
  return addExif(out, opts)
}

/** Figurinha -> imagem (PNG) ou video (MP4) se for animada. */
export async function stickerToMedia(buf) {
  const meta = await sharp(buf, { animated: true }).metadata()
  if ((meta.pages || 1) > 1) {
    const gif = await sharp(buf, { animated: true }).gif().toBuffer()
    const mp4 = await ffmpeg([{ buf: gif, ext: 'gif' }], ['-i', '{in0}', '-movflags', 'faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '{out}'], 'mp4')
    return { kind: 'video', buf: mp4 }
  }
  return { kind: 'image', buf: await sharp(buf).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer() }
}

/** Fundo verde puro -> transparente (com suavizacao e tirando o reflexo verde da borda). */
export async function chromaKey(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const k = g - Math.max(r, b)
    if (k > 90) data[i + 3] = 0
    else if (k > 35) { data[i + 3] = Math.round(255 * (90 - k) / 55); data[i + 1] = Math.max(r, b) }
    else if (k > 10) data[i + 1] = Math.max(r, b) + 10
  }
  return sharp(data, { raw: info }).png().toBuffer()
}

// --------------------------------------------------------------------- EXIF do pacote
const EXIF_HEAD = [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]
const chunk = (fourcc, data) => {
  const h = Buffer.alloc(8); h.write(fourcc, 0, 'ascii'); h.writeUInt32LE(data.length, 4)
  return Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)])
}
/** Coloca nome do pacote/autor na figurinha (aparece ao tocar nela no WhatsApp). */
export function addExif(webp, { pack = 'AutoReply', author = '', emojis = ['🤖'] } = {}) {
  if (webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return webp
  const json = Buffer.from(JSON.stringify({ 'sticker-pack-id': 'autoreply.' + (pack || 'pack').toLowerCase().replace(/\W+/g, ''), 'sticker-pack-name': pack, 'sticker-pack-publisher': author, emojis }))
  const exif = Buffer.concat([Buffer.from(EXIF_HEAD), json]); exif.writeUInt32LE(json.length, 14)
  const chunks = []
  for (let o = 12; o + 8 <= webp.length;) {
    const id = webp.toString('ascii', o, o + 4), len = webp.readUInt32LE(o + 4)
    chunks.push({ id, data: webp.subarray(o + 8, o + 8 + len) }); o += 8 + len + (len % 2)
  }
  let body
  const x = chunks.find(c => c.id === 'VP8X')
  if (x) {
    const d = Buffer.from(x.data); d[0] |= 0x08
    body = Buffer.concat([chunk('VP8X', d), ...chunks.filter(c => c.id !== 'VP8X' && c.id !== 'EXIF').map(c => chunk(c.id, c.data)), chunk('EXIF', exif)])
  } else {
    const d = Buffer.alloc(10); d[0] = 0x08 | (chunks.some(c => c.id === 'VP8L' || c.id === 'ALPH') ? 0x10 : 0)
    d.writeUIntLE(S - 1, 4, 3); d.writeUIntLE(S - 1, 7, 3)
    body = Buffer.concat([chunk('VP8X', d), ...chunks.map(c => chunk(c.id, c.data)), chunk('EXIF', exif)])
  }
  const head = Buffer.alloc(12); head.write('RIFF', 0, 'ascii'); head.writeUInt32LE(body.length + 4, 4); head.write('WEBP', 8, 'ascii')
  return Buffer.concat([head, body])
}
