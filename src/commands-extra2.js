// Mais 45 comandos: efeitos de foto, texto, calculos, APIs gratis (sem chave), IA, diversao e WhatsApp.
import sharp from 'sharp'
import { imageSticker, memeLayer } from './media/sticker.js'
import { norm } from './text.js'

const UA = { 'User-Agent': 'AutoReplyBot/2.4 (WhatsApp assistant)' }
const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const get = (u, ms = 12000) => fetch(u, { headers: UA, signal: AbortSignal.timeout(ms) })
const json = async u => { const r = await get(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() }
const img = async u => Buffer.from(await (await get(u, 20000)).arrayBuffer())
const pick = a => a[Math.floor(Math.random() * a.length)]
const brl = v => 'R$ ' + (+v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quoteOr = (ctx, a) => a || (ctx.quoted?.kind === 'text' ? ctx.quoted.text : '')
const date = s => { const m = String(s).match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/); if (!m) return null; let y = m[3] ? +m[3] : null; if (y && y < 100) y += y > 30 ? 1900 : 2000; return { d: +m[1], m: +m[2], y } }

// ------------------------------------------------------------------ fontes estilosas (unicode)
const OFF = { negrito: [0x1D5D4, 0x1D5EE, 0x1D7EC], serifa: [0x1D400, 0x1D41A, 0x1D7CE], italico: [0x1D608, 0x1D622], cursiva: [0x1D4D0, 0x1D4EA], gotica: [0x1D56C, 0x1D586], maquina: [0x1D670, 0x1D68A, 0x1D7F6], bolinha: [0x24B6, 0x24D0] }
const SMALL = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'
function styled(t, k) {
  const plain = t.normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (k === 'larga') return [...plain].map(c => c >= '!' && c <= '~' ? String.fromCodePoint(c.codePointAt(0) + 0xFEE0) : c).join('')
  if (k === 'pequena') return [...plain.toLowerCase()].map(c => c >= 'a' && c <= 'z' ? SMALL[c.charCodeAt(0) - 97] : c).join('')
  if (k === 'riscada') return [...t].map(c => c + '̶').join('')
  const [A, a, d] = OFF[k]
  return [...plain].map(c => c >= 'A' && c <= 'Z' ? String.fromCodePoint(A + c.charCodeAt(0) - 65) : c >= 'a' && c <= 'z' ? String.fromCodePoint(a + c.charCodeAt(0) - 97) : d && c >= '0' && c <= '9' ? String.fromCodePoint(d + c.charCodeAt(0) - 48) : c).join('')
}
const MORSE = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--', '?': '..--..', '!': '-.-.--' }
const UNITS = { // fator para a unidade base
  km: ['d', 1000], m: ['d', 1], cm: ['d', 0.01], mm: ['d', 0.001], mi: ['d', 1609.344], milha: ['d', 1609.344], ft: ['d', 0.3048], pe: ['d', 0.3048], pol: ['d', 0.0254], in: ['d', 0.0254],
  kg: ['p', 1], g: ['p', 0.001], lb: ['p', 0.45359237], libra: ['p', 0.45359237], oz: ['p', 0.0283495], t: ['p', 1000],
  l: ['v', 1], ml: ['v', 0.001], gal: ['v', 3.78541], galao: ['v', 3.78541],
  kmh: ['s', 1], mph: ['s', 1.609344], ms: ['s', 3.6], nos: ['s', 1.852],
  gb: ['b', 1024], mb: ['b', 1], tb: ['b', 1048576], kb: ['b', 1 / 1024]
}
function convert(v, a, b) {
  const T = { c: x => x, f: x => (x - 32) * 5 / 9, k: x => x - 273.15 }, F = { c: x => x, f: x => x * 9 / 5 + 32, k: x => x + 273.15 }
  if (T[a] && F[b]) return F[b](T[a](v))
  const x = UNITS[a], y = UNITS[b]
  if (!x || !y || x[0] !== y[0]) return null
  return v * x[1] / y[1]
}
function cpfOk(n) {
  if (n.length !== 11 || /^(\d)\1+$/.test(n)) return false
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += +n[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +n[t]) return false }
  return true
}
function cnpjOk(n) {
  if (n.length !== 14 || /^(\d)\1+$/.test(n)) return false
  for (const t of [12, 13]) { const w = t === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]; let s = 0; for (let i = 0; i < t; i++) s += +n[i] * w[i]; const r = s % 11 < 2 ? 0 : 11 - (s % 11); if (r !== +n[t]) return false }
  return true
}
function moon(d = new Date()) {
  const age = (((d - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % 29.530588853 + 29.530588853) % 29.530588853
  const names = [['🌑', 'Lua nova'], ['🌒', 'Crescente'], ['🌓', 'Quarto crescente'], ['🌔', 'Crescente gibosa'], ['🌕', 'Lua cheia'], ['🌖', 'Minguante gibosa'], ['🌗', 'Quarto minguante'], ['🌘', 'Minguante']]
  const [e, n] = names[Math.floor((age / 29.530588853) * 8 + 0.5) % 8]
  return { e, n, age, lum: Math.round((1 - Math.cos(age / 29.530588853 * 2 * Math.PI)) / 2 * 100) }
}
const VERDADE = ['Qual foi a maior mentira que você já contou?', 'Quem foi seu primeiro crush?', 'Qual a coisa mais vergonhosa que já te aconteceu?', 'Já stalkeou alguém daqui do grupo?', 'Qual seu maior medo?', 'O que você nunca contou pra ninguém?', 'Qual o último print que você tirou?', 'Já fingiu estar doente pra faltar?', 'Qual app você mais usa escondido?', 'Quem daqui você levaria pra uma ilha deserta?']
const DESAFIO = ['Mande um áudio cantando 10 segundos de uma música.', 'Mude sua foto de perfil para um meme por 1 hora.', 'Mande a última foto da sua galeria.', 'Imite um animal num áudio.', 'Escreva uma declaração de amor para o grupo.', 'Fale um trava-língua em áudio sem errar.', 'Mande um emoji que te descreve e explique.', 'Conte uma piada ruim em áudio.', 'Elogie as 3 últimas pessoas que falaram aqui.', 'Mande um áudio falando como um narrador de futebol.']

export function addExtra2(add, c) {
  const pack = ctx => c.pack(ctx)
  const ai = (s, u) => c.studio.text(c.ai, s, u)
  const HOW = 'Mande uma *foto* (ou responda foto/figurinha) com o comando.'

  // ---------------------------------------------------------------- efeitos de foto (rapidos, locais)
  const fx = (names, desc, f) => add(names, 'Efeitos de foto', desc + ' Funciona com foto ou figurinha.', `/${names[0]}`, async (ctx, a) => {
    const x = await c.need(ctx, ['image', 'sticker'], HOW)
    const base = sharp(await sharp(x.buf, { animated: false }).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).png().toBuffer())
    const out = await f(base, a, x)
    if (x.kind === 'sticker' || /fig/i.test(a)) return ctx.reply.sticker(await imageSticker(out, { ...pack(ctx), full: x.kind === 'sticker' }))
    await ctx.reply.image(await sharp(out).flatten({ background: '#fff' }).jpeg({ quality: 90 }).toBuffer())
  }, { heavy: true })
  fx(['pb', 'pretoebranco', 'cinza'], 'Foto em preto e branco.', b => b.grayscale().normalise().png().toBuffer())
  fx(['sepia', 'antiga', 'vintage'], 'Foto antiga (sépia).', b => b.grayscale().tint({ r: 112, g: 66, b: 20 }).modulate({ brightness: 1.05 }).png().toBuffer())
  fx(['inverter', 'negativo'], 'Cores invertidas (negativo).', b => b.negate({ alpha: false }).png().toBuffer())
  fx(['espelhar', 'espelho', 'flip'], 'Espelha a foto.', b => b.flop().png().toBuffer())
  fx(['girar', 'rotacionar'], 'Gira a foto (90°, ou o ângulo que você disser).', (b, a) => b.rotate(+(a.match(/-?\d+/) || [90])[0], { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer())
  fx(['desfocar', 'blur', 'embacar'], 'Desfoca a foto.', (b, a) => b.blur(Math.min(40, +(a.match(/\d+/) || [8])[0])).png().toBuffer())
  fx(['pixelar', 'pixelado', 'censurar'], 'Pixela a foto (censura).', async (b, a) => { const m = await b.metadata(), k = Math.max(4, Math.min(64, +(a.match(/\d+/) || [24])[0])); return sharp(await b.resize(Math.max(1, Math.round(m.width / k)), null, { kernel: 'nearest' }).png().toBuffer()).resize(m.width, m.height, { kernel: 'nearest' }).png().toBuffer() })
  fx(['hd', 'melhorar', 'nitidez', 'upscale'], 'Deixa a foto maior e mais nítida (2x).', async b => { const m = await b.metadata(), k = Math.min(2, 2048 / Math.max(m.width, m.height)); return b.resize(Math.round(m.width * k), Math.round(m.height * k), { kernel: 'lanczos3' }).sharpen({ sigma: 1.1, m1: 0.8, m2: 2.5 }).modulate({ saturation: 1.12 }).linear(1.04, -4).png().toBuffer() })
  fx(['wasted', 'morreu', 'faleceu'], 'Efeito "WASTED" de game.', async (b, a) => {
    const m = await b.metadata(), w = m.width, h = m.height
    const t = await memeLayer(a && !/fig/i.test(a) ? a : 'WASTED', { size: Math.max(512, w), color: '#c8102e' })
    const tm = await sharp(t).metadata(), tw = w * 0.62, tl = await sharp(t).resize(Math.round(tw)).png().toBuffer(), tlm = await sharp(tl).metadata()
    const band = Buffer.from(`<svg width="${w}" height="${h}"><rect y="${(h - tlm.height * 1.25) / 2}" width="${w}" height="${tlm.height * 1.25}" fill="#000" opacity="0.55"/></svg>`)
    return b.grayscale().modulate({ brightness: 0.85 }).composite([{ input: band }, { input: tl, left: Math.round((w - tlm.width) / 2), top: Math.round((h - tlm.height) / 2) }]).png().toBuffer()
  })
  fx(['procurado', 'wanted', 'cartaz'], 'Cartaz de PROCURADO do velho oeste (com recompensa).', async (b, a) => {
    const photo = await b.resize(620, 620, { fit: 'cover', position: sharp.strategy.attention }).grayscale().tint({ r: 120, g: 80, b: 40 }).png().toBuffer()
    const reward = (a.match(/[\d.,]+/) || [String(pick([500, 1000, 5000, 10000, 50000, 1000000]))])[0]
    const W = 800, H = 1100
    const bg = Buffer.from(`<svg width="${W}" height="${H}"><defs><radialGradient id="g" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#f1deb0"/><stop offset="1" stop-color="#b98d4f"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/><rect x="20" y="20" width="${W - 40}" height="${H - 40}" fill="none" stroke="#5a3b1c" stroke-width="8"/><rect x="85" y="215" width="630" height="630" fill="#3a2611"/></svg>`)
    const title = await memeLayer('PROCURADO', { size: 760, color: '#5a3b1c' }), rw = await memeLayer('RECOMPENSA ' + brl(reward.replace(/\./g, '').replace(',', '.')), { size: 760, color: '#5a3b1c' })
    const fitW = async (l, w) => sharp(l).resize(w, 170, { fit: 'inside' }).png().toBuffer()
    const t1 = await fitW(title, 700), t2 = await fitW(rw, 680)
    const m1 = await sharp(t1).metadata(), m2 = await sharp(t2).metadata()
    return sharp(bg).composite([{ input: t1, left: Math.round((W - m1.width) / 2), top: 40 }, { input: photo, left: 90, top: 220 }, { input: t2, left: Math.round((W - m2.width) / 2), top: 900 }]).png().toBuffer()
  })

  // ---------------------------------------------------------------- texto
  add(['fonte', 'fontes', 'estilizar', 'fancy'], 'Texto', 'Seu texto em 10 fontes estilosas para copiar (bio, nome, status).', '/fonte AutoReply', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto. Ex: */fonte Maria*')
    await ctx.reply.text('✍️ *Fontes:*\n\n' + Object.keys(OFF).concat(['larga', 'pequena', 'riscada']).map(k => styled(t.slice(0, 200), k)).join('\n\n'))
  })
  add(['contar', 'caracteres', 'palavras'], 'Texto', 'Conta letras, palavras e linhas.', 'responda uma mensagem com /contar', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto ou responda uma mensagem com */contar*')
    await ctx.reply.text(`🔢 *${[...t].length}* caracteres · *${(t.match(/\S+/g) || []).length}* palavras · *${t.split('\n').length}* linhas`)
  })
  add(['maiusculo', 'caixaalta', 'upper'], 'Texto', 'TEXTO EM MAIÚSCULAS.', '/maiusculo bom dia', async (ctx, a) => { const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto.'); await ctx.reply.text(t.toLocaleUpperCase('pt-BR')) })
  add(['minusculo', 'caixabaixa', 'lower'], 'Texto', 'texto em minúsculas.', '/minusculo BOM DIA', async (ctx, a) => { const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto.'); await ctx.reply.text(t.toLocaleLowerCase('pt-BR')) })
  add(['morse'], 'Texto', 'Texto ⇄ código Morse.', '/morse socorro', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto. Ex: */morse sos*')
    if (/^[.\-\s/]+$/.test(t)) { const R = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k])); return ctx.reply.text('📡 ' + t.trim().split(/\s*\/\s*|\s{2,}/).map(w => w.split(/\s+/).map(c => R[c] || '?').join('')).join(' ')) }
    await ctx.reply.text('📡 ' + [...norm(t)].map(ch => ch === ' ' ? '/' : MORSE[ch] || '').filter(Boolean).join(' '))
  })
  add(['binario', 'binary'], 'Texto', 'Texto ⇄ binário.', '/binario oi', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto.')
    if (/^[01\s]+$/.test(t)) return ctx.reply.text('💻 ' + Buffer.from(t.trim().split(/\s+/).map(b => parseInt(b, 2))).toString('utf8'))
    await ctx.reply.text('💻 ' + [...Buffer.from(t, 'utf8')].map(b => b.toString(2).padStart(8, '0')).join(' '))
  })
  add(['base64', 'b64'], 'Texto', 'Codifica/decodifica Base64.', '/base64 olá  ·  /base64 b2zDoQ==', async (ctx, a) => {
    const t = quoteOr(ctx, a).trim(); if (!t) throw E('Mande o texto.')
    const looks = /^[A-Za-z0-9+/=]{8,}$/.test(t) && t.length % 4 === 0
    await ctx.reply.text(looks ? '🔓 ' + Buffer.from(t, 'base64').toString('utf8') : '🔐 ' + Buffer.from(t).toString('base64'))
  })

  // ---------------------------------------------------------------- calculos
  add(['idade', 'aniversario', 'nasci'], 'Calculadoras', 'Idade exata, dias vividos e quanto falta pro aniversário.', '/idade 15/03/1995', async (ctx, a) => {
    const d = date(a); if (!d?.y) throw E('Mande a data de nascimento. Ex: */idade 15/03/1995*')
    const b = new Date(d.y, d.m - 1, d.d), now = new Date(); if (isNaN(b) || b > now) throw E('Data inválida.')
    let y = now.getFullYear() - d.y; const had = now.getMonth() > d.m - 1 || (now.getMonth() === d.m - 1 && now.getDate() >= d.d); if (!had) y--
    let next = new Date(now.getFullYear(), d.m - 1, d.d); if (next < new Date(now.toDateString())) next = new Date(now.getFullYear() + 1, d.m - 1, d.d)
    const falta = Math.round((next - new Date(now.toDateString())) / 864e5), days = Math.floor((now - b) / 864e5)
    await ctx.reply.text(`🎂 *${y} anos*\n📅 ${days.toLocaleString('pt-BR')} dias vividos (~${Math.floor(days / 7).toLocaleString('pt-BR')} semanas)\n${falta === 0 ? '🎉 *É HOJE! Parabéns!*' : `⏳ Faltam *${falta} dias* para o aniversário (${next.toLocaleDateString('pt-BR', { weekday: 'long' })})`}`)
  })
  add(['dias', 'faltam', 'contagem'], 'Calculadoras', 'Quantos dias faltam (ou passaram) até uma data.', '/dias 25/12  ·  /dias 01/01/2027', async (ctx, a) => {
    const d = date(a); if (!d) throw E('Mande a data. Ex: */dias 25/12*')
    const today = new Date(new Date().toDateString()); let t = new Date(d.y || today.getFullYear(), d.m - 1, d.d)
    if (!d.y && t < today) t = new Date(today.getFullYear() + 1, d.m - 1, d.d)
    const n = Math.round((t - today) / 864e5)
    await ctx.reply.text(`📆 ${t.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}\n${n === 0 ? '*É hoje!*' : n > 0 ? `Faltam *${n} dias* (${(n / 7).toFixed(1).replace('.', ',')} semanas)` : `Foi há *${-n} dias*`}`)
  })
  add(['imc'], 'Calculadoras', 'Calcula o IMC (peso e altura).', '/imc 70 1,75', async (ctx, a) => {
    const [p, h0] = (a.match(/[\d.,]+/g) || []).map(x => +x.replace(',', '.')); if (!p || !h0) throw E('Use: */imc peso altura*. Ex: */imc 70 1,75*')
    const h = h0 > 3 ? h0 / 100 : h0, v = p / (h * h)
    const c2 = v < 18.5 ? '🔵 Abaixo do peso' : v < 25 ? '🟢 Peso normal' : v < 30 ? '🟡 Sobrepeso' : v < 35 ? '🟠 Obesidade I' : v < 40 ? '🔴 Obesidade II' : '🔴 Obesidade III'
    await ctx.reply.text(`⚖️ IMC: *${v.toFixed(1).replace('.', ',')}* – ${c2}\nPeso ideal para ${h.toFixed(2).replace('.', ',')} m: ${(18.5 * h * h).toFixed(0)}–${(24.9 * h * h).toFixed(0)} kg\n_Isso é só uma referência; fale com um profissional de saúde._`)
  })
  add(['converter', 'converte', 'unidade'], 'Calculadoras', 'Converte unidades: °C/°F/K, km/mi/m/ft/pol, kg/lb/g/oz, l/ml/gal, km/h/mph, MB/GB.', '/converter 30 c f  ·  /converter 10 km mi', async (ctx, a) => {
    const m = norm(a).replace(/km\/h/g, 'kmh').replace(/[°º]/g, '').match(/(-?[\d.,]+)\s*([a-z]+)\s+(?:para|em|pra|->|to)?\s*([a-z]+)/)
    if (!m) throw E('Use: */converter 30 c f* ou */converter 10 km mi*')
    const v = +m[1].replace(',', '.'), r = convert(v, m[2], m[3])
    if (r == null) throw E('Não sei converter isso. Unidades: c f k · km m cm mm mi ft pol · kg g lb oz t · l ml gal · kmh mph ms nos · kb mb gb tb')
    await ctx.reply.text(`🔁 ${v.toLocaleString('pt-BR')} ${m[2]} = *${(+r.toFixed(4)).toLocaleString('pt-BR')} ${m[3]}*`)
  })
  add(['validar', 'cpf', 'validarcpf'], 'Calculadoras', 'Confere se um CPF ou CNPJ é válido (dígitos).', '/validar 123.456.789-09', async (ctx, a) => {
    const n = a.replace(/\D/g, ''); if (n.length !== 11 && n.length !== 14) throw E('Mande um CPF (11 números) ou CNPJ (14 números).')
    const ok = n.length === 11 ? cpfOk(n) : cnpjOk(n)
    await ctx.reply.text(`${ok ? '✅' : '❌'} ${n.length === 11 ? 'CPF' : 'CNPJ'} ${ok ? 'válido' : 'INVÁLIDO'}`)
  })
  add(['lua', 'fasedalua'], 'Calculadoras', 'Fase da lua hoje (ou numa data).', '/lua  ·  /lua 25/12', async (ctx, a) => {
    const d = date(a), when = d ? new Date(d.y || new Date().getFullYear(), d.m - 1, d.d, 12) : new Date()
    const r = moon(when)
    await ctx.reply.text(`${r.e} *${r.n}*${d ? ' em ' + when.toLocaleDateString('pt-BR') : ' hoje'}\n💡 ${r.lum}% iluminada · dia ${Math.floor(r.age) + 1} do ciclo`)
  })

  // ---------------------------------------------------------------- pesquisa (APIs gratis)
  add(['cripto', 'crypto', 'eth', 'btc'], 'Pesquisa', 'Preço de qualquer criptomoeda em reais e dólar.', '/cripto eth  ·  /cripto sol', async (ctx, a) => {
    const s = (a.trim().split(/\s+/)[0] || 'BTC').toUpperCase()
    const [b, u] = await Promise.all(['BRL', 'USD'].map(cur => json(`https://api.coinbase.com/v2/prices/${s}-${cur}/spot`).then(j => +j.data.amount).catch(() => null)))
    if (!b) throw E(`Não achei a moeda "${s}". Ex: BTC, ETH, SOL, DOGE, USDT`)
    await ctx.reply.text(`🪙 *${s}*\n🇧🇷 ${brl(b)}${u ? `\n🇺🇸 US$ ${u.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}` : ''}`)
  })
  add(['cambio', 'converteramoeda', 'moedaconv'], 'Pesquisa', 'Converte dinheiro entre moedas na cotação de agora.', '/cambio 100 usd  ·  /cambio 50 eur brl', async (ctx, a) => {
    const m = a.match(/([\d.,]+)\s*([a-z]{3})(?:\s+(?:para|em|->)?\s*([a-z]{3}))?/i); if (!m) throw E('Use: */cambio 100 usd* ou */cambio 50 eur usd*')
    const v = +m[1].replace(/\.(?=\d{3})/g, '').replace(',', '.'), from = m[2].toUpperCase(), to = (m[3] || (from === 'BRL' ? 'USD' : 'BRL')).toUpperCase()
    const j = await json(`https://api.coinbase.com/v2/exchange-rates?currency=${from}`), r = +j.data?.rates?.[to]
    if (!r) throw E('Moeda não encontrada.')
    await ctx.reply.text(`💱 ${v.toLocaleString('pt-BR')} ${from} = *${(v * r).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ${to}*\n1 ${from} = ${r.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} ${to}`)
  })
  add(['ip', 'meuip', 'iplocal'], 'Pesquisa', 'Localização e provedor de um IP.', '/ip 8.8.8.8', async (ctx, a) => {
    const ip = (a.match(/[\d.]{7,15}|[0-9a-f:]{6,}/i) || [])[0]; if (!ip) throw E('Mande o IP. Ex: */ip 8.8.8.8*')
    let j = await json(`https://ipwho.is/${ip}?lang=pt-BR`).catch(() => null)
    if (!j?.success) { // reserva: ip-api.com
      const k = await json(`http://ip-api.com/json/${ip}?lang=pt-BR&fields=status,query,city,regionName,country,countryCode,isp,org,timezone`).catch(() => null)
      if (k?.status !== 'success') throw E(j && !j.success ? 'IP inválido.' : 'O serviço de IP não respondeu agora. Tente em instantes.')
      j = { ip: k.query, city: k.city, region: k.regionName, country: k.country, flag: { emoji: String.fromCodePoint(...[...k.countryCode].map(ch => 127397 + ch.charCodeAt(0))) }, connection: { isp: k.isp || k.org }, timezone: { id: k.timezone } }
    }
    await ctx.reply.text(`🌐 *${j.ip}*\n📍 ${j.city}, ${j.region} – ${j.country} ${j.flag?.emoji || ''}\n🏢 ${j.connection?.isp || j.connection?.org || '?'}\n🕐 ${j.timezone?.id || ''}`)
  })
  add(['github', 'gh'], 'Pesquisa', 'Perfil de alguém no GitHub.', '/github torvalds', async (ctx, a) => {
    const u = a.trim().split(/\s+/)[0]; if (!u) throw E('Mande o usuário. Ex: */github torvalds*')
    let j; try { j = await json(`https://api.github.com/users/${encodeURIComponent(u)}`) } catch { throw E('Usuário não encontrado.') }
    const cap = `🐙 *${j.name || j.login}* (@${j.login})\n${j.bio || ''}\n📦 ${j.public_repos} repositórios · 👥 ${j.followers} seguidores\n${j.location ? '📍 ' + j.location + '\n' : ''}🔗 ${j.html_url}`
    try { await ctx.reply.image(await img(j.avatar_url), cap) } catch { await ctx.reply.text(cap) }
  })
  add(['npm', 'pacote'], 'Pesquisa', 'Info de um pacote npm.', '/npm express', async (ctx, a) => {
    const p = a.trim().split(/\s+/)[0]; if (!p) throw E('Mande o pacote. Ex: */npm express*')
    let j; try { j = await json(`https://registry.npmjs.org/${encodeURIComponent(p).replace('%40', '@')}/latest`) } catch { throw E('Pacote não encontrado.') }
    await ctx.reply.text(`📦 *${j.name}* v${j.version}\n${j.description || ''}\n⚖️ ${j.license || '?'} · deps: ${Object.keys(j.dependencies || {}).length}\n💻 npm i ${j.name}\n🔗 https://www.npmjs.com/package/${j.name}`)
  })
  add(['filme', 'movie', 'cinema'], 'Pesquisa', 'Informações de um filme.', '/filme Cidade de Deus', async (ctx, a) => {
    if (!a) throw E('Qual filme? Ex: */filme Interestelar*')
    try {
      const j = await json(`https://itunes.apple.com/search?term=${encodeURIComponent(a)}&media=movie&country=br&limit=1`), f = j.results?.[0]
      if (f) {
        const cap = `🎬 *${f.trackName}* (${(f.releaseDate || '').slice(0, 4)})\n🎭 ${f.primaryGenreName || ''}${f.contentAdvisoryRating ? ' · ' + f.contentAdvisoryRating : ''}${f.trackTimeMillis ? ' · ' + Math.round(f.trackTimeMillis / 60000) + ' min' : ''}\n🎥 ${f.artistName || ''}\n\n${(f.longDescription || f.shortDescription || '').slice(0, 900)}`
        return ctx.reply.image(await img((f.artworkUrl100 || '').replace('100x100bb', '600x600bb')), cap)
      }
    } catch {}
    await ctx.reply.text('🎬 ' + (await ai('Você é um crítico de cinema. Sobre o filme pedido dê em português: título, ano, diretor, gênero, elenco principal, sinopse sem spoiler (3 linhas) e nota de 0 a 10. Use *negrito* do WhatsApp. Se não existir, diga.', a) || 'Não achei esse filme.'))
  })
  add(['serie', 'series', 'tv'], 'Pesquisa', 'Informações de uma série.', '/serie Breaking Bad', async (ctx, a) => {
    if (!a) throw E('Qual série? Ex: */serie Stranger Things*')
    let s; try { s = await json(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(a)}`) } catch { throw E('Série não encontrada.') }
    const sum = (s.summary || '').replace(/<[^>]+>/g, '')
    const pt = sum ? await Promise.race([new Promise(ok => setTimeout(() => ok(sum.slice(0, 500)), 9000)), ai('Traduza para português do Brasil, em no máximo 4 linhas. Só a tradução.', sum).catch(() => sum)]) : ''
    const cap = `📺 *${s.name}* (${(s.premiered || '').slice(0, 4)}${s.ended ? '–' + s.ended.slice(0, 4) : s.status === 'Running' ? '– em exibição' : ''})\n🎭 ${(s.genres || []).join(', ')}\n⭐ ${s.rating?.average ?? '?'}/10 · ${s.network?.name || s.webChannel?.name || ''}\n\n${pt}`
    if (s.image?.original) { try { return await ctx.reply.image(await img(s.image.original), cap) } catch {} }
    await ctx.reply.text(cap)
  })
  add(['animeinfo', 'animes', 'otaku', 'manga2'], 'Pesquisa', 'Ficha de um anime (nota, episódios, sinopse).', '/animeinfo Naruto', async (ctx, a) => {
    if (!a) throw E('Qual anime? Ex: */animeinfo One Piece*')
    try {
      const x = (await json(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(a)}&limit=1&sfw=true`)).data?.[0]
      if (x) {
        const pt = x.synopsis ? await Promise.race([new Promise(ok => setTimeout(() => ok(x.synopsis.slice(0, 500)), 9000)), ai('Traduza para português do Brasil em no máximo 4 linhas, sem spoiler. Só a tradução.', x.synopsis).catch(() => x.synopsis.slice(0, 500))]) : ''
        const cap = `🍥 *${x.title}*${x.title_english && x.title_english !== x.title ? ` (${x.title_english})` : ''}\n⭐ ${x.score ?? '?'} · 📺 ${x.episodes ?? '?'} eps · ${x.year || x.aired?.prop?.from?.year || ''}\n🎭 ${(x.genres || []).map(g => g.name).join(', ')}\n🏢 ${(x.studios || []).map(s => s.name).join(', ')}\n\n${pt}`
        return ctx.reply.image(await img(x.images?.jpg?.large_image_url || x.images?.jpg?.image_url), cap)
      }
    } catch {}
    await ctx.reply.text('🍥 ' + (await ai('Dê a ficha do anime pedido em português: título, ano, estúdio, episódios, gêneros, sinopse curta sem spoiler. Use *negrito* do WhatsApp.', a) || 'Não achei.'))
  })
  add(['livro', 'livros', 'book'], 'Pesquisa', 'Informações de um livro com capa.', '/livro Dom Casmurro', async (ctx, a) => {
    if (!a) throw E('Qual livro? Ex: */livro O Pequeno Príncipe*')
    const j = await json(`https://openlibrary.org/search.json?q=${encodeURIComponent(a)}&limit=1&fields=title,author_name,first_publish_year,number_of_pages_median,cover_i,subject,edition_count`), b = j.docs?.[0]
    if (!b) throw E('Livro não encontrado.')
    const cap = `📖 *${b.title}*\n✍️ ${(b.author_name || []).slice(0, 2).join(', ')}\n📅 ${b.first_publish_year || '?'} · ${b.number_of_pages_median ? b.number_of_pages_median + ' páginas · ' : ''}${b.edition_count || 1} edições${b.subject ? '\n🏷️ ' + b.subject.slice(0, 4).join(', ') : ''}`
    if (b.cover_i) { try { return await ctx.reply.image(await img(`https://covers.openlibrary.org/b/id/${b.cover_i}-L.jpg`), cap) } catch {} }
    await ctx.reply.text(cap)
  })

  // ---------------------------------------------------------------- IA
  add(['ver', 'analisar', 'descrever', 'oqueetem', 'olha'], 'IA', 'A IA olha a foto e descreve, ou responde sua pergunta sobre ela (DeepSeek/Gemini).', '/ver  ·  /ver quanto custa no total?  ·  /ver que planta é essa?', async (ctx, a) => {
    const x = await c.need(ctx, ['image', 'sticker'], 'Mande uma *foto* com */ver sua pergunta*, ou responda uma foto com ele.')
    await ctx.reply.text('👁️ ' + (await c.studio.see(x.buf, a) || 'Não consegui ver 😕'))
  }, { heavy: true, ai: true })
  add(['receita', 'cozinhar', 'comida'], 'IA', 'Receita completa de qualquer prato.', '/receita bolo de cenoura', async (ctx, a) => {
    if (!a) throw E('Qual receita? Ex: */receita brigadeiro*')
    await ctx.reply.text('👩‍🍳 ' + (await ai('Você é um chef brasileiro. Dê a receita pedida: *título*, rendimento e tempo, *Ingredientes* (lista com •) e *Modo de preparo* (passos numerados curtos) e 1 dica. Formato WhatsApp, máx. 25 linhas.', a) || 'Sem receita agora 😕'))
  }, { ai: true })
  add(['corrigir', 'correcao', 'ortografia'], 'IA', 'Corrige português (ortografia e gramática).', 'responda uma mensagem com /corrigir', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Mande o texto ou responda uma mensagem com */corrigir*')
    await ctx.reply.text('✍️ ' + (await ai('Corrija ortografia, acentuação, pontuação e gramática do texto em português do Brasil, mantendo o sentido e o tom. Responda SÓ com o texto corrigido.', t) || t))
  }, { ai: true })
  add(['sinonimo', 'sinonimos', 'antonimo'], 'IA', 'Sinônimos e antônimos de uma palavra.', '/sinonimo feliz', async (ctx, a) => {
    if (!a) throw E('Qual palavra? Ex: */sinonimo bonito*')
    await ctx.reply.text('📚 ' + (await ai('Para a palavra pedida, em português do Brasil, liste: *Sinônimos:* 8 separados por vírgula; *Antônimos:* 4. Só isso.', a) || '?'))
  }, { ai: true })
  add(['elogio', 'elogiar'], 'IA', 'Um elogio criativo para alguém.', '/elogio Ana', async (ctx, a) => {
    const t = await ai('Crie UM elogio criativo, carinhoso e engraçado em português do Brasil para a pessoa citada (2 linhas, 1-2 emojis). Só o elogio.', a || 'a pessoa que pediu')
    await ctx.reply.text('🌟 ' + (t || 'Você é incrível! ✨'))
  }, { ai: true })
  add(['quiz', 'pergunta2', 'trivia'], 'IA', 'Pergunta de conhecimentos gerais em enquete; a resposta sai em 30 s.', '/quiz  ·  /quiz futebol', async (ctx, a) => {
    const r = await ai('Crie UMA pergunta de quiz em português do Brasil (nível médio) sobre o tema pedido. Responda SÓ JSON: {"q":"pergunta","o":["a","b","c","d"],"c":0} onde c é o índice da correta.', (a || pick(['história do Brasil', 'geografia', 'ciência', 'cinema', 'música', 'futebol', 'animais', 'espaço', 'tecnologia', 'comida'])))
    let j; try { j = JSON.parse((r || '').match(/\{[\s\S]*\}/)[0]) } catch { throw E('A IA não montou o quiz agora, tente de novo.') }
    if (!j.q || !Array.isArray(j.o) || j.o.length < 2) throw E('Tente de novo.')
    if (ctx.reply.poll) await ctx.reply.poll('🧠 ' + j.q, j.o.map(String)); else await ctx.reply.text('🧠 ' + j.q + '\n' + j.o.map((x, i) => `${'ABCD'[i]}) ${x}`).join('\n'))
    setTimeout(() => ctx.reply.text(`✅ Resposta: *${j.o[j.c] ?? j.o[0]}*`).catch(() => {}), 30_000).unref?.()
  }, { ai: true })
  add(['charada', 'adivinha', 'enigma'], 'IA', 'Uma charada; a resposta sai em 25 s.', '/charada', async ctx => {
    const r = await ai('Crie UMA charada curta, esperta e conhecida no Brasil (estilo "o que é, o que é"). Responda SÓ JSON: {"p":"pergunta","r":"resposta"}', 'Tema: ' + pick(['natureza', 'casa', 'corpo', 'escola', 'comida', 'animais', 'objetos', 'números', 'cozinha', 'tempo'])).catch(() => '')
    let j; try { j = JSON.parse((r || '').match(/\{[\s\S]*\}/)[0]) } catch { j = pick([{ p: 'O que é, o que é: quanto mais se tira, maior fica?', r: 'O buraco' }, { p: 'O que é, o que é: tem dentes mas não morde?', r: 'O pente' }]) }
    await ctx.reply.text('🤔 *Charada:* ' + j.p + '\n\n_A resposta sai em 25 segundos..._')
    setTimeout(() => ctx.reply.text('💡 Resposta: *' + j.r + '*').catch(() => {}), 25_000).unref?.()
  }, { ai: true })

  // ---------------------------------------------------------------- diversao
  add(['vod', 'verdade', 'desafio', 'verdadeoudesafio'], 'Diversão', 'Verdade ou desafio para grupos.', '/vod  ·  /verdade  ·  /desafio', async (ctx, a) => {
    const w = /desaf/i.test(ctx.text) ? 'd' : /verdade/i.test(ctx.text.split(/\s/)[0]) ? 'v' : /desaf/i.test(a) ? 'd' : /verd/i.test(a) ? 'v' : pick(['v', 'd'])
    await ctx.reply.text(w === 'v' ? '🗣️ *VERDADE:* ' + pick(VERDADE) : '🔥 *DESAFIO:* ' + pick(DESAFIO))
  })
  const animal = (names, desc, emoji, f) => add(names, 'Diversão', desc, `/${names[0]}  ·  /${names[0]} fig`, async (ctx, a) => {
    const buf = await img(await f())
    if (/fig/i.test(a)) return ctx.reply.sticker(await imageSticker(buf, pack(ctx)))
    await ctx.reply.image(await sharp(buf).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer(), emoji)
  })
  animal(['gato', 'gatinho', 'cat'], 'Foto aleatória de gatinho.', '🐱', async () => (await json('https://api.thecatapi.com/v1/images/search'))[0].url)
  animal(['cachorro', 'dog', 'doguinho'], 'Foto aleatória de cachorro.', '🐶', async () => (await json('https://dog.ceo/api/breeds/image/random')).message)
  animal(['raposa', 'fox'], 'Foto aleatória de raposa.', '🦊', async () => (await json('https://randomfox.ca/floof/')).image)

  // ---------------------------------------------------------------- WhatsApp
  add(['enquete', 'votacao', 'poll'], 'WhatsApp', 'Cria uma enquete de verdade do WhatsApp.', '/enquete Pizza hoje? | Sim | Não | Talvez', async (ctx, a) => {
    const [q, ...o] = a.split('|').map(s => s.trim()).filter(Boolean)
    if (!q || o.length < 2) throw E('Use: */enquete Pergunta | opção 1 | opção 2*')
    await ctx.reply.poll(q, o, /\(varias\)|\(várias\)/i.test(q))
  })
  add(['lembrete', 'lembrar', 'alarme'], 'WhatsApp', 'Te lembra de algo daqui a um tempo (s, min, h; até 24 h).', '/lembrete 30m tirar o bolo do forno', async (ctx, a) => {
    const m = a.match(/^(\d+(?:[.,]\d+)?)\s*(s|seg|m|min|h|hr|hora|horas)?\s+([\s\S]+)/i); if (!m) throw E('Use: */lembrete 10m beber água* (s, m ou h)')
    const n = +m[1].replace(',', '.'), u = (m[2] || 'm').toLowerCase(), ms = n * (u.startsWith('s') ? 1e3 : u.startsWith('h') ? 36e5 : 6e4)
    if (ms < 5000 || ms > 864e5) throw E('Entre 5 segundos e 24 horas.')
    setTimeout(() => ctx.reply.text('⏰ *Lembrete:* ' + m[3]).catch(() => {}), ms).unref?.()
    await ctx.reply.text(`✅ Combinado! Te lembro às *${new Date(Date.now() + ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}*.\n_Obs.: se o servidor reiniciar, o lembrete se perde._`)
  })
  add(['fotoperfil', 'perfil', 'pfp', 'foto2'], 'WhatsApp', 'Pega a foto de perfil (sua, de quem você marcar, responder ou do número).', '/perfil  ·  /perfil @fulano  ·  /perfil 24999999999', async ctx => {
    if (!ctx.profilePic) throw E('Funciona só no WhatsApp.')
    let who = ctx.targets?.[0] || ctx.sender || (ctx.phone ? ctx.phone + '@s.whatsapp.net' : '')
    const num = String(ctx.text || '').replace(/^\S+/, '').replace(/\D/g, '')
    const intl = /^\S+\s+(\+|00)/.test(String(ctx.text || ''))
    if (!ctx.targets?.[0] && num.length >= 10) who = (intl ? num.replace(/^00/, '') : (num.length <= 11 ? '55' : '') + num) + '@s.whatsapp.net'
    if (!who) throw E('Marque alguém ou mande o número. Ex: */perfil 24999999999*')
    let u; try { u = await ctx.profilePic(who) } catch {}
    if (!u) throw E('Essa pessoa não tem foto de perfil (ou ela é privada).')
    await ctx.reply.image(await img(u), '🖼️ @' + who.split('@')[0])
  })
}
