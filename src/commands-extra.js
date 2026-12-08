// Comandos extras: figurinha com som, texto animado, emoji, efeitos de audio, pesquisa (APIs gratis) e diversao.
import sharp from 'sharp'
import { imageSticker, videoSticker, stickerToMedia, memeLayer, addExif } from './media/sticker.js'
import { ffmpeg } from './media/ffmpeg.js'
import { norm } from './text.js'

const UA = { 'User-Agent': 'AutoReplyBot/2.2 (WhatsApp assistant)' }
const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const get = (u, ms = 12000) => fetch(u, { headers: UA, signal: AbortSignal.timeout(ms) })
const json = async u => { const r = await get(u); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return r.json() }
const pick = a => a[Math.floor(Math.random() * a.length)]
const S = 512
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 }

/** Audio de qualquer audio/video -> nota de voz (ogg opus), com filtro opcional. */
const toVoice = (buf, ext, af, secs = 300) => ffmpeg([{ buf, ext }], ['-t', String(secs), '-i', '{in0}', '-vn', ...(af ? ['-af', af] : []),
  '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', '{out}'], 'ogg', 120_000)

const FX = {
  grave: ['🐻 Voz grossa', 'aresample=48000,asetrate=48000*0.75,aresample=48000,atempo=1.3333'],
  fino: ['🐿️ Voz de esquilo', 'aresample=48000,asetrate=48000*1.5,aresample=48000,atempo=0.6667'],
  rapido: ['⏩ Acelerado', 'atempo=1.6'],
  lento: ['🐢 Câmera lenta', 'atempo=0.7'],
  eco: ['🏔️ Eco', 'aecho=0.8:0.88:80|320:0.45|0.3'],
  reverso: ['🔁 Ao contrário', 'areverse'],
  robotico: ['🤖 Voz de robô', "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75"],
  estourado: ['💥 Estourado', 'bass=g=20,volume=4,alimiter=limit=0.95'],
  nightcore: ['🌸 Nightcore', 'aresample=48000,asetrate=48000*1.25,aresample=48000'],
  radio: ['📻 Rádio antigo', 'highpass=f=400,lowpass=f=3000,volume=1.6'],
  '8d': ['🎧 Áudio 8D (use fone)', 'apulsator=hz=0.125'],
  igreja: ['⛪ Igreja (reverb)', 'aecho=0.8:0.9:40|50|70:0.4|0.3|0.2']
}
const FX_ALIASES = { grave: ['grosso', 'vozgrossa'], fino: ['esquilo', 'vozfina'], rapido: ['acelerar', 'speed'], lento: ['slow', 'devagar'], reverso: ['reverse', 'contrario'], robotico: ['vozrobo', 'robot'], estourado: ['bass', 'grave2', 'estourar'], radio: ['antigo'], '8d': ['oitod'], igreja: ['reverb'] }

/** Texto colorido grande no centro de 512x512 (PNG transparente). */
async function textFrame(text, color, scale = 1) {
  const l = await memeLayer(text, { color })
  const m = await sharp(l).metadata()
  const k = Math.min((S - 16) / m.width, (S - 16) / m.height) * scale
  const img = await sharp(l).resize(Math.max(1, Math.round(m.width * k)), Math.max(1, Math.round(m.height * k))).png().toBuffer()
  const mm = await sharp(img).metadata()
  return sharp({ create: { width: S, height: S, channels: 4, background: CLEAR } })
    .composite([{ input: img, left: Math.round((S - mm.width) / 2), top: Math.round((S - mm.height) / 2) }]).png().toBuffer()
}

/** Duracao de um Ogg (granule da ultima pagina / 48 kHz). */
function oggSeconds(b) { const i = b.lastIndexOf('OggS'); return i < 0 ? 0 : Number(b.readBigUInt64LE(i + 6)) / 48000 }

/** Emoji -> codigo do Noto ("1f602", "1f469_200d_1f4bb"). */
const emojiCode = e => [...e].map(c => c.codePointAt(0).toString(16)).filter(c => c !== 'fe0f').join('_')

/** Conta sem eval perigoso: so numeros e operadores. */
function calc(expr) {
  let s = expr.toLowerCase().replace(/×|x/g, '*').replace(/÷/g, '/').replace(/\^/g, '**').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, '')
  s = s.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)')
  if (!s || !/^[\d+\-*/().]+$/.test(s)) throw E('Só números e + - × ÷ ^ %. Ex: */calc (150*3)+10%*')
  const ev = x => Function(`"use strict";return (${x})`)()
  const m = s.match(/^(.+)([+-])\((\d+(?:\.\d+)?)\/100\)$/) // 200+10% = 220
  const r = m ? ev(m[1]) * (1 + (m[2] === '+' ? 1 : -1) * m[3] / 100) : ev(s)
  if (!Number.isFinite(r)) throw E('Conta inválida.')
  return +r.toFixed(10)
}

export function addExtra(add, c) {
  const pack = ctx => c.pack(ctx)
  const aiText = (system, user) => c.studio.text(c.ai, system, user)
  const HOWVID = 'Mande um *vídeo ou GIF* com a legenda do comando, ou *responda* um vídeo com ele.'
  const HOWAUD = '*Responda um áudio ou vídeo* com o comando.'

  // ---------------------------------------------------------------- figurinhas
  add(['figurinhasom', 'figsom', 'stickersom', 'fsom', 'somfig'], 'Figurinhas', 'Vídeo vira figurinha animada COM SOM: toque no 🔊 da figurinha e ela toca (recurso novo do WhatsApp).', '/figsom  ·  /figsom kkkk | quando o pix cai  ·  /figsom inteira', async (ctx, a) => {
    const x = await c.need(ctx, ['video', 'gif'], HOWVID)
    const o = { ...c.split(a), ...pack(ctx) }
    // som e imagem ao mesmo tempo (os dois cortam no mesmo ponto: 10 s ou o fim do video)
    const [ogg, webp] = await Promise.all([toVoice(x.buf, 'mp4', 'dynaudnorm=f=200:g=11', 10).catch(() => null), videoSticker(x.buf, 'mp4', { ...o, maxBytes: 990_000 })])
    const secs = ogg ? oggSeconds(ogg) : 0
    if (!ogg || secs < 0.3) { await ctx.reply.sticker(webp.length < 495_000 ? webp : await videoSticker(x.buf, 'mp4', o)); return ctx.reply.text('🔇 Esse vídeo não tem som — mandei a figurinha normal.') }
    if (ctx.reply.soundSticker) return ctx.reply.soundSticker(webp, ogg, secs)
    await ctx.reply.sticker(webp); await ctx.reply.audio(ogg)
  }, { heavy: true })
  add(['ttp', 'figtexto', 'textofig'], 'Figurinhas', 'Escreve seu texto numa figurinha.', '/ttp bom dia grupo', async (ctx, a) => {
    if (!a) throw E('Mande o texto. Ex: */ttp bom dia grupo*')
    const cor = pick(['#ffffff', '#ffe600', '#00e5ff', '#ff4fd8', '#7CFF4F'])
    await ctx.reply.sticker(await imageSticker(await textFrame(a, cor), pack(ctx)))
  }, { heavy: true })
  add(['attp', 'textoanimado', 'figpisca'], 'Figurinhas', 'Figurinha de texto animada piscando arco-íris.', '/attp sextouuu', async (ctx, a) => {
    if (!a) throw E('Mande o texto. Ex: */attp sextou*')
    const cores = ['#ff3b3b', '#ff9f1a', '#ffe600', '#3dff6e', '#00d9ff', '#5b6bff', '#c34bff', '#ff4fd8']
    const frames = []
    for (let i = 0; i < cores.length; i++) frames.push(await textFrame(a, cores[i], 0.9 + 0.1 * Math.sin(i / cores.length * Math.PI * 2)))
    const webp = await sharp(frames, { join: { animated: true } }).webp({ loop: 0, delay: 110, quality: 70, effort: 4 }).toBuffer()
    await ctx.reply.sticker(addExif(webp, pack(ctx)))
  }, { heavy: true })
  add(['emoji', 'emojifig', 'figemoji'], 'Figurinhas', 'Emoji vira figurinha gigante (animada quando existe).', '/emoji 😂', async (ctx, a) => {
    const e = (a.match(/\p{Extended_Pictographic}(‍\p{Extended_Pictographic}|[️\u{1f3fb}-\u{1f3ff}])*/u) || [])[0]
    if (!e) throw E('Mande um emoji. Ex: */emoji 😂*')
    const base = `https://fonts.gstatic.com/s/e/notoemoji/latest/${emojiCode(e)}/512`
    let r = await get(base + '.webp')
    if (r.ok) {
      const buf = Buffer.from(await r.arrayBuffer())
      let webp = await sharp(buf, { animated: true }).resize(S, S, { fit: 'contain', background: CLEAR }).webp({ loop: 0, quality: 60, effort: 4 }).toBuffer()
      if (webp.length > 480_000) webp = await sharp(buf, { animated: true }).resize(320, 320, { fit: 'contain', background: CLEAR }).extend({ top: 96, bottom: 96, left: 96, right: 96, background: CLEAR }).webp({ loop: 0, quality: 40 }).toBuffer()
      return ctx.reply.sticker(addExif(webp, { ...pack(ctx), emojis: [e] }))
    }
    r = await get(base + '.png')
    if (!r.ok) throw E('Não achei esse emoji 😕')
    await ctx.reply.sticker(await imageSticker(Buffer.from(await r.arrayBuffer()), { ...pack(ctx), emojis: [e] }))
  }, { heavy: true })
  add(['take', 'renomear', 'roubar', 'rename'], 'Figurinhas', 'Muda o nome do pacote/autor de uma figurinha.', 'responda uma figurinha com /take Meu Pack | Eu', async (ctx, a) => {
    const x = await c.need(ctx, ['sticker'], '*Responda uma figurinha* com /take nome | autor')
    const [p, au] = a.split('|').map(s => s.trim())
    await ctx.reply.sticker(addExif(x.buf, { pack: p || pack(ctx).pack, author: au ?? pack(ctx).author }))
  })
  add(['gif', 'togif', 'videogif'], 'Figurinhas', 'Figurinha animada ou vídeo vira GIF.', 'responda uma figurinha animada com /gif', async ctx => {
    const x = await c.need(ctx, ['sticker', 'video', 'gif'], '*Responda uma figurinha animada ou vídeo* com /gif.')
    const v = x.kind === 'sticker' ? await stickerToMedia(x.buf) : { kind: 'video', buf: x.buf }
    if (v.kind !== 'video') throw E('Essa figurinha não é animada. Use */imagem*.')
    const mp4 = x.kind === 'sticker' ? v.buf : await ffmpeg([{ buf: x.buf, ext: 'mp4' }], ['-t', '15', '-i', '{in0}', '-an', '-movflags', 'faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(min(iw\\,640)/2)*2:-2', '{out}'], 'mp4')
    await ctx.reply.video(mp4, '', true)
  }, { heavy: true })

  // ---------------------------------------------------------------- efeitos de audio
  for (const [k, [label, af]] of Object.entries(FX))
    add([k, ...(FX_ALIASES[k] || [])], 'Efeitos de áudio', `${label}: responda um áudio ou vídeo.`, `responda um áudio com /${k}`, async ctx => {
      const x = await c.need(ctx, ['audio', 'video'], HOWAUD)
      await ctx.reply.audio(await toVoice(x.buf, x.kind === 'video' ? 'mp4' : 'ogg', af))
    }, { heavy: true })
  add(['mp3', 'tomp3', 'extrairaudio'], 'Efeitos de áudio', 'Tira o áudio de um vídeo (arquivo MP3).', 'responda um vídeo com /mp3', async ctx => {
    const x = await c.need(ctx, ['video', 'audio'], '*Responda um vídeo* com /mp3.')
    const mp3 = await ffmpeg([{ buf: x.buf, ext: x.kind === 'video' ? 'mp4' : 'ogg' }], ['-i', '{in0}', '-vn', '-c:a', 'libmp3lame', '-b:a', '160k', '{out}'], 'mp3', 120_000)
    await ctx.reply.document(mp3, 'audio.mp3', 'audio/mpeg')
  }, { heavy: true })

  // ---------------------------------------------------------------- pesquisa (APIs gratis)
  add(['ia', 'gpt', 'pergunta', 'chat', 'bot2'], 'Pesquisa', 'Pergunte qualquer coisa para a IA.', '/ia como fazer bolo de cenoura?', async (ctx, a) => {
    const q = [ctx.quoted?.kind === 'text' ? `Mensagem citada: "${ctx.quoted.text}"` : '', a].filter(Boolean).join('\n')
    if (!q) throw E('Faça sua pergunta. Ex: */ia qual a capital da Austrália?*')
    await ctx.reply.text('🤖 ' + (await aiText('Você é um assistente brasileiro no WhatsApp. Responda em português do Brasil, direto e útil, com no máximo 12 linhas. Use *negrito* do WhatsApp quando ajudar.', q) || 'Sem resposta agora 😕'))
  }, { ai: true })
  add(['wiki', 'wikipedia', 'oque', 'quem'], 'Pesquisa', 'Resumo da Wikipédia sobre qualquer assunto.', '/wiki Santos Dumont', async (ctx, a) => {
    if (!a) throw E('Sobre o quê? Ex: */wiki buraco negro*')
    const s = await json(`https://pt.wikipedia.org/w/api.php?action=opensearch&limit=1&namespace=0&format=json&search=${encodeURIComponent(a)}`)
    const title = s[1]?.[0]; if (!title) throw E(`Não achei "${a}" na Wikipédia.`)
    const p = await json(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
    const txt = `📚 *${p.title}*\n\n${(p.extract || '').slice(0, 1500)}\n\n🔗 ${p.content_urls?.mobile?.page || ''}`
    const th = p.originalimage?.source || p.thumbnail?.source
    if (th) { try { const r = await get(th); if (r.ok) return ctx.reply.image(await sharp(Buffer.from(await r.arrayBuffer())).flatten({ background: '#fff' }).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(), txt) } catch {} }
    await ctx.reply.text(txt)
  })
  add(['noticias', 'news', 'jornal'], 'Pesquisa', 'Últimas notícias (geral ou de um assunto).', '/noticias  ·  /noticias futebol', async (ctx, a) => {
    const u = a ? `https://news.google.com/rss/search?q=${encodeURIComponent(a)}&hl=pt-BR&gl=BR&ceid=BR:pt-419` : 'https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419'
    const x = await (await get(u)).text()
    const dec = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    const items = [...x.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/g)].slice(0, 6)
    if (!items.length) throw E('Sem notícias agora.')
    await ctx.reply.text(`🗞️ *Notícias${a ? ' sobre ' + a : ''}*\n\n` + items.map(([, t, l], i) => `${i + 1}. ${dec(t)}\n${dec(l)}`).join('\n\n'))
  })
  add(['letra', 'lyrics', 'musica'], 'Pesquisa', 'Letra de música.', '/letra Legião Urbana - Tempo Perdido', async (ctx, a) => {
    const [art, mus] = a.split(/\s+[-–|]\s+/)
    if (!art || !mus) throw E('Use: */letra artista - música*')
    let j; try { j = await json(`https://api.lyrics.ovh/v1/${encodeURIComponent(art)}/${encodeURIComponent(mus)}`) } catch { throw E('Não achei essa letra 😕 Confira o nome.') }
    if (!j.lyrics) throw E('Não achei essa letra 😕')
    await ctx.reply.text(`🎵 *${mus}* – ${art}\n\n${j.lyrics.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 3800)}`)
  })
  add(['pokemon', 'poke', 'pokedex'], 'Pesquisa', 'Ficha de qualquer Pokémon com imagem.', '/pokemon pikachu  ·  /pokemon 25 fig', async (ctx, a) => {
    const n = norm(a.split(/\s+/)[0] || String(1 + Math.floor(Math.random() * 1025)))
    let p; try { p = await json(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(n)}`) } catch { throw E('Pokémon não encontrado.') }
    const img = p.sprites?.other?.['official-artwork']?.front_default || p.sprites?.front_default
    const st = Object.fromEntries(p.stats.map(s => [s.stat.name, s.base_stat]))
    const cap = `⚡ *#${p.id} ${p.name.toUpperCase()}*\nTipo: ${p.types.map(t => t.type.name).join(' / ')}\nAltura ${p.height / 10} m · Peso ${p.weight / 10} kg\n❤️ ${st.hp} · ⚔️ ${st.attack} · 🛡️ ${st.defense} · 💨 ${st.speed}`
    const buf = img ? Buffer.from(await (await get(img)).arrayBuffer()) : null
    if (buf && /fig/i.test(a)) return ctx.reply.sticker(await imageSticker(buf, pack(ctx)))
    if (buf) await ctx.reply.image(buf, cap); else await ctx.reply.text(cap)
  })
  add(['significado', 'dicionario', 'definir'], 'Pesquisa', 'Significado de uma palavra.', '/significado efêmero', async (ctx, a) => {
    if (!a) throw E('Qual palavra? Ex: */significado efêmero*')
    await ctx.reply.text('📖 ' + (await aiText('Você é um dicionário de português do Brasil. Dê: classe gramatical, significado(s) curtos numerados, 1 exemplo de uso e 3 sinônimos. Máx. 10 linhas. Use *negrito* do WhatsApp na palavra.', a) || 'Não sei 😕'))
  }, { ai: true })

  // ---------------------------------------------------------------- utilidades
  add(['feriados', 'feriado'], 'Utilidades', 'Próximos feriados nacionais.', '/feriados', async ctx => {
    const y = new Date().getFullYear(), today = new Date().toISOString().slice(0, 10)
    const all = [...await json(`https://brasilapi.com.br/api/feriados/v1/${y}`), ...await json(`https://brasilapi.com.br/api/feriados/v1/${y + 1}`).catch(() => [])]
    const next = all.filter(f => f.date >= today).slice(0, 6)
    const fmt = d => new Date(d + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' })
    const dias = d => Math.round((new Date(d + 'T12:00') - new Date(today + 'T12:00')) / 864e5)
    await ctx.reply.text('🎉 *Próximos feriados*\n\n' + next.map(f => `• ${fmt(f.date)} – *${f.name}* ${dias(f.date) === 0 ? '(HOJE!)' : `(em ${dias(f.date)} dias)`}`).join('\n'))
  })
  add(['cnpj'], 'Utilidades', 'Dados de uma empresa pelo CNPJ.', '/cnpj 00.000.000/0001-91', async (ctx, a) => {
    const n = a.replace(/\D/g, ''); if (n.length !== 14) throw E('Mande o CNPJ com 14 números.')
    let j; try { j = await json(`https://brasilapi.com.br/api/cnpj/v1/${n}`) } catch { throw E('CNPJ não encontrado.') }
    await ctx.reply.text(`🏢 *${j.razao_social}*${j.nome_fantasia ? `\n(${j.nome_fantasia})` : ''}\nSituação: ${j.descricao_situacao_cadastral}\nAbertura: ${j.data_inicio_atividade}\nAtividade: ${j.cnae_fiscal_descricao}\n📍 ${j.logradouro}, ${j.numero} – ${j.bairro}, ${j.municipio}/${j.uf}${j.ddd_telefone_1 ? '\n☎️ ' + j.ddd_telefone_1 : ''}`)
  })
  add(['ddd'], 'Utilidades', 'De onde é um DDD.', '/ddd 24', async (ctx, a) => {
    const n = a.replace(/\D/g, '').slice(0, 2); if (n.length !== 2) throw E('Mande o DDD. Ex: */ddd 21*')
    let j; try { j = await json(`https://brasilapi.com.br/api/ddd/v1/${n}`) } catch { throw E('DDD não existe.') }
    await ctx.reply.text(`☎️ *DDD ${n}* – ${j.state}\n${j.cities.slice(0, 25).map(s => s[0] + s.slice(1).toLowerCase()).join(', ')}${j.cities.length > 25 ? ` e mais ${j.cities.length - 25}…` : ''}`)
  })
  add(['hora', 'horario', 'fuso'], 'Utilidades', 'Que horas são em qualquer cidade do mundo.', '/hora Tóquio', async (ctx, a) => {
    const city = a || 'São Paulo'
    const g = await json(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&name=${encodeURIComponent(city)}`)
    const p = g.results?.[0]; if (!p) throw E(`Não achei "${city}".`)
    const t = new Date().toLocaleString('pt-BR', { timeZone: p.timezone, weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' })
    await ctx.reply.text(`🕐 *${p.name}${p.country ? ', ' + p.country : ''}*\n${t}`)
  })
  add(['calc', 'calcular', 'conta'], 'Utilidades', 'Calculadora.', '/calc (150*3)+10%', async (ctx, a) => ctx.reply.text(`🧮 ${a} = *${calc(a).toLocaleString('pt-BR', { maximumFractionDigits: 6 })}*`))
  add(['encurtar', 'link', 'short'], 'Utilidades', 'Encurta um link.', '/encurtar https://site-muito-grande.com/pagina', async (ctx, a) => {
    const u = (a.match(/https?:\/\/\S+/) || [])[0]; if (!u) throw E('Mande o link começando com http. Ex: */encurtar https://...*')
    const r = await (await get(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(u)}`)).text()
    if (!/^https?:/.test(r)) throw E('Não consegui encurtar esse link.')
    await ctx.reply.text('🔗 ' + r.trim())
  })
  add(['print', 'printsite', 'screenshot'], 'Utilidades', 'Tira um print de qualquer site.', '/print google.com', async (ctx, a) => {
    let u = (a.trim().split(/\s+/)[0] || ''); if (!u) throw E('Qual site? Ex: */print g1.globo.com*')
    if (!/^https?:\/\//.test(u)) u = 'https://' + u
    const r = await get(`https://image.thum.io/get/width/1280/crop/1600/noanimate/${u}`, 40000)
    if (!r.ok) throw E('Não consegui abrir esse site.')
    await ctx.reply.image(Buffer.from(await r.arrayBuffer()), '🖥️ ' + u)
  }, { heavy: true })
  add(['lerqr', 'leiaqr', 'qrler'], 'Utilidades', 'Lê o QR Code de uma foto.', 'responda a foto do QR com /lerqr', async ctx => {
    const x = await c.need(ctx, ['image', 'sticker'], 'Mande ou *responda a foto do QR Code* com /lerqr.')
    const jpg = await sharp(x.buf).flatten({ background: '#fff' }).resize(1000, 1000, { fit: 'inside', withoutEnlargement: true }).jpeg().toBuffer()
    const f = new FormData(); f.append('file', new Blob([jpg], { type: 'image/jpeg' }), 'qr.jpg')
    const j = await (await fetch('https://api.qrserver.com/v1/read-qr-code/', { method: 'POST', body: f, signal: AbortSignal.timeout(20000) })).json()
    const d = j?.[0]?.symbol?.[0]?.data
    await ctx.reply.text(d ? '🔳 *QR Code:*\n' + d : 'Não achei QR Code nessa foto 😕 Tente uma foto mais nítida.')
  })
  add(['ocr', 'textoimagem', 'copiar'], 'Utilidades', 'Copia o texto escrito numa foto/print.', 'responda um print com /ocr', async ctx => {
    const x = await c.need(ctx, ['image', 'sticker', 'document'], 'Mande ou *responda um print/foto* com /ocr.')
    if (c.studio.hasKey?.() || c.studio.dsKey?.()) return ctx.reply.text('📝 ' + await c.studio.read(x.buf, x.kind === 'document' ? x.mime : 'image/jpeg', 'Transcreva TODO o texto da imagem exatamente como está, sem comentários.'))
    const jpg = await sharp(x.buf).flatten({ background: '#fff' }).resize(1800, 1800, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()
    const f = new FormData(); f.append('apikey', 'helloworld'); f.append('language', 'por'); f.append('OCREngine', '2'); f.append('base64Image', 'data:image/jpeg;base64,' + jpg.toString('base64'))
    const j = await (await fetch('https://api.ocr.space/parse/image', { method: 'POST', body: f, signal: AbortSignal.timeout(45000) })).json()
    const t = j?.ParsedResults?.map(r => r.ParsedText).join('\n').trim()
    await ctx.reply.text(t ? '📝 *Texto da imagem:*\n\n' + t.slice(0, 3800) : 'Não achei texto nessa imagem 😕')
  }, { heavy: true })
  add(['senha', 'gerarsenha', 'password'], 'Utilidades', 'Gera uma senha forte.', '/senha  ·  /senha 24', async (ctx, a) => {
    const n = Math.min(64, Math.max(8, +a || 16)), A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?'
    const r = crypto.getRandomValues(new Uint32Array(n))
    await ctx.reply.text('🔐 ' + Array.from(r, v => A[v % A.length]).join(''))
  })

  // ---------------------------------------------------------------- diversao
  const fun = (names, desc, ex, system, fallback) => add(names, 'Diversão', desc, ex, async (ctx, a) => {
    let t = ''; try { t = await aiText(system, a || 'Tema: ' + pick(['animais', 'trabalho', 'escola', 'família', 'comida', 'tecnologia', 'futebol', 'viagem', 'dinheiro', 'segunda-feira', 'academia', 'casamento', 'médico', 'praia'])) } catch {}
    await ctx.reply.text(t || pick(fallback))
  }, { ai: true })
  fun(['piada', 'piadas', 'humor'], 'Conta uma piada.', '/piada  ·  /piada de programador', 'Conte UMA piada curta e engraçada em português do Brasil, sem ofensas. Só a piada.', ['😂 Por que o livro de matemática se suicidou? Porque tinha muitos problemas.', '😂 O que o zero disse pro oito? Que cinto maneiro!'])
  fun(['curiosidade', 'fato', 'vocesabia'], 'Uma curiosidade incrível.', '/curiosidade  ·  /curiosidade espaço', 'Conte UMA curiosidade real, surpreendente e verificável, em 2-3 linhas, começando com "🤯 Você sabia que". Português do Brasil.', ['🤯 Você sabia que o polvo tem três corações?'])
  fun(['cantada', 'xaveco'], 'Uma cantada (boa ou ruim 😏).', '/cantada', 'Crie UMA cantada engraçada e respeitosa em português do Brasil. Só a cantada, com 1 emoji.', ['😏 Você não é Google, mas tem tudo que eu procuro.'])
  fun(['conselho', 'dica'], 'Um conselho do dia.', '/conselho', 'Dê UM conselho de vida curto, sábio e prático em português do Brasil, com 1 emoji.', ['💡 Feito é melhor que perfeito.'])
  fun(['frase', 'motivacao', 'reflexao'], 'Frase motivacional.', '/frase', 'Escreva UMA frase motivacional original e marcante em português do Brasil, com 1 emoji. Sem aspas.', ['🔥 Disciplina é lembrar o que você quer.'])
  add(['signo', 'horoscopo'], 'Diversão', 'Horóscopo do dia do seu signo.', '/signo leão', async (ctx, a) => {
    const s = norm(a || ''); const SIG = ['aries', 'touro', 'gemeos', 'cancer', 'leao', 'virgem', 'libra', 'escorpiao', 'sagitario', 'capricornio', 'aquario', 'peixes']
    if (!SIG.includes(s)) throw E('Qual signo? Ex: */signo leão*\n' + SIG.join(', '))
    const t = await aiText('Você é um astrólogo divertido. Escreva o horóscopo de HOJE do signo pedido em português do Brasil: amor, trabalho, dinheiro e número da sorte, 6 linhas com emojis.', `${s} – ${new Date().toLocaleDateString('pt-BR')}`)
    await ctx.reply.text(`✨ *${a.trim().toUpperCase()}*\n\n${t || 'Os astros estão em silêncio hoje 🌙'}`)
  }, { ai: true })
  add(['dado', 'rolar'], 'Diversão', 'Rola um dado (ou vários: 2d20).', '/dado  ·  /dado 2d20', async (ctx, a) => {
    const [, q = 1, f = 6] = (a.match(/(\d*)d(\d+)/i) || [, 1, +a || 6]).map(Number).map((v, i) => i ? v || (i === 1 ? 1 : 6) : v)
    const n = Math.min(20, q), r = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * Math.min(1000, f)))
    await ctx.reply.text(`🎲 ${r.join(' + ')}${n > 1 ? ` = *${r.reduce((x, y) => x + y)}*` : ''}`)
  })
  add(['moeda', 'caraoucoroa', 'cara'], 'Diversão', 'Cara ou coroa.', '/moeda', async ctx => ctx.reply.text(Math.random() < 0.5 ? '🪙 *CARA!*' : '🪙 *COROA!*'))
  add(['chance', 'probabilidade'], 'Diversão', 'Qual a chance de algo acontecer?', '/chance de eu ficar rico', async (ctx, a) => ctx.reply.text(`🔮 A chance ${a ? (a.startsWith('de ') ? a : 'de ' + a) : ''} é de *${Math.floor(Math.random() * 101)}%*`))
  add(['ship', 'casal', 'amor'], 'Diversão', 'Calcula a compatibilidade de um casal.', '/ship Ana e Pedro', async (ctx, a) => {
    const [x, y] = a.split(/\s+(?:e|&|\+|x)\s+|,/i).map(s => s?.trim()).filter(Boolean)
    if (!x || !y) throw E('Use: */ship Ana e Pedro*')
    let h = 0; for (const ch of norm(x) < norm(y) ? norm(x) + norm(y) : norm(y) + norm(x)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
    const p = h % 101, bar = '❤️'.repeat(Math.round(p / 10)) + '🤍'.repeat(10 - Math.round(p / 10))
    await ctx.reply.text(`💘 *${x}* + *${y}*\n${bar}\n*${p}%* – ${p > 85 ? 'Almas gêmeas! 💍' : p > 60 ? 'Tem futuro! 😍' : p > 35 ? 'Dá pra tentar 😅' : 'Melhor ficar na amizade 🥲'}`)
  })

  // ---------------------------------------------------------------- grupos
  add(['todos', 'marcar', 'everyone', 'tagall'], 'Grupos', 'Marca todo mundo do grupo (só admins do robô).', '/todos reunião às 20h!', async (ctx, a) => {
    if (!ctx.group || !ctx.members) throw E('Esse comando funciona só em grupo.')
    const ids = await ctx.members()
    await ctx.reply.mention(`📢 *${a || 'Atenção, pessoal!'}*\n\n` + ids.map(i => '@' + i.split('@')[0]).join(' '), ids)
  }, { admin: true })
}
