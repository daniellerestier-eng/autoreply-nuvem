// +31 comandos: foto (locais), audio/video (ffmpeg), utilidades, pesquisa sem chave, IA para negocios e diversao.
import crypto from 'node:crypto'
import sharp from 'sharp'
import QRCode from 'qrcode'
import { imageSticker } from './media/sticker.js'
import { ffmpeg } from './media/ffmpeg.js'

const UA = { 'User-Agent': 'AutoReplyBot/2.9 (WhatsApp assistant)' }
const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const get = (u, ms = 15000) => fetch(u, { headers: UA, signal: AbortSignal.timeout(ms) })
const json = async u => { const r = await get(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() }
const pick = a => a[Math.floor(Math.random() * a.length)]
const esc = s => String(s).replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch])
const FONT = "DejaVu Sans, Noto Sans, Arial, sans-serif"
const quoteOr = (ctx, a) => a || (ctx.quoted?.kind === 'text' ? ctx.quoted.text : '')
/** "1:20", "80", "1m20s" -> segundos */
const secs = s => { s = String(s || '').trim(); if (!s) return NaN; if (s.includes(':')) return s.split(':').reduce((t, p) => t * 60 + +p, 0); const m = s.match(/^(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s?)?$/); return m ? (+m[1] || 0) * 60 + (+m[2] || 0) : NaN }
/** quebra texto em linhas de ate n caracteres */
const wrap = (t, n) => { const out = []; let line = ''; for (const w of String(t).split(/\s+/)) { if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w } else line = (line + ' ' + w).trim() } if (line) out.push(line); return out }

// ------------------------------------------------------------------ numero por extenso (pt-BR)
const U = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove']
const D = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
const C = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos']
function ate999(n) {
  if (n === 100) return 'cem'
  const c = Math.floor(n / 100), r = n % 100, p = []
  if (c) p.push(C[c])
  if (r) p.push(r < 20 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ' e ' + U[r % 10] : ''))
  return p.join(' e ')
}
export function extenso(n) {
  n = Math.floor(Math.abs(n)); if (n === 0) return 'zero'
  const esc3 = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões'], ['trilhão', 'trilhões']]
  const grupos = []; for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) grupos.push([n % 1000, i])
  const partes = grupos.filter(([g]) => g).reverse().map(([g, i]) => i === 0 ? ate999(g) : i === 1 ? (g === 1 ? 'mil' : ate999(g) + ' mil') : ate999(g) + ' ' + esc3[i][g === 1 ? 0 : 1])
  if (partes.length > 1) { const ult = grupos.find(([g]) => g)[0]; return partes.slice(0, -1).join(', ') + (ult < 100 || ult % 100 === 0 ? ' e ' : ' ') + partes.at(-1) }
  return partes[0]
}
export function reaisExtenso(v) {
  const r = Math.floor(v + 1e-9), c = Math.round((v - r) * 100), p = []
  if (r) p.push(extenso(r) + (r === 1 ? ' real' : (r % 1_000_000 === 0 ? ' de reais' : ' reais')))
  if (c) p.push(extenso(c) + (c === 1 ? ' centavo' : ' centavos'))
  return p.join(' e ') || 'zero real'
}
const ROM = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]

const norm2 = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
let COUNTRIES = null
/** Base aberta de paises (mledoze/countries), so os campos usados, guardada na memoria (~200 KB). */
async function countries() {
  if (COUNTRIES) return COUNTRIES
  const l = await json('https://raw.githubusercontent.com/mledoze/countries/master/countries.json')
  return (COUNTRIES = l.map(x => ({ cca2: x.cca2, pt: x.translations?.por?.common || x.name.common, official: x.translations?.por?.official, capital: (x.capital || []).join(', '), area: x.area, region: x.region, landlocked: x.landlocked,
    cur: Object.entries(x.currencies || {}).map(([k, v]) => [k, v.symbol]), langs: Object.keys(x.languages || {}), ddi: (x.idd?.root || '') + (x.idd?.suffixes?.length === 1 ? x.idd.suffixes[0] : ''),
    names: [x.translations?.por?.common, x.translations?.por?.official, x.name.common, x.name.official, x.cca2, x.cca3, ...(x.altSpellings || [])].filter(Boolean).map(norm2) })))
}

export function addExtra4(add, c) {
  const pack = ctx => c.pack(ctx)
  const ai = (s, u) => c.studio.text(c.ai, s, u)
  const HOW = 'Mande uma *foto* (ou responda uma foto) com o comando.'
  const photo = async ctx => { const x = await c.need(ctx, ['image', 'sticker'], HOW); return sharp(await sharp(x.buf, { animated: false }).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()) }
  const sendImg = async (ctx, a, buf, cap = '') => /\bfig\b/i.test(a) ? ctx.reply.sticker(await imageSticker(buf, pack(ctx))) : ctx.reply.image(await sharp(buf).flatten({ background: '#fff' }).jpeg({ quality: 90 }).toBuffer(), cap)

  // ---------------------------------------------------------------- foto
  add(['moldura', 'polaroid', 'quadrinho'], 'Efeitos de foto', 'Coloca a foto numa moldura de polaroid (com legenda opcional).', '/moldura férias 2026', async (ctx, a) => {
    const b = await photo(ctx), cap = a.replace(/\bfig\b/i, '').trim()
    const inner = await b.resize(900, 900, { fit: 'cover', position: sharp.strategy.attention }).png().toBuffer()
    const svg = `<svg width="1000" height="1180" xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="1180" fill="#fdfcf8"/><text x="500" y="1100" font-family="${FONT}" font-size="58" text-anchor="middle" fill="#333">${esc(cap.slice(0, 28))}</text></svg>`
    const out = await sharp(Buffer.from(svg)).composite([{ input: inner, left: 50, top: 50 }]).png().toBuffer()
    await sendImg(ctx, a, await sharp({ create: { width: 1080, height: 1260, channels: 4, background: '#00000000' } }).composite([{ input: await sharp(out).rotate(-3, { background: '#00000000' }).resize(1060, 1240, { fit: 'inside' }).png().toBuffer(), gravity: 'center' }]).png().toBuffer())
  }, { heavy: true })
  add(['brilho', 'clarear', 'escurecer'], 'Efeitos de foto', 'Ajusta brilho e cor da foto (ex: 1.3 clareia, 0.7 escurece).', '/brilho 1.3', async (ctx, a) => {
    const k = Math.max(0.2, Math.min(3, +(a.match(/\d+(?:[.,]\d+)?/)?.[0].replace(',', '.') || (/escure/i.test(ctx.text) ? 0.7 : 1.3))))
    await sendImg(ctx, a, await (await photo(ctx)).modulate({ brightness: k, saturation: k > 1 ? 1.1 : 1 }).linear(1.05, -6).png().toBuffer(), `☀️ Brilho ×${k}`)
  }, { heavy: true })
  add(['quadrado', 'semcorte', 'fotostatus'], 'Efeitos de foto', 'Deixa a foto quadrada sem cortar (fundo desfocado) – ótima para status e perfil.', '/quadrado', async (ctx, a) => {
    const b = await photo(ctx), buf = await b.png().toBuffer()
    const bg = await sharp(buf).resize(1080, 1080, { fit: 'cover' }).blur(40).modulate({ brightness: 0.8 }).png().toBuffer()
    await sendImg(ctx, a, await sharp(bg).composite([{ input: await sharp(buf).resize(1080, 1080, { fit: 'inside' }).png().toBuffer(), gravity: 'center' }]).png().toBuffer())
  }, { heavy: true })
  add(['paleta', 'cores', 'palette'], 'Efeitos de foto', 'Tira a paleta de cores da foto (com os códigos HEX).', '/paleta', async ctx => {
    const raw = await (await photo(ctx)).resize(64, 64, { fit: 'cover' }).removeAlpha().raw().toBuffer()
    const buckets = new Map()
    for (let i = 0; i < raw.length; i += 3) { const k = (raw[i] >> 5) << 6 | (raw[i + 1] >> 5) << 3 | (raw[i + 2] >> 5); const b = buckets.get(k) || [0, 0, 0, 0]; b[0] += raw[i]; b[1] += raw[i + 1]; b[2] += raw[i + 2]; b[3]++; buckets.set(k, b) }
    const cols = [...buckets.values()].sort((x, y) => y[3] - x[3]).map(b => b.slice(0, 3).map(v => Math.round(v / b[3])))
    const pal = []; for (const col of cols) { if (pal.every(p => Math.hypot(p[0] - col[0], p[1] - col[1], p[2] - col[2]) > 48)) pal.push(col); if (pal.length === 6) break }
    const hex = pal.map(p => '#' + p.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase())
    const w = 1080 / hex.length
    const svg = `<svg width="1080" height="600" xmlns="http://www.w3.org/2000/svg">${hex.map((h, i) => `<rect x="${i * w}" y="0" width="${w + 1}" height="600" fill="${h}"/><text x="${i * w + w / 2}" y="560" font-family="${FONT}" font-size="34" font-weight="bold" text-anchor="middle" fill="${pal[i].reduce((s, v) => s + v, 0) > 380 ? '#111' : '#fff'}">${h}</text>`).join('')}</svg>`
    await ctx.reply.image(await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer(), '🎨 ' + hex.join('  '))
  }, { heavy: true })
  add(['cor', 'hex', 'rgb'], 'Efeitos de foto', 'Mostra uma cor (HEX ou RGB) e converte entre formatos.', '/cor #25D366', async (ctx, a) => {
    let rgb = null; const h = a.match(/#?([0-9a-f]{6}|[0-9a-f]{3})\b/i), r = a.match(/(\d{1,3})\D+(\d{1,3})\D+(\d{1,3})/)
    if (r) rgb = [+r[1], +r[2], +r[3]].map(v => Math.min(255, v))
    else if (h) { let x = h[1]; if (x.length === 3) x = [...x].map(ch => ch + ch).join(''); rgb = [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)) }
    else rgb = [0, 0, 0].map(() => Math.floor(Math.random() * 256))
    const hex = '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()
    const [R, G, B] = rgb.map(v => v / 255), mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, hh = d ? (mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4) * 60 : 0
    const png = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer()
    await ctx.reply.image(png, `🎨 *${hex}*\nRGB(${rgb.join(', ')})\nHSL(${Math.round((hh + 360) % 360)}°, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`)
  })
  add(['card', 'frasefoto', 'post'], 'Efeitos de foto', 'Transforma uma frase num post bonito (imagem quadrada).', '/card Acredite no seu potencial  ·  responda uma mensagem com /card', async (ctx, a) => {
    const t = quoteOr(ctx, a.replace(/\bfig\b/i, '').trim()); if (!t) throw E('Mande a frase. Ex: */card Bom dia, faça hoje melhor que ontem*')
    const G = pick([['#667eea', '#764ba2'], ['#f7971e', '#ffd200'], ['#11998e', '#38ef7d'], ['#fc5c7d', '#6a82fb'], ['#0f2027', '#2c5364'], ['#ee0979', '#ff6a00'], ['#141e30', '#243b55']])
    const lines = wrap(t.slice(0, 220), t.length > 120 ? 24 : 18), fs = lines.length > 6 ? 54 : 72, y0 = 540 - (lines.length - 1) * fs * 0.62
    const svg = `<svg width="1080" height="1080" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${G[0]}"/><stop offset="1" stop-color="${G[1]}"/></linearGradient></defs>
      <rect width="1080" height="1080" fill="url(#g)"/><text x="90" y="230" font-family="Georgia, serif" font-size="220" fill="#ffffff" opacity=".25">“</text>
      ${lines.map((l, i) => `<text x="540" y="${y0 + i * fs * 1.25}" font-family="${FONT}" font-size="${fs}" font-weight="bold" text-anchor="middle" fill="#fff">${esc(l)}</text>`).join('')}
      <text x="540" y="1010" font-family="${FONT}" font-size="30" text-anchor="middle" fill="#ffffff" opacity=".8">${esc(pack(ctx).pack || '')}</text></svg>`
    await sendImg(ctx, a, await sharp(Buffer.from(svg)).png().toBuffer())
  })
  add(['figborda', 'bordafig', 'contorno'], 'Figurinhas', 'Recorta a pessoa/objeto e faz figurinha com borda branca (estilo adesivo).', '/figborda', async ctx => {
    const x = await c.need(ctx, ['image', 'sticker'], HOW)
    const cut = await sharp(await c.studio.removeBg(x.buf)).trim().resize(440, 440, { fit: 'inside' }).extend({ top: 36, bottom: 36, left: 36, right: 36, background: '#00000000' }).png().toBuffer()
    const { width, height } = await sharp(cut).metadata()
    const alpha = await sharp(cut).extractChannel(3).blur(9).threshold(8).toBuffer()
    const white = await sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).joinChannel(alpha).png().toBuffer()
    const out = await sharp(white).composite([{ input: cut }]).png().toBuffer()
    await ctx.reply.sticker(await imageSticker(out, { ...pack(ctx), full: true }))
  }, { heavy: true, ai: true })

  // ---------------------------------------------------------------- audio e video
  const media = async (ctx, kinds, how) => { const x = await c.need(ctx, kinds, how); return { ...x, ext: x.kind === 'video' || x.kind === 'gif' ? 'mp4' : /mpeg|mp3/.test(x.mime || '') ? 'mp3' : 'ogg' } }
  const voice = (buf, ext, af, extra = []) => ffmpeg([{ buf, ext }], [...extra, '-i', '{in0}', '-vn', ...(af ? ['-af', af] : []), '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', '{out}'], 'ogg', 120_000)
  add(['volume', 'aumentar', 'alto'], 'Efeitos de áudio', 'Aumenta (ou diminui) o volume de um áudio. Padrão: 2x. Sem responder áudio (admin): volume da música da ligação.', '/volume 3', async (ctx, a) => {
    // robo: sem audio/video respondido, o administrador esta falando do volume da musica da ligacao
    if (c.callVolume && ctx.isAdmin && ![ctx.media, ctx.quoted].some(v => v && ['audio', 'video'].includes(v.kind))) return c.callVolume(ctx, a, ctx.cmdName === 'volume' ? 0 : +1)
    const x = await media(ctx, ['audio', 'video'], '*Responda um áudio* com /volume 2')
    const k = Math.max(0.1, Math.min(8, +(a.match(/\d+(?:[.,]\d+)?/)?.[0].replace(',', '.') || 2)))
    await ctx.reply.audio(await voice(x.buf, x.ext, `volume=${k},alimiter=limit=0.95`))
  }, { heavy: true })
  add(['cortaraudio', 'trecho', 'recortaraudio'], 'Efeitos de áudio', 'Corta um pedaço do áudio (início e fim).', '/cortaraudio 0:10 0:30', async (ctx, a) => {
    const [i, f] = a.split(/\s+|-|até/).filter(Boolean).map(secs)
    if (!(i >= 0)) throw E('Diga o início e o fim. Ex: */cortaraudio 0:10 0:30*')
    const x = await media(ctx, ['audio', 'video'], '*Responda um áudio* com /cortaraudio 0:10 0:30')
    const out = await voice(x.buf, x.ext, null, ['-ss', String(i), ...(f > i ? ['-t', String(f - i)] : [])])
    if (out.length < 1500) throw E('Esse trecho ficou vazio: o áudio é mais curto que o início que você pediu.')
    await ctx.reply.audio(out)
  }, { heavy: true })
  add(['telefone', 'vozdetelefone', 'orelhao'], 'Efeitos de áudio', 'Voz de ligação telefônica antiga.', 'responda um áudio com /telefone', async ctx => {
    const x = await media(ctx, ['audio', 'video'], '*Responda um áudio* com /telefone.')
    await ctx.reply.audio(await voice(x.buf, x.ext, 'highpass=f=400,lowpass=f=3000,acompressor=threshold=-20dB:ratio=6,volume=1.6,aresample=8000,aresample=48000'))
  }, { heavy: true })
  add(['tremido', 'vibrato', 'bebado'], 'Efeitos de áudio', 'Voz tremida/bêbada.', 'responda um áudio com /tremido', async ctx => {
    const x = await media(ctx, ['audio', 'video'], '*Responda um áudio* com /tremido.')
    await ctx.reply.audio(await voice(x.buf, x.ext, 'vibrato=f=6:d=0.6,tremolo=f=4:d=0.3'))
  }, { heavy: true })
  add(['cortarvideo', 'recortarvideo', 'trechovideo'], 'Efeitos de áudio', 'Corta um trecho do vídeo (início e fim).', '/cortarvideo 0:05 0:20', async (ctx, a) => {
    const [i, f] = a.split(/\s+|-|até/).filter(Boolean).map(secs)
    if (!(i >= 0)) throw E('Diga o início e o fim. Ex: */cortarvideo 0:05 0:20*')
    const x = await media(ctx, ['video', 'gif'], '*Responda um vídeo* com /cortarvideo 0:05 0:20')
    const out = await ffmpeg([{ buf: x.buf, ext: 'mp4' }], ['-ss', String(i), '-i', '{in0}', ...(f > i ? ['-t', String(Math.min(120, f - i))] : ['-t', '120']), '-vf', 'scale=trunc(min(iw\\,720)/2)*2:-2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-c:a', 'aac', '-b:a', '96k', '-movflags', 'faststart', '-pix_fmt', 'yuv420p', '{out}'], 'mp4', 180_000)
    await ctx.reply.video(out, '✂️ Pronto!')
  }, { heavy: true })
  add(['semaudio', 'mudo', 'tirarsom'], 'Efeitos de áudio', 'Tira o som de um vídeo.', 'responda um vídeo com /semaudio', async ctx => {
    const x = await media(ctx, ['video', 'gif'], '*Responda um vídeo* com /semaudio.')
    await ctx.reply.video(await ffmpeg([{ buf: x.buf, ext: 'mp4' }], ['-i', '{in0}', '-an', '-c:v', 'copy', '-movflags', 'faststart', '{out}'], 'mp4', 120_000), '🔇')
  }, { heavy: true })

  // ---------------------------------------------------------------- utilidades
  add(['wifi', 'qrwifi'], 'Utilidades', 'Gera o QR Code do Wi-Fi: a pessoa aponta a câmera e conecta.', '/wifi MinhaRede | senha123', async (ctx, a) => {
    const [ssid, pass] = a.includes('|') ? a.split('|').map(s => s.trim()) : [a.split(/\s+/).slice(0, -1).join(' '), a.split(/\s+/).at(-1)]
    if (!ssid) throw E('Use: */wifi NomeDaRede | senha*')
    const e = s => String(s || '').replace(/([\\;,:"])/g, '\\$1')
    const qr = await QRCode.toBuffer(`WIFI:T:${pass ? 'WPA' : 'nopass'};S:${e(ssid)};P:${e(pass)};;`, { width: 720, margin: 2 })
    await ctx.reply.image(qr, `📶 *${ssid}*\n🔑 ${pass || '(sem senha)'}\n\nAponte a câmera do celular para conectar.`)
  })
  add(['banco', 'bancos', 'codigobanco'], 'Utilidades', 'Nome do banco pelo código (ou o código pelo nome).', '/banco 260  ·  /banco nubank', async (ctx, a) => {
    if (!a) throw E('Mande o código ou nome. Ex: */banco 341*')
    const l = await json('https://brasilapi.com.br/api/banks/v1'), q = a.trim().toLowerCase()
    const r = /^\d+$/.test(q) ? l.filter(b => b.code === +q) : l.filter(b => (b.fullName + ' ' + b.name).toLowerCase().includes(q)).slice(0, 6)
    if (!r.length) throw E('Não achei esse banco.')
    await ctx.reply.text('🏦 ' + r.map(b => `*${String(b.code ?? '—').padStart(3, '0')}* – ${b.fullName || b.name}${b.ispb ? ` (ISPB ${b.ispb})` : ''}`).join('\n'))
  })
  add(['taxas', 'selic', 'ipca', 'cdi'], 'Utilidades', 'Selic, CDI e IPCA atuais (Banco Central).', '/taxas', async ctx => {
    const l = await json('https://brasilapi.com.br/api/taxas/v1')
    await ctx.reply.text('📊 *Taxas atuais*\n\n' + l.map(t => `• *${t.nome}*: ${String(t.valor).replace('.', ',')}% ao ano`).join('\n'))
  })
  add(['hash', 'md5', 'sha256'], 'Utilidades', 'Gera hash MD5, SHA-1 e SHA-256 de um texto.', '/hash minha senha', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto. Ex: */hash olá*')
    await ctx.reply.text(['md5', 'sha1', 'sha256'].map(h => `*${h.toUpperCase()}*\n${crypto.createHash(h).update(t).digest('hex')}`).join('\n\n'))
  })
  add(['uuid', 'id', 'codigo'], 'Utilidades', 'Gera códigos únicos (UUID) ou um código curto.', '/uuid 3', async (ctx, a) => {
    const n = Math.max(1, Math.min(10, +(a.match(/\d+/)?.[0] || 1)))
    await ctx.reply.text(Array.from({ length: n }, () => /curto|short/i.test(a) ? crypto.randomBytes(4).toString('hex').toUpperCase() : crypto.randomUUID()).join('\n'))
  })
  add(['romano', 'romanos'], 'Calculadoras', 'Converte número ⇄ algarismo romano.', '/romano 2026  ·  /romano MMXXVI', async (ctx, a) => {
    const t = a.trim().toUpperCase(); if (!t) throw E('Ex: */romano 1987* ou */romano XIV*')
    if (/^\d+$/.test(t)) { let n = +t; if (n < 1 || n > 3999) throw E('Só de 1 a 3999.'); let r = ''; for (const [v, s] of ROM) while (n >= v) { r += s; n -= v } return ctx.reply.text(`🏛️ ${t} = *${r}*`) }
    if (!/^[MDCLXVI]+$/.test(t)) throw E('Isso não é um número romano.')
    const val = { M: 1000, D: 500, C: 100, L: 50, X: 10, V: 5, I: 1 }; let n = 0
    for (let i = 0; i < t.length; i++) n += val[t[i]] < (val[t[i + 1]] || 0) ? -val[t[i]] : val[t[i]]
    await ctx.reply.text(`🏛️ ${t} = *${n}*`)
  })
  add(['extenso', 'porextenso', 'escrevernumero'], 'Calculadoras', 'Escreve número ou valor em reais por extenso (para recibos e cheques).', '/extenso 1.250,90', async (ctx, a) => {
    const m = a.match(/[\d.]+(?:,\d{1,2})?|\d+(?:\.\d{1,2})?/); if (!m) throw E('Mande o número. Ex: */extenso 1.250,90*')
    const v = m[0].includes(',') ? +m[0].replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(m[0]) ? +m[0].replace(/\./g, '') : +m[0]
    if (!(v >= 0) || v >= 1e15) throw E('Número grande demais.')
    const t = /r\$|reais|real|dinheiro/i.test(a) || m[0].includes(',') ? reaisExtenso(v) : extenso(v) + (v % 1 ? ' vírgula ' + extenso(Math.round((v % 1) * 100)) : '')
    await ctx.reply.text(`✍️ *${m[0]}*\n${t.charAt(0).toUpperCase() + t.slice(1)}`)
  })
  add(['calendario', 'mes', 'cal'], 'Calculadoras', 'Calendário do mês (com feriados nacionais marcados).', '/calendario  ·  /calendario 12/2026', async (ctx, a) => {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
    const m = a.match(/(\d{1,2})(?:\s*[/-]\s*(\d{4}))?/), mo = m ? +m[1] - 1 : now.getMonth(), y = m?.[2] ? +m[2] : now.getFullYear()
    if (mo < 0 || mo > 11) throw E('Mês inválido. Ex: */calendario 3/2027*')
    let fer = []; try { fer = (await json(`https://brasilapi.com.br/api/feriados/v1/${y}`)).filter(f => +f.date.slice(5, 7) === mo + 1) } catch {}
    const first = new Date(y, mo, 1).getDay(), days = new Date(y, mo + 1, 0).getDate(), fd = new Set(fer.map(f => +f.date.slice(8)))
    let s = '```\n D  S  T  Q  Q  S  S\n' + '   '.repeat(first)
    for (let d = 1; d <= days; d++) { const today = d === now.getDate() && mo === now.getMonth() && y === now.getFullYear(); s += String(d).padStart(2) + (fd.has(d) ? '*' : today ? '<' : ' '); if ((first + d) % 7 === 0) s += '\n' }
    const nome = new Date(y, mo, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    await ctx.reply.text(`📅 *${nome.charAt(0).toUpperCase() + nome.slice(1)}*\n${s.trimEnd()}\n\`\`\`\n_< hoje  * feriado_${fer.length ? '\n' + fer.map(f => `🎉 ${f.date.slice(8)} – ${f.name}`).join('\n') : ''}`)
  })

  // ---------------------------------------------------------------- pesquisa
  add(['pais', 'país', 'country'], 'Pesquisa', 'Dados de um país: capital, área, moeda, idioma, DDI e bandeira.', '/pais Japão', async (ctx, a) => {
    if (!a) throw E('Qual país? Ex: */pais Portugal*')
    const all = await countries(), q = norm2(a)
    const p = all.find(x => x.names.some(n => n === q)) || all.find(x => x.names.some(n => n.startsWith(q))) || all.find(x => x.names.some(n => n.includes(q)))
    if (!p) throw E('Não achei esse país.')
    const L = new Intl.DisplayNames(['pt-BR'], { type: 'language' }), M = new Intl.DisplayNames(['pt-BR'], { type: 'currency' })
    const lang = code => { try { return L.of(code) } catch { return code } }
    const RG = { Africa: 'África', Americas: 'Américas', Asia: 'Ásia', Europe: 'Europa', Oceania: 'Oceania', Antarctic: 'Antártida' }
    const cap = `${String.fromCodePoint(...[...p.cca2].map(ch => 127397 + ch.charCodeAt(0)))} *${p.pt}*${p.official && p.official !== p.pt ? '\n_' + p.official + '_' : ''}\n🏛️ Capital: ${p.capital || '—'}\n📐 Área: ${Math.round(p.area || 0).toLocaleString('pt-BR')} km²\n💰 Moeda: ${p.cur.map(([k, sym]) => { try { return `${M.of(k)} (${sym || k})` } catch { return k } }).join(', ') || '—'}\n🗣️ Idioma: ${p.langs.map(lang).join(', ') || '—'}\n🌍 ${RG[p.region] || p.region}${p.landlocked ? ' · sem saída para o mar' : ''}\n📞 DDI ${p.ddi}`
    try { await ctx.reply.image(Buffer.from(await (await get(`https://flagcdn.com/w640/${p.cca2.toLowerCase()}.png`)).arrayBuffer()), cap) } catch { await ctx.reply.text(cap) }
  })
  add(['tocar', 'ouvir', 'previa', 'deezer'], 'Pesquisa', 'Toca a prévia (30 s) de uma música e mostra a capa.', '/tocar evidências chitãozinho', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */tocar garota de ipanema*')
    const r = (await json(`https://api.deezer.com/search?q=${encodeURIComponent(a)}&limit=5`)).data?.find(t => t.preview)
    if (!r) throw E('Não achei essa música.')
    const cover = await sharp(Buffer.from(await (await get(r.album.cover_xl || r.album.cover_big)).arrayBuffer())).resize(720).jpeg({ quality: 88 }).toBuffer().catch(() => null)
    const cap = `🎵 *${r.title}*\n👤 ${r.artist.name}\n💿 ${r.album.title}\n⏱️ ${Math.floor(r.duration / 60)}:${String(r.duration % 60).padStart(2, '0')}\n🔗 ${r.link}`
    if (cover) await ctx.reply.image(cover, cap); else await ctx.reply.text(cap)
    const mp3 = Buffer.from(await (await get(r.preview, 20000)).arrayBuffer())
    await ctx.reply.audio(await voice(mp3, 'mp3', 'afade=t=out:st=27:d=3'))
  }, { heavy: true })

  // ---------------------------------------------------------------- IA para negocios e criatividade
  const iaCmd = (names, desc, ex, system, empty) => add(names, 'IA', desc, ex, async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E(empty)
    await ctx.reply.text((await ai(system + ' Responda em português do Brasil, formatado para WhatsApp (*negrito*, listas com •), sem introdução.', t.slice(0, 3000))).trim())
  }, { ai: true })
  iaCmd(['slogan', 'slogans'], 'Cria slogans para seu negócio.', '/slogan pizzaria artesanal em Niterói', 'Você é um publicitário. Crie 8 slogans curtos, criativos e variados (engraçado, elegante, direto) para o negócio descrito. Numere.', 'Descreva o negócio. Ex: */slogan barbearia moderna*')
  iaCmd(['anuncio', 'copy', 'vender'], 'Escreve um anúncio de venda pronto para postar (WhatsApp, Instagram, OLX).', '/anuncio iPhone 13 128GB, bateria 89%, R$ 2.300', 'Você é um copywriter brasileiro. Escreva um anúncio persuasivo pronto para copiar e colar: título chamativo com emoji, benefícios em tópicos, detalhes, preço em destaque (se informado) e chamada para ação. Máximo 900 caracteres.', 'O que vender? Ex: */anuncio bolo de pote R$ 10, entrega no centro*')
  iaCmd(['bio', 'bioinsta'], 'Cria bios para Instagram, WhatsApp ou TikTok.', '/bio confeiteira de bolos personalizados em SP', 'Crie 5 bios curtas (máx. 150 caracteres cada) com emojis, para o perfil descrito. Numere e varie o estilo.', 'Sobre quem/o quê é a bio? Ex: */bio personal trainer em BH*')
  iaCmd(['hashtags', 'tags', 'hashtag'], 'Gera hashtags para o seu post.', '/hashtags foto de praia ao pôr do sol em Búzios', 'Gere 25 hashtags relevantes (mistura de populares e de nicho, em português e inglês) para o post descrito. Só as hashtags, separadas por espaço, em 2 ou 3 linhas.', 'Sobre o que é o post? Ex: */hashtags hambúrguer artesanal*')
  iaCmd(['poema', 'poesia', 'verso'], 'Escreve um poema sobre o tema (pode pedir estilo: rimado, cordel, soneto…).', '/poema saudade de casa, em cordel', 'Você é um poeta brasileiro. Escreva um poema curto (até 16 versos) sobre o tema e no estilo pedido. Dê um título em *negrito*.', 'Sobre o que? Ex: */poema o mar, rimado*')
  iaCmd(['historia', 'conto', 'historinha'], 'Cria uma historinha curta (para crianças, engraçada, de terror…).', '/historia um gato que queria ser astronauta, para criança', 'Você é um contador de histórias. Escreva uma história curta (até 250 palavras), com título em *negrito*, começo, meio e fim, no tom pedido.', 'Sobre o que? Ex: */historia um dragão vegetariano*')

  // ---------------------------------------------------------------- diversao
  add(['bola8', '8ball', 'bolamagica'], 'Diversão', 'Bola 8 mágica: faça uma pergunta de sim ou não.', '/bola8 vou ficar rico?', async (ctx, a) => {
    if (!a) throw E('Faça uma pergunta. Ex: */bola8 vou passar na prova?*')
    await ctx.reply.text(`🎱 *${pick(['Com certeza!', 'Sem dúvida.', 'Sim, definitivamente.', 'Pode contar com isso.', 'Tudo indica que sim.', 'Provavelmente.', 'Os sinais dizem que sim.', 'Pergunte de novo mais tarde…', 'Melhor não te contar agora.', 'Concentre-se e pergunte de novo.', 'Não conte com isso.', 'Minha resposta é não.', 'Minhas fontes dizem que não.', 'Muito duvidoso.', 'Nem pensar! 😂'])}*`)
  })
  add(['ppt', 'jokenpo', 'pedrapapeltesoura'], 'Diversão', 'Pedra, papel ou tesoura contra o robô.', '/ppt pedra', async (ctx, a) => {
    const O = { pedra: '🪨', papel: '📄', tesoura: '✂️' }, me = Object.keys(O).find(k => a.toLowerCase().includes(k))
    if (!me) throw E('Escolha: */ppt pedra*, */ppt papel* ou */ppt tesoura*')
    const bot = pick(Object.keys(O)), win = { pedra: 'tesoura', papel: 'pedra', tesoura: 'papel' }
    await ctx.reply.text(`Você: ${O[me]}  ×  ${O[bot]} :Robô\n\n${me === bot ? '🤝 *Empate!*' : win[me] === bot ? '🏆 *Você ganhou!*' : '😎 *Eu ganhei!*'}`)
  })
}
