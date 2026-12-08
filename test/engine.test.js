import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BotDb } from '../src/store.js'
import { Config } from '../src/config.js'
import { Ai } from '../src/ai.js'
import { Engine } from '../src/engine.js'

const flow = {
  id: 'f1', name: 'Atendimento', enabled: true, trigger: 'first', keywords: '', welcome: 'Olá, {primeiro_nome}! 👋',
  pollMode: 'native', repeatHours: 24, final: 'Obrigado! Suas respostas:\n{respostas}',
  steps: [
    { id: 's1', type: 'poll', text: 'O que você procura?', key: 'interesse', multi: false, options: [{ text: 'Comprar', reply: 'Ótimo!' }, { text: 'Dúvida' }, { text: 'Falar com atendente', human: true }] },
    { id: 's2', type: 'question', text: 'Qual seu e-mail?', key: 'email', validation: 'email', options: [] },
    { id: 's3', type: 'poll', text: 'Quais produtos?', key: 'produtos', multi: true, options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }] }
  ]
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arn-'))
  const log = { info() {}, warn() {}, error() {} }
  const db = new BotDb(dir); const cfg = new Config(dir)
  cfg.update({ flows: [flow], settings: { typingDelayMs: 0 } })
  const out = []
  const transport = {
    send: async (k, t) => { out.push({ k, type: 'text', t }); return true },
    sendPoll: async (k, title, options, multi, meta) => { out.push({ k, type: 'poll', title, options, multi, meta }); return true }
  }
  const engine = new Engine({ cfg, db, ai: new Ai(() => cfg.data, db, log), log, transport })
  const msg = async text => { await engine.handle({ chatKey: '5511999@s.whatsapp.net', name: 'Maria Silva', phone: '5511999', text }); await engine.drain() }
  return { engine, db, cfg, out, msg }
}

test('primeira mensagem: boas-vindas + ENQUETE nativa', async () => {
  const { out, msg, engine } = setup()
  await msg('oi')
  assert.equal(out[0].t, 'Olá, Maria! 👋')
  assert.equal(out[1].type, 'poll')
  assert.deepEqual(out[1].options, ['Comprar', 'Dúvida', 'Falar com atendente'])
  assert.equal(out[1].multi, false)
  engine.stop()
})

test('voto na enquete avança, pergunta valida e-mail, enquete múltipla e final com respostas', async () => {
  const { out, msg, engine, db } = setup()
  await msg('oi')
  const poll = out[1]
  await engine.handleVote('5511999@s.whatsapp.net', { ...poll.meta, options: poll.options }, ['Comprar'])
  await engine.drain()
  assert.equal(out[2].t, 'Ótimo!')
  assert.equal(out[3].t, 'Qual seu e-mail?\n_(ex: nome@email.com)_')
  await msg('não sei')
  assert.match(out[4].t, /e-mail parece inválido/)
  await msg('Maria@Email.com')
  assert.equal(out[5].type, 'poll'); assert.equal(out[5].multi, true)
  await msg('1 e 3')
  const fin = out.at(-1).t
  assert.match(fin, /interesse\*: Comprar/); assert.match(fin, /email\*: maria@email.com/); assert.match(fin, /produtos\*: A, C/)
  assert.equal(db.d.leads.length, 1)
  assert.equal(db.session('5511999@s.whatsapp.net').status, 'done')
  engine.stop()
})

test('não repete a conversa dentro do intervalo e repete depois de liberar', async () => {
  const { out, msg, engine, db } = setup()
  await msg('oi'); await msg('cancelar')
  const n = out.length
  await msg('oi de novo')
  assert.equal(out.length, n, 'não deveria reiniciar')
  db.clearRuns('f1')
  await msg('oi')
  assert.equal(out.at(-1).type, 'poll')
  engine.stop()
})

test('atendente humano pausa o robô', async () => {
  const { out, msg, engine, db } = setup()
  await msg('quero falar com atendente')
  assert.match(out[0].t, /atendente vai continuar/)
  assert.ok(db.isPaused('5511999@s.whatsapp.net'))
  const n = out.length
  await msg('oi?')
  assert.equal(out.length, n)
  engine.stop()
})

test('robô desligado não responde; resposta em texto "2" também funciona', async () => {
  const { out, msg, engine, cfg } = setup()
  cfg.update({ botEnabled: false }); await msg('oi'); assert.equal(out.length, 0)
  cfg.update({ botEnabled: true }); await msg('oi')
  await new Promise(r => setTimeout(r, 10))
  engine.db.session('5511999@s.whatsapp.net').updatedAt -= 10_000
  await msg('2')
  assert.equal(out.at(-1).t, 'Qual seu e-mail?\n_(ex: nome@email.com)_')
  engine.stop()
})

test('voto antigo (outra etapa) é ignorado', async () => {
  const { out, msg, engine } = setup()
  await msg('oi')
  await engine.handleVote('5511999@s.whatsapp.net', { flowId: 'f1', stepId: 's3', options: ['A', 'B', 'C'] }, ['A'])
  await engine.drain()
  assert.equal(out.length, 2)
  engine.stop()
})

test('áudio (sem transcrição) também inicia a conversa', async () => {
  const { out, engine } = setup()
  await engine.handle({ chatKey: '5511999@s.whatsapp.net', name: 'Maria', phone: '', text: '🎤 [áudio]', media: 'audio' })
  await engine.drain()
  assert.equal(out[0].t, 'Olá, Maria! 👋'); assert.equal(out[1].type, 'poll')
  engine.stop()
})

test('áudio transcrito responde a enquete ("quero comprar")', async () => {
  const { out, engine, msg } = setup()
  await msg('oi')
  engine.db.session('5511999@s.whatsapp.net').updatedAt -= 10_000
  await msg('ah eu quero comprar')
  assert.equal(out.at(-1).t, 'Qual seu e-mail?\n_(ex: nome@email.com)_')
  engine.stop()
})

test('reiniciar para todos: quem estava no meio volta para as boas-vindas', async () => {
  const { out, msg, db } = setup()
  await msg('oi')
  await msg('2') // respondeu a enquete, esta na pergunta do e-mail
  db.setPaused('5511999@s.whatsapp.net', Date.now() + 3600_000)
  db.restartAll('f1')
  out.length = 0
  await msg('oi de novo')
  assert.equal(out[0].t, 'Olá, Maria! 👋')
  assert.equal(out[1].type, 'poll')
})
