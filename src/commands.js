// Comandos do WhatsApp: /figurinha, /semfundo, /anime, /meme, /falar, /resumo, /clima...
// Cada comando recebe ctx (mensagem + midia + respostas) e os argumentos depois do nome.
import QRCode from 'qrcode'
import { imageSticker, videoSticker, stickerToMedia } from './media/sticker.js'
import { STYLES } from './media/studio.js'
import { norm } from './text.js'
import { addExtra } from './commands-extra.js'
import { addExtra2 } from './commands-extra2.js'
import { addExtra3 } from './commands-extra3.js'
import { addPix } from './commands-pix.js'
import { addExtra4 } from './commands-extra4.js'
import { addMusic } from './commands-music.js'
import { addExtra5 } from './commands-extra5.js'
import { addExtra6 } from './commands-extra6.js'
import { addGames } from './commands-games.js'
import { addCall } from './commands-call.js'
import { addMassa } from './commands-massa.js'
import { addRepetir } from './commands-repetir.js'
import { addShop } from './commands-shop.js'

const PREFIX = /^[/!.#]\s*([a-z0-9çãâáàéêíóôõú]+)(?=\s|$)\s*([\s\S]*)$/i

/** Fila unica para trabalho pesado (imagem/video/IA): evita estourar a memoria do plano gratis. */
let chain = Promise.resolve()
const heavy = fn => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p }

function splitText(args) {
  let a = args.trim(), round = false, full = false
  for (let i = 0; i < 2; i++) {
    if (/^(redond[ao]|circulo|-r)(?=\s|$)/i.test(a)) { round = true; a = a.replace(/^\S+\s*/, '') }
    if (/^(inteir[ao]|completa|full|-i|semcortar)(?=\s|$)/i.test(a)) { full = true; a = a.replace(/^\S+\s*/, '') }
  }
  if (!a) return { round, full }
  const [x, y] = a.split('|').map(s => s.trim())
  return y !== undefined ? { round, full, top: x, bottom: y } : { round, full, bottom: x }
}

/** mensagem ao vivo de reserva (quem nao suporta editar manda mensagens novas) */
const liveOf = ctx => ctx.reply.live || (async t => { await ctx.reply.text(t); return { update: x => ctx.reply.text(x), remove: async () => {} } })
const FRAMES = {
  img: ['🎨 Criando a imagem', '🖌️ Pintando os detalhes', '✨ Dando o acabamento'], ia: ['🧠 Pensando', '✍️ Escrevendo', '✨ Caprichando na resposta'],
  aud: ['🎧 Ouvindo o áudio', '🎚️ Processando', '🔊 Finalizando o som'], vid: ['🎬 Processando o vídeo', '🎞️ Montando os quadros', '📦 Finalizando'],
  net: ['🔎 Buscando', '📡 Conectando', '📥 Trazendo os dados'], def: ['⏳ Processando', '⚙️ Trabalhando nisso', '✨ Quase lá']
}
const kindOf = cmd => /foto|Figurinhas|imagem/i.test(cmd.cat) ? 'img' : /áudio/i.test(cmd.cat) ? (/vídeo|video/i.test(cmd.desc) ? 'vid' : 'aud') : cmd.cat === 'IA' || cmd.ai ? 'ia' : /Pesquisa|Música|Teoria/.test(cmd.cat) ? 'net' : /imagem|desenh|logo/i.test(cmd.desc) ? 'img' : 'def'
/**
 * Progresso ao vivo para tudo: se o comando demora mais de 2,5 s aparece "⏳ ... ▰▰▱▱" que vai andando;
 * a primeira resposta em texto entra no lugar dele (a mensagem e editada) e as de midia apagam o aviso.
 */
function progress(ctx, cmd) {
  let h = null, n = 0, done = false, iv = null
  const fr = FRAMES[kindOf(cmd)], bar = p => '▰'.repeat(Math.round(p / 10)) + '▱'.repeat(10 - Math.round(p / 10))
  const frame = () => { const p = Math.min(95, Math.round(100 * (1 - Math.exp(-n / 6)))); return `${fr[Math.min(fr.length - 1, Math.floor(n / 3))]}${'.'.repeat(n % 3 + 1)}\n${bar(p)} ${p}%` }
  const start = setTimeout(async () => {
    if (done) return; h = await liveOf(ctx)(frame()).catch(() => null)
    iv = setInterval(() => { if (done || !h) return; n++; if (n > 40) return clearInterval(iv); h.update(frame()).catch(() => {}) }, 3000); iv.unref?.()
  }, 2500); start.unref?.()
  const R = ctx.reply, wrap = {}
  for (const k of Object.keys(R)) wrap[k] = R[k]
  const finish = async () => { done = true; clearTimeout(start); clearInterval(iv) }
  // a primeira resposta assume o lugar do aviso
  ctx.reply = new Proxy(R, { get: (o, k) => {
    if (k === 'text') return async t => { if (h && !done) { await finish(); const x = h; h = null; return x.update(t) } await finish(); return R.text(t) }
    if (k === 'live') return async t => { await finish(); if (h) { const x = h; h = null; await x.update(t); return x } return liveOf({ reply: R })(t) }
    if (typeof o[k] === 'function') return async (...a) => { await finish(); if (h) { const x = h; h = null; x.remove().catch(() => {}) } return o[k](...a) }
    return o[k]
  } })
  return { stop: async fail => { await finish(); if (h) { const x = h; h = null; if (fail) await x.remove().catch(() => {}); else await x.update('✅ Pronto!').catch(() => {}) } } }
}

export class Commands {
  constructor({ cfg, db, studio, ai, engine, log }) {
    Object.assign(this, { cfg, db, studio, ai, engine, log })
    this.used = new Map() // chatKey|dia -> usos de IA
    this.list = []
    this.build()
  }
  get m() { return this.cfg.data.media || {} }
  find(name) { const n = norm(name); return this.list.find(c => c.names.includes(n)) }

  /** Retorna true se a mensagem era um comando (e foi tratada). */
  async handle(ctx, active = true) {
    const m = this.m
    if (m.enabled === false) return false
    const hit = String(ctx.text || '').trim().match(PREFIX)
    let cmd = hit && this.find(hit[1]), args = hit ? hit[2] : ''
    // Figurinha automatica: foto/video/gif sem legenda vira figurinha (se ligado)
    if (!cmd && m.autoSticker && !ctx.text && ['image', 'video', 'gif'].includes(ctx.media?.kind) && !ctx.inFlow) { cmd = this.find('figurinha'); args = '' }
    if (!cmd && !hit && this.gameAnswer && ctx.text && !ctx.media) return this.gameAnswer(ctx) // resposta de quiz/jogo aberto
    if (!cmd) return false
    if (!active && !this.isAdmin(ctx)) return false // robo desligado: so administradores
    if (!this.allowed(ctx, cmd)) return true
    if (cmd.ai && !this.quota(ctx)) return true
    ctx.cmdName = hit ? norm(hit[1]) : cmd.names[0]
    this.log.info(`⚡ /${cmd.names[0]} de ${ctx.name || ctx.chatKey}`)
    this.db.bumpDaily('commands')
    ctx.react('⏳')
    const prog = progress(ctx, cmd)
    try {
      await (cmd.heavy ? heavy(() => cmd.run(ctx, args.trim())) : cmd.run(ctx, args.trim()))
      await prog.stop()
      ctx.react('✅')
      if (ctx.owner && m.ownerDelete) ctx.deleteOriginal?.()
    } catch (e) {
      await prog.stop(true)
      ctx.react('❌')
      this.log.warn(`/${cmd.names[0]} falhou: ${e.message}`)
      await ctx.reply.text('❌ ' + (e.userMsg || e.message || 'Não deu certo. Tente de novo.'))
    }
    return true
  }

  isAdmin(ctx) {
    if (ctx.owner) return (ctx.isAdmin = true) // o proprio dono digitou o comando
    const admins = String(this.m.admins || '').replace(/[^\d,]/g, '').split(',').filter(a => a.length >= 8)
    return (ctx.isAdmin = admins.some(a => ctx.phone && (ctx.phone.endsWith(a) || a.endsWith(ctx.phone))))
  }
  allowed(ctx, cmd) {
    const m = this.m, isAdmin = this.isAdmin(ctx)
    if (cmd.admin && !isAdmin) { ctx.reply.text('🔒 Comando só para administradores.'); return false }
    if (m.who === 'admins' && !isAdmin) return false
    if (m.who === 'list') {
      const ok = String(m.allowList || '').replace(/[^\d,]/g, '').split(',').filter(Boolean).some(a => ctx.phone?.endsWith(a))
      if (!ok && !isAdmin) return false
    }
    return true
  }
  quota(ctx) {
    if (ctx.isAdmin) return true
    const lim = +(this.m.dailyLimit ?? 15); if (lim <= 0) return true
    const k = ctx.chatKey + '|' + new Date().toISOString().slice(0, 10)
    const n = (this.used.get(k) || 0) + 1
    if (this.used.size > 5000) this.used.clear()
    this.used.set(k, n)
    if (n > lim) { ctx.reply.text(`⏳ Você já usou ${lim} comandos de IA hoje. Volte amanhã! 😉`); return false }
    return true
  }

  split(a) { return splitText(a) }
  pack(ctx) { return { pack: this.m.pack || 'AutoReply', author: this.m.author || ctx.name || '' } }
  /** Midia da mensagem ou da mensagem respondida. */
  async need(ctx, kinds, how) {
    const pick = [ctx.media, ctx.quoted].find(x => x && kinds.includes(x.kind))
    if (!pick) { const e = new Error(how); e.userMsg = how; throw e }
    const buf = await pick.download()
    if (!buf?.length) throw new Error('Não consegui baixar o arquivo. Mande de novo.')
    return { ...pick, buf }
  }

  // ------------------------------------------------------------------------ lista
  build() {
    const add = (names, cat, desc, example, run, o = {}) => this.list.push({ names: names.map(norm), cat, desc, example, run, ...o })
    const HOWIMG = 'Mande uma *foto* com a legenda do comando, ou *responda* uma foto com ele.'

    // ---------------------------------------------------------------- figurinhas
    add(['figurinha', 'fig', 'f', 's', 'sticker', 'stk'], 'Figurinhas', 'Foto, vídeo ou GIF vira figurinha quadrada em alta qualidade. Texto opcional (em cima | embaixo). Use "inteira" para não cortar.', '/fig  ·  /fig bom dia  ·  /fig quando chega | sexta-feira  ·  /fig inteira', async (ctx, a) => {
      const x = await this.need(ctx, ['image', 'video', 'gif', 'sticker'], 'Mande uma *foto, vídeo ou GIF* com a legenda */fig*, ou responda um deles com */fig*.')
      const o = { ...splitText(a), ...this.pack(ctx) }
      const out = x.kind === 'image' ? await imageSticker(x.buf, o)
        : x.kind === 'sticker' ? (x.animated ? await videoSticker((await stickerToMedia(x.buf)).buf, 'mp4', { ...o, full: true }) : await imageSticker(x.buf, { ...o, full: true }))
        : await videoSticker(x.buf, x.kind === 'gif' ? 'mp4' : 'mp4', o)
      await ctx.reply.sticker(out)
    }, { heavy: true })
    add(['redonda', 'figredonda', 'circulo', 'bola'], 'Figurinhas', 'Figurinha redonda (corta em círculo).', '/redonda  ·  /redonda meu dog', async (ctx, a) => {
      const x = await this.need(ctx, ['image', 'video', 'gif', 'sticker'], HOWIMG)
      const o = { ...splitText(a), round: true, ...this.pack(ctx) }
      await ctx.reply.sticker(x.kind === 'image' || (x.kind === 'sticker' && !x.animated) ? await imageSticker(x.buf, o) : await videoSticker(x.kind === 'sticker' ? (await stickerToMedia(x.buf)).buf : x.buf, 'mp4', o))
    }, { heavy: true })
    add(['semfundo', 'sf', 'recortar', 'removerfundo', 'tirarfundo'], 'Figurinhas', 'Tira o fundo da foto: volta figurinha recortada + PNG transparente.', '/semfundo  ·  /semfundo png', async (ctx, a) => {
      const x = await this.need(ctx, ['image', 'sticker'], HOWIMG)
      const png = await this.studio.removeBg(x.buf)
      await ctx.reply.sticker(await imageSticker(png, { ...this.pack(ctx), trim: true }))
      if (/png|arquivo|doc/i.test(a) || this.m.bgPng) await ctx.reply.document(png, 'sem-fundo.png', 'image/png')
    }, { heavy: true, ai: true })
    add(['imagem', 'toimg', 'foto', 'img2', 'desfigurinha'], 'Figurinhas', 'Figurinha volta a ser foto (ou vídeo, se for animada).', 'responda uma figurinha com /imagem', async ctx => {
      const x = await this.need(ctx, ['sticker'], '*Responda uma figurinha* com /imagem.')
      const r = await stickerToMedia(x.buf)
      if (r.kind === 'video') await ctx.reply.video(r.buf, '', true); else await ctx.reply.image(r.buf)
    }, { heavy: true })

    // ---------------------------------------------------------------- IA de imagem
    const styleCmd = (style, label) => async (ctx, a) => {
      const has = [ctx.media, ctx.quoted].some(x => x && ['image', 'sticker'].includes(x.kind))
      const idea = String(a || '').replace(/\bfig\b/i, '').trim()
      if (!has && idea) { // sem foto: cria do zero nesse estilo
        const out = await this.studio.generate(`${idea}, ${STYLES[style]}`)
        await ctx.reply.image(out, `🎨 ${label}: ${idea.slice(0, 100)}`)
        if (/\bfig\b/i.test(a)) await ctx.reply.sticker(await imageSticker(out, this.pack(ctx)))
        return
      }
      const x = await this.need(ctx, ['image', 'sticker'], HOWIMG.replace(/\.?$/, '') + ` — ou escreva o que desenhar: */${label === 'Pintura a óleo' ? 'pintura' : style} um gato astronauta*`)
      const out = await this.studio.stylize(x.buf, idea && !STYLES[style] ? idea : style)
      await ctx.reply.image(out, `🎨 ${label}`)
      if (/fig/i.test(a)) await ctx.reply.sticker(await imageSticker(out, this.pack(ctx)))
    }
    add(['desenho', 'estilo', 'arte'], 'IA de imagem', 'Transforma a foto num estilo. Estilos: ' + Object.keys(STYLES).join(', ') + '.', '/desenho anime  ·  /desenho aquarela', async (ctx, a) => {
      const st = norm(a.split(/\s+/)[0] || 'cartoon')
      const x = await this.need(ctx, ['image', 'sticker'], HOWIMG)
      const out = await this.studio.stylize(x.buf, STYLES[st] ? st : (a || 'cartoon'))
      await ctx.reply.image(out, `🎨 Estilo: ${STYLES[st] ? st : a || 'cartoon'}`)
    }, { heavy: true, ai: true })
    for (const [s, l, alias] of [['cartoon', 'Cartoon', ['cartoon', 'desenhar']], ['anime', 'Anime', ['anime', 'mangá', 'manga']], ['pintura', 'Pintura a óleo', ['pintura', 'quadro']], ['aquarela', 'Aquarela', ['aquarela']],
      ['3d', 'Animação 3D', ['3d', 'animacao3d']], ['pixel', 'Pixel art', ['pixel', 'pixelart']], ['hq', 'Quadrinhos', ['hq', 'gibi', 'comic']], ['lapis', 'Desenho a lápis', ['lapis', 'sketch']], ['neon', 'Neon', ['neon', 'cyberpunk']], ['lego', 'Blocos de montar', ['lego', 'blocos']]])
      add(alias, 'IA de imagem', `Foto no estilo ${l} (ou cria do zero com texto).`, `/${alias[0]}  ·  /${alias[0]} um gato astronauta  ·  /${alias[0]} fig`, styleCmd(s, l), { heavy: true, ai: true, hidden: true })
    add(['editar', 'edit', 'mudar'], 'IA de imagem', 'Edita a foto do jeito que você pedir.', '/editar coloca um chapéu de cowboy no cachorro', async (ctx, a) => {
      if (!a) throw Object.assign(new Error(), { userMsg: 'Diga o que mudar. Ex: */editar deixa o fundo uma praia*' })
      const x = await this.need(ctx, ['image', 'sticker'], HOWIMG)
      await ctx.reply.image(await this.studio.edit(x.buf, a + '. Keep everything else the same.'), '✨ Pronto!')
    }, { heavy: true, ai: true })
    add(['criar', 'gerar', 'img', 'desenhe', 'imagine'], 'IA de imagem', 'Cria uma imagem do zero a partir da sua descrição.', '/criar um golden retriever astronauta na lua', async (ctx, a) => {
      if (!a) throw Object.assign(new Error(), { userMsg: 'Descreva a imagem. Ex: */criar um gato DJ numa festa neon*' })
      const out = await this.studio.generate(a)
      await ctx.reply.image(out, '🖼️ ' + a.slice(0, 120))
    }, { heavy: true, ai: true })
    add(['meme'], 'IA de imagem', 'Cria um meme com legenda a partir da sua ideia.', '/meme quando o cachorro vê o carteiro', async (ctx, a) => {
      if (!a) throw Object.assign(new Error(), { userMsg: 'Qual a ideia do meme? Ex: */meme segunda-feira chegando*' })
      await ctx.reply.image(await this.studio.meme(a))
    }, { heavy: true, ai: true })
    add(['memefig', 'figmeme'], 'IA de imagem', 'Meme gerado pela IA já como figurinha.', '/memefig eu esperando o pix', async (ctx, a) => {
      if (!a) throw Object.assign(new Error(), { userMsg: 'Qual a ideia? Ex: */memefig eu esperando o pix*' })
      await ctx.reply.sticker(await imageSticker(await this.studio.meme(a), this.pack(ctx)))
    }, { heavy: true, ai: true })
    add(['figia', 'figcriar', 'stickerai'], 'IA de imagem', 'A IA desenha uma figurinha do zero.', '/figia um pug de óculos escuros fazendo joinha', async (ctx, a) => {
      if (!a) throw Object.assign(new Error(), { userMsg: 'Descreva a figurinha. Ex: */figia um pug de óculos fazendo joinha*' })
      const img = await this.studio.generate(`A die-cut sticker of ${a}, cute vector illustration, thick white outline, centered, on a plain white background, no text.`)
      await ctx.reply.sticker(await imageSticker(await this.studio.removeBg(img), { ...this.pack(ctx), trim: true }))
    }, { heavy: true, ai: true })

    // ---------------------------------------------------------------- áudio e documentos
    add(['texto', 'transcrever', 'tt', 'escrever', 'legenda'], 'Áudio e documentos', 'Áudio ou vídeo vira texto (funciona sem chave, no próprio servidor).', 'responda um áudio com /texto', async ctx => {
      const x = await this.need(ctx, ['audio', 'video'], '*Responda um áudio ou vídeo* com /texto.')
      await ctx.react?.('🎧')
      const t = await this.studio.transcribe(this.ai, x.buf, x.mime || 'audio/ogg')
      await ctx.reply.text(t ? `📝 *Transcrição:*\n\n${t}` : '🤐 Não consegui ouvir fala nesse áudio. Se tiver fala, tente de novo em 1 minuto.')
    }, { heavy: true, ai: true })
    add(['resumo', 'ler', 'pdf', 'resumir', 'doc'], 'Áudio e documentos', 'Lê PDF, print, foto de documento ou texto e resume. Pode fazer uma pergunta.', '/resumo  ·  /ler qual o valor total?', async (ctx, a) => {
      const qt = ctx.quoted?.kind === 'text' ? ctx.quoted.text : ''
      if (qt) { await ctx.reply.text('📄 ' + (await this.studio.read(Buffer.from(qt), 'text/plain', a) || 'Sem resposta')); return }
      const x = await this.need(ctx, ['document', 'image'], 'Mande um *PDF ou foto* com a legenda */resumo*, ou responda o arquivo com ele.')
      const mime = x.kind === 'image' ? 'image/jpeg' : (x.mime || 'application/pdf')
      if (x.buf.length > 18_000_000) throw Object.assign(new Error(), { userMsg: 'Arquivo grande demais (máx. 18 MB).' })
      if (/officedocument|msword|excel|powerpoint/.test(mime)) throw Object.assign(new Error(), { userMsg: 'Por enquanto leio PDF, imagens e texto. Salve o arquivo como PDF e mande de novo. 😉' })
      const r = await this.studio.read(x.buf, mime, a)
      await ctx.reply.text(`📄 *${x.fileName || 'Documento'}*\n\n${r || 'Não consegui ler.'}`)
    }, { heavy: true, ai: true })
    add(['falar', 'voz', 'audio', 'fala', 'diga'], 'Áudio e documentos', 'Transforma texto em áudio de voz (ou responda uma mensagem).', '/falar bom dia, seu horário está confirmado!', async (ctx, a) => {
      const t = a || (ctx.quoted?.kind === 'text' ? ctx.quoted.text : '')
      if (!t) throw Object.assign(new Error(), { userMsg: 'O que eu falo? Ex: */falar bom dia!* ou responda uma mensagem com */falar*.' })
      await ctx.reply.audio(await this.studio.speak(t))
    }, { heavy: true, ai: true })
    add(['traduzir', 'tradutor', 'traduz', 'translate'], 'Áudio e documentos', 'Traduz um texto (padrão: inglês ⇄ português).', '/traduzir espanhol bom dia  ·  responda uma mensagem com /traduzir', async (ctx, a) => {
      const langs = { ingles: 'inglês', english: 'inglês', espanhol: 'espanhol', frances: 'francês', italiano: 'italiano', alemao: 'alemão', japones: 'japonês', portugues: 'português' }
      const first = norm(a.split(/\s+/)[0] || '')
      const lang = langs[first]; const body = lang ? a.replace(/^\S+\s*/, '') : a
      const t = body || (ctx.quoted?.kind === 'text' ? ctx.quoted.text : '')
      if (!t) throw Object.assign(new Error(), { userMsg: 'Mande o texto. Ex: */traduzir inglês obrigado pela preferência*' })
      const r = await this.studio.text(this.ai, `Você é um tradutor. ${lang ? 'Traduza para ' + lang : 'Se o texto estiver em português traduza para inglês; senão, traduza para português do Brasil'}. Responda SÓ com a tradução.`, t)
      await ctx.reply.text('🌎 ' + (r || 'Não consegui traduzir.'))
    }, { ai: true })

    // ---------------------------------------------------------------- utilidades (APIs grátis)
    add(['clima', 'tempo', 'previsao'], 'Utilidades', 'Previsão do tempo de qualquer cidade.', '/clima Rio de Janeiro', async (ctx, a) => {
      const city = a || 'São Paulo'
      const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'curl/8' } }); return r.json() }
      // 1) Open-Meteo (melhor) 2) wttr.in de reserva quando a Open-Meteo bloqueia o IP do servidor
      let p = null, w = null
      try { p = (await get(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&name=${encodeURIComponent(city)}`)).results?.[0] || null } catch {}
      if (p) try { w = await get(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto&forecast_days=3`); if (!w?.daily?.time) w = null } catch { w = null }
      if (!w) {
        const j = await get(`https://wttr.in/${p ? p.latitude + ',' + p.longitude : encodeURIComponent(city)}?format=j1&lang=pt`).catch(() => null)
        const cc = j?.current_condition?.[0]
        if (!cc) throw Object.assign(new Error(), { userMsg: p ? 'O serviço de clima não respondeu agora. Tente de novo em instantes.' : `Não achei a cidade "${city}".` })
        const code = n => { n = +n; return n === 113 ? 0 : n === 116 ? 2 : n <= 122 ? 3 : [143, 248, 260].includes(n) ? 45 : [200, 386, 389, 392, 395].includes(n) ? 95 : [179, 227, 230, 323, 326, 329, 332, 335, 338, 368, 371].includes(n) ? 71 : [353, 356, 359].includes(n) ? 80 : 61 }
        if (!p) { const na = j.nearest_area?.[0]; p = { name: na?.areaName?.[0]?.value || city, admin1: na?.region?.[0]?.value || '' } }
        w = { current: { temperature_2m: +cc.temp_C, apparent_temperature: +cc.FeelsLikeC, weather_code: code(cc.weatherCode), wind_speed_10m: +cc.windspeedKmph, relative_humidity_2m: +cc.humidity },
          daily: { time: j.weather.map(d => d.date), temperature_2m_min: j.weather.map(d => +d.mintempC), temperature_2m_max: j.weather.map(d => +d.maxtempC),
            precipitation_probability_max: j.weather.map(d => Math.max(0, ...(d.hourly || []).map(h => +h.chanceofrain || 0))), weather_code: j.weather.map(d => code(d.hourly?.[4]?.weatherCode ?? 113)) } }
      }
      const W = c => c === 0 ? '☀️ Céu limpo' : c <= 3 ? '⛅ Parcialmente nublado' : c <= 48 ? '🌫️ Neblina' : c <= 67 ? '🌧️ Chuva' : c <= 77 ? '❄️ Neve' : c <= 82 ? '🌦️ Pancadas de chuva' : '⛈️ Tempestade'
      const c = w.current, d = w.daily
      const days = d.time.map((t, i) => `• ${i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : new Date(t + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long' })}: ${Math.round(d.temperature_2m_min[i])}° / ${Math.round(d.temperature_2m_max[i])}° · 💧${d.precipitation_probability_max[i] ?? 0}% · ${W(d.weather_code[i]).split(' ')[0]}`).join('\n')
      await ctx.reply.text(`📍 *${p.name}${p.admin1 ? ', ' + p.admin1 : ''}*\n${W(c.weather_code)} · *${Math.round(c.temperature_2m)}°C* (sensação ${Math.round(c.apparent_temperature)}°)\n💨 ${Math.round(c.wind_speed_10m)} km/h · 💧 ${c.relative_humidity_2m}%\n\n${days}`)
    })
    add(['cep'], 'Utilidades', 'Endereço completo pelo CEP.', '/cep 01310-100', async (ctx, a) => {
      const cep = a.replace(/\D/g, ''); if (cep.length !== 8) throw Object.assign(new Error(), { userMsg: 'Mande o CEP com 8 números. Ex: */cep 01310100*' })
      const j = await (await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(10000) })).json()
      if (j.erro) throw Object.assign(new Error(), { userMsg: 'CEP não encontrado.' })
      await ctx.reply.text(`📮 *CEP ${j.cep}*\n${j.logradouro || '(sem rua)'}${j.complemento ? ', ' + j.complemento : ''}\n${j.bairro ? j.bairro + ' · ' : ''}${j.localidade}/${j.uf}${j.ddd ? '\n☎️ DDD ' + j.ddd : ''}`)
    })
    add(['cotacao', 'dolar', 'moedas', 'bitcoin', 'euro'], 'Utilidades', 'Dólar, euro e bitcoin agora.', '/cotacao', async ctx => {
      const brl = v => 'R$ ' + (+v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      let lines = []
      try {
        const j = await (await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL,BTC-BRL', { signal: AbortSignal.timeout(8000) })).json()
        lines = [['USDBRL', '🇺🇸', 'Dólar'], ['EURBRL', '🇪🇺', 'Euro'], ['BTCBRL', '₿', 'Bitcoin']].filter(([k]) => j[k]?.bid).map(([k, e, n]) => `${e} *${n}:* ${brl(j[k].bid)} (${+j[k].pctChange >= 0 ? '▲' : '▼'} ${Math.abs(+j[k].pctChange).toFixed(2)}%)`)
      } catch {}
      if (!lines.length) { // reserva: Coinbase (sem limite apertado)
        const get = async c => +(await (await fetch(`https://api.coinbase.com/v2/exchange-rates?currency=${c}`, { signal: AbortSignal.timeout(8000) })).json()).data.rates.BRL
        const [u, e, b] = await Promise.all(['USD', 'EUR', 'BTC'].map(get))
        lines = [`🇺🇸 *Dólar:* ${brl(u)}`, `🇪🇺 *Euro:* ${brl(e)}`, `₿ *Bitcoin:* ${brl(b)}`]
      }
      await ctx.reply.text(`💱 *Cotação agora*\n${lines.join('\n')}`)
    })
    add(['qr', 'qrcode'], 'Utilidades', 'Gera um QR Code de qualquer texto ou link.', '/qr https://meusite.com', async (ctx, a) => {
      if (!a) throw Object.assign(new Error(), { userMsg: 'Mande o texto ou link. Ex: */qr https://wa.me/5511999999999*' })
      await ctx.reply.image(await QRCode.toBuffer(a, { width: 720, margin: 2, color: { dark: '#0b1014', light: '#ffffff' } }), '🔳 ' + a.slice(0, 80))
    })
    add(['sorteio', 'sortear', 'escolher'], 'Utilidades', 'Sorteia entre opções (ou um número).', '/sorteio pizza, hambúrguer, sushi  ·  /sorteio 100', async (ctx, a) => {
      const opts = a.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
      const n = +a
      const r = n > 1 && opts.length === 1 ? 1 + Math.floor(Math.random() * n) : opts.length ? opts[Math.floor(Math.random() * opts.length)] : null
      await ctx.reply.text(r == null ? 'Mande as opções separadas por vírgula. Ex: */sorteio Ana, Bia, Caio*' : `🎲 Sorteado: *${r}*`)
    })
    add(['ping'], 'Utilidades', 'Testa se o robô está vivo.', '/ping', async ctx => ctx.reply.text(`🏓 Pong! Robô online há ${Math.round(process.uptime() / 3600)}h.`))
    add(['menu', 'ajuda', 'comandos', 'help', 'start', 'inicio'], 'Utilidades', 'Mostra todos os comandos.', '/menu', async ctx => ctx.reply.text(this.menu(ctx)))

    addExtra(add, this)
    addExtra2(add, this)
    addExtra3(add, this)
    addExtra4(add, this)
    addMusic(add, this)
    addExtra5(add, this)
    addExtra6(add, this)
    addGames(add, this)
    addCall(add, this)
    addPix(add, this)
    addMassa(add, this)
    addRepetir(add, this)
    addShop(add, this)

    // ---------------------------------------------------------------- administrador
    add(['status'], 'Administrador', 'Resumo do robô hoje.', '/status', async ctx => {
      const day = new Date().toISOString().slice(0, 10), t = this.db.d.daily[day] || {}
      await ctx.reply.text(`📊 *Hoje*\n📩 ${t.received || 0} recebidas · 📤 ${t.sent || 0} enviadas\n📋 ${t.leads || 0} respostas · ⚡ ${t.commands || 0} comandos\n👥 ${this.db.activeSessions().length} conversas em andamento\n🤖 Robô ${this.cfg.data.botEnabled ? 'LIGADO' : 'DESLIGADO'}`)
    }, { admin: true })
    add(['robo', 'bot'], 'Administrador', 'Liga ou desliga o robô.', '/robo desligar  ·  /robo ligar', async (ctx, a) => {
      const on = !/desl|off|parar|pausa/i.test(a)
      this.cfg.update({ botEnabled: on, source: 'web' }); await ctx.reply.text(on ? '🤖 Robô LIGADO' : '😴 Robô DESLIGADO')
    }, { admin: true })
    add(['reiniciar', 'resetar', 'recomecar'], 'Administrador', 'Reinicia a conversa para todos (volta das boas-vindas).', '/reiniciar', async ctx => {
      this.db.restartAll(null); await ctx.reply.text('↺ Reiniciado: a próxima mensagem de cada cliente começa das boas-vindas.')
    }, { admin: true })
    add(['leads', 'clientes'], 'Administrador', 'Últimas 5 respostas de clientes.', '/leads', async ctx => {
      const l = this.db.d.leads.slice(0, 5)
      await ctx.reply.text(l.length ? '📋 *Últimas respostas*\n\n' + l.map(x => `👤 *${x.name || x.phone}* (${x.phone})\n${Object.entries(x.answers || {}).map(([k, v]) => `   ${k}: ${v}`).join('\n')}`).join('\n\n') : 'Nenhuma resposta ainda.')
    }, { admin: true })
    add(['enviar', 'mandar'], 'Administrador', 'Manda mensagem para um número.', '/enviar 5511999998888 Olá! Seu pedido saiu.', async (ctx, a) => {
      const [num, ...rest] = a.split(/\s+/); const n = (num || '').replace(/\D/g, '')
      if (n.length < 12 || !rest.length) throw Object.assign(new Error(), { userMsg: 'Use: */enviar 5511999998888 sua mensagem*' })
      await ctx.sendTo(n + '@s.whatsapp.net', rest.join(' ')); await ctx.reply.text('📤 Enviado para ' + n)
    }, { admin: true })
  }

  /** Texto do /menu (agrupado). */
  menu(ctx) {
    const cats = {}
    for (const c of this.list) { if (c.hidden || (c.admin && !ctx?.isAdmin)) continue; (cats[c.cat] ||= []).push(c) }
    const icon = { Figurinhas: '🎨', 'IA de imagem': '🤖', 'Áudio e documentos': '🎙️', Utilidades: '🧰', 'Efeitos de áudio': '🎧', Pesquisa: '🔎', 'Diversão': '🎉', Grupos: '👥', 'Efeitos de foto': '🖼️', Texto: '✍️', Calculadoras: '🧮', IA: '🧠', WhatsApp: '💬', Pix: '💠', 'Jogos e quizzes': '🎮', 'Ligação': '📞', 'Música': '🎵', 'Estúdio de áudio': '🎚️', 'Teoria musical': '🎼', Administrador: '🔐' }
    let s = `✨ *${this.m.menuTitle || 'Menu de comandos'}* ✨\n`
    for (const [k, list] of Object.entries(cats)) s += `\n${icon[k] || '•'} *${k.toUpperCase()}*\n` + list.map(c => `▸ */${c.names[0]}* – ${c.desc.split('.')[0]}`).join('\n') + '\n'
    s += `\n🖌️ Estilos rápidos: ${['anime', 'cartoon', 'pintura', 'aquarela', '3d', 'pixel', 'hq', 'lapis', 'neon', 'lego'].map(x => '/' + x).join(' ')}`
    s += '\n\n💡 Mande uma foto com a legenda */fig* para ver a mágica!\n🔊 Vídeo com */figsom* = figurinha que TOCA SOM!'
    return s
  }
  /** Lista para o painel. */
  catalog() { return this.list.map(c => ({ name: c.names[0], aliases: c.names.slice(1), cat: c.cat, desc: c.desc, example: c.example, ai: !!c.ai, admin: !!c.admin, hidden: !!c.hidden })) }
}
