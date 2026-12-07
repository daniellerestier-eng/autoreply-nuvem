// So roda se houver Redis local (REDIS_TEST_URL).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openKv, useKvAuthState } from '../src/kv.js'

const url = process.env.REDIS_TEST_URL
test('login do WhatsApp salvo no Redis volta igual (com Buffers)', { skip: !url }, async () => {
  process.env.REDIS_URL = url
  const kv = await openKv()
  await kv.del('arn:auth')
  const a = await useKvAuthState(kv)
  await a.saveCreds()
  await a.state.keys.set({ 'pre-key': { 1: { public: Buffer.from([1, 2, 3]), private: Buffer.from([4]) } }, session: { 'x.0': Buffer.from('abc') } })
  const b = await useKvAuthState(kv)
  assert.deepEqual(b.state.creds.noiseKey.public, a.state.creds.noiseKey.public)
  const pk = await b.state.keys.get('pre-key', ['1', '2'])
  assert.ok(Buffer.isBuffer(pk['1'].public)); assert.deepEqual([...pk['1'].public], [1, 2, 3]); assert.equal(pk['2'], undefined)
  await b.state.keys.set({ 'pre-key': { 1: null } })
  assert.deepEqual(await b.state.keys.get('pre-key', ['1']), {})
  await kv.del('arn:auth'); await kv.quit()
})
