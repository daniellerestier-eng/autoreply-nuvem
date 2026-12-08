import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { BotDb } from '../src/store.js'
import { Config } from '../src/config.js'
import { Commands } from '../src/commands.js'
import { addExif } from '../src/media/sticker.js'

function setup(media = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arc-'))
  const cfg = new Config(dir); cfg.update({ media })
  const log = { info() {}, warn() {}, error() {} }
  const cmds = new Commands({ cfg, db: new BotDb(dir), studio: { ready: () => false }, ai: { c: cfg.data }, engine: {}, log })
  const run = async (text, file, phone = '5511999990000') => {
    const out = []
    const ctx = { chatKey: phone + '@s.whatsapp.net', phone, text, name: 'Ana', react() {}, quoted: null,
      media: file ? { kind: 'image', download: async () => file } : null,
      reply: { text: async t => out.push(['text', t]), sticker: async b => out.push(['sticker', b]), image: async b => out.push(['image', b]) } }
    return { handled: await cmds.handle(ctx), out }
  }
  return { cmds, run, cfg }
}
const photo = () => sharp({ create: { width: 300, height: 200, channels: 3, background: '#e33' } }).jpeg().toBuffer()

test('/fig com foto vira figurinha 512 com nome do pacote', async () => {
  const { run } = setup({ pack: 'Loja X' })
  const { handled, out } = await run('/fig bom dia', await photo())
  assert.ok(handled); assert.equal(out[0][0], 'sticker')
  const m = await sharp(out[0][1]).metadata()
  assert.equal(m.width, 512); assert.equal(m.height, 512); assert.ok(m.exif)
  assert.ok(out[0][1].includes(Buffer.from('Loja X')))
})
test('sinonimos, acento e prefixos', async () => {
  const { run } = setup()
  for (const t of ['/s', '!fig', '.figurinha', '/STICKER']) assert.equal((await run(t, await photo())).out[0][0], 'sticker', t)
  assert.equal((await run('/mangá', await photo())).out[0][0], 'text') // anime sem chave: explica
})
test('sem foto explica como usar; texto comum nao e comando', async () => {
  const { run } = setup()
  const r = await run('/fig')
  assert.match(r.out[0][1], /foto, vídeo ou GIF/)
  assert.equal((await run('oi tudo bem')).handled, false)
  assert.equal((await run('/naoexiste')).handled, false)
})
test('/menu lista comandos; admin escondido para cliente', async () => {
  const { run } = setup({ admins: '5511888887777' })
  const r = await run('/menu')
  assert.match(r.out[0][1], /\/figurinha/); assert.doesNotMatch(r.out[0][1], /\/reiniciar/)
  assert.match((await run('/status')).out[0][1], /administradores/)
  assert.match((await run('/status', null, '5511888887777')).out[0][1], /Hoje/)
})
test('so administradores e comandos desligados', async () => {
  const { run, cfg } = setup({ who: 'admins', admins: '5511888887777' })
  assert.equal((await run('/menu')).out.length, 0)
  cfg.update({ media: { enabled: false } })
  assert.equal((await run('/menu', null, '5511888887777')).handled, false)
})
test('EXIF valido em webp simples', async () => {
  const w = await sharp({ create: { width: 512, height: 512, channels: 4, background: '#0f0f' } }).webp().toBuffer()
  const e = addExif(w, { pack: 'P', author: 'A' })
  assert.equal(e.toString('ascii', 12, 16), 'VP8X'); assert.equal(e.readUInt32LE(4), e.length - 8)
  assert.ok((await sharp(e).metadata()).width === 512)
})
