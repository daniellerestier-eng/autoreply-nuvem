// Figurinha com som nativa do WhatsApp (toca ao tocar no icone de som).
// Formato (Baileys 7.1 ja conhece os campos):
//   Message.audioStickerMessage(134) -> FutureProofMessage.message(1) -> stickerMessage(26) -> audioMessage(26)
// O audio precisa de streamingSidecar (HMAC de cada bloco de 64 KiB do arquivo cifrado).
// Referencia do formato: github.com/coelhobugado/whatsapp-figurinhas-com-som (MIT).
import crypto from 'node:crypto'
import { proto, getMediaKeys, prepareWAMessageMedia, generateWAMessageFromContent } from 'baileys'

const MARK = Symbol.for('autoreply.soundSticker')
const CHUNK = 64 * 1024

let patched = false
/** O Baileys escolhe mediatype="sticker" olhando o stickerMessage do topo; no fio ele nao pode ir junto. */
function patchEncoder() {
  if (patched) return
  const orig = proto.Message.encode
  proto.Message.encode = function encode(message, writer) {
    if (message?.[MARK]) { const { stickerMessage, ...rest } = message; return orig.call(proto.Message, rest, writer) }
    return orig.call(proto.Message, message, writer)
  }
  patched = true
}

/** streamingSidecar do audio (refaz a cifragem com a mesma mediaKey e confere o hash). */
async function sidecar(audio, mediaKey, fileEncSha256) {
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio')
  const c = crypto.createCipheriv('aes-256-cbc', cipherKey, iv)
  const enc = Buffer.concat([c.update(audio), c.final()])
  const mac = crypto.createHmac('sha256', macKey).update(iv).update(enc).digest().subarray(0, 10)
  const hash = crypto.createHash('sha256').update(enc).update(mac).digest()
  if (!hash.equals(Buffer.from(fileEncSha256))) throw new Error('hash do áudio não confere')
  const parts = []
  for (let o = 0; o < enc.length; o += CHUNK) {
    const prev = o === 0 ? iv : enc.subarray(o - 16, o)
    parts.push(crypto.createHmac('sha256', macKey).update(prev).update(enc.subarray(o, o + CHUNK)).digest().subarray(0, 10))
  }
  return Buffer.concat(parts)
}

/** Envia figurinha animada (webp) + audio ogg/opus como UMA figurinha com som. */
export async function sendSoundSticker(sock, jid, { webp, ogg, seconds, quoted }) {
  patchEncoder()
  const up = { upload: sock.waUploadToServer, mediaUploadTimeoutMs: 60_000 }
  const [vis, snd] = await Promise.all([
    prepareWAMessageMedia({ sticker: webp, isAnimated: true, width: 512, height: 512 }, up),
    prepareWAMessageMedia({ audio: ogg, mimetype: 'audio/ogg; codecs=opus', seconds: Math.max(1, Math.ceil(seconds)) }, up)
  ])
  const audioMessage = snd.audioMessage
  audioMessage.streamingSidecar = await sidecar(ogg, audioMessage.mediaKey, audioMessage.fileEncSha256)
  audioMessage.seconds = Math.max(1, Math.ceil(seconds))
  const msg = generateWAMessageFromContent(jid, vis, { userJid: sock.user.id, quoted })
  const content = msg.message
  content.stickerMessage.isAnimated = true
  content.audioStickerMessage = { message: { stickerMessage: { ...content.stickerMessage, audioMessage } } }
  content[MARK] = true
  await sock.relayMessage(jid, content, { messageId: msg.key.id })
  return msg.key.id
}
