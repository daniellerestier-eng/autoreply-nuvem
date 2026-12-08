// IA GRATIS, sem chave: ja vem funcionando.
//  - Imagem nova: FLUX.1 schnell (Hugging Face) -> reserva Pollinations
//  - Editar/estilo de foto: FLUX.1 Kontext (Hugging Face)
//  - Tirar fundo: BiRefNet (Hugging Face, licenca MIT)
//  - Voz: Microsoft Edge (pt-BR neural)   - Audio->texto: Whisper large v3 (Hugging Face)
//  - Texto (resumo/traducao): Pollinations
// Um token gratis do Hugging Face (opcional) aumenta a cota diaria.
import { ffmpeg } from './ffmpeg.js'

const SPACES = {
  flux: 'black-forest-labs-flux-1-schnell.hf.space',
  kontext: 'black-forest-labs-flux-1-kontext-dev.hf.space',
  birefnet: 'zhengpeng7-birefnet-demo.hf.space',
  whisper: 'hf-audio-whisper-large-v3.hf.space'
}
const UA = { 'User-Agent': 'AutoReply-Nuvem/2' }

const QUOTA = 'A IA grátis de texto atingiu o limite deste servidor por agora 😅 Tente mais tarde. Para IA sem limite, coloque uma chave da DeepSeek ou do Gemini (grátis) em Comandos.'
class FreeError extends Error { constructor(m) { super(m); this.userMsg = m } }

export class Free {
  constructor(getToken = () => '', log) { this.getToken = getToken; this.log = log }
  h(extra = {}) { const t = this.getToken(); return { ...UA, ...(t ? { Authorization: `Bearer ${t}` } : {}), ...extra } }

  // --------------------------------------------------------------- cliente Gradio
  async upload(host, buf, name, mime) {
    const fd = new FormData(); fd.append('files', new Blob([buf], { type: mime }), name)
    const r = await fetch(`https://${host}/gradio_api/upload`, { method: 'POST', headers: this.h(), body: fd, signal: AbortSignal.timeout(60_000) })
    if (!r.ok) throw new Error(`upload HTTP ${r.status}`)
    return { path: (await r.json())[0], meta: { _type: 'gradio.FileData' } }
  }
  /** Disjuntor: IA que acabou de falhar por cota fica fora por alguns minutos (pula direto para a reserva, sem esperar). */
  async gradio(host, endpoint, data, ms = 150_000) {
    this.down ||= {}
    if (this.down[host] > Date.now()) throw new Error('IA grátis no limite (aguardando cota)')
    try { return await this.gradioOnce(host, endpoint, data, ms) } catch (e) {
      if (e instanceof FreeError || e.busy) { this.down[host] = Date.now() + (this.getToken() ? 120_000 : 600_000); throw e }
      await new Promise(ok => setTimeout(ok, 1500))
      try { return await this.gradioOnce(host, endpoint, data, ms) } // 2a tentativa (espaco acordando)
      catch (e2) { this.down[host] = Date.now() + 120_000; throw e2 }
    }
  }
  async gradioOnce(host, endpoint, data, ms) {
    const r = await fetch(`https://${host}/gradio_api/call/${endpoint}`, { method: 'POST', headers: this.h({ 'Content-Type': 'application/json' }), body: JSON.stringify({ data }), signal: AbortSignal.timeout(30_000) })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const { event_id } = await r.json()
    const s = await (await fetch(`https://${host}/gradio_api/call/${endpoint}/${event_id}`, { headers: this.h(), signal: AbortSignal.timeout(ms) })).text()
    const ev = [...s.matchAll(/event: (\w+)\ndata: (.*)/g)].pop()
    if (!ev || ev[1] !== 'complete') {
      const msg = ev?.[2] && ev[2] !== 'null' ? ev[2] : ''
      if (/quota|exceeded|GPU/i.test(msg)) throw new FreeError('A cota grátis de IA de hoje acabou. Tente mais tarde, ou coloque um token grátis do Hugging Face em Comandos.')
      throw Object.assign(new Error('IA grátis ocupada/limite ' + msg.slice(0, 120)), { busy: true })
    }
    return JSON.parse(ev[2])
  }
  async file(f) {
    const u = f?.url || (f?.path && `https://${f.host}/gradio_api/file=${f.path}`)
    const r = await fetch(u, { headers: this.h(), signal: AbortSignal.timeout(60_000) })
    if (!r.ok) throw new Error('download HTTP ' + r.status)
    return Buffer.from(await r.arrayBuffer())
  }

  // --------------------------------------------------------------- imagem
  async generate(prompt) {
    try {
      const out = await this.gradio(SPACES.flux, 'infer', [prompt, 0, true, 1024, 1024, 4])
      return await this.file(out[0])
    } catch (e) {
      if (e instanceof FreeError) throw e
      this.log?.warn('FLUX grátis falhou, usando reserva: ' + e.message)
      return this.pollinations(prompt)
    }
  }
  async pollinations(prompt) {
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 900))}?width=1024&height=1024&model=flux&seed=${Math.floor(Math.random() * 1e6)}`, { headers: UA, signal: AbortSignal.timeout(120_000) })
      if (r.ok && (r.headers.get('content-type') || '').startsWith('image/')) return Buffer.from(await r.arrayBuffer())
      await new Promise(ok => setTimeout(ok, 11_000))
    }
    throw new FreeError('Os geradores grátis estão lotados agora. Tente de novo em 1 minuto.')
  }
  async edit(buf, instruction) {
    const img = await this.upload(SPACES.kontext, buf, 'foto.jpg', 'image/jpeg')
    const out = await this.gradio(SPACES.kontext, 'infer', [img, instruction, 0, true, 2.5, 24], 200_000)
    return this.file(out[0])
  }
  async removeBg(buf) {
    const img = await this.upload(SPACES.birefnet, buf, 'foto.jpg', 'image/jpeg')
    const out = await this.gradio(SPACES.birefnet, 'image', [img, '1024x1024', 'BiRefNet'])
    const pair = Array.isArray(out[0]) ? out[0] : out
    const rgba = pair.find(x => /png/i.test(x?.orig_name || x?.path || '')) ? pair[pair.length - 1] : pair[pair.length - 1]
    return this.file(rgba)
  }

  // --------------------------------------------------------------- audio
  async transcribe(buf, mime = 'audio/ogg') {
    const ext = /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'ogg'
    const f = await this.upload(SPACES.whisper, buf, 'audio.' + ext, mime.split(';')[0])
    const out = await this.gradio(SPACES.whisper, 'transcribe', [f, 'transcribe'])
    return String(out[0] || '').trim() || null
  }
  async speak(text, voice = 'pt-BR-FranciscaNeural') {
    const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts')
    const tts = new MsEdgeTTS()
    await tts.setMetadata(/^[a-z]{2}-[A-Z]{2}-/.test(voice) ? voice : 'pt-BR-FranciscaNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.toStream(String(text).slice(0, 2000))
    const chunks = []; for await (const c of audioStream) chunks.push(c)
    try { tts.close() } catch {}
    const mp3 = Buffer.concat(chunks)
    if (mp3.length < 500) throw new Error('voz grátis não respondeu')
    return ffmpeg([{ buf: mp3, ext: 'mp3' }], ['-i', '{in0}', '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1', '{out}'], 'ogg')
  }

  // --------------------------------------------------------------- texto
  /** Fila: uma chamada por vez, com intervalo minimo (a IA gratis limita por IP). */
  text(system, user) {
    const run = () => this.textNow(system, user)
    const p = (Free.q || Promise.resolve()).then(run, run)
    Free.q = p.catch(() => {}).then(() => new Promise(ok => setTimeout(ok, 1200)))
    return p
  }
  async textNow(system, user) {
    if (Free.textDown > Date.now()) throw new FreeError(QUOTA)
    const messages = [{ role: 'system', content: system }, { role: 'user', content: String(user).slice(0, 12_000) }]
    const t0 = Date.now()
    for (const model of ['openai-fast', 'openai-fast', 'openai', 'openai-fast']) {
      if (Date.now() - t0 > 45_000) break
      let wait = 2500
      try {
        const r = await fetch('https://text.pollinations.ai/openai', { method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages }), signal: AbortSignal.timeout(model === 'openai' ? 50_000 : 25_000) })
        if (r.ok) { const j = await r.json(); const t = j.choices?.[0]?.message?.content?.trim(); if (t) return t }
        if (r.status === 402) { Free.textDown = Date.now() + 15 * 60_000; throw new FreeError(QUOTA) }
        if (r.status === 429) wait = Math.min(15_000, (+r.headers.get('retry-after') || 6) * 1000)
        this.log?.warn?.(`IA de texto ${model}: HTTP ${r.status}`)
      } catch (e) { if (e instanceof FreeError) throw e; this.log?.warn?.(`IA de texto ${model}: ${e.message}`) }
      await new Promise(ok => setTimeout(ok, wait))
    }
    throw new FreeError('A IA de texto grátis está lotada agora. Tente em 1 minuto.')
  }
}

export const VOICES = { francisca: 'pt-BR-FranciscaNeural', antonio: 'pt-BR-AntonioNeural', thalita: 'pt-BR-ThalitaMultilingualNeural' }
