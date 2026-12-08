// "Estudio" de IA: editar/gerar imagem, tirar fundo, ler documentos, falar (voz).
// Usa a chave propria de midia (Comandos) ou, se vazia, a mesma chave da IA da conversa.
import sharp from 'sharp'
import { chromaKey } from './sticker.js'
import { ffmpeg } from './ffmpeg.js'

const G = 'https://generativelanguage.googleapis.com/v1beta/models/'
const b64 = buf => Buffer.from(buf).toString('base64')

async function req(url, opts, ms = 90_000) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(ms) })
  if (!r.ok) {
    const t = (await r.text()).slice(0, 300)
    if (r.status === 429) throw new Error('Limite da chave atingido (muitos pedidos). Tente daqui a pouco.')
    if (r.status === 401 || r.status === 403) throw new Error('Chave recusada pela IA. Confira a chave em Comandos.')
    throw new Error(`HTTP ${r.status}: ${t}`)
  }
  return r
}
const json = (url, body, headers, ms) => req(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }, ms).then(r => r.json())

export const STYLES = {
  cartoon: 'a colorful cartoon illustration with bold outlines and flat vibrant colors',
  anime: 'a high quality anime illustration, clean line art, cel shading, expressive eyes',
  pintura: 'a classic oil painting with visible brush strokes and rich warm lighting',
  aquarela: 'a soft watercolor painting on textured paper',
  '3d': 'a cute 3D animated movie character render, soft studio lighting, high detail',
  pixel: 'detailed 16-bit pixel art with a limited retro palette',
  hq: 'a comic book panel with halftone dots, bold ink lines and dramatic colors',
  lapis: 'a detailed pencil sketch drawing on white paper',
  neon: 'a cyberpunk neon artwork with glowing pink and cyan lights at night',
  lego: 'a scene built from toy plastic bricks, studio photo',
  sticker: 'a die-cut sticker illustration with a thick white border, vector style'
}

export class Studio {
  constructor(getCfg, log) { this.getCfg = getCfg; this.log = log }
  get m() { return this.getCfg().media || {} }
  get ai() { return this.getCfg().ai || {} }
  /** Qual provedor/chave usar para imagem e voz. */
  cred() {
    const m = this.m, a = this.ai
    if (m.imageKey) return { p: m.imageProvider === 'openai' ? 'openai' : 'gemini', key: m.imageKey }
    if (a.apiKey && (a.provider === 'gemini' || a.provider === 'openai')) return { p: a.provider, key: a.apiKey }
    return null
  }
  ready() { return !!this.cred() }
  need() { const c = this.cred(); if (!c) throw new Error('Para usar a IA de imagem/voz, coloque uma chave do Gemini ou ChatGPT em Comandos.'); return c }

  // ------------------------------------------------------------------ imagem
  async geminiImage(key, parts) {
    const model = this.m.imageModel || 'gemini-2.5-flash-image'
    const j = await json(`${G}${model}:generateContent`, { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'] } }, { 'x-goog-api-key': key })
    const p = j.candidates?.[0]?.content?.parts?.find(x => x.inlineData || x.inline_data)
    const d = p?.inlineData || p?.inline_data
    if (!d) throw new Error(j.candidates?.[0]?.finishReason === 'SAFETY' || j.promptFeedback?.blockReason ? 'A IA recusou essa imagem (conteúdo bloqueado).' : 'A IA não devolveu imagem. Tente descrever de outro jeito.')
    return Buffer.from(d.data, 'base64')
  }
  async openaiImage(key, prompt, image, transparent = false) {
    const model = this.m.imageModel || 'gpt-image-1'
    if (!image) {
      const j = await json('https://api.openai.com/v1/images/generations', { model, prompt, size: '1024x1024', quality: 'medium', ...(transparent ? { background: 'transparent' } : {}) }, { Authorization: `Bearer ${key}` }, 120_000)
      return Buffer.from(j.data[0].b64_json, 'base64')
    }
    const fd = new FormData()
    fd.append('model', model); fd.append('prompt', prompt); fd.append('size', '1024x1024'); fd.append('quality', 'medium')
    if (transparent) fd.append('background', 'transparent')
    fd.append('image[]', new Blob([await sharp(image).png().toBuffer()], { type: 'image/png' }), 'image.png')
    const r = await req('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd }, 120_000)
    return Buffer.from((await r.json()).data[0].b64_json, 'base64')
  }
  /** Gera imagem a partir de texto. */
  async generate(prompt) {
    const c = this.need()
    if (c.p === 'openai') return this.openaiImage(c.key, prompt)
    return this.geminiImage(c.key, [{ text: 'Generate an image: ' + prompt }])
  }
  /** Edita uma foto seguindo a instrucao. */
  async edit(buf, instruction) {
    const c = this.need()
    const jpg = await sharp(buf).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer()
    if (c.p === 'openai') return this.openaiImage(c.key, instruction, jpg)
    return this.geminiImage(c.key, [{ text: instruction }, { inline_data: { mime_type: 'image/jpeg', data: b64(jpg) } }])
  }
  /** Foto -> estilo (cartoon, anime...). */
  stylize(buf, style) {
    const s = STYLES[style] || style
    return this.edit(buf, `Transform this photo into ${s}. Keep the same subject, pose, composition and recognizable features. No text, no watermark.`)
  }
  /** Meme: imagem engracada com legenda em portugues. */
  meme(idea) {
    return this.generate(`A funny meme image in Brazilian internet humor style about: "${idea}". Include a short, punchy caption in Brazilian Portuguese in bold white Impact-style letters with black outline. Square format, high quality, expressive.`)
  }
  /** Remove o fundo: remove.bg (se tiver chave) > OpenAI transparente > Gemini fundo verde + recorte. */
  async removeBg(buf) {
    const m = this.m
    if (m.removeBgKey) {
      const fd = new FormData()
      fd.append('image_file', new Blob([await sharp(buf).rotate().jpeg({ quality: 92 }).toBuffer()], { type: 'image/jpeg' }), 'foto.jpg'); fd.append('size', 'auto')
      const r = await req('https://api.remove.bg/v1.0/removebg', { method: 'POST', headers: { 'X-Api-Key': m.removeBgKey }, body: fd })
      return Buffer.from(await r.arrayBuffer())
    }
    const c = this.need()
    if (c.p === 'openai') return this.openaiImage(c.key, 'Keep the main subject exactly as it is and remove the background completely (transparent).', buf, true)
    const green = await this.edit(buf, 'Keep the main subject EXACTLY as it is (same shape, colors, details, framing). Replace the entire background with a flat solid pure green color #00FF00. No shadows, no gradient, no other objects.')
    return sharp(await chromaKey(green)).trim({ threshold: 1 }).png().toBuffer()
  }

  // ------------------------------------------------------------------ documentos
  /** Le PDF / imagem / texto e responde a pergunta (ou resume). */
  async read(buf, mime, question) {
    const a = this.ai
    const c = this.cred() || (a.apiKey ? { p: a.provider, key: a.apiKey } : null)
    if (!c) throw new Error('Ligue a IA (aba IA) para ler documentos.')
    const ask = question?.trim()
      ? `Responda em português do Brasil, de forma clara e curta (formato WhatsApp, use *negrito* e listas com •), com base no documento: ${question}`
      : 'Resuma este documento em português do Brasil para WhatsApp: comece com 1 linha dizendo o que é, depois os pontos principais em tópicos com •, depois valores/datas/prazos importantes se houver. Use *negrito* com moderação. Máximo 1200 caracteres.'
    const isText = /^text\/|json|csv|xml/.test(mime)
    if (c.p === 'gemini') {
      const part = isText ? { text: '\n\nDOCUMENTO:\n' + Buffer.from(buf).toString('utf8').slice(0, 200_000) } : { inline_data: { mime_type: mime, data: b64(buf) } }
      const model = (a.provider === 'gemini' && a.model) || 'gemini-2.5-flash'
      const j = await json(`${G}${model}:generateContent`, { contents: [{ role: 'user', parts: [{ text: ask }, part] }] }, { 'x-goog-api-key': c.key })
      return j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim()
    }
    if (c.p === 'openai') {
      const content = [{ type: 'text', text: ask }]
      if (isText) content.push({ type: 'text', text: Buffer.from(buf).toString('utf8').slice(0, 150_000) })
      else if (mime.startsWith('image/')) content.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${b64(buf)}` } })
      else content.push({ type: 'file', file: { filename: 'documento.pdf', file_data: `data:${mime};base64,${b64(buf)}` } })
      const j = await json('https://api.openai.com/v1/chat/completions', { model: 'gpt-4o-mini', messages: [{ role: 'user', content }] }, { Authorization: `Bearer ${c.key}` })
      return j.choices?.[0]?.message?.content?.trim()
    }
    throw new Error('Para ler documentos use Gemini ou ChatGPT.')
  }

  // ------------------------------------------------------------------ voz
  /** Texto -> audio de voz do WhatsApp (OGG/Opus). */
  async speak(text, voice) {
    const c = this.need()
    const t = String(text).slice(0, 1500)
    if (c.p === 'openai') {
      const r = await req('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.key}` },
        body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: voice || this.m.voice || 'nova', input: t, response_format: 'opus', instructions: 'Fale em português do Brasil, natural e simpático.' }) })
      return Buffer.from(await r.arrayBuffer())
    }
    const j = await json(`${G}gemini-2.5-flash-preview-tts:generateContent`, {
      contents: [{ parts: [{ text: 'Diga em português do Brasil, com tom natural e simpático: ' + t }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || this.m.voice || 'Kore' } } } }
    }, { 'x-goog-api-key': c.key })
    const d = j.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData
    if (!d) throw new Error('A IA não gerou o áudio.')
    const rate = +(String(d.mimeType).match(/rate=(\d+)/)?.[1] || 24000)
    return ffmpeg([{ buf: Buffer.from(d.data, 'base64'), ext: 'pcm' }], ['-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', '{in0}', '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '{out}'], 'ogg')
  }
}
