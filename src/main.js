// AutoReply Nuvem - responde no WhatsApp 24h, sem o celular ligado.
import './live.js' // primeiro: atualizacao rapida no Render
import './watchdog.js' // reinicia sozinho se travar
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { makeLog } from './log.js'
import { BotDb } from './store.js'
import { Config } from './config.js'
import { Ai } from './ai.js'
import { Engine } from './engine.js'
import { Lines } from './lines.js'
import { Commands } from './commands.js'
import { Pix } from './pix.js'
import { CallMusic } from './callmusic.js'
import { Broadcast } from './broadcast.js'
import { Repeat } from './repeat.js'
import { Shop } from './shop.js'
import { whisperFiles } from './media/whisper.js'
import { createRequire } from 'node:module'
const hasMod = m => { try { createRequire(import.meta.url).resolve(m); return true } catch { return false } }
import { Studio } from './media/studio.js'
import { startHttp } from './server.js'
import { openKv } from './kv.js'
import { makeMigrate, importInto } from './migrate.js'

const VERSION = '3.14.0'
const DATA = path.resolve(process.env.DATA_DIR || './data')
fs.mkdirSync(DATA, { recursive: true })
const log = makeLog()
const kv = await openKv(log).catch(e => { log.error('Redis indisponível: ' + e.message); return null })
// servidor novo: na 1a vez puxa tudo do servidor antigo (login do WhatsApp, banco, configuracao)
if (kv && process.env.MIGRATE_FROM && process.env.MIGRATE_CODE && !(await kv.get('arn:imported'))) {
  for (let i = 1; i <= 30; i++) {
    try {
      const r = await (await fetch(process.env.MIGRATE_FROM.replace(/\/$/, '') + '/api/migrate/export?code=' + encodeURIComponent(process.env.MIGRATE_CODE), { signal: AbortSignal.timeout(120_000) })).json()
      if (!r.ok) throw new Error(r.error)
      const n = await importInto(kv, r.data); await kv.set('arn:imported', String(Date.now()))
      log.info(`🚚 Mudança concluída: ${n} chaves recebidas do servidor antigo`); break
    } catch (e) { log.warn(`🚚 buscar dados do servidor antigo (${i}): ${e.message}`); if (/inválido/.test(e.message)) break; await new Promise(r => setTimeout(r, 10_000)) }
  }
}

// Senha (token): variavel TOKEN > salva > (sem senha: o primeiro app que conectar cria - /api/claim)
const tokenFile = path.join(DATA, 'token.txt')
let token = process.env.TOKEN || (kv ? await kv.get('arn:token') : (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : null)) || null
const newToken = () => crypto.randomBytes(9).toString('base64url')
const saveToken = async t => { token = t; if (kv) await kv.set('arn:token', t); else fs.writeFileSync(tokenFile, t, { mode: 0o600 }) }
// Servidor proprio (instalador): cria a senha na hora, como antes.
// No Render nunca cria sozinha: a pessoa cria no 1o acesso (mesmo se o Redis demorar).
if (!token && !kv && !process.env.CLAIM && !process.env.RENDER) await saveToken(newToken())
if (token && !process.env.TOKEN) log.info('Painel protegido por senha. Esqueceu? Render → Environment → TOKEN = nova senha')

const db = new BotDb(DATA, kv && { client: kv, key: 'arn:db', raw: await kv.get('arn:db') })
const cfg = new Config(DATA, kv && { client: kv, key: 'arn:config', raw: await kv.get('arn:config') })
const ai = new Ai(() => cfg.data, db, log)
const studio = new Studio(() => cfg.data, log)
let lines, commands

// Transporte: mensagens de teste ficam no simulador; o resto vai pelo numero certo do WhatsApp.
const testOut = new Map()
const transport = {
  send: async (chatKey, text) => { const t = testOut.get(chatKey); if (chatKey.startsWith('test:')) { t?.push({ type: 'text', text }); return true } return lines.route(chatKey).send(chatKey, text) },
  sendPoll: async (chatKey, title, options, multi, meta) => {
    if (chatKey.startsWith('test:')) { testOut.get(chatKey)?.push({ type: 'poll', title, options, multi }); return true }
    return lines.route(chatKey).sendPoll(chatKey, title, options, multi, meta)
  }
}
const engine = new Engine({ cfg, db, ai, log, transport })
engine.testOut = testOut
engine.lineEnabled = id => lines.enabled(id)
commands = new Commands({ cfg, db, studio, ai, engine, log })

lines = new Lines({ kv, dir: DATA, db, cfg, log, wire: wa => {
  wa.onMessage = async m => {
    if (m.isGroup) return
    log.info(`📩 ${wa.lineId !== 'main' ? '[' + (lines.defs().find(d => d.id === wa.lineId)?.name || wa.lineId) + '] ' : ''}${m.name || m.chatKey}: ${m.text.slice(0, 80)}`)
    await engine.handle(m)
  }
  wa.onVote = (chatKey, info, selected) => engine.handleVote(chatKey, info, selected)
  wa.onCommand = ctx => commands.handle(ctx, !!cfg.data.botEnabled && lines.enabled(wa.lineId))
  // musica na ligacao: o motor roda no numero escolhido (/ligacao numero) - padrao o principal
  wa.onOpen = sock => { if (wa.lineId === (cfg.data.callLine || 'main') && commands.callmusic) commands.callmusic.attach(sock).catch(() => {}) }
  wa.transcribe = (buf, mime) => ai.isConfigured() || cfg.data.media?.freeTranscribe !== false ? studio.transcribe(ai, buf, mime) : null
} })
const migrate = await makeMigrate({ kv, lines, log })
if (migrate.moved) log.info('🚚 Este servidor virou ponte para o servidor novo: ' + (migrate.moved.url || '(aguardando endereço)'))
else lines.startAll()
const wa = lines.main() || { state: 'ponte', me: null } // ponte: sem WhatsApp aqui
commands.pix = new Pix({ cfg, db, log,
  send: async (k, content) => { if (k.startsWith('test:')) { testOut.get(k)?.push(content.image ? { type: 'image', caption: content.caption } : { type: 'text', text: content.text }); return true } return lines.route(k).sendRaw(k, content) },
  ownerKey: () => lines.main()?.me?.id || '' })
commands.pix.watch()
commands.broadcast = new Broadcast({ db, lines, log })
commands.repeat = new Repeat({ db, lines, log, cfg, kv, dataDir: DATA })
commands.shop = new Shop({ db, log, lines, pix: commands.pix })
commands.repeat.shop = commands.shop
// musica na ligacao: o motor so sobe se estiver ligado (/ligacao on), a cada conexao do numero principal
commands.callmusic = new CallMusic({ db, log, dataDir: DATA })
commands.sockOf = () => (lines.get(cfg.data.callLine || 'main') || lines.main())?.sock
commands.callLine = { get: () => cfg.data.callLine || 'main', set: id => { cfg.data.callLine = id; cfg.s.flush() }, list: () => lines.status() }
for (const l of lines.map.values()) if (l.state === 'open' && l.sock && l.lineId === (cfg.data.callLine || 'main')) commands.callmusic.attach(l.sock).catch(() => {})
if (hasMod('onnxruntime-node')) setTimeout(() => whisperFiles().then(() => log.info('🎙️ Transcrição local pronta (sem limite)')).catch(e => log.warn('modelo de voz: ' + e.message)), 20_000).unref?.()

startHttp({ migrate, port: +(process.env.PORT || 80), getToken: () => token, claim: async () => { if (token) return null; const t = newToken(); await saveToken(t); log.info('Senha criada pelo app'); return t }, wa, lines, cfg, db, engine, commands, studio, log, version: VERSION })

// Render gratis dorme sem visitas: o proprio servidor se visita a cada 10 min.
const PUBLIC = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL
if (PUBLIC) setInterval(() => fetch(PUBLIC + '/health').catch(() => {}), 10 * 60_000).unref()

const bye = (code = 0) => { try { const st = db.d.callMusic; if (st) { st.pending = 0; st.inCall = 0 } db.s.flush(); cfg.s.flush() } catch {} setTimeout(() => process.exit(code), 1500) }
commands.restart = () => bye(1) // reinicio rapido (ex.: liberar a memoria do motor de chamadas)
commands.callmusic.onDead = () => { if (process.uptime() > 90) { log.warn('📞 reiniciando para recarregar o motor de chamadas'); bye(1) } }
process.on('SIGTERM', () => bye()); process.on('SIGINT', () => bye())
process.on('unhandledRejection', e => { log.error('erro: ' + (e?.message || e)); if (/Aborted\(|memory access out of bounds|RuntimeError: unreachable/.test(String(e?.message || e))) globalThis.__callDead?.(String(e?.message || e)) })
log.info(`AutoReply Nuvem v${VERSION} iniciado. Dados em ${DATA}`)
