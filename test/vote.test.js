// O voto (SHA-256 da opcao, como Buffer OU Uint8Array) vira o nome certo e avanca o funil.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { WhatsApp } from '../src/wa.js'

for (const kind of ['Buffer', 'Uint8Array']) test(`voto como ${kind} é reconhecido`, async () => {
  const db = { poll: () => ({ chatKey: '55@s.whatsapp.net', flowId: 'f1', stepId: 's1', options: ['Quero comprar', 'Tirar dúvida'], message: '{}' }) }
  const wa = new WhatsApp({ dir: '/tmp', db, log: { info() {}, warn() {}, error() {} }, getSettings: () => ({}), auth: {} })
  let got = null
  wa.onVote = async (k, info, sel) => { got = sel }
  const h = crypto.createHash('sha256').update('Tirar dúvida').digest()
  const opt = kind === 'Buffer' ? h : new Uint8Array(h)
  await wa.onPollUpdate({ key: { id: 'p1' }, update: { pollUpdates: [{ vote: { selectedOptions: [opt] } }] } })
  assert.deepEqual(got, ['Tirar dúvida'])
})
