// AutoReply Nuvem - responde no WhatsApp 24h, sem o celular ligado.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { makeLog } from './log.js'
import { BotDb } from './store.js'
import { Config } from './config.js'
import { Ai } from './ai.js'
import { Engine } from './engine.js'
import { WhatsApp } from './wa.js'
import { startHttp } from './server.js'
import { openKv, authBackend } from './kv.js'

const VERSION = '1.3.2'
const DATA = path.resolve(process.env.DATA_DIR || './data')
fs.mkdirSync(DATA, { recursive: true })
const log = makeLog()
const kv = await openKv(log).catch(e => { log.error('Redis indisponível: ' + e.message); return null })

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
const wa = new WhatsApp({ dir: DATA, db, log, getSettings: () => cfg.data.settings, auth: authBackend(kv, DATA) })

// Transporte: mensagens de teste ficam no simulador; o resto vai para o WhatsApp.
const testOut = new Map()
const transport = {
  send: async (chatKey, text) => { const t = testOut.get(chatKey); if (chatKey.startsWith('test:')) { t?.push({ type: 'text', text }); return true } return wa.send(chatKey, text) },
  sendPoll: async (chatKey, title, options, multi, meta) => {
    if (chatKey.startsWith('test:')) { testOut.get(chatKey)?.push({ type: 'poll', title, options, multi }); return true }
    return wa.sendPoll(chatKey, title, options, multi, meta)
  }
}
const engine = new Engine({ cfg, db, ai, log, transport })
engine.testOut = testOut

wa.onMessage = async m => {
  if (m.isGroup) return
  log.info(`📩 ${m.name || m.chatKey}: ${m.text.slice(0, 80)}`)
  await engine.handle(m)
}
wa.onVote = (chatKey, info, selected) => engine.handleVote(chatKey, info, selected)
wa.transcribe = (buf, mime) => ai.isConfigured() ? ai.transcribe(buf, mime) : null

startHttp({ port: +(process.env.PORT || 80), getToken: () => token, claim: async () => { if (token) return null; const t = newToken(); await saveToken(t); log.info('Senha criada pelo app'); return t }, wa, cfg, db, engine, log, version: VERSION })
wa.start().catch(e => { log.error('Falha ao iniciar WhatsApp: ' + e.message); process.exit(1) })

// Render gratis dorme sem visitas: o proprio servidor se visita a cada 10 min.
const PUBLIC = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL
if (PUBLIC) setInterval(() => fetch(PUBLIC + '/health').catch(() => {}), 10 * 60_000).unref()

const bye = () => { try { db.s.flush(); cfg.s.flush() } catch {} setTimeout(() => process.exit(0), 300) }
process.on('SIGTERM', bye); process.on('SIGINT', bye)
process.on('unhandledRejection', e => log.error('erro: ' + (e?.message || e)))
log.info(`AutoReply Nuvem v${VERSION} iniciado. Dados em ${DATA}`)
