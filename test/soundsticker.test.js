import test from 'node:test'
import assert from 'node:assert'
import { proto } from 'baileys'
import { sendSoundSticker } from '../src/media/soundsticker.js'

test('figurinha com som: vai no campo 134 -> 1 -> 26 -> 26, sem stickerMessage solto', async () => {
  let sent
  const sock = {
    user: { id: '5511999999999@s.whatsapp.net' },
    waUploadToServer: async () => ({ mediaUrl: 'https://mmg.whatsapp.net/x', directPath: '/v/x' }),
    relayMessage: async (jid, content) => { sent = content }
  }
  const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8X' + 'x'.repeat(200)), ogg = Buffer.alloc(70_000, 7)
  await sendSoundSticker(sock, '5511888888888@s.whatsapp.net', { webp, ogg, seconds: 3 })
  const bytes = Buffer.from(proto.Message.encode(sent).finish())
  assert.equal(bytes[0], 0xb2); assert.equal(bytes[1], 0x08) // so o campo 134
  const back = proto.Message.decode(bytes)
  assert.equal(back.stickerMessage, null)
  const st = back.audioStickerMessage.message.stickerMessage
  assert.ok(st.isAnimated)
  assert.equal(st.audioMessage.seconds, 3)
  assert.equal(st.audioMessage.streamingSidecar.length, 20) // 2 blocos de 64 KiB x 10 bytes
  assert.ok(sent.stickerMessage) // continua visivel para o Baileys marcar mediatype=sticker
  // mensagens normais nao mudam
  const n = Buffer.from(proto.Message.encode({ stickerMessage: { url: 'a' } }).finish())
  assert.equal(n[0], 0xd2)
})
