// Musica na ligacao: o robo atende chamadas de voz do WhatsApp e toca uma musica (YouTube, SoundCloud,
// previa da Deezer ou um audio enviado). Motor de chamadas: vendor/wacall (WhatsApp Web VoIP em WASM, MIT).
// O motor e pesado (~400 MB): so carrega quando ligado, e se o servidor cair durante o uso ele se desliga sozinho.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'

const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux'
const run = (exe, args, ms = 120_000) => new Promise((ok, no) => {
  const p = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = ''
  const t = setTimeout(() => { p.kill('SIGKILL'); no(new Error('demorou demais')) }, ms)
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { err += d; if (err.length > 8000) err = err.slice(-4000) })
  p.on('error', e => { clearTimeout(t); no(e) })
  p.on('close', code => { clearTimeout(t); code === 0 ? ok(out) : no(new Error(err.trim().split('\n').pop() || 'falhou (' + code + ')')) })
})

export class CallMusic {
  constructor({ db, log, dataDir }) {
    this.db = db; this.log = log
    this.dir = path.join(dataDir || os.tmpdir(), 'callmusic'); fs.mkdirSync(this.dir, { recursive: true })
    this.client = null; this.sock = null; this.call = null; this.starting = null; this.peer = ''
    const s = this.st
    // o processo anterior morreu com o motor ligado ou no meio de uma chamada: desliga por seguranca
    if (s.on && (s.pending || s.inCall)) { s.on = false; s.crashed = Date.now(); this.log.warn('📞 Música na ligação foi desligada: o servidor reiniciou enquanto ela estava em uso (memória).') }
    s.pending = 0; s.inCall = 0; this.save()
  }
  get st() { return (this.db.d.callMusic ||= { on: false, track: null }) }
  save() { this.db.save?.() }

  // ------------------------------------------------------------------ motor
  async ffmpegBin() { const b = (await import('ffmpeg-static')).default; if (!b || !fs.existsSync(b)) throw new Error('ffmpeg não instalado'); return b }
  /** liga o motor no socket atual (chamado ao ligar e a cada reconexao) */
  async attach(sock) {
    this.sock = sock || this.sock
    if (!this.st.on || !this.sock) return
    if (this.starting) return this.starting
    this.starting = (async () => {
      const bin = await this.ffmpegBin(); process.env.PATH = path.dirname(bin) + path.delimiter + (process.env.PATH || '') // o motor chama "ffmpeg"
      this.st.pending = Date.now(); this.save()
      if (!this.client) {
        const { VoipClient } = await import('../vendor/wacall/lib/index.mjs')
        this.client = new VoipClient({ autoAnswer: false, defaultAudioSource: this.track()?.file || 'silence', defaultDurationMs: 30 * 60_000, loop: true })
        this.client.on('call', call => this.onCall(call))
      }
      await this.client.attach(this.sock)
      this.log.info(`📞 Música na ligação pronta (${Math.round(process.memoryUsage().rss / 1e6)} MB em uso)`)
      setTimeout(() => { this.st.pending = 0; this.save() }, 3 * 60_000).unref?.()
    })().catch(e => { this.log.warn('📞 motor de chamadas: ' + e.message); this.st.pending = 0; this.save(); throw e }).finally(() => { this.starting = null })
    return this.starting
  }
  async enable(sock) { this.st.on = true; this.st.crashed = 0; this.save(); await this.attach(sock) }
  disable() { this.st.on = false; this.save(); this.end() }
  onCall(call) {
    const peer = (call.peerJid || '').split('@')[0].split(':')[0]
    if (!this.st.on) { try { call.reject() } catch {} return }
    const t = this.track()
    this.log.info(`📞 Ligação de ${peer}: atendendo com ${t ? '"' + t.title + '"' : 'silêncio'}`)
    this.call = call; this.peer = peer; this.st.inCall = Date.now(); this.save()
    call.on('ended', r => { this.log.info(`📴 Ligação com ${peer} terminou (${r || 'fim'})`); if (this.call === call) this.call = null; this.st.inCall = 0; this.save() })
    setTimeout(() => { try { call.accept(t?.file || 'silence') } catch (e) { this.log.warn('📞 atender: ' + e.message) } }, 600)
  }
  end() { try { this.call?.end() } catch {} this.call = null }
  /** liga para alguem e toca a musica */
  async dial(num) { if (!this.client) throw new Error('Ligue antes com /ligacao on'); const c = await this.client.call(num, { audioSource: this.track()?.file || 'silence', durationMs: 30 * 60_000 }); this.call = c; this.peer = num; this.st.inCall = Date.now(); this.save(); c.on('ended', () => { if (this.call === c) this.call = null; this.st.inCall = 0; this.save() }); return c }

  // ------------------------------------------------------------------ musicas
  track() { const t = this.st.track; return t && fs.existsSync(t.file) ? t : null }
  /** escolhe a musica: troca na hora se houver chamada em andamento */
  use(t) { this.st.track = t; this.save(); if (this.client) { const live = this.client.setAudio(t.file); return live } return false }
  async ytdlp() {
    const exe = path.join(this.dir, 'yt-dlp')
    if (fs.existsSync(exe) && fs.statSync(exe).size > 1e6) return exe
    const r = await fetch(YTDLP_URL, { signal: AbortSignal.timeout(120_000) }); if (!r.ok) throw new Error('baixar yt-dlp: HTTP ' + r.status)
    fs.writeFileSync(exe, Buffer.from(await r.arrayBuffer())); fs.chmodSync(exe, 0o755); return exe
  }
  /** converte qualquer audio para o formato da ligacao (wav mono 16 kHz, ate 12 min) */
  async toWav(input, name) {
    const out = path.join(this.dir, name + '.wav')
    await run(await this.ffmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', '-i', input, '-t', '720', '-vn', '-af', 'loudnorm=I=-16:TP=-1.5', '-ac', '1', '-ar', '16000', out], 180_000)
    for (const f of fs.readdirSync(this.dir)) if (f.endsWith('.wav') && f !== path.basename(out) && f !== path.basename(this.st.track?.file || '')) try { fs.unlinkSync(path.join(this.dir, f)) } catch {} // guarda so a atual e a nova
    return out
  }
  /** busca por nome ou link no YouTube; se falhar, SoundCloud; se falhar, previa de 30 s da Deezer */
  async find(q, onStep = () => {}) {
    const id = 't' + Date.now(), isUrl = /^https?:\/\//i.test(q), errs = []
    const tries = isUrl ? [['link', q]] : [['YouTube', 'ytsearch1:' + q], ['SoundCloud', 'scsearch1:' + q]]
    for (const [src, target] of tries) {
      try {
        onStep(`🔎 Procurando no ${src}...`)
        const exe = await this.ytdlp(), tmpl = path.join(this.dir, id + '.%(ext)s')
        const info = JSON.parse((await run(exe, ['--no-playlist', '--no-warnings', '-f', 'bestaudio/best', '--match-filter', 'duration < 1200', '--max-filesize', '60M', '-o', tmpl, '--print-json', '--no-simulate', '--extractor-retries', '2', '--socket-timeout', '20', target], 240_000)).trim().split('\n').pop())
        const raw = fs.readdirSync(this.dir).find(f => f.startsWith(id + '.') && !f.endsWith('.wav')); if (!raw) throw new Error('não baixou')
        onStep(`🎚️ Preparando "${info.title}"...`)
        const file = await this.toWav(path.join(this.dir, raw), id); fs.unlinkSync(path.join(this.dir, raw))
        return { file, title: info.title, by: info.uploader || info.channel || '', secs: Math.round(info.duration || 0), src: isUrl ? (info.extractor_key || 'link') : src, url: info.webpage_url || '' }
      } catch (e) { errs.push(`${src}: ${e.message.slice(0, 120)}`); this.log.warn(`📞 ${src}: ${e.message.slice(0, 200)}`) }
    }
    // reserva: previa da Deezer (30 s, repete na ligacao)
    onStep('🔎 Procurando na Deezer...')
    const d = (await (await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=5`, { signal: AbortSignal.timeout(15000) })).json()).data?.find(x => x.preview)
    if (!d) throw Object.assign(new Error('Não achei essa música.\n' + errs.join('\n')), { userMsg: 'Não achei essa música em nenhum lugar. 😕' })
    const mp3 = path.join(this.dir, id + '.mp3'); fs.writeFileSync(mp3, Buffer.from(await (await fetch(d.preview)).arrayBuffer()))
    const file = await this.toWav(mp3, id); fs.unlinkSync(mp3)
    return { file, title: d.title, by: d.artist.name, secs: 30, src: 'Deezer (prévia de 30 s)', url: d.link, note: errs.join(' · ') }
  }
  async fromBuffer(buf, ext, title) {
    const id = 't' + Date.now(), raw = path.join(this.dir, id + '.' + (ext || 'ogg')); fs.writeFileSync(raw, buf)
    try { const file = await this.toWav(raw, id); return { file, title: title || 'Áudio enviado', by: '', secs: 0, src: 'áudio enviado' } } finally { try { fs.unlinkSync(raw) } catch {} }
  }
  status() {
    const s = this.st, t = this.track()
    return { on: !!s.on, ready: !!this.client, inCall: !!this.call, peer: this.peer, track: t, crashed: s.crashed, mem: Math.round(process.memoryUsage().rss / 1e6) }
  }
}
