// "Estudio" de IA: editar/gerar imagem, tirar fundo, ler documentos, falar (voz).
// Usa a chave propria de midia (Comandos) ou, se vazia, a mesma chave da IA da conversa.
import { localTranscribe } from './whisper.js'
import sharp from 'sharp'
import { cfImage } from './cf.js'
import { chromaKey } from './sticker.js'
import { ffmpeg } from './ffmpeg.js'
import { Free, VOICES } from './free.js'
import { localRemoveBg } from './localbg.js'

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

/** Markdown da IA -> formatacao do WhatsApp (*negrito*, _italico_, sem # de titulo). */
export const waFmt = t => typeof t !== 'string' ? t : t
  .replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/__(.+?)__/g, '_$1_')
  .replace(/^#{1,6}\s*(.+)$/gm, '*$1*').replace(/^\s*[-*]\s+/gm, '• ').replace(/\*\*/g, '*').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()

export class Studio {
  constructor(getCfg, log) { this.getCfg = getCfg; this.log = log; this.free = new Free(() => this.m.hfToken || '', log) }
  /** Gratis primeiro; se falhar (ou se o dono colocou chave so de imagem), usa a chave paga. */
  async chain(freeFn, keyFn) {
    const c = this.cred(), keyFirst = !!this.m.imageKey && c
    const order = keyFirst ? [keyFn, freeFn] : [freeFn, c ? keyFn : null]
    let err
    for (const fn of order.filter(Boolean)) { try { return await fn() } catch (e) { err = e; this.log?.warn('IA: ' + e.message) } }
    if (!err.userMsg) err.userMsg = 'As IAs grátis de imagem estão no limite agora (cota por hora). Tente em alguns minutos. Para usar muito mais: coloque um token grátis do Hugging Face em Comandos.'
    throw err
  }
  get m() { return this.getCfg().media || {} }
  get ai() { return this.getCfg().ai || {} }
  /** Qual provedor/chave usar para imagem e voz. */
  cred() {
    const m = this.m, a = this.ai
    if (m.imageKey) return { p: m.imageProvider === 'openai' ? 'openai' : 'gemini', key: m.imageKey }
    if (a.apiKey && (a.provider === 'gemini' || a.provider === 'openai')) return { p: a.provider, key: a.apiKey }
    return null
  }
  /** Chave DeepSeek: a do menu Comandos ou a da IA das conversas (se o provedor for DeepSeek). */
  dsKey() { return this.m.deepseekKey || (this.ai.provider === 'deepseek' && this.ai.apiKey) || '' }
  /** DeepSeek (texto e visao): modelo deepseek-flash, formato OpenAI. */
  async ds(messages, ms = 60_000, extra = {}) {
    const j = await json('https://api.deepseek.com/chat/completions', { model: this.m.deepseekModel || 'deepseek-flash', messages, stream: false, ...extra }, { Authorization: `Bearer ${this.dsKey()}` }, ms)
    return j.choices?.[0]?.message?.content?.trim() || ''
  }
  /** Ve uma imagem e responde (DeepSeek visao > Gemini/ChatGPT). */
  async see(buf, question) {
    const jpg = await sharp(buf, { animated: false }).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer()
    const q = question?.trim() || 'Descreva esta imagem em português do Brasil para WhatsApp: o que aparece, detalhes interessantes e, se tiver texto, transcreva. Máx. 10 linhas.'
    if (this.dsKey()) {
      try { return await this.ds([{ role: 'system', content: 'Responda sempre em português do Brasil, formato WhatsApp (*negrito*, listas com •), direto.' }, { role: 'user', content: [{ type: 'text', text: q }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64(jpg) } }] }]) }
      catch (e) { this.log?.warn('DeepSeek visão falhou: ' + e.message); if (!this.cred()) throw e }
    }
    if (!this.cred()) throw Object.assign(new Error(), { userMsg: 'Para eu enxergar fotos, coloque uma chave da DeepSeek ou do Gemini (grátis) em Comandos. 😉' })
    return this.read(jpg, 'image/jpeg', q)
  }
  /** Melhora o pedido de imagem (DeepSeek escreve um prompt em ingles detalhado). */
  async betterPrompt(p, kind = 'image') {
    if (!this.dsKey()) return p
    try {
      const r = await this.ds([{ role: 'system', content: kind === 'edit' ? 'Rewrite the user\'s photo-edit request as ONE clear English instruction for an image-editing model (max 40 words). Output only the instruction.' : 'Rewrite the user\'s idea as ONE vivid English prompt for a text-to-image model: subject, style, lighting, composition, quality (max 70 words). Keep any text to be written in the image in its original language, in quotes. Output only the prompt.' }, { role: 'user', content: p }], 20_000)
      return r && r.length < 900 ? r.replace(/^["']|["']$/g, '') : p
    } catch (e) { this.log?.warn('DeepSeek prompt: ' + e.message); return p }
  }
  /** Cloudflare Workers AI (FLUX.2, cota gratis diaria). */
  cf() { const m = this.m; return m.cfAccount && m.cfToken ? { acct: m.cfAccount.trim(), token: m.cfToken.trim() } : null }
  /** Tenta o Cloudflare primeiro (melhor qualidade gratis); se a cota do dia acabou, pula por 1 h. */
  async viaCf(prompt, opts) {
    const c = this.cf(); if (!c || this.cfDown > Date.now()) return null
    try { return await cfImage(c, prompt, opts) } catch (e) { this.log?.warn(e.message); if (e.quota) this.cfDown = Date.now() + 3600_000; return null }
  }
  ready() { return true } // as gratis ja vem prontas
  hasKey() { return !!this.cred() }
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
  async generate(prompt, size) {
    prompt = await this.betterPrompt(prompt)
    const cf = await this.viaCf(prompt, { size }); if (cf) return cf
    return this.chain(() => this.free.generate(prompt), () => {
      const c = this.need()
      return c.p === 'openai' ? this.openaiImage(c.key, prompt) : this.geminiImage(c.key, [{ text: 'Generate an image: ' + prompt }])
    })
  }
  /** Edita uma foto seguindo a instrucao. */
  async edit(buf, instruction) {
    const jpg = await sharp(buf).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer()
    if (!/^Transform this photo/.test(instruction)) instruction = await this.betterPrompt(instruction, 'edit')
    const cf = await this.viaCf(instruction, { image: jpg }); if (cf) return cf
    return this.chain(() => this.free.edit(jpg, instruction), () => {
      const c = this.need()
      return c.p === 'openai' ? this.openaiImage(c.key, instruction, jpg) : this.geminiImage(c.key, [{ text: instruction }, { inline_data: { mime_type: 'image/jpeg', data: b64(jpg) } }])
    })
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
    const jpg = await sharp(buf).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer()
    try { return await this.free.removeBg(jpg) } catch (e) { this.log?.warn('BiRefNet grátis falhou: ' + e.message) }
    try { return await localRemoveBg(jpg) } catch (e) { this.log?.warn('recorte local falhou: ' + e.message); if (!m.removeBgKey && !this.cred()) throw e }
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
    const c = this.cred() || (a.apiKey && a.enabled !== false ? { p: a.provider, key: a.apiKey } : null)
    const ask = question?.trim()
      ? `Responda em português do Brasil, de forma clara e curta (formato WhatsApp, use *negrito* e listas com •), com base no documento: ${question}`
      : 'Resuma este documento em português do Brasil para WhatsApp: comece com 1 linha dizendo o que é, depois os pontos principais em tópicos com •, depois valores/datas/prazos importantes se houver. Use *negrito* com moderação. Máximo 1200 caracteres.'
    if (mime.startsWith('image/') && this.dsKey()) return this.see(buf, ask)
    if (!c || c.p === 'deepseek') { // gratis: extrai o texto do PDF e resume com a IA gratis
      let txt = ''
      if (/^text\/|json|csv|xml/.test(mime)) txt = Buffer.from(buf).toString('utf8')
      else if (/pdf/.test(mime)) { const { extractText, getDocumentProxy } = await import('unpdf'); const pdf = await getDocumentProxy(new Uint8Array(buf)); txt = (await extractText(pdf, { mergePages: true })).text }
      else throw Object.assign(new Error(), { userMsg: 'Para ler fotos e prints coloque uma chave da DeepSeek ou do Gemini (grátis) em Comandos. PDF e texto eu já leio sem chave! 😉' })
      if (!txt.trim()) throw Object.assign(new Error(), { userMsg: 'Esse PDF não tem texto (parece escaneado). Para ler PDF escaneado coloque uma chave do Gemini na aba IA.' })
      if (this.dsKey()) return this.ds([{ role: 'system', content: 'Você resume documentos para WhatsApp em português do Brasil.' }, { role: 'user', content: ask + '\n\nDOCUMENTO:\n' + txt.slice(0, 200_000) }], 90_000)
      return this.free.text('Você resume documentos para WhatsApp em português do Brasil.', ask + '\n\nDOCUMENTO:\n' + txt.slice(0, 11_000))
    }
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

  /** Audio -> texto: chave da IA (se tiver) ou Whisper gratis. */
  /** Audio -> texto: chave da IA > Cloudflare Whisper > Gemini > Whisper NO SERVIDOR (sem cota) > Whisper online gratis. */
  async transcribe(ai, buf, mime = 'audio/ogg') {
    const tries = []
    if (ai.isConfigured()) tries.push(['IA', () => ai.transcribe(buf, mime)])
    const cf = this.cf?.()
    if (cf && !(this.cfDown > Date.now())) tries.push(['Cloudflare Whisper', async () => {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cf.acct}/ai/run/@cf/openai/whisper-large-v3-turbo`, { method: 'POST', headers: { Authorization: 'Bearer ' + cf.token, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60_000), body: JSON.stringify({ audio: buf.toString('base64'), language: 'pt' }) })
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + JSON.stringify(j.errors || '').slice(0, 120)); return j.result?.text
    }])
    const gk = this.m.imageKey && (this.m.imageProvider || 'gemini') === 'gemini' ? this.m.imageKey : ''
    if (gk) tries.push(['Gemini', async () => {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gk }, signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Transcreva este áudio exatamente como foi falado (português do Brasil). Responda só com a transcrição.' }, { inline_data: { mime_type: mime.split(';')[0], data: buf.toString('base64') } }] }] }) })
      return (await r.json()).candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim()
    }])
    tries.push(['Whisper local', () => localTranscribe(buf)])
    tries.push(['Whisper grátis', () => this.free.transcribe(buf, mime)])
    for (const [name, fn] of tries) {
      try { const t = String((await fn()) || '').trim(); if (t) return t } catch (e) { this.log?.warn(name + ' falhou: ' + e.message) }
    }
    return null
  }
  /** Texto com a IA do dono ou a gratis. */
  /** Texto: chave da IA (se tiver) -> chave Gemini das imagens (se tiver) -> IA gratis. */
  async text(ai, system, user) { return waFmt(await this.textRaw(ai, system, user)) }
  async textRaw(ai, system, user) {
    // DeepSeek primeiro (modelo rapido, ate 90 s): respostas longas como cardapio/roteiro nao estouram o tempo
    if (this.dsKey()) { try { const r = await this.ds([{ role: 'system', content: system }, { role: 'user', content: String(user).slice(0, 100_000) }], 90_000); if (r) return r } catch (e) { this.log?.warn('DeepSeek falhou: ' + e.message) } }
    if ((ai.hasKey?.() || ai.isConfigured()) && !(this.ai?.provider === 'deepseek' && this.dsKey())) { try { const r = await ai.raw(system, user); if (r) return r.trim() } catch (e) { this.log?.warn('IA (chave) falhou: ' + e.message) } }
    const gk = this.m.imageKey && (this.m.imageProvider || 'gemini') === 'gemini' ? this.m.imageKey : ''
    if (gk) {
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gk }, signal: AbortSignal.timeout(40_000),
          body: JSON.stringify({ system_instruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: String(user).slice(0, 30_000) }] }] }) })
        const t = (await r.json()).candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim(); if (t) return t
      } catch (e) { this.log?.warn('Gemini (chave de imagem) falhou: ' + e.message) }
    }
    return this.free.text(system, user)
  }

  // ------------------------------------------------------------------ voz
  /** Texto -> audio de voz do WhatsApp (OGG/Opus). */
  async speak(text, voice) {
    const v = voice || this.m.voice || ''
    if (!this.m.imageKey || /^pt-|Neural$/.test(v) || VOICES[v.toLowerCase()]) {
      try { return await this.free.speak(text, VOICES[v.toLowerCase()] || (/Neural$/.test(v) ? v : 'pt-BR-FranciscaNeural')) } catch (e) { this.log?.warn('voz grátis falhou: ' + e.message); if (!this.cred()) throw e }
    }
    const c = this.need()
    const t = String(text).slice(0, 1500)
    if (c.p === 'openai') {
      const r = await req('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.key}` },
        body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: /^[a-z]+$/.test(v) && !VOICES[v] ? v : 'nova', input: t, response_format: 'opus', instructions: 'Fale em português do Brasil, natural e simpático.' }) })
      return Buffer.from(await r.arrayBuffer())
    }
    const j = await json(`${G}gemini-2.5-flash-preview-tts:generateContent`, {
      contents: [{ parts: [{ text: 'Diga em português do Brasil, com tom natural e simpático: ' + t }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: /^[A-Z][a-z]+$/.test(v) ? v : 'Kore' } } } }
    }, { 'x-goog-api-key': c.key })
    const d = j.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData
    if (!d) throw new Error('A IA não gerou o áudio.')
    const rate = +(String(d.mimeType).match(/rate=(\d+)/)?.[1] || 24000)
    return ffmpeg([{ buf: Buffer.from(d.data, 'base64'), ext: 'pcm' }], ['-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', '{in0}', '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '{out}'], 'ogg')
  }
}
