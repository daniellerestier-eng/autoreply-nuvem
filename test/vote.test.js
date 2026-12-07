// Garante que o voto decifrado e mapeado para a opcao certa (mesmo formato do Baileys).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { getAggregateVotesInPollMessage, BufferJSON } from 'baileys'

test('hash SHA256 do voto vira o nome da opção', () => {
  const message = { pollCreationMessageV3: { name: 'O que procura?', options: [{ optionName: 'Comprar' }, { optionName: 'Dúvida' }], selectableOptionsCount: 1 }, messageContextInfo: { messageSecret: crypto.randomBytes(32) } }
  const stored = JSON.parse(JSON.stringify(message, BufferJSON.replacer), BufferJSON.reviver)
  assert.ok(Buffer.isBuffer(stored.messageContextInfo.messageSecret) || stored.messageContextInfo.messageSecret instanceof Uint8Array)
  const vote = { selectedOptions: [crypto.createHash('sha256').update('Dúvida').digest()] }
  const res = getAggregateVotesInPollMessage({ message: stored, pollUpdates: [{ pollUpdateMessageKey: { remoteJid: '55@s.whatsapp.net', id: 'x' }, vote }] }, 'me')
  assert.deepEqual(res.filter(v => v.voters.length).map(v => v.name), ['Dúvida'])
})
