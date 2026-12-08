import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BotDb } from '../src/store.js'
import { Config } from '../src/config.js'
import { Commands } from '../src/commands.js'
import { WhatsApp } from '../src/wa.js'

function setup(media = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arw-'))
  const cfg = new Config(dir); cfg.update({ media })
  const db = new BotDb(dir), log = { info() {}, warn() {}, error() {} }
  const cmds = new Commands({ cfg, db, studio: { ready: () => true }, ai: { c: cfg.data }, engine: {}, log })
  const wa = new WhatsApp({ dir, db, log, getSettings: () => cfg.data.settings, getMedia: () => cfg.data.media, auth: {} })
  const sent = []; let n = 0
  wa.sock = { sendMessage: async (jid, content, opts) => { sent.push({ jid, content, quoted: !!opts?.quoted }); return { key: { id: 'BOT' + n++ } } }, readMessages: async () => {}, presenceSubscribe: async () => {}, sendPresenceUpdate: async () => {} }
  wa.state = 'open'; wa.me = { id: '5524999990000@s.whatsapp.net', name: 'Dono' }
  const funnel = []
  wa.onMessage = async m => funnel.push(m)
  wa.onCommand = ctx => cmds.handle(ctx, true)
  const msg = (text, { fromMe = true, jid = '5511977776666@s.whatsapp.net', id = 'M' + Math.random() } = {}) =>
    wa.onUpsert({ key: { remoteJid: jid, fromMe, id }, message: { conversation: text }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: 'Amigo' })
  return { wa, sent, funnel, msg, cfg }
}

test('dono manda comando na conversa com amigo: resposta sai nessa conversa', async () => {
  const { sent, msg } = setup()
  await msg('/sorteio pizza, sushi')
  const txt = sent.find(s => s.content.text)
  assert.equal(txt.jid, '5511977776666@s.whatsapp.net')
  assert.match(txt.content.text, /Sorteado: \*(pizza|sushi)\*/)
  assert.ok(txt.quoted)
  assert.ok(sent.some(s => s.content.react?.text === '✅'))
})
test('dono em grupo tambem funciona; conversa normal do dono nao dispara nada', async () => {
  const { sent, msg, funnel } = setup()
  await msg('/ping', { jid: '1203630@g.us' })
  assert.ok(sent.some(s => s.jid === '1203630@g.us' && /Pong/.test(s.content.text || '')))
  const before = sent.length
  await msg('oi tudo bem?')
  assert.equal(sent.length, before); assert.equal(funnel.length, 0)
})
test('dono pode usar /status (admin) e apagar o comando', async () => {
  const { sent, msg } = setup({ ownerDelete: true })
  await msg('/status')
  assert.ok(sent.some(s => /Hoje/.test(s.content.text || '')))
  assert.ok(sent.some(s => s.content.delete))
})
test('desligado nas configuracoes: comando do dono ignorado', async () => {
  const { sent, msg } = setup({ ownerCommands: false })
  await msg('/ping'); assert.equal(sent.length, 0)
})
test('cliente manda comando: responde; mensagem do robo nao vira loop', async () => {
  const { sent, msg, wa } = setup()
  await msg('/ping', { fromMe: false })
  assert.ok(sent.some(s => /Pong/.test(s.content.text || '')))
  wa.botSent.set('ECO', Date.now()); const k = sent.length
  await msg('/ping', { id: 'ECO' }); assert.equal(sent.length, k)
})
