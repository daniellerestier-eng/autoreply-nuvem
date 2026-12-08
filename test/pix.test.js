import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BotDb } from '../src/store.js'
import { Config } from '../src/config.js'
import { Commands } from '../src/commands.js'
import { Pix, brCode, crc, normKey, parseValue } from '../src/pix.js'

function setup(pix = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pix-'))
  const cfg = new Config(dir); cfg.update({ media: { dailyLimit: 0 }, pix: { key: '+5524999998888', name: 'Loja Teste', city: 'Volta Redonda', ...pix } })
  const log = { info() {}, warn() {}, error() {} }, db = new BotDb(dir)
  const sent = []
  const cmds = new Commands({ cfg, db, studio: { ready: () => false }, ai: { c: cfg.data }, engine: {}, log })
  cmds.pix = new Pix({ cfg, db, log, send: async (k, c) => { sent.push([k, c]); return true }, ownerKey: () => 'dono@s.whatsapp.net' })
  const run = async (text, { phone = '5511999990000', owner = false, image = null } = {}) => {
    const out = []
    const ctx = { chatKey: phone + '@s.whatsapp.net', phone, text, name: 'Ana', owner, react() {}, quoted: null, targets: [],
      media: image ? { kind: 'image', download: async () => image } : null,
      reply: { text: async t => out.push(['text', t]), image: async (b, cap) => out.push(['image', b, cap]) } }
    await cmds.handle(ctx, true); return out
  }
  return { cmds, run, cfg, sent }
}

test('BR Code bate com o exemplo oficial do Banco Central', () => {
  assert.equal(brCode({ key: '123e4567-e12b-12d1-a456-426655440000', name: 'Fulano de Tal', city: 'BRASILIA' }),
    '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D')
  const c = brCode({ key: 'x@y.com', name: 'José Ação', city: 'São Paulo', amount: 12.5, txid: 'AB-12' })
  assert.match(c, /540512\.50/); assert.equal(c.slice(-4), crc(c.slice(0, -4)))
})
test('chave e valor', () => {
  assert.equal(normKey('(24) 99999-8888'), '+5524999998888')
  assert.equal(normKey('529.982.247-25'), '52998224725')
  assert.equal(parseValue('R$ 1.234,56'), 1234.56); assert.equal(parseValue('25,9 pizza'), 25.9)
})
test('/pix com chave: QR + copia e cola; /paguei avisa o dono; /aprovar manda a mensagem', async () => {
  const { run, sent, cmds } = setup()
  const out = await run('/pix 25,90 pizza grande')
  assert.equal(out[0][0], 'image'); assert.match(out[0][2], /R\$ 25,90/); assert.match(out[1][1], /^000201.*6304[0-9A-F]{4}$/)
  const id = cmds.pix.list[0].id
  await run('/paguei', { image: Buffer.from('x') })
  assert.equal(cmds.pix.list[0].status, 'waiting')
  assert.equal(sent[0][0], 'dono@s.whatsapp.net'); assert.ok(sent[0][1].image); assert.match(sent[0][1].caption, new RegExp('/aprovar ' + id))
  assert.match((await run('/aprovar ' + id + ' sai em 30 min', { owner: true }))[0][1], /aprovado/)
  assert.equal(cmds.pix.list[0].status, 'paid'); assert.match(sent[1][1].text, /Pagamento aprovado.*\n[\s\S]*sai em 30 min/)
  assert.match((await run('/vendas', { owner: true }))[0][1], /25,90/)
})
test('cliente nao aprova; /cobrar manda para o numero', async () => {
  const { run, sent } = setup()
  assert.match((await run('/aprovar ABC'))[0][1], /administradores/)
  const out = await run('/cobrar 24988887777 50 mensalidade', { owner: true })
  assert.equal(sent[0][0], '5524988887777@s.whatsapp.net'); assert.ok(sent[0][1].image); assert.match(out.at(-1)[1], /enviada/)
})
test('gateway Mercado Pago: cria e confirma sozinho', async () => {
  const { cmds, run, sent } = setup({ mode: 'gateway', gateway: 'mercadopago', token: 'APP_USR-x', email: 'a@b.c' })
  const real = globalThis.fetch; let paid = false
  globalThis.fetch = async (url, o) => {
    if (o?.method === 'POST') return new Response(JSON.stringify({ id: 77, status: 'pending', point_of_interaction: { transaction_data: { qr_code: '00020126MP', qr_code_base64: Buffer.from('png').toString('base64') } } }), { status: 201 })
    return new Response(JSON.stringify({ id: 77, status: paid ? 'approved' : 'pending' }))
  }
  try {
    const out = await run('/pix 10 corte')
    assert.equal(out[1][1], '00020126MP'); assert.equal(cmds.pix.list[0].gid, '77')
    await cmds.pix.tick(); assert.equal(cmds.pix.list[0].status, 'pending')
    paid = true; await cmds.pix.tick()
    assert.equal(cmds.pix.list[0].status, 'paid'); assert.ok(sent.some(([, c]) => /aprovado/.test(c.text || '')))
  } finally { globalThis.fetch = real; clearInterval(cmds.pix.timer) }
})
