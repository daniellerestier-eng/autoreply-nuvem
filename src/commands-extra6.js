// +50 comandos "maneiros": efeitos de foto locais (pixel a pixel), geradores de imagem (arte, avatar,
// mandala, neon, certificado, placa), jogos com resposta (sudoku, labirinto, caca-palavras, forca),
// efeitos de audio e video, loterias, lancamentos de foguete, vida em numeros e texto estiloso.
import crypto from 'node:crypto'
import sharp from 'sharp'
import { imageSticker } from './media/sticker.js'
import { ffmpeg } from './media/ffmpeg.js'
import { E, json, buf, pick, shuffle, esc, FONT, quoteOr, norm, num, wrap, extOf, voice } from './cmdkit.js'

const SERIF = 'DejaVu Serif, Noto Serif, Georgia, serif'
const MONO = 'DejaVu Sans Mono, Noto Sans Mono, monospace'
const nowBR = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
const dt = s => { const m = String(s).match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/); if (!m) return null; let y = m[3] ? +m[3] : nowBR().getFullYear(); if (y < 100) y += y > 30 ? 1900 : 2000; return new Date(y, +m[2] - 1, +m[1]) }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v
const fmt = n => Math.round(n).toLocaleString('pt-BR')
/** gerador pseudoaleatorio com semente (mulberry32) */
const rng = seed => { let a = typeof seed === 'number' ? seed : crypto.createHash('md5').update(String(seed)).digest().readUInt32LE(0); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const hsl = (h, s, l) => `hsl(${Math.round(h) % 360},${s}%,${l}%)`
const png = svg => sharp(Buffer.from(svg)).png().toBuffer()
/** imagem crua RGBA (ate max px) e volta */
const raw = async (s, max = 900) => { const { data, info } = await s.resize(max, max, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { d: data, w: info.width, h: info.height } }
const fromRaw = (d, w, h) => sharp(d, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer()
const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
/** interpola uma lista de cores (#rrggbb) por t em [0,1] */
const ramp = stops => { const c = stops.map(hex); return t => { const p = clamp(t, 0, 1) * (c.length - 1), i = Math.min(c.length - 2, Math.floor(p)), f = p - i; return [0, 1, 2].map(k => c[i][k] + (c[i + 1][k] - c[i][k]) * f) } }

// ------------------------------------------------------------------ listas
const VERDADE = ['Qual foi a maior mentira que você já contou?', 'Quem aqui você levaria para uma ilha deserta?', 'Qual o seu crush famoso?', 'Qual a coisa mais vergonhosa que já aconteceu com você?', 'Já stalkeou alguém do grupo? Quem?', 'Qual seu maior medo?', 'Qual a última coisa que você pesquisou no celular?', 'Já mandou mensagem pra pessoa errada? O que era?', 'Qual mania estranha você tem?', 'Qual foi o pior presente que você já ganhou?', 'Você já fingiu estar doente pra faltar algo?', 'Qual música vergonhosa você ama?', 'Já chorou vendo desenho animado?', 'O que você faria com 1 milhão agora?', 'Qual foi seu pior corte de cabelo?', 'Quem foi seu primeiro amor?', 'Qual o app que você mais usa escondido?', 'Já comeu algo que caiu no chão?', 'Qual seu talento secreto?', 'Qual foi a última vez que você chorou?', 'Se pudesse apagar uma memória, qual seria?', 'Já se arrependeu de um print que mandou?', 'Qual o seu pior hábito?', 'Qual o maior mico que pagou na escola/trabalho?', 'Quem do grupo é o mais engraçado?']
const DESAFIO = ['Mande um áudio cantando o refrão da última música que ouviu.', 'Mude sua foto de perfil para um meme por 1 hora.', 'Mande "eu te amo" para o 3º contato da sua lista (e mostre a reação!).', 'Imite um animal em áudio por 10 segundos.', 'Escreva uma declaração de amor para o grupo.', 'Mande a última foto da sua galeria (se for segura 😅).', 'Fale com sotaque diferente nos próximos 3 áudios.', 'Faça 15 polichinelos e mande um áudio ofegante.', 'Conte uma piada ruim em áudio.', 'Mande um elogio sincero para cada pessoa que respondeu hoje.', 'Mande uma selfie fazendo careta.', 'Escreva seu nome com o nariz no teclado.', 'Fique 10 minutos só respondendo com emojis.', 'Mande um áudio narrando seu dia como um locutor de futebol.', 'Poste no status: "estou sendo desafiado 😳".', 'Mande um áudio de 15 s falando como um robô.', 'Faça uma rima com o nome de quem está à sua esquerda no grupo.', 'Mande a figurinha mais estranha que você tem.', 'Escreva um poema de 4 versos sobre pão de queijo.', 'Diga 3 qualidades suas sem rir.']
const EUNUNCA = ['Eu nunca dormi no cinema.', 'Eu nunca mandei mensagem para o ex de madrugada.', 'Eu nunca fingi que não vi alguém na rua.', 'Eu nunca comi miojo cru.', 'Eu nunca menti a idade.', 'Eu nunca caí de cara no chão em público.', 'Eu nunca stalkeei alguém até 2019 no Instagram.', 'Eu nunca fiz uma prova sem estudar nada.', 'Eu nunca chorei por causa de um filme da Pixar.', 'Eu nunca saí de casa de chinelo trocado.', 'Eu nunca esqueci o nome de alguém logo depois de conhecer.', 'Eu nunca mandei áudio de mais de 5 minutos.', 'Eu nunca dei like sem querer em foto antiga.', 'Eu nunca comi pizza no café da manhã.', 'Eu nunca fiquei preso no elevador.', 'Eu nunca cantei no chuveiro como se fosse um show.', 'Eu nunca culpei o cachorro por algo que eu fiz.', 'Eu nunca virei a noite jogando.', 'Eu nunca fingi estar no telefone para evitar alguém.', 'Eu nunca escondi doce para não dividir.', 'Eu nunca perdi o celular estando com ele na mão.', 'Eu nunca dancei sozinho na frente do espelho.', 'Eu nunca saí de um grupo e voltei depois.', 'Eu nunca dei risada em velório.', 'Eu nunca liguei sem querer para alguém.']
const PREFERE = [['Ler mentes', 'Ficar invisível'], ['Viver sem música', 'Viver sem filmes'], ['Ser rico e triste', 'Pobre e feliz'], ['Viajar ao passado', 'Viajar ao futuro'], ['Nunca mais usar internet', 'Nunca mais comer doce'], ['Falar todas as línguas', 'Tocar todos os instrumentos'], ['Ter um dragão', 'Ser um dragão'], ['Morar na praia', 'Morar na montanha'], ['Saber o dia da sua morte', 'Saber como vai morrer'], ['Ser famoso', 'Ser o melhor amigo de um famoso'], ['Só comer pizza', 'Só comer hambúrguer'], ['Ficar 1 ano sem celular', '1 ano sem sair de casa'], ['Ter um botão de pausar', 'Ter um botão de voltar'], ['Calor de 40°', 'Frio de 0°'], ['Voar', 'Respirar debaixo d’água'], ['Ser criança para sempre', 'Ser adulto agora'], ['Ter memória perfeita', 'Esquecer o que quiser'], ['Ganhar na Mega sozinho', 'Ganhar com 10 amigos'], ['Morar em Marte', 'No fundo do mar'], ['Dormir 4 h e render', 'Dormir 12 h e ser lento']]
const FORCA = { 'animal': ['elefante', 'girafa', 'tamandua', 'capivara', 'jacare', 'papagaio', 'tartaruga', 'golfinho', 'camaleao', 'pinguim', 'ornitorrinco', 'onca', 'tucano', 'borboleta', 'escorpiao'], 'fruta': ['abacaxi', 'jabuticaba', 'melancia', 'maracuja', 'goiaba', 'acerola', 'pitanga', 'framboesa', 'carambola', 'graviola'], 'comida': ['brigadeiro', 'feijoada', 'coxinha', 'pastel', 'lasanha', 'tapioca', 'moqueca', 'pamonha', 'churrasco', 'esfirra'], 'país': ['argentina', 'portugal', 'japao', 'australia', 'marrocos', 'noruega', 'mexico', 'egito', 'canada', 'tailandia'], 'objeto': ['guarda-chuva', 'geladeira', 'travesseiro', 'computador', 'bicicleta', 'escova', 'relogio', 'liquidificador', 'ventilador', 'microfone'], 'profissão': ['astronauta', 'bombeiro', 'dentista', 'jardineiro', 'professor', 'engenheiro', 'veterinario', 'cozinheiro', 'fotografo', 'arquiteto'] }
const HANG = [' +---+\n |   |\n     |\n     |\n     |\n=====', ' +---+\n |   |\n O   |\n     |\n     |\n=====', ' +---+\n |   |\n O   |\n |   |\n     |\n=====', ' +---+\n |   |\n O   |\n/|   |\n     |\n=====', ' +---+\n |   |\n O   |\n/|\\  |\n     |\n=====', ' +---+\n |   |\n O   |\n/|\\  |\n/    |\n=====', ' +---+\n |   |\n O   |\n/|\\  |\n/ \\  |\n=====']
const CACA = { 'animais': ['GATO', 'CACHORRO', 'LEAO', 'TIGRE', 'ZEBRA', 'MACACO', 'COELHO', 'PATO', 'URSO', 'LOBO'], 'frutas': ['BANANA', 'MANGA', 'UVA', 'KIWI', 'LIMAO', 'PERA', 'CAJU', 'MORANGO', 'COCO', 'AMORA'], 'cores': ['AZUL', 'VERDE', 'ROXO', 'ROSA', 'PRETO', 'BRANCO', 'CINZA', 'LARANJA', 'MARROM', 'DOURADO'], 'esportes': ['FUTEBOL', 'VOLEI', 'TENIS', 'SURFE', 'JUDO', 'BOXE', 'XADREZ', 'NATACAO', 'REMO', 'GOLFE'], 'escola': ['LAPIS', 'CADERNO', 'BORRACHA', 'REGUA', 'MOCHILA', 'LIVRO', 'PROVA', 'RECREIO', 'ESTOJO', 'COLA'] }
const NUMERO = { 1: 'Líder nato, independente e pioneiro. Gosta de abrir caminhos.', 2: 'Diplomático, sensível e parceiro. Brilha em equipe.', 3: 'Criativo, comunicativo e alegre. Nasceu para se expressar.', 4: 'Organizado, leal e trabalhador. Constrói coisas que duram.', 5: 'Livre, aventureiro e curioso. Ama mudanças e viagens.', 6: 'Protetor, amoroso e responsável. O "cuidador" da turma.', 7: 'Analítico, espiritual e misterioso. Busca a verdade das coisas.', 8: 'Ambicioso, poderoso e prático. Ótimo com dinheiro e negócios.', 9: 'Generoso, idealista e humano. Quer deixar o mundo melhor.', 11: 'Número mestre: intuição fortíssima e inspiração para os outros.', 22: 'Número mestre: o construtor de grandes sonhos.', 33: 'Número mestre: o mestre do amor e do ensino.' }
const LOT = { megasena: ['Mega-Sena', 6, 60], lotofacil: ['Lotofácil', 15, 25], quina: ['Quina', 5, 80], lotomania: ['Lotomania', 50, 100], duplasena: ['Dupla Sena', 6, 50], timemania: ['Timemania', 10, 80], diadesorte: ['Dia de Sorte', 7, 31], maismilionaria: ['+Milionária', 6, 50], supersete: ['Super Sete', 7, 10] }
const CIDADES = [['🇧🇷 Brasília', 'America/Sao_Paulo'], ['🇧🇷 Manaus', 'America/Manaus'], ['🇧🇷 Fernando de Noronha', 'America/Noronha'], ['🇺🇸 Nova York', 'America/New_York'], ['🇺🇸 Los Angeles', 'America/Los_Angeles'], ['🇲🇽 Cidade do México', 'America/Mexico_City'], ['🇦🇷 Buenos Aires', 'America/Argentina/Buenos_Aires'], ['🇵🇹 Lisboa', 'Europe/Lisbon'], ['🇬🇧 Londres', 'Europe/London'], ['🇫🇷 Paris', 'Europe/Paris'], ['🇷🇺 Moscou', 'Europe/Moscow'], ['🇦🇪 Dubai', 'Asia/Dubai'], ['🇮🇳 Nova Délhi', 'Asia/Kolkata'], ['🇨🇳 Pequim', 'Asia/Shanghai'], ['🇯🇵 Tóquio', 'Asia/Tokyo'], ['🇦🇺 Sydney', 'Australia/Sydney']]
const PLANETAS = [['☿️ Mercúrio', 0.2408, 0.38], ['♀️ Vênus', 0.6152, 0.91], ['🌍 Terra', 1, 1], ['🌙 Lua', 1, 0.165], ['♂️ Marte', 1.8808, 0.38], ['♃ Júpiter', 11.862, 2.53], ['♄ Saturno', 29.457, 1.07], ['⛢ Urano', 84.01, 0.89], ['♆ Netuno', 164.8, 1.14]]
const UPSIDE = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz0123456789.,!?\'"()[]{}<>_&;'].map((ch, i) => [ch, [...'ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz0ƖᄅƐㄣϛ9ㄥ86˙\'¡¿,„)(][}{><‾⅋؛'][i]]))

export function addExtra6(add, c) {
  const pack = ctx => c.pack(ctx)
  const ai = (s, u) => c.studio.text(c.ai, s, u)
  const HOW = 'Mande uma *foto* (ou responda uma foto) com o comando.'
  const photo = async ctx => { const x = await c.need(ctx, ['image', 'sticker'], HOW); return sharp(await sharp(x.buf, { animated: false }).rotate().resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()) }
  const out = async (ctx, a, b, cap = '') => /\bfig\b/i.test(a || '') ? ctx.reply.sticker(await imageSticker(b, pack(ctx))) : ctx.reply.image(await sharp(b).flatten({ background: '#fff' }).jpeg({ quality: 90 }).toBuffer(), cap)
  const fx = (names, desc, f, extra = '') => add(names, 'Efeitos de foto', desc + ' Use "fig" para virar figurinha.', `/${names[0]}${extra ? '  ·  /' + names[0] + ' ' + extra : ''}  ·  /${names[0]} fig`, async (ctx, a) => out(ctx, a, await f(await photo(ctx), a.replace(/\bfig\b/i, '').trim(), ctx)), { heavy: true })
  const games = new Map() // chatKey:jogo -> estado (respostas)
  const keep = (ctx, k, v) => { games.set(ctx.chatKey + ':' + k, { ...v, at: Date.now() }); if (games.size > 500) games.delete(games.keys().next().value) }
  const got = (ctx, k) => games.get(ctx.chatKey + ':' + k)

  // ================================================================ EFEITOS DE FOTO (locais)
  fx(['glitch', 'bugado', 'falha'], 'Efeito glitch: canais RGB separados e faixas deslocadas, estilo tela bugada.', async b => {
    const { d, w, h } = await raw(b), o = Buffer.alloc(d.length), r = Math.random, sh = Math.max(3, Math.round(w * 0.012))
    const off = new Int32Array(h); for (let y = 0; y < h;) { const band = 3 + Math.floor(r() * 40), v = r() < 0.35 ? Math.round((r() - 0.5) * w * 0.12) : 0; for (let k = 0; k < band && y < h; k++, y++) off[y] = v }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, sx = clamp(x + off[y], 0, w - 1), at = xx => (y * w + clamp(xx, 0, w - 1)) * 4
      o[i] = d[at(sx + sh)]; o[i + 1] = d[at(sx) + 1]; o[i + 2] = d[at(sx - sh) + 2]; o[i + 3] = 255
      if (y % 3 === 0) for (let k = 0; k < 3; k++) o[i + k] *= 0.82
    }
    return fromRaw(o, w, h)
  })
  const RETRO = ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'].map(hex)
  fx(['pixelgame', 'retrogame', 'fotopixel'], 'Transforma a foto em pixel art de videogame antigo (16 cores).', async (b, a) => {
    const n = clamp(+(a.match(/\d+/) || [72])[0], 24, 160), m = await b.metadata()
    const small = await b.resize(n, Math.round(n * m.height / m.width), { kernel: 'cubic' }).normalise().linear(1.15, -12).modulate({ saturation: 1.5 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const d = small.data; for (let i = 0; i < d.length; i += 4) { let best = 0, bd = 1e9; for (let k = 0; k < RETRO.length; k++) { const p = RETRO[k], e = (d[i] - p[0]) ** 2 * 2 + (d[i + 1] - p[1]) ** 2 * 4 + (d[i + 2] - p[2]) ** 2 * 3; if (e < bd) { bd = e; best = k } } [d[i], d[i + 1], d[i + 2]] = RETRO[best]; d[i + 3] = 255 }
    const W = small.info.width * Math.max(2, Math.floor(1024 / small.info.width))
    return sharp(d, { raw: { width: small.info.width, height: small.info.height, channels: 4 } }).resize(W, null, { kernel: 'nearest' }).png().toBuffer()
  }, '100')
  fx(['neonfoto', 'contornoneon', 'neonbrilho'], 'Contornos da foto em neon colorido brilhando no escuro.', async b => {
    const { data, info } = await b.resize(1000, 1000, { fit: 'inside', withoutEnlargement: true }).grayscale().blur(1).convolve({ width: 3, height: 3, kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1] }).normalise().raw().toBuffer({ resolveWithObject: true })
    const { width: w, height: h } = info, o = Buffer.alloc(w * h * 4), hue = Math.random() * 360
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = clamp((data[(y * w + x) * info.channels] - 14) * 4.5, 0, 255) / 255, [R, G, B] = hslRgb((hue + x / w * 160 + y / h * 60) % 360, 1, 0.55), i = (y * w + x) * 4; o[i] = R * v; o[i + 1] = G * v; o[i + 2] = B * v; o[i + 3] = 255 }
    const line = await fromRaw(o, w, h), glow = await sharp(line).blur(7).linear(3, 0).png().toBuffer()
    return sharp(glow).composite([{ input: line, blend: 'screen' }, { input: line, blend: 'screen' }]).png().toBuffer()
  })
  fx(['esboco', 'desenholapis', 'rascunho'], 'Transforma a foto num desenho a lápis (sem IA, instantâneo).', async b => {
    const g = b.clone().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).grayscale()
    const A = await g.clone().raw().toBuffer({ resolveWithObject: true }), B = await g.clone().negate().blur(14).raw().toBuffer({ resolveWithObject: true })
    const { width: w, height: h, channels: ch } = A.info, o = Buffer.alloc(w * h)
    for (let p = 0; p < w * h; p++) { const v = A.data[p * ch], bl = B.data[p * B.info.channels]; o[p] = clamp(v * 255 / Math.max(1, 255 - bl), 0, 255) ** 1.6 / 255 ** 0.6 }
    return sharp(o, { raw: { width: w, height: h, channels: 1 } }).linear(1.05, -8).png().toBuffer()
  })
  fx(['simetria', 'gemeo', 'rostosimetrico'], 'Espelha metade da foto (rosto simétrico). Use "direita" para espelhar o outro lado.', async (b, a) => {
    const m = await b.metadata(), half = Math.floor(m.width / 2), right = /dir/i.test(a)
    const part = await b.clone().extract({ left: right ? m.width - half : 0, top: 0, width: half, height: m.height }).png().toBuffer(), flip = await sharp(part).flop().png().toBuffer()
    return sharp({ create: { width: half * 2, height: m.height, channels: 4, background: '#000' } }).composite(right ? [{ input: flip, left: 0, top: 0 }, { input: part, left: half, top: 0 }] : [{ input: part, left: 0, top: 0 }, { input: flip, left: half, top: 0 }]).png().toBuffer()
  }, 'direita')
  fx(['vhs', 'fitavhs', 'anos90'], 'Visual de fita VHS: cores lavadas, linhas, ruído e data na tela.', async b => {
    const s = sharp(await b.resize(960, 960, { fit: 'inside', withoutEnlargement: true }).modulate({ saturation: 1.25, brightness: 1.04 }).blur(0.8).png().toBuffer())
    const { d, w, h } = await raw(s, 960), o = Buffer.alloc(d.length), sh = 4, r = Math.random
    for (let y = 0; y < h; y++) { const jit = r() < 0.03 ? Math.round((r() - 0.5) * 14) : 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, at = xx => (y * w + clamp(xx + jit, 0, w - 1)) * 4, n = (r() - 0.5) * 28, sc = y % 2 ? 0.86 : 1; o[i] = clamp((d[at(x + sh)] + n) * sc, 0, 255); o[i + 1] = clamp((d[at(x) + 1] + n) * sc, 0, 255); o[i + 2] = clamp((d[at(x - sh) + 2] + n) * sc * 1.06, 0, 255); o[i + 3] = 255 } }
    const t = nowBR(), MS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'], fs = Math.round(w / 22)
    const osd = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><g font-family="${MONO}" font-weight="bold" font-size="${fs}" fill="#fff" stroke="#000" stroke-width="1.5"><text x="${fs}" y="${fs * 1.6}">PLAY ▶</text><text x="${fs}" y="${h - fs}">${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}</text><text x="${w - fs}" y="${h - fs}" text-anchor="end">${MS[t.getMonth()]} ${String(t.getDate()).padStart(2, '0')} ${t.getFullYear()}</text></g></svg>`
    return sharp(await fromRaw(o, w, h)).composite([{ input: Buffer.from(osd) }]).png().toBuffer()
  })
  fx(['raiox', 'radiografia', 'xray'], 'Efeito de raio-X azulado.', async b => sharp(await b.grayscale().negate().normalise().linear(1.35, -40).png().toBuffer()).tint({ r: 150, g: 215, b: 255 }).png().toBuffer())
  const INFERNO = ramp(['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4'])
  fx(['termica', 'termico', 'calor'], 'Visão de câmera térmica (infravermelho).', async b => {
    const { d, w, h } = await raw(sharp(await b.blur(2).png().toBuffer()), 1000), o = Buffer.alloc(d.length)
    for (let i = 0; i < d.length; i += 4) { const [R, G, B] = INFERNO(lum(d, i) / 255); o[i] = R; o[i + 1] = G; o[i + 2] = B; o[i + 3] = 255 }
    return fromRaw(o, w, h)
  })
  fx(['anaglifo', 'foto3d', 'oculos3d'], 'Foto 3D vermelho/ciano (use óculos 3D 😎).', async b => {
    const { d, w, h } = await raw(b, 1100), o = Buffer.alloc(d.length), s = Math.max(6, Math.round(w * 0.018))
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, L = (y * w + clamp(x + s, 0, w - 1)) * 4, R = (y * w + clamp(x - s, 0, w - 1)) * 4; o[i] = lum(d, L); o[i + 1] = d[R + 1]; o[i + 2] = d[R + 2]; o[i + 3] = 255 }
    return fromRaw(o, w, h)
  })
  const POPC = [['#ff1f8e', '#ffe600', '#1a1a1a'], ['#00c2ff', '#ff6b00', '#1a1a1a'], ['#7cff00', '#b100ff', '#111'], ['#ffd400', '#ff0040', '#0b1d51']]
  fx(['popart', 'warhol', 'pop'], 'Pop art: 4 cópias da foto em cores vibrantes, estilo galeria dos anos 60.', async b => {
    const sq = await b.resize(520, 520, { fit: 'cover', position: sharp.strategy.attention }).normalise().ensureAlpha().raw().toBuffer({ resolveWithObject: true }), d = sq.data
    const tiles = await Promise.all(shuffle(POPC).map(async ([bg, mid, dark]) => { const o = Buffer.alloc(d.length), P = [dark, mid, bg].map(hex); for (let i = 0; i < d.length; i += 4) { const v = lum(d, i), c = P[v < 85 ? 0 : v < 165 ? 1 : 2]; o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = 255 } return fromRaw(o, 520, 520) }))
    return sharp({ create: { width: 1080, height: 1080, channels: 4, background: '#fff' } }).composite(tiles.map((t, k) => ({ input: t, left: 13 + (k % 2) * 534, top: 13 + Math.floor(k / 2) * 534 }))).png().toBuffer()
  })
  fx(['revista', 'caparevista', 'capaderevista'], 'Coloca a foto numa capa de revista de moda. Escreva o nome da pessoa (e, se quiser, o nome da revista depois de |).', async (b, a, ctx) => {
    const [nome, mag] = a.split('|').map(s => s.trim()), who = (nome || ctx.name || 'Você').slice(0, 24), title = (mag || pick(['ESTILO', 'GLAMOUR', 'ÍCONE', 'FAMA', 'VIBE', 'BRILHO'])).toUpperCase().slice(0, 10), W = 1080, H = 1350, d = nowBR()
    const MS = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'], col = pick(['#e11d48', '#f59e0b', '#ffffff', '#22d3ee', '#a3e635'])
    const lines = shuffle(['As 10 manias que todo mundo ama', 'Exclusivo: a rotina de sucesso', 'Moda, beleza e muito carisma', 'O segredo do sorriso mais famoso', 'Entrevista que parou o país', 'Tendências do verão', 'Como ser incrível sem esforço']).slice(0, 3)
    const ph = await b.resize(W, H, { fit: 'cover', position: sharp.strategy.attention }).modulate({ saturation: 1.1 }).png().toBuffer()
    const bars = Array.from({ length: 34 }, (_, i) => `<rect x="${i * 5 + (i % 3)}" y="0" width="${1 + (i * 7) % 4}" height="70" fill="#000"/>`).join('')
    const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset=".25" stop-color="#000" stop-opacity="0"/><stop offset=".65" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#t)"/>
      <text x="${W / 2}" y="215" font-family="${SERIF}" font-size="${title.length > 7 ? 170 : 220}" font-weight="bold" text-anchor="middle" fill="${col}" letter-spacing="4">${esc(title)}</text><text x="60" y="262" font-family="${FONT}" font-size="26" fill="#fff" letter-spacing="3">EDIÇÃO ${MS[d.getMonth()]} ${d.getFullYear()} · Nº ${100 + d.getDate()}</text>
      <g font-family="${FONT}" fill="#fff" stroke="#000" stroke-opacity=".55" stroke-width="5" paint-order="stroke" stroke-linejoin="round">${lines.map((l, i) => `<text x="60" y="${420 + i * 120}" font-size="34" font-weight="bold">${esc(wrap(l, 18)[0])}</text><text x="60" y="${458 + i * 120}" font-size="30">${esc(wrap(l, 18).slice(1).join(' '))}</text>`).join('')}
      <text x="60" y="${H - 170}" font-size="40" fill="${col}" font-weight="bold">CAPA</text><text x="60" y="${H - 85}" font-size="${who.length > 14 ? 76 : 104}" font-weight="bold">${esc(who)}</text></g>
      <g transform="translate(${W - 230},${H - 140})"><rect x="-12" y="-12" width="200" height="110" fill="#fff"/>${bars}<text x="88" y="92" font-size="16" font-family="${MONO}" text-anchor="middle">7 891234 56789</text></g></svg>`
    return sharp(ph).composite([{ input: Buffer.from(svg) }]).png().toBuffer()
  }, 'Ana | VOGA')
  add(['grade', 'grid', 'carrossel'], 'Efeitos de foto', 'Corta a foto em 3, 6 ou 9 partes para montar um mosaico no perfil do Instagram.', '/grade 9  ·  /grade 3', async (ctx, a) => {
    const b = await photo(ctx), n = [3, 6, 9].includes(+(a.match(/\d/) || [3])[0]) ? +(a.match(/\d/) || [3])[0] : 3, rows = n / 3, S = 1080
    const big = await b.resize(S * 3, S * rows, { fit: 'cover', position: sharp.strategy.attention }).png().toBuffer()
    for (let k = n - 1; k >= 0; k--) await ctx.reply.image(await sharp(big).extract({ left: (k % 3) * S, top: Math.floor(k / 3) * S, width: S, height: S }).jpeg({ quality: 92 }).toBuffer(), `🧩 Parte ${n - k}/${n}${k === 0 ? '\n✅ Poste nesta ordem (1 → ' + n + ') e o perfil forma a foto inteira!' : ''}`)
  }, { heavy: true })
  const SQ = [['🟥', [221, 46, 68]], ['🟧', [244, 144, 12]], ['🟨', [253, 203, 88]], ['🟩', [120, 177, 89]], ['🟦', [85, 172, 238]], ['🟪', [170, 142, 214]], ['🟫', [193, 105, 79]], ['⬛', [40, 40, 40]], ['⬜', [235, 235, 235]]]
  add(['emojiart', 'fotoemoji', 'mosaicoemoji'], 'Efeitos de foto', 'Redesenha a foto só com quadradinhos de emoji (dá pra colar em qualquer lugar).', '/emojiart  ·  /emojiart 18', async (ctx, a) => {
    const n = clamp(+(a.match(/\d+/) || [14])[0], 8, 22), b = await photo(ctx), m = await b.metadata(), rows = clamp(Math.round(n * m.height / m.width), 6, 26)
    const { data, info } = await b.resize(n, rows, { fit: 'fill' }).modulate({ saturation: 1.4 }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    let s = ''; for (let y = 0; y < rows; y++) { for (let x = 0; x < n; x++) { const i = (y * n + x) * info.channels; let best = SQ[0][0], bd = 1e9; for (const [e, p] of SQ) { const dd = (data[i] - p[0]) ** 2 * 2 + (data[i + 1] - p[1]) ** 2 * 4 + (data[i + 2] - p[2]) ** 2 * 3; if (dd < bd) { bd = dd; best = e } } s += best } s += '\n' }
    await ctx.reply.text(s.trim())
  })
  add(['ascii', 'asciiart', 'textoarte'], 'Efeitos de foto', 'Transforma a foto em arte ASCII (letras e símbolos).', '/ascii  ·  /ascii 40', async (ctx, a) => {
    const n = clamp(+(a.match(/\d+/) || [34])[0], 20, 60), b = await photo(ctx), m = await b.metadata(), rows = Math.round(n * m.height / m.width * 0.5)
    const { data, info } = await b.resize(n, rows, { fit: 'fill' }).grayscale().normalise().raw().toBuffer({ resolveWithObject: true }), R = '@%#*+=-:. '
    let s = ''; for (let y = 0; y < rows; y++) { for (let x = 0; x < n; x++) s += R[Math.min(R.length - 1, Math.floor(data[(y * n + x) * info.channels] / 256 * R.length))]; s += '\n' }
    await ctx.reply.text('```\n' + s.trimEnd() + '\n```')
  })

  // ================================================================ GERADORES DE IMAGEM
  add(['conquista', 'trofeu', 'achievement'], 'Diversão', 'Gera um banner de "Conquista desbloqueada" estilo videogame (com a sua foto, se mandar).', '/conquista Acordou cedo na segunda', async (ctx, a) => {
    const t = quoteOr(ctx, a).trim() || 'Sobreviveu a mais uma segunda-feira'
    let icon = null; try { const x = await c.need(ctx, ['image', 'sticker'], ''); icon = await sharp(x.buf).resize(150, 150, { fit: 'cover' }).composite([{ input: Buffer.from('<svg width="150" height="150"><circle cx="75" cy="75" r="75"/></svg>'), blend: 'dest-in' }]).png().toBuffer() } catch {}
    if (!icon) { try { const u = await ctx.profilePic?.(); if (u) icon = await sharp(await buf(u, 8000)).resize(150, 150, { fit: 'cover' }).composite([{ input: Buffer.from('<svg width="150" height="150"><circle cx="75" cy="75" r="75"/></svg>'), blend: 'dest-in' }]).png().toBuffer() } catch {} }
    const pts = pick([10, 25, 50, 100, 250, 1000]), L = wrap(t, 34).slice(0, 2)
    const svg = `<svg width="1100" height="240" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#1e1e24"/><stop offset="1" stop-color="#2d2d36"/></linearGradient></defs><rect x="4" y="4" width="1092" height="232" rx="116" fill="url(#g)" stroke="#5dd55d" stroke-width="5"/><circle cx="120" cy="120" r="88" fill="#3a3a44" stroke="#5dd55d" stroke-width="5"/>${icon ? '' : `<text x="120" y="152" font-size="96" text-anchor="middle" fill="#ffd54a" font-family="${FONT}">★</text>`}
      <g font-family="${FONT}"><text x="240" y="86" font-size="34" fill="#9be89b" font-weight="bold">🏆 CONQUISTA DESBLOQUEADA</text>${L.map((l, i) => `<text x="240" y="${140 + i * 46}" font-size="40" fill="#fff">${esc(l)}</text>`).join('')}<text x="1040" y="86" font-size="32" fill="#ffd54a" text-anchor="end" font-weight="bold">+${pts} G</text></g></svg>`
    const img = await sharp(Buffer.from(svg)).composite(icon ? [{ input: icon, left: 45, top: 45 }] : []).png().toBuffer()
    if (/\bfig\b/i.test(a)) return ctx.reply.sticker(await imageSticker(img, { ...pack(ctx), full: true }))
    await ctx.reply.image(await sharp(img).flatten({ background: '#111' }).jpeg({ quality: 92 }).toBuffer(), '')
  })
  add(['placa', 'placatransito', 'sinalizacao'], 'Diversão', 'Gera uma placa verde de estrada com o seu texto (use | para mais linhas).', '/placa Casa da Vó 2 km | Churrasco ➜', async (ctx, a) => {
    const lines = (quoteOr(ctx, a) || 'Felicidade | próxima saída ➜').split('|').map(s => s.trim()).filter(Boolean).slice(0, 4), W = 1200, lh = 120, H = 120 + lines.length * lh
    const svg = `<svg width="${W}" height="${H + 220}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H + 220}" fill="#87c3f0"/><rect y="${H + 120}" width="${W}" height="100" fill="#6aa84f"/><rect x="${W / 2 - 110}" y="${H - 10}" width="24" height="240" fill="#8a8f96"/><rect x="${W / 2 + 86}" y="${H - 10}" width="24" height="240" fill="#8a8f96"/>
      <rect x="40" y="30" width="${W - 80}" height="${H - 20}" rx="26" fill="#0b7a3e" stroke="#fff" stroke-width="10"/><g font-family="${FONT}" font-weight="bold" fill="#fff" text-anchor="middle">${lines.map((l, i) => `<text x="${W / 2}" y="${118 + i * lh}" font-size="${l.length > 22 ? 62 : 84}">${esc(l.slice(0, 32))}</text>`).join('')}</g></svg>`
    await out(ctx, a.includes('fig') ? 'fig' : '', await png(svg))
  })
  add(['certificado', 'diploma', 'premio'], 'Diversão', 'Certificado oficial (de brincadeira) para alguém. Formato: nome | motivo.', '/certificado Ana | melhor amiga do mundo', async (ctx, a) => {
    let [nome, mot] = (quoteOr(ctx, a) || '').split('|').map(s => s.trim()); nome = nome || ctx.name || 'Você'
    if (!mot) mot = pick(['pessoa mais incrível do grupo', 'rainha/rei do áudio de 5 minutos', 'campeão mundial de cochilo', 'melhor conselheiro(a) da galera', 'mestre em chegar atrasado', 'especialista em memes'])
    const d = nowBR(), W = 1600, H = 1130, gold = '#b8860b', L = wrap('pelo reconhecido mérito de ser ' + mot + '.', 52).slice(0, 3)
    const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#f3e7c9"/></linearGradient><linearGradient id="au" x1="0" x2="1"><stop offset="0" stop-color="#8a6d1d"/><stop offset=".5" stop-color="#f5d77a"/><stop offset="1" stop-color="#8a6d1d"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#g)"/><rect x="30" y="30" width="${W - 60}" height="${H - 60}" fill="none" stroke="url(#au)" stroke-width="18"/><rect x="62" y="62" width="${W - 124}" height="${H - 124}" fill="none" stroke="${gold}" stroke-width="3" stroke-dasharray="14 8"/>
      <g font-family="${SERIF}" text-anchor="middle" fill="#3a2c0a"><text x="${W / 2}" y="230" font-size="120" font-weight="bold" letter-spacing="10" fill="url(#au)" stroke="#6b5414" stroke-width="1.5">CERTIFICADO</text><text x="${W / 2}" y="300" font-size="36" letter-spacing="8">DE RECONHECIMENTO</text>
      <text x="${W / 2}" y="420" font-size="40" font-style="italic">Certificamos que</text><text x="${W / 2}" y="540" font-size="${nome.length > 20 ? 78 : 100}" font-weight="bold">${esc(nome.slice(0, 30))}</text><line x1="380" y1="575" x2="1220" y2="575" stroke="${gold}" stroke-width="3"/>
      ${L.map((l, i) => `<text x="${W / 2}" y="${660 + i * 56}" font-size="44">${esc(l)}</text>`).join('')}
      <text x="420" y="975" font-size="32">${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}</text><line x1="270" y1="930" x2="570" y2="930" stroke="#3a2c0a" stroke-width="2"/><text x="420" y="1010" font-size="26">Data</text>
      <text x="1180" y="920" font-size="54" font-style="italic" fill="#1d3c8a">Robô Oficial</text><line x1="1000" y1="930" x2="1360" y2="930" stroke="#3a2c0a" stroke-width="2"/><text x="1180" y="1010" font-size="26">Assinatura</text></g>
      <g transform="translate(${W / 2},960)"><circle r="92" fill="url(#au)" stroke="#6b5414" stroke-width="4"/><circle r="72" fill="none" stroke="#6b5414" stroke-width="2" stroke-dasharray="4 4"/><text y="22" font-size="64" text-anchor="middle" fill="#6b5414" font-family="${FONT}">★</text></g></svg>`
    await ctx.reply.image(await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer(), '🏅 Parabéns, ' + nome + '!')
  })
  add(['neontexto', 'letreironeon', 'neonplaca'], 'Diversão', 'Letreiro de neon brilhando na parede com o seu texto.', '/neontexto Bar do Zé  ·  /neontexto Open 24h fig', async (ctx, a) => {
    const t = quoteOr(ctx, a).replace(/\bfig\b/i, '').trim() || 'Good vibes', L = wrap(t, 14).slice(0, 3), col = pick(['#ff2bd6', '#00e5ff', '#39ff14', '#ffea00', '#ff3b3b', '#b14dff']), W = 1100, H = 300 + L.length * 170
    const bricks = Array.from({ length: Math.ceil(H / 50) }, (_, r) => Array.from({ length: 13 }, (_, k) => `<rect x="${k * 90 - (r % 2) * 45}" y="${r * 50}" width="86" height="46" fill="#1d1416"/>`).join('')).join('')
    const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs><filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16" result="b1"/><feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b2"/><feMerge><feMergeNode in="b1"/><feMergeNode in="b1"/><feMergeNode in="b2"/><feMergeNode in="SourceGraphic"/></feMerge></filter><radialGradient id="v" r="70%"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient></defs>
      <rect width="${W}" height="${H}" fill="#0c0809"/>${bricks}<rect width="${W}" height="${H}" fill="url(#v)"/><g filter="url(#glow)" font-family="${FONT}" font-weight="bold" text-anchor="middle" fill="none" stroke="${col}" stroke-width="7" stroke-linejoin="round">${L.map((l, i) => `<text x="${W / 2}" y="${H / 2 - (L.length - 1) * 85 + i * 170 + 55}" font-size="${l.length > 10 ? 120 : 150}">${esc(l)}</text>`).join('')}</g><g font-family="${FONT}" font-weight="bold" text-anchor="middle" fill="#fff" fill-opacity=".9">${L.map((l, i) => `<text x="${W / 2}" y="${H / 2 - (L.length - 1) * 85 + i * 170 + 55}" font-size="${l.length > 10 ? 120 : 150}" stroke="none" opacity=".55">${esc(l)}</text>`).join('')}</g></svg>`
    await out(ctx, a, await png(svg))
  })
  add(['artegenerativa', 'obradearte', 'quadroabstrato'], 'Diversão', 'Cria um quadro de arte abstrata único a partir de uma palavra (a mesma palavra sempre gera o mesmo quadro).', '/artegenerativa Maria  ·  /obradearte oceano', async (ctx, a) => {
    const seed = a.replace(/\bfig\b/i, '').trim() || String(Date.now()), R = rng(seed), S = 1080, h0 = R() * 360, style = Math.floor(R() * 4)
    const col = () => hsl(h0 + (R() - 0.5) * 140, 55 + R() * 40, 35 + R() * 40)
    let g = `<rect width="${S}" height="${S}" fill="${hsl(h0 + 180, 30, 92 - R() * 80)}"/>`
    if (style === 0) for (let i = 0; i < 70; i++) g += `<circle cx="${R() * S}" cy="${R() * S}" r="${10 + R() ** 2 * 260}" fill="${col()}" opacity="${0.35 + R() * 0.5}"/>`
    else if (style === 1) { const n = 6; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const s = S / n, X = x * s, Y = y * s, k = Math.floor(R() * 4); g += `<rect x="${X}" y="${Y}" width="${s}" height="${s}" fill="${col()}"/>` + (k === 0 ? `<circle cx="${X + s / 2}" cy="${Y + s / 2}" r="${s * 0.4}" fill="${col()}"/>` : k === 1 ? `<path d="M${X} ${Y}h${s}v${s}z" fill="${col()}"/>` : k === 2 ? `<path d="M${X} ${Y + s}a${s} ${s} 0 0 1 ${s} -${s}v${s}z" fill="${col()}"/>` : `<rect x="${X + s * 0.25}" y="${Y + s * 0.25}" width="${s / 2}" height="${s / 2}" fill="${col()}"/>`) } }
    else if (style === 2) for (let i = 0; i < 26; i++) { const y = i * S / 22 - 40, a1 = 30 + R() * 90, f = 1 + R() * 3; let d = `M0 ${y}`; for (let x = 0; x <= S; x += 20) d += ` L${x} ${(y + Math.sin(x / S * Math.PI * f + i) * a1).toFixed(1)}`; g += `<path d="${d} L${S} ${S} L0 ${S}Z" fill="${col()}" opacity=".85"/>` }
    else { for (let i = 0; i < 900; i++) { let x = R() * S, y = R() * S, d = `M${x.toFixed(0)} ${y.toFixed(0)}`; for (let k = 0; k < 30; k++) { const ang = (Math.sin(x * 0.004 + h0) + Math.cos(y * 0.005)) * Math.PI; x += Math.cos(ang) * 8; y += Math.sin(ang) * 8; d += ` L${x.toFixed(0)} ${y.toFixed(0)}` } g += `<path d="${d}" stroke="${col()}" stroke-width="${1 + R() * 3}" fill="none" opacity=".7" stroke-linecap="round"/>` } }
    const img = await png(`<svg width="${S}" height="${S}" xmlns="http://www.w3.org/2000/svg">${g}</svg>`)
    await out(ctx, a, img, `🎨 *"${a.replace(/\bfig\b/i, '').trim() || 'Sem título'}"*\n_${['Bolhas', 'Bauhaus', 'Ondas', 'Fluxo'][style]}, obra única · Galeria do Robô_`)
  })
  add(['avatar', 'identicon', 'avatarnome'], 'Diversão', 'Gera um avatar geométrico único a partir de um nome (ótimo para foto de perfil).', '/avatar Lucas  ·  /avatar Lucas fig', async (ctx, a) => {
    const n = a.replace(/\bfig\b/i, '').trim() || ctx.name || 'robo', h = crypto.createHash('sha256').update(norm(n)).digest(), hue = h[0] / 255 * 360, S = 600, cell = 90, ox = (S - cell * 5) / 2
    let g = ''; for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (h[1 + y * 3 + x] & 1) for (const xx of new Set([x, 4 - x])) g += `<rect x="${ox + xx * cell}" y="${ox + y * cell}" width="${cell}" height="${cell}" rx="14" fill="${hsl(hue + (h[20 + y] % 40), 70, 52)}"/>`
    const svg = `<svg width="${S}" height="${S}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hsl(hue + 180, 40, 96)}"/><stop offset="1" stop-color="${hsl(hue + 200, 45, 86)}"/></linearGradient></defs><rect width="${S}" height="${S}" rx="80" fill="url(#g)"/>${g}</svg>`
    await out(ctx, a, await png(svg), `🧩 Avatar de *${n}*`)
  })
  add(['mandala', 'caleidoscopio', 'rosacea'], 'Diversão', 'Gera uma mandala colorida e simétrica (diferente a cada vez, ou fixa por palavra).', '/mandala  ·  /mandala paz', async (ctx, a) => {
    const seed = a.replace(/\bfig\b/i, '').trim(), R = rng(seed || Math.random() * 1e9 | 0), S = 1080, C = S / 2, k = 6 + Math.floor(R() * 4) * 2, h0 = R() * 360
    let g = ''; for (let ring = 9; ring >= 1; ring--) { const r = ring * 55, w = 18 + R() * 40, shape = Math.floor(R() * 3), fill = hsl(h0 + ring * 28 + R() * 30, 70, 30 + ring * 5), n = k * (1 + (ring > 5 ? 1 : 0))
      for (let i = 0; i < n; i++) { const ang = i * 360 / n; g += `<g transform="rotate(${ang.toFixed(2)} ${C} ${C})">` + (shape === 0 ? `<ellipse cx="${C}" cy="${C - r}" rx="${w * 0.6}" ry="${w * 1.4}" fill="${fill}" opacity=".9"/>` : shape === 1 ? `<path d="M${C} ${C - r - w} Q${C + w} ${C - r} ${C} ${C - r + w} Q${C - w} ${C - r} ${C} ${C - r - w}Z" fill="${fill}"/>` : `<circle cx="${C}" cy="${C - r}" r="${w * 0.55}" fill="${fill}" stroke="${hsl(h0 + 180, 60, 85)}" stroke-width="3"/>`) + '</g>' } }
    const svg = `<svg width="${S}" height="${S}" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="bg"><stop offset="0" stop-color="${hsl(h0, 40, 18)}"/><stop offset="1" stop-color="${hsl(h0 + 40, 50, 6)}"/></radialGradient></defs><rect width="${S}" height="${S}" fill="url(#bg)"/>${g}<circle cx="${C}" cy="${C}" r="40" fill="${hsl(h0 + 60, 90, 65)}"/><circle cx="${C}" cy="${C}" r="18" fill="${hsl(h0, 90, 90)}"/></svg>`
    await out(ctx, a, await png(svg), '🌸 Mandala ' + (seed ? `de "${seed}"` : 'única'))
  })

  // ================================================================ JOGOS
  add(['labirinto', 'maze', 'labirintos'], 'Diversão', 'Gera um labirinto para resolver (fácil, médio ou difícil). Depois use /labirinto resposta.', '/labirinto  ·  /labirinto dificil  ·  /labirinto resposta', async (ctx, a) => {
    if (/resp|solu/i.test(a)) { const s = got(ctx, 'maze'); if (!s) throw E('Nenhum labirinto aberto. Use */labirinto*.'); return ctx.reply.image(await sharp(await png(mazeSvg(s, true))).jpeg({ quality: 92 }).toBuffer(), '✅ Solução!') }
    const n = /dif/i.test(a) ? 30 : /fac/i.test(a) ? 12 : 20, m = maze(n)
    keep(ctx, 'maze', m)
    await ctx.reply.image(await sharp(await png(mazeSvg(m, false))).jpeg({ quality: 92 }).toBuffer(), `🌀 *Labirinto ${n}×${n}* – entre pela 🟢 e saia pela 🔴\nDesistiu? */labirinto resposta*`)
  })
  add(['sudoku'], 'Diversão', 'Gera um sudoku novo (fácil, médio ou difícil) com solução única. Depois use /sudoku resposta.', '/sudoku  ·  /sudoku dificil  ·  /sudoku resposta', async (ctx, a) => {
    if (/resp|solu/i.test(a)) { const s = got(ctx, 'sudoku'); if (!s) throw E('Nenhum sudoku aberto. Use */sudoku*.'); return ctx.reply.image(await sharp(await png(sudokuSvg(s.puz, s.sol))).jpeg({ quality: 92 }).toBuffer(), '✅ Solução!') }
    const lvl = /dif/i.test(a) ? 56 : /fac/i.test(a) ? 38 : 48, s = sudoku(lvl)
    keep(ctx, 'sudoku', s)
    await ctx.reply.image(await sharp(await png(sudokuSvg(s.puz))).jpeg({ quality: 92 }).toBuffer(), `🔢 *Sudoku ${lvl > 50 ? 'difícil' : lvl < 40 ? 'fácil' : 'médio'}* – complete com 1 a 9 sem repetir na linha, coluna e quadrado.\nResposta: */sudoku resposta*`)
  }, { heavy: true })
  add(['cacapalavras', 'cacapalavra', 'procurarpalavras'], 'Diversão', 'Caça-palavras com tema ou com as suas palavras (separe por vírgula). Depois use /cacapalavras resposta.', '/cacapalavras  ·  /cacapalavras frutas  ·  /cacapalavras Ana, Bia, Caio', async (ctx, a) => {
    if (/^resp|^solu/i.test(a.trim())) { const s = got(ctx, 'caca'); if (!s) throw E('Nenhum caça-palavras aberto.'); return ctx.reply.image(await sharp(await png(cacaSvg(s, true))).jpeg({ quality: 92 }).toBuffer(), '✅ Respostas marcadas!') }
    const t = Object.keys(CACA).find(k => norm(a).startsWith(k.slice(0, 4))), mine = !t && a.includes(',') ? a.split(',').map(w => norm(w).toUpperCase().replace(/[^A-Z]/g, '')).filter(w => w.length >= 2 && w.length <= 12).slice(0, 12) : null
    const theme = t || pick(Object.keys(CACA)), words = mine?.length ? mine : shuffle(CACA[theme]).slice(0, 8), g = caca(words, 13)
    keep(ctx, 'caca', g)
    await ctx.reply.image(await sharp(await png(cacaSvg(g, false))).jpeg({ quality: 92 }).toBuffer(), `🔎 *Caça-palavras${mine ? '' : ' – ' + theme}*\nAche ${g.placed.length} palavras (em todas as direções!)\nResposta: */cacapalavras resposta*`)
  })
  add(['forca', 'jogodaforca', 'adivinhe'], 'Diversão', 'Jogo da forca no chat: /forca para começar, depois /forca LETRA (ou a palavra). O boneco e a palavra se atualizam na mesma mensagem.', '/forca  ·  /forca a  ·  /forca capivara', async (ctx, a) => {
    let s = got(ctx, 'forca'); const g = norm(a).replace(/[^a-z-]/g, ''), R = ctx.reply, mk = R.live ? t => R.live(t) : async t => { await R.text(t); return { update: x => R.text(x) } }
    const show = (s, msg) => '🎯 *Jogo da Forca*\n' + forcaView(s) + (msg ? '\n\n' + msg : '\n\nMande */forca* + uma letra.')
    if (!s || !g || s.over) { if (s && !s.over && !g) { s.h = await mk(show(s)); return } const cat = pick(Object.keys(FORCA)); keep(ctx, 'forca', { word: pick(FORCA[cat]), cat, hit: new Set(['-']), miss: [], over: false }); s = got(ctx, 'forca'); s.h = await mk(show(s)); return }
    if (!s.h) s.h = await mk(show(s))
    if (g.length > 1) { if (g === s.word) { s.over = true; [...s.word].forEach(ch => s.hit.add(ch)); return s.h.update(show(s, `🎉 *${ctx.name || 'Você'} acertou a palavra!*`)) } s.miss.push(g.toUpperCase()) }
    else if (s.hit.has(g) || s.miss.includes(g.toUpperCase())) return s.h.update(show(s, `🔁 A letra *${g.toUpperCase()}* já foi.`))
    else if (s.word.includes(g)) s.hit.add(g); else s.miss.push(g.toUpperCase())
    if ([...s.word].every(ch => s.hit.has(ch))) { s.over = true; return s.h.update(show(s, `🎉 *VENCEU!* (${ctx.name || ''})`)) }
    if (s.miss.length >= 6) { s.over = true; return s.h.update(show(s, `💀 *Enforcado!* Era *${s.word.toUpperCase()}*. Novo jogo: */forca*`)) }
    await s.h.update(show(s, `${s.word.includes(g) && g.length === 1 ? '✅ Tem *' + g.toUpperCase() + '*!' : '❌ Não tem *' + g.toUpperCase() + '*'}  _(${ctx.name || ''})_`))
  })
  add(['rpg', 'd20', 'dadosrpg'], 'Diversão', 'Rola dados de RPG: 1d20, 2d6+3, 4d8-1...', '/rpg 2d20+5  ·  /rpg d6', async (ctx, a) => {
    const m = (a || 'd20').toLowerCase().replace(/\s/g, '').match(/^(\d*)d(\d+)([+-]\d+)?$/); if (!m) throw E('Use o formato *NdM+K*. Ex: */rpg 2d6+3*')
    const n = clamp(+m[1] || 1, 1, 50), f = clamp(+m[2], 2, 1000), k = +(m[3] || 0), r = Array.from({ length: n }, () => 1 + crypto.randomInt(f)), t = r.reduce((x, y) => x + y, 0) + k
    const crit = f === 20 && n === 1 ? (r[0] === 20 ? '\n💥 *CRÍTICO!*' : r[0] === 1 ? '\n☠️ *Falha crítica!*' : '') : ''
    await ctx.reply.text(`🎲 *${n}d${f}${m[3] || ''}*\n[ ${r.join(' · ')} ]${k ? ` ${k > 0 ? '+' : '−'} ${Math.abs(k)}` : ''}\n➡️ Total: *${t}*${crit}`)
  })
  add(['mimica', 'imitacao', 'adivinhamimica'], 'Diversão', 'Sorteia algo para você imitar (sem falar!) e o grupo adivinhar. A resposta vem escondida.', '/mimica  ·  /mimica filme', async (ctx, a) => {
    const T = { filme: ['Titanic', 'O Rei Leão', 'Homem-Aranha', 'Procurando Nemo', 'Tubarão', 'Harry Potter', 'Frozen', 'Matrix', 'Shrek', 'Jurassic Park'], animal: ['canguru', 'pinguim', 'galinha', 'macaco', 'cobra', 'elefante', 'polvo', 'preguiça', 'sapo', 'flamingo'], profissão: ['dentista', 'bombeiro', 'DJ', 'cabeleireiro', 'goleiro', 'mágico', 'garçom', 'astronauta', 'carteiro', 'salva-vidas'], ação: ['trocar pneu', 'fazer pipoca', 'andar de patins', 'tirar selfie', 'escovar o cachorro', 'pescar', 'surfar', 'montar móvel', 'perder o ônibus', 'dançar funk'] }
    const k = Object.keys(T).find(x => norm(a).startsWith(norm(x).slice(0, 4))) || pick(Object.keys(T)), w = pick(T[k])
    await ctx.reply.text(`🎭 *Mímica – ${k}*\n\nQuem vai imitar abre a resposta 👇${'\u200e'.repeat(700)}\n\n🤫 *${w}*\n\n⏱️ Vocês têm 60 segundos!`)
  })
  add(['eununca', 'nunca', 'eununcaa'], 'Diversão', 'Brincadeira "Eu nunca": quem já fez, bebe/paga prenda! 🍻', '/eununca', async ctx => ctx.reply.poll ? ctx.reply.poll('🙈 ' + pick(EUNUNCA), ['🙋 Eu já!', '😇 Nunca']) : ctx.reply.text('🙈 ' + pick(EUNUNCA)))
  add(['voceprefere', 'prefere', 'oquevoceprefere'], 'Diversão', '"Você prefere...?" em enquete para o grupo votar.', '/voceprefere', async ctx => { const [x, y] = shuffle(pick(PREFERE)); return ctx.reply.poll ? ctx.reply.poll('🤔 Você prefere...', [x, y]) : ctx.reply.text(`🤔 *Você prefere...*\nA) ${x}\nB) ${y}`) })
  add(['amigosecreto', 'amigooculto', 'sorteioamigo'], 'Diversão', 'Sorteia o amigo secreto. Marque as pessoas (@) e cada uma recebe no privado quem tirou! Ou escreva os nomes separados por vírgula.', '/amigosecreto @Ana @Bia @Caio  ·  /amigosecreto Ana, Bia, Caio', async (ctx, a) => {
    const tg = [...new Set(ctx.targets || [])], names = tg.length >= 3 ? tg : (/[,;\n]/.test(a) ? a.split(/[,;\n]/) : a.split(/\s+/)).map(s => s.trim().replace(/^@/, '')).filter(Boolean)
    if (names.length < 3) throw E('Preciso de pelo menos 3 pessoas. Ex: */amigosecreto Ana, Bia, Caio*')
    let p; do p = shuffle(names); while (p.some((x, i) => x === names[i]))
    if (tg.length >= 3 && ctx.sendTo) { let ok = 0; for (let i = 0; i < names.length; i++) if (await ctx.sendTo(names[i], `🎁 *Amigo secreto!*\nVocê tirou: @${p[i].split('@')[0]}\n🤫 Não conte pra ninguém!`).catch(() => false)) ok++; return ctx.reply.text(`🎁 Sorteio feito! ${ok}/${names.length} pessoas receberam no privado quem tiraram. 🤫`) }
    await ctx.reply.text('🎁 *Amigo secreto sorteado!*\n\n' + names.map((n, i) => `• ${n} → ${p[i]}`).join('\n') + '\n\n💡 Dica: marque as pessoas com @ para cada uma receber no privado, em segredo.')
  })

  // ================================================================ AUDIO E VIDEO
  const media = async (ctx, how = 'Mande ou responda um *áudio* (ou vídeo/música) com o comando.') => { const x = await c.need(ctx, ['audio', 'video', 'document'], how); return { ...x, ext: x.kind === 'document' ? (x.fileName?.split('.').pop() || 'mp3') : extOf(x) } }
  const afx = (names, desc, f) => add(names, 'Efeitos de áudio', desc, `/${names[0]}`, async (ctx, a) => { const x = await media(ctx); await ctx.reply.audio(await voice(x.buf, x.ext, f(a), [], 300)) }, { heavy: true })
  afx(['slowed', 'slowedreverb', 'lentoeco'], 'Versão "slowed + reverb" (lenta e com eco, estilo TikTok).', () => 'aresample=48000,asetrate=40800,aresample=48000,aecho=0.8:0.88:70|140:0.32|0.2,bass=g=4,alimiter=limit=0.9')
  afx(['caverna', 'eco2', 'tunel'], 'Som de quem está falando dentro de uma caverna.', () => 'aecho=0.8:0.9:400|800|1300:0.45|0.3|0.18,lowpass=f=5000,alimiter=limit=0.9')
  afx(['alien', 'extraterrestre', 'et'], 'Voz de alienígena 👽.', () => 'aresample=48000,asetrate=58000,aresample=48000,flanger=delay=4:depth=6:speed=1.5,aphaser=speed=1.2,alimiter=limit=0.9')
  afx(['demonio', 'diabo', 'monstro'], 'Voz de monstro/demônio, grossa e assustadora 😈.', () => 'aresample=48000,asetrate=33000,aresample=48000,aecho=0.8:0.8:35|70:0.45|0.3,lowpass=f=3200,volume=1.6,alimiter=limit=0.9')
  afx(['coral', 'chorus', 'multidao'], 'Efeito de coral (várias vozes juntas).', () => 'chorus=0.6:0.9:50|60|40|75:0.4|0.32|0.3|0.25:0.25|0.4|0.3|0.2:2|2.3|1.3|1.8,alimiter=limit=0.9')
  afx(['megafone', 'altofalante', 'manifestacao'], 'Voz de megafone/alto-falante de rua 📢.', () => 'highpass=f=600,lowpass=f=3400,acompressor=threshold=-25dB:ratio=9:makeup=4,acrusher=bits=10:mix=0.25,aecho=0.6:0.5:25:0.3,alimiter=limit=0.9')
  afx(['bassboost', 'gravealto', 'pancadao'], 'Grave estourado (bass boost) 🔊. Ex: /bassboost 20', a => `bass=g=${clamp(+(a.match(/\d+/) || [14])[0], 4, 25)}:f=90:w=0.6,alimiter=limit=0.95`)
  const vin = async ctx => { const x = await c.need(ctx, ['video', 'gif'], 'Mande ou responda um *vídeo* com o comando.'); return x.buf }
  add(['boomerang', 'bumerangue', 'vaievolta'], 'Efeitos de áudio', 'Transforma o vídeo num boomerang (vai e volta, sem som).', '/boomerang', async ctx => {
    const v = await ffmpeg([{ buf: await vin(ctx), ext: 'mp4' }], ['-t', '3.5', '-i', '{in0}', '-filter_complex', '[0:v]fps=24,scale=trunc(min(iw\\,540)/2)*2:-2,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1,split[c][d];[c][d]concat=n=2:v=1[v]', '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', 'faststart', '{out}'], 'mp4', 150_000)
    await ctx.reply.video(v, '🪃')
  }, { heavy: true })
  add(['videoreverso', 'rebobinar', 'videoinvertido'], 'Efeitos de áudio', 'Vídeo de trás pra frente (com o som invertido também). Até 8 s.', '/videoreverso', async ctx => {
    const b = await vin(ctx), V = ['-vf', 'fps=24,scale=trunc(min(iw\\,540)/2)*2:-2,reverse', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', 'faststart']
    const v = await ffmpeg([{ buf: b, ext: 'mp4' }], ['-t', '8', '-i', '{in0}', ...V, '-af', 'areverse', '-c:a', 'aac', '-b:a', '96k', '{out}'], 'mp4', 150_000)
      .catch(() => ffmpeg([{ buf: b, ext: 'mp4' }], ['-t', '8', '-i', '{in0}', ...V, '-an', '{out}'], 'mp4', 150_000)) // video sem som
    await ctx.reply.video(v, '⏪')
  }, { heavy: true })

  // ================================================================ PESQUISA
  add(['pato', 'patinho', 'duck'], 'Diversão', 'Foto aleatória de pato 🦆.', '/pato  ·  /pato fig', async (ctx, a) => out(ctx, a, await sharp(await buf((await json('https://random-d.uk/api/v2/random')).url.replace('http:', 'https:'))).resize(1000, 1000, { fit: 'inside', withoutEnlargement: true }).png().toBuffer(), '🦆 Quack!'))
  let LAUNCH = null
  add(['foguete', 'lancamento', 'spacex'], 'Pesquisa', 'Próximos lançamentos de foguetes no mundo (com contagem regressiva).', '/foguete', async ctx => {
    if (!LAUNCH || Date.now() - LAUNCH.at > 30 * 60e3) LAUNCH = { at: Date.now(), r: (await json('https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=6&mode=list&hide_recent_previous=true', 15000)).results }
    const l = LAUNCH.r.filter(x => new Date(x.net) > Date.now() - 3600e3).slice(0, 5); if (!l.length) throw E('Nenhum lançamento encontrado agora.')
    const cd = t => { const s = Math.max(0, (new Date(t) - Date.now()) / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : `${h}h ${m}min` }
    const txt = '🚀 *Próximos lançamentos*\n\n' + l.map(x => `• *${x.name}*\n  🏢 ${x.lsp_name}\n  📍 ${x.location}\n  🗓️ ${new Date(x.net).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ⏳ em ${cd(x.net)}${x.status?.abbrev === 'Go' ? ' ✅' : ''}`).join('\n\n')
    const img = l[0].image; if (img) { try { return await ctx.reply.image(await sharp(await buf(img, 15000)).resize(1000, 1000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(), txt) } catch {} }
    await ctx.reply.text(txt)
  })
  add(['megasena', 'loterias', 'resultadoloteria'], 'Pesquisa', 'Último resultado das loterias da Caixa, ou um palpite da sorte. Jogos: megasena, lotofacil, quina, lotomania, duplasena, timemania, diadesorte, maismilionaria, supersete.', '/megasena  ·  /loterias lotofacil  ·  /megasena palpite', async (ctx, a) => {
    const t = norm(a).replace(/[^a-z ]/g, ''), key = Object.keys(LOT).find(k => t.replace(/ /g, '').includes(k) || t.includes(k.slice(0, 5))) || 'megasena', [nm, q, max] = LOT[key]
    if (/palpite|sorte|gerar|jogo/.test(t)) { const nums = shuffle(Array.from({ length: max }, (_, i) => i + (key === 'lotomania' || key === 'supersete' ? 0 : 1))).slice(0, key === 'lotomania' ? 50 : q).sort((x, y) => x - y); return ctx.reply.text(`🍀 *Palpite ${nm}*\n\n${nums.map(n => '`' + String(n).padStart(2, '0') + '`').join(' ')}\n\nBoa sorte! 🤞 _(gerado aleatoriamente)_`) }
    const j = await json(`https://loteriascaixa-api.herokuapp.com/api/${key}/latest`, 15000).catch(() => { throw E('O site de resultados não respondeu. Tente de novo em instantes.') })
    const prem = (j.premiacoes || []).slice(0, 4).map(p => `• ${p.descricao}: ${p.ganhadores ? `*${p.ganhadores}* ganhador(es) – R$ ${(+p.valorPremio).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'ninguém'}`).join('\n')
    await ctx.reply.text(`🎰 *${nm} – concurso ${j.concurso}* (${j.data})\n\n${(j.dezenas || []).map(n => '`' + n + '`').join(' ')}${j.dezenas2?.length ? '\n2º sorteio: ' + j.dezenas2.map(n => '`' + n + '`').join(' ') : ''}${j.trevos?.length ? '\n🍀 Trevos: ' + j.trevos.join(' ') : ''}${j.timeCoracao ? '\n❤️ Time: ' + j.timeCoracao : ''}${j.mesSorte ? '\n📅 Mês: ' + j.mesSorte : ''}\n\n${prem}${j.acumulou ? '\n\n💰 *ACUMULOU!*' : ''}${j.valorEstimadoProximoConcurso ? `\n➡️ Próximo (${j.dataProximoConcurso}): *R$ ${(+j.valorEstimadoProximoConcurso).toLocaleString('pt-BR')}*` : ''}`)
  })
  add(['horamundo', 'fusos', 'relogiomundial'], 'Pesquisa', 'Que horas são agora em várias cidades do mundo.', '/horamundo', async ctx => {
    const now = new Date(), br = +new Date(now.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
    await ctx.reply.text('🌍 *Relógio mundial*\n\n' + CIDADES.map(([n, tz]) => { const l = new Date(now.toLocaleString('en-US', { timeZone: tz })), d = Math.round((l - br) / 3600e3), hh = l.getHours(); return `${hh >= 6 && hh < 18 ? '☀️' : '🌙'} ${n}: *${String(hh).padStart(2, '0')}:${String(l.getMinutes()).padStart(2, '0')}*${d ? ` (${d > 0 ? '+' : ''}${d}h)` : ''}` }).join('\n') + '\n\n_(diferença em relação a Brasília)_')
  })

  // ================================================================ VIDA EM NUMEROS
  const birth = a => { const d = dt(a); if (!d || !/\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2}\b/.test(a) || d > new Date()) throw E('Mande sua data de nascimento completa. Ex: */diasvivo 15/03/1995*'); return d }
  add(['diasvivo', 'vidaemnumeros', 'quantotempovivi'], 'Calculadoras', 'Sua vida em números: dias vividos, batidas do coração, respirações, próximo aniversário...', '/diasvivo 15/03/1995', async (ctx, a) => {
    const b = birth(a), now = nowBR(), ms = now - b, d = ms / 864e5, DS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
    let nx = new Date(now.getFullYear(), b.getMonth(), b.getDate()); if (nx < new Date(now.getFullYear(), now.getMonth(), now.getDate())) nx.setFullYear(now.getFullYear() + 1)
    const falta = Math.ceil((nx - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5), age = nx.getFullYear() - b.getFullYear() - (falta === 0 ? 0 : 1)
    await ctx.reply.text(`🧬 *Sua vida em números*\n🎂 Nasceu numa *${DS[b.getDay()]}-feira*`.replace('domingo-feira', 'domingo').replace('sábado-feira', 'sábado') + `\n\n📅 *${fmt(d)}* dias (${fmt(d / 7)} semanas)\n⏰ *${fmt(d * 24)}* horas\n⏱️ ${fmt(d * 1440)} minutos\n❤️ ~${fmt(d * 1440 * 75)} batidas do coração\n🌬️ ~${fmt(d * 1440 * 15)} respirações\n😴 ~${(d / 365.25 / 3).toFixed(1)} anos dormindo\n🌍 ${(d / 365.25).toFixed(2)} voltas ao redor do Sol (${fmt(d / 365.25 * 940e6)} km!)\n🌕 ~${fmt(d / 29.53)} luas cheias\n\n${falta === 0 ? '🥳 *HOJE É SEU ANIVERSÁRIO! Parabéns!*' : `🎉 Faltam *${falta} dias* para fazer ${age + 1} anos`}${Math.floor(d / 1000) !== Math.floor((d + 365) / 1000) ? `\n✨ Marco: ${fmt(Math.ceil(d / 1000) * 1000)} dias de vida em ${fmt(Math.ceil(d / 1000) * 1000 - d)} dias` : ''}`)
  })
  add(['idadeplaneta', 'planetas', 'idadeemmarte'], 'Calculadoras', 'Quantos anos você teria (e quanto pesaria) em cada planeta. Ex: data de nascimento e peso.', '/idadeplaneta 15/03/1995 70kg', async (ctx, a) => {
    const anos = /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(a) ? (nowBR() - birth(a)) / (365.25 * 864e5) : num(a.split(/\s+/)[0]); if (!(anos > 0)) throw E('Mande sua data de nascimento (ou idade). Ex: */idadeplaneta 15/03/1995 70kg*')
    const kg = +(a.match(/(\d+(?:[.,]\d+)?)\s*kg/i)?.[1] || '').replace(',', '.')
    await ctx.reply.text(`🪐 *Sua idade no Sistema Solar*${kg ? ' (e seu peso)' : ''}\n\n` + PLANETAS.map(([n, p, gr]) => `${n}: *${n.includes('Lua') ? anos.toFixed(1) : (anos / p).toFixed(p > 10 ? 2 : 1)}* anos${kg ? ` · ⚖️ ${(kg * gr).toFixed(1)} kg` : ''}`).join('\n') + `\n\n${anos / 0.2408 > 100 ? '☿️ Em Mercúrio você já é centenário! 😂' : '♂️ Em Marte você é bem mais novo 😎'}`)
  })
  add(['quantofalta', 'countdown', 'regressiva'], 'Calculadoras', 'Contagem regressiva para uma data (ou para Natal e Ano-Novo).', '/quantofalta 25/12 Natal  ·  /quantofalta 20/06/2027 Viagem', async (ctx, a) => {
    const now = nowBR(), cd = (d, n) => { let s = (d - now) / 1000; if (s < 0) return `• ${n}: já passou (${fmt(-s / 86400)} dias atrás)`; const D = Math.floor(s / 86400), H = Math.floor(s % 86400 / 3600), M = Math.floor(s % 3600 / 60); return `• *${n}*: ${D} dias, ${H}h ${M}min${D < 8 ? ' 🔥' : ''}\n  _(${d.toLocaleDateString('pt-BR', { weekday: 'long' })}, ${d.toLocaleDateString('pt-BR')})_` }
    const d = dt(a)
    if (d) { if (!/[/.-]\d{2,4}\b/.test(a.match(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/)[0].replace(/^\d{1,2}[/.-]\d{1,2}/, '')) && d < now) d.setFullYear(d.getFullYear() + 1); return ctx.reply.text('⏳ ' + cd(d, a.replace(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/, '').trim() || 'Data').slice(2)) }
    const y = now.getFullYear(), nat = new Date(y, 11, 25) < now ? new Date(y + 1, 11, 25) : new Date(y, 11, 25), sex = new Date(now); sex.setDate(now.getDate() + ((5 - now.getDay() + 7) % 7 || (now.getHours() >= 18 ? 7 : 0))); sex.setHours(18, 0, 0, 0)
    await ctx.reply.text('⏳ *Contagem regressiva*\n\n' + [cd(sex, 'Sextou (18h)'), cd(nat, 'Natal 🎄'), cd(new Date(y + 1, 0, 1), 'Ano-Novo 🎆')].join('\n') + '\n\n💡 Use */quantofalta 20/06 Viagem* para sua data.')
  })
  add(['numerologia', 'numerodestino', 'numeropessoal'], 'Diversão', 'Seu número da numerologia pelo nome (e pela data de nascimento, se mandar).', '/numerologia Maria Silva 15/03/1995', async (ctx, a) => {
    const red = n => { while (n > 9 && ![11, 22, 33].includes(n)) n = [...String(n)].reduce((x, y) => x + +y, 0); return n }
    const nm = norm(a.replace(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/, '')).replace(/[^a-z]/g, '') || norm(ctx.name).replace(/[^a-z]/g, ''); if (!nm) throw E('Mande seu nome. Ex: */numerologia Maria Silva 15/03/1995*')
    const exp = red([...nm].reduce((s, ch) => s + ((ch.charCodeAt(0) - 97) % 9 + 1), 0)), alma = red([...nm].filter(ch => 'aeiou'.includes(ch)).reduce((s, ch) => s + ((ch.charCodeAt(0) - 97) % 9 + 1), 0) || 1)
    const dm = a.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/), vida = dm ? red(red(+dm[1]) + red(+dm[2]) + red([...dm[3]].reduce((x, y) => x + +y, 0))) : null
    await ctx.reply.text(`🔮 *Numerologia*\n\n✍️ Expressão (nome): *${exp}*\n${NUMERO[exp]}\n\n💖 Alma (vogais): *${alma}*\n${NUMERO[alma]}${vida ? `\n\n🛤️ Caminho de vida: *${vida}*\n${NUMERO[vida]}` : '\n\n💡 Mande também a data de nascimento para o caminho de vida.'}\n\n_(só por diversão 😉)_`)
  })

  // ================================================================ TEXTO ESTILOSO
  add(['zalgo', 'textoamaldicoado', 'creepy'], 'Utilidades', 'T̷e̸x̵t̶o̷ amaldiçoado com símbolos "bugados" (zalgo).', '/zalgo socorro', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Escreva o texto. Ex: */zalgo socorro*'); const k = Math.random
    await ctx.reply.text([...t].map(ch => ch.trim() ? ch + Array.from({ length: 3 + Math.floor(k() * 6) }, () => String.fromCharCode(0x300 + Math.floor(k() * 0x6f))).join('') : ch).join(''))
  })
  add(['invertertexto', 'decabecaprabaixo', 'textoinvertido'], 'Utilidades', 'Escreve o texto de cabeça para baixo: ɐssᴉɯ ǝɹʇɔǝs', '/invertertexto bom dia', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Escreva o texto. Ex: */invertertexto bom dia*')
    await ctx.reply.text([...norm(t).length === t.length ? t.toLowerCase() : t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()].reverse().map(ch => UPSIDE[ch] ?? ch).join(''))
  })
  add(['aesthetic', 'vaporwave', 'espacado'], 'Utilidades', 'Texto ａｅｓｔｈｅｔｉｃ (largo, estilo vaporwave).', '/aesthetic bom dia', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Escreva o texto. Ex: */aesthetic bom dia*')
    await ctx.reply.text([...t].map(ch => { const n = ch.charCodeAt(0); return n >= 33 && n <= 126 ? String.fromCharCode(n + 0xFEE0) : ch === ' ' ? '　' : ch }).join(''))
  })
}

// ------------------------------------------------------------------ helpers dos jogos
function hslRgb(h, s, l) { const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) }; return [f(0), f(8), f(4)] }
function forcaView(s) { return '```\n' + HANG[Math.min(6, s.miss.length)] + '\n```\n' + `🏷️ Dica: *${s.cat}* (${s.word.replace(/-/g, '').length} letras)\n\n` + [...s.word].map(ch => s.hit.has(ch) ? (ch === '-' ? '-' : ch.toUpperCase()) : '_').join(' ') + (s.miss.length ? `\n\n❌ ${s.miss.join(' ')}  (${6 - s.miss.length} vidas)` : '') }

function maze(n) {
  const R = Math.random, wall = Array.from({ length: n * n }, () => [1, 1, 1, 1]), seen = new Uint8Array(n * n), st = [0]; seen[0] = 1 // N L S O
  const D = [[0, -1, 0, 2], [1, 0, 1, 3], [0, 1, 2, 0], [-1, 0, 3, 1]]
  while (st.length) { const c = st.at(-1), x = c % n, y = (c / n) | 0, nb = D.filter(([dx, dy]) => { const X = x + dx, Y = y + dy; return X >= 0 && Y >= 0 && X < n && Y < n && !seen[Y * n + X] }); if (!nb.length) { st.pop(); continue } const [dx, dy, w, o] = nb[Math.floor(R() * nb.length)], nx = (y + dy) * n + x + dx; wall[c][w] = 0; wall[nx][o] = 0; seen[nx] = 1; st.push(nx) }
  const prev = new Int32Array(n * n).fill(-1), q = [0]; prev[0] = 0
  while (q.length) { const c = q.shift(), x = c % n, y = (c / n) | 0; D.forEach(([dx, dy, w]) => { const nx = (y + dy) * n + x + dx; if (!wall[c][w] && prev[nx] < 0) { prev[nx] = c; q.push(nx) } }) }
  const path = []; for (let c = n * n - 1; c !== 0; c = prev[c]) path.push(c); path.push(0)
  return { n, wall, path: path.reverse() }
}
function mazeSvg({ n, wall, path }, sol) {
  const S = 1000, m = 40, c = (S - 2 * m) / n, X = i => m + (i % n) * c, Y = i => m + ((i / n) | 0) * c
  let d = ''; wall.forEach((w, i) => { const x = X(i), y = Y(i); if (w[0] && i !== 0) d += `M${x} ${y}h${c}`; if (w[3]) d += `M${x} ${y}v${c}`; if ((i / n | 0) === n - 1 && w[2] && i !== n * n - 1) d += `M${x} ${y + c}h${c}`; if (i % n === n - 1 && w[1]) d += `M${x + c} ${y}v${c}` })
  const p = sol ? `<polyline points="${path.map(i => `${X(i) + c / 2},${Y(i) + c / 2}`).join(' ')}" fill="none" stroke="#ff3b5c" stroke-width="${Math.max(3, c / 3)}" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>` : ''
  return `<svg width="${S}" height="${S}" xmlns="http://www.w3.org/2000/svg"><rect width="${S}" height="${S}" fill="#fbfaf6"/>${p}<path d="${d}" stroke="#1d2433" stroke-width="${Math.max(3, c / 7)}" stroke-linecap="round" fill="none"/><circle cx="${X(0) + c / 2}" cy="${m - 14}" r="12" fill="#22c55e"/><circle cx="${X(n * n - 1) + c / 2}" cy="${S - m + 14}" r="12" fill="#ef4444"/></svg>`
}

function sudoku(holes) {
  const g = new Array(81).fill(0), ok = (b, i, v) => { const r = (i / 9) | 0, c = i % 9, br = r - r % 3, bc = c - c % 3; for (let k = 0; k < 9; k++) if (b[r * 9 + k] === v || b[k * 9 + c] === v || b[(br + ((k / 3) | 0)) * 9 + bc + k % 3] === v) return false; return true }
  const fill = i => { if (i === 81) return true; for (const v of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])) if (ok(g, i, v)) { g[i] = v; if (fill(i + 1)) return true; g[i] = 0 } return false }
  fill(0)
  const count = (b, lim) => { const i = b.indexOf(0); if (i < 0) return 1; let n = 0; for (let v = 1; v <= 9 && n < lim; v++) if (ok(b, i, v)) { b[i] = v; n += count(b, lim - n); b[i] = 0 } return n }
  const puz = [...g]; let removed = 0
  for (const i of shuffle([...Array(81).keys()])) { if (removed >= holes) break; const v = puz[i]; puz[i] = 0; if (count([...puz], 2) === 1) removed++; else puz[i] = v }
  return { puz, sol: g }
}
function sudokuSvg(puz, sol) {
  const S = 990, m = 45, c = (S - 2 * m) / 9; let g = ''
  for (let i = 0; i < 81; i++) { const x = m + (i % 9) * c, y = m + ((i / 9) | 0) * c, v = puz[i] || (sol && sol[i]); if (((i / 27 | 0) + ((i % 9) / 3 | 0)) % 2) g += `<rect x="${x}" y="${y}" width="${c}" height="${c}" fill="#eef3ff"/>`; if (v) g += `<text x="${x + c / 2}" y="${y + c * 0.7}" font-size="${c * 0.58}" text-anchor="middle" font-family="${FONT}" font-weight="${puz[i] ? 'bold' : 'normal'}" fill="${puz[i] ? '#1d2433' : '#2563eb'}">${v}</text>` }
  for (let k = 0; k <= 9; k++) { const w = k % 3 ? 2 : 6, p = m + k * c; g += `<line x1="${m}" y1="${p}" x2="${S - m}" y2="${p}" stroke="#1d2433" stroke-width="${w}"/><line x1="${p}" y1="${m}" x2="${p}" y2="${S - m}" stroke="#1d2433" stroke-width="${w}"/>` }
  return `<svg width="${S}" height="${S}" xmlns="http://www.w3.org/2000/svg"><rect width="${S}" height="${S}" fill="#fff"/>${g}</svg>`
}

function caca(words, n) {
  const g = Array.from({ length: n }, () => Array(n).fill('')), D = [[1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [1, -1], [-1, -1], [-1, 1]], placed = []
  for (const w of [...words].sort((a, b) => b.length - a.length)) {
    if (w.length > n) continue
    for (let t = 0; t < 300; t++) { const [dx, dy] = D[Math.floor(Math.random() * (t < 150 ? 3 : 8))], x = Math.floor(Math.random() * n), y = Math.floor(Math.random() * n), ex = x + dx * (w.length - 1), ey = y + dy * (w.length - 1)
      if (ex < 0 || ey < 0 || ex >= n || ey >= n) continue
      if ([...w].every((ch, k) => !g[y + dy * k][x + dx * k] || g[y + dy * k][x + dx * k] === ch)) { [...w].forEach((ch, k) => { g[y + dy * k][x + dx * k] = ch }); placed.push({ w, x, y, ex, ey }); break } }
  }
  const AZ = 'AAABCDEEEFGHIIJLMNOOOPQRSSTUUVXZ'; for (const r of g) for (let i = 0; i < n; i++) if (!r[i]) r[i] = AZ[Math.floor(Math.random() * AZ.length)]
  return { g, n, placed }
}
function cacaSvg({ g, n, placed }, sol) {
  const c = 64, m = 40, W = m * 2 + c * n, cols = 3, rows = Math.ceil(placed.length / cols), H = W + 40 + rows * 54
  let s = ''
  if (sol) placed.forEach((p, i) => { s += `<line x1="${m + p.x * c + c / 2}" y1="${m + p.y * c + c / 2}" x2="${m + p.ex * c + c / 2}" y2="${m + p.ey * c + c / 2}" stroke="${hsl(i * 47, 80, 60)}" stroke-width="${c * 0.7}" stroke-linecap="round" opacity=".45"/>` })
  g.forEach((r, y) => r.forEach((ch, x) => { s += `<text x="${m + x * c + c / 2}" y="${m + y * c + c * 0.7}" font-size="${c * 0.55}" text-anchor="middle" font-family="${MONO}" font-weight="bold" fill="#1d2433">${ch}</text>` }))
  placed.forEach((p, i) => { s += `<text x="${m + (i % cols) * ((W - 2 * m) / cols)}" y="${W + 30 + Math.floor(i / cols) * 54}" font-size="34" font-family="${FONT}" fill="#334">${sol ? '✔ ' : '□ '}${p.w}</text>` })
  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="#fffdf5"/><rect x="${m - 10}" y="${m - 10}" width="${c * n + 20}" height="${c * n + 20}" rx="16" fill="none" stroke="#c9b98a" stroke-width="4"/>${s}</svg>`
}
