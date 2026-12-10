// Musica na ligacao: o robo atende chamadas de voz do WhatsApp e toca uma musica (YouTube, SoundCloud,
// previa da Deezer ou um audio enviado). Motor de chamadas: vendor/wacall (WhatsApp Web VoIP em WASM, MIT).
// O motor e pesado (~400 MB): so carrega quando ligado, e se o servidor cair durante o uso ele se desliga sozinho.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'

const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux' + (process.arch === 'arm64' ? '_aarch64' : '')
const run = (exe, args, ms = 120_000, okCodes = [0]) => new Promise((ok, no) => {
  const p = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = ''
  try { os.setPriority(p.pid, 10) } catch {} // baixar/converter com prioridade baixa: a chamada em andamento nao engasga
  const t = setTimeout(() => { p.kill('SIGKILL'); no(new Error('demorou demais')) }, ms)
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { err += d; if (err.length > 8000) err = err.slice(-4000) })
  p.on('error', e => { clearTimeout(t); no(e) })
  p.on('close', code => { clearTimeout(t); okCodes.includes(code) && out.trim() ? ok(out) : code === 0 ? ok(out) : no(Object.assign(new Error(err.trim().split('\n').pop() || 'falhou (' + code + ')'), { full: err })) })
})

export class CallMusic {
  constructor({ db, log, dataDir }) {
    this.db = db; this.log = log
    this.dir = path.join(dataDir || os.tmpdir(), 'callmusic'); fs.mkdirSync(this.dir, { recursive: true })
    this.client = null; this.sock = null; this.call = null; this.starting = null; this.peer = ''
    const s = this.st
    // reinicio planejado (para baixar musica com o motor desligado): volta a ligar depois
    if (s.resume) { s.pending = 0; s.inCall = 0 }
    // o processo anterior morreu com o motor ligado ou no meio de uma chamada: desliga por seguranca
    else if (s.on && (s.pending || s.inCall)) {
      s.crashes = [...(s.crashes || []).filter(t => Date.now() - t < 20 * 60_000), Date.now()]
      this.trace('⚠️ servidor reiniciou durante o uso (' + (s.inCall ? 'em chamada' : 'ligando o motor') + ')')
      if (s.crashes.length >= 3) { s.on = false; s.crashed = Date.now(); s.crashes = []; this.log.warn('📞 Música na ligação foi desligada: o servidor reiniciou 3 vezes seguidas durante o uso (memória).') }
    }
    if (s.resume) s.on = false
    s.pending = 0; s.inCall = 0; s.list ||= []; if (s.trace?.some(x => x.includes('[WASM log]'))) s.trace = []; this.save()
    globalThis.__callVolume = this.gainOf(this.volume())
    // fila: o tocador pergunta qual e a proxima quando a musica acaba (dentro do quadro de 20 ms: so olha o disco)
    globalThis.__callQueuePeek = () => { for (const q of this.queue()) { const f = this.file(q.t); if (fs.existsSync(f)) return f } return null }
    globalThis.__callQueueTake = f => {
      const s = this.st, q = this.queue(), i = q.findIndex(x => this.file(x.t) === f); if (i < 0) return
      const it = q[i]; s.queue = q.slice(i + 1).map(({ t, ...x }) => x); s.cur = it.t.id
      setImmediate(() => { this.save(); this.trace(`fila: tocando "${it.t.title}"`, true); if (it.jid && this.sock) this.sock.sendMessage(it.jid, { text: `▶️ *Agora tocando na ligação:* ${it.t.title}${it.t.by ? ' – ' + it.t.by : ''}${s.queue.length ? `\n⏭️ Ainda na fila: ${s.queue.length}` : ''}` }).catch(() => {}) })
    }
    this.note = null
    this.prepared = new Promise(r => setTimeout(r, 2000)).then(() => this.prepare()).catch(e => this.log.warn('📞 preparar playlist: ' + e.message))
  }
  /** com o motor DESLIGADO (pouca memoria): baixa o pedido pendente e as musicas da playlist que sumiram */
  async prepare() {
    const s = this.st, job = s.job
    if (job) {
      s.job = null; this.save()
      try {
        const t = job.b64 ? await this.fromBuffer(Buffer.from(job.b64, 'base64'), job.ext, job.title) : await this.find(job.q)
        this.add(t); this.note = { jid: job.jid, text: `✅ *${t.title}* baixada e tocando na ligação${s.resume ? ' (motor religado)' : ''}.` }
      } catch (e) { this.note = { jid: job.jid, text: '❌ Não consegui baixar: ' + (e.userMsg || e.message).slice(0, 300) } }
    }
    for (const t of s.list) if (!fs.existsSync(this.file(t)) && t.ref) try { await this.fetchRef(t) } catch (e) { this.log.warn(`📞 rebaixar "${t.title}": ${e.message.slice(0, 120)}`) }
    s.list = s.list.filter(t => fs.existsSync(this.file(t)) || t.ref)
    if (s.resume) { s.resume = 0; s.on = true }
    this.save()
  }
  file(t) { return path.join(this.dir, t.id + '.wav') }
  /** volume da musica da ligacao em % (0-150, 100 = original). Curva perceptiva: 50% soa como "metade do som". */
  volume() { const v = Number(this.st.vol); return Number.isFinite(v) ? v : 100 }
  gainOf(v) { return Math.min(2.25, (Math.max(0, v) / 100) ** 2) }
  setVolume(v) { v = Math.max(0, Math.min(150, Math.round(v))); this.st.vol = v; this.save(); globalThis.__callVolume = this.gainOf(v); this.trace(`volume ${v}%`, true); return v }
  /** guarda na playlist e vira a atual (keep: so guarda, para a fila). Mesmo link ja baixado: reaproveita o que ja esta (pode estar tocando). */
  add(t, keep) {
    const s = this.st, dup = t.ref ? s.list.filter(x => x.id !== t.id && x.ref === t.ref) : [], old = dup.find(x => fs.existsSync(this.file(x)))
    if (old) { this.rmFiles(t.id); t = old }
    else {
      const gone = new Set(dup.map(x => x.id)); s.list = s.list.filter(x => x.id !== t.id && !gone.has(x.id)); s.list.push(t)
      if (gone.has(s.cur)) s.cur = t.id; s.queue = (s.queue || []).map(q => gone.has(q.id) ? { ...q, id: t.id } : q)
    }
    // cheia (10): sai a mais antiga que nao esta tocando nem na fila (com o .wav E o .f32)
    const hold = new Set([t.id, s.cur, ...(s.queue || []).map(q => q.id)])
    while (s.list.length > 10) { const i = s.list.findIndex(x => !hold.has(x.id)); if (i < 0) break; this.rmFiles(s.list.splice(i, 1)[0].id) }
    if (!keep) s.cur = t.id
    this.save(); return t
  }
  rmFiles(id) { for (const f of fs.readdirSync(this.dir)) if (f.startsWith(id + '.')) try { fs.unlinkSync(path.join(this.dir, f)) } catch {} }
  remove(i) { const s = this.st, [x] = s.list.splice(i, 1); if (!x) return null; this.rmFiles(x.id); s.queue = (s.queue || []).filter(q => q.id !== x.id); if (s.cur === x.id) s.cur = s.list.at(-1)?.id; this.save(); return x }
  // ------------------------------------------------------------------ fila (/filaligacao): toca quando a atual terminar
  queue() { const s = this.st; return (s.queue ||= []).map(q => ({ ...q, t: s.list.find(x => x.id === q.id) })).filter(q => q.t) }
  enqueue(t, jid) { const s = this.st; t = this.add(t, true); s.queue = [...this.queue().map(({ t, ...q }) => q), { id: t.id, jid: jid || '' }]; this.save(); return { t, pos: s.queue.length } }
  unqueue(i) { const s = this.st, q = this.queue(), [x] = q.splice(i, 1); s.queue = q.map(({ t, ...y }) => y); this.save(); return x?.t || null }
  clearQueue() { const n = this.queue().length; this.st.queue = []; this.save(); return n }
  /** segundos que faltam da musica tocando agora na chamada (null fora de chamada) */
  left() { const p = this.call && this.client?.audioProgress?.(); return p?.size ? Math.max(0, Math.round((p.size - p.pos) / (4 * p.rate * p.ch))) : null }
  async fetchRef(t) {
    if (t.ref.startsWith('dz:')) { const d = await (await fetch('https://api.deezer.com/track/' + t.ref.slice(3), { signal: AbortSignal.timeout(15000) })).json(); const mp3 = path.join(this.dir, t.id + '.mp3'); fs.writeFileSync(mp3, Buffer.from(await (await fetch(d.preview)).arrayBuffer())); await this.toWav(mp3, t.id); fs.unlinkSync(mp3); return }
    await this.download(t.ref, t.id)
  }
  /** o motor de chamadas esta carregado neste processo (memoria cheia: nao da para baixar junto) */
  get heavy() { return !!this.client && !process.env.BIG_RAM && process.memoryUsage().rss > 340e6 }
  /** diario das chamadas guardado no banco (sobrevive a reinicios) */
  trace(msg, quiet) { if (this.tracing) return; this.tracing = 1; try { const s = this.st, l = (s.trace ||= []); l.push(`${new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })} ${msg} [${Math.round(process.memoryUsage().rss / 1e6)} MB]`); while (l.length > 60) l.shift(); if (!quiet) this.log.info("📞 " + msg); this.save() } finally { this.tracing = 0 } }
  get st() { return (this.db.d.callMusic ||= { on: false, track: null }) }
  save() { this.db.save?.() }

  // ------------------------------------------------------------------ motor
  async ffmpegBin() { const b = (await import('ffmpeg-static')).default; if (!b || !fs.existsSync(b)) throw new Error('ffmpeg não instalado'); return b }
  /** liga o motor no socket atual (chamado ao ligar e a cada reconexao) */
  async attach(sock) {
    this.sock = sock || this.sock
    globalThis.__onGroupDirect = o => { const to = o?.creator, id = o?.callId; if (!to || !this.sock || this.gdNotified === id) return; this.gdNotified = id; this.trace('chamada de grupo direta: avisei ' + to.split('@')[0]); this.sock.sendMessage(to, { text: '🎵 Para eu tocar música na chamada em *grupo*:\n1️⃣ Me ligue *direto* (só você e eu)\n2️⃣ Quando a música começar, toque em *Adicionar pessoas* e chame os outros.\n\nEntrar direto numa chamada de grupo ainda não funciona.' }).catch(e => this.trace('aviso grupo falhou: ' + (e?.message || e))) }
    await this.prepared
    if (this.note && this.sock) { const n = this.note; this.note = null; this.sock.sendMessage(n.jid, { text: n.text }).catch(() => {}) }
    if (!this.st.on || !this.sock) return
    if (this.starting) return this.starting
    // enquanto o motor carrega (~40s), guarda as ligacoes que chegarem e entrega quando ficar pronto
    const ws = this.sock.ws, buf = []
    const hold = node => { const ch = Array.isArray(node?.content) ? node.content[0] : null; if (ch && /^(offer|terminate|group_update)$/.test(ch.tag)) buf.push({ node, t: Date.now(), tag: ch.tag, id: String(ch.attrs?.['call-id'] || '') }) }
    try { ws?.on?.('CB:call', hold) } catch {}
    this.starting = (async () => {
      const bin = await this.ffmpegBin(); process.env.PATH = path.dirname(bin) + path.delimiter + (process.env.PATH || '') // o motor chama "ffmpeg"
      this.st.pending = Date.now(); this.save()
      if (!this.client) {
        try { this.prevRing ??= fs.readFileSync(this.ringFile(), 'utf8').split('\n').slice(-1500) } catch {}
        // mensagens do motor (silenciadas no vendor): so as importantes vao para o diario, sem imprimir nada
        try { this.gprev ??= fs.readFileSync(this.ringFile().replace('callring', 'gring'), 'utf8').split('\n') } catch {}
        try { this.crash ??= fs.readFileSync(this.ringFile().replace('callring', 'callcrash'), 'utf8').split('\n') } catch {}
        // motor (WASM) travou: depois disso toda chamada falha ate reiniciar -> guarda o log do travamento e reinicia sozinho
        globalThis.__callDead = (why) => {
          if (globalThis.__callEngineDead) return
          globalThis.__callEngineDead = true
          try { fs.writeFileSync(this.ringFile().replace('callring', 'callcrash'), [`motivo: ${why}`, ...(this.ring || []).slice(-600)].join('\n')) } catch {}
          this.log?.warn?.('📞 motor de chamadas travou (' + String(why).slice(0, 80) + ') - reiniciando sozinho em 5s')
          this.trace('motor travou: ' + String(why).slice(0, 120), true)
          setTimeout(() => this.onDead?.(), 5000).unref?.()
        }
        const spam = new Map(), SPAM = /Can not find rtp callback with SSRC: (0x[0-9A-Fa-f]+), pt: (\d+)|(splitter rtc?p cb error)|srtp_rtp_cb unknown ssrc (?:0X)?(0x[0-9A-Fa-f]+)/
        globalThis.__callLog = (err, a) => {
          if (/audio_capture_driver_ is null/.test(String(a[0]))) return
          const t = a.map(x => x instanceof Error ? x.message : typeof x === 'object' ? JSON.stringify(x)?.slice(0, 400) : String(x)).join(' ').replace(/\s+/g, ' ')
          // spam de RTP (centenas/s): so a 1a ocorrencia de cada SSRC entra; o resto vira contagem a cada 5s
          const sm = SPAM.exec(t)
          if (sm) { const k = sm[1] ? `rtp sem dono ${sm[1]}/pt${sm[2]}` : sm[3] ? 'splitter' : `srtp ssrc desconhecido ${sm[4]}`; const n = (spam.get(k) || 0) + 1; spam.set(k, n); if (n > 1) return }
          if (!this.ringTimer) {
            this.ringTimer = setInterval(() => {
              if (spam.size && [...spam.values()].some(v => v > 1)) { const l = [...spam].filter(([, v]) => v > 1).map(([k, v]) => `${k} x${v - 1}`).join(', '); [...spam.keys()].forEach(k => spam.set(k, 1)); globalThis.__callLog(0, ['[spam 1.5s] ' + l]) }
              if (this.ringDirty) { this.ringDirty = 0; try { fs.writeFileSync(this.ringFile(), (this.ring || []).slice(-3000).join('\n')) } catch {} }
              if (this.gDirty) { this.gDirty = 0; try { fs.writeFileSync(this.ringFile().replace('callring', 'gring'), (this.gring || []).join('\n')) } catch {} }
            }, 1500); this.ringTimer.unref?.()
          }
          this.ringDirty = 1
          if (/Aborted\(|memory access out of bounds|RuntimeError: unreachable/.test(t)) setTimeout(() => globalThis.__callDead?.(t.slice(0, 200)), 0)
          const line = new Date().toISOString().slice(11, 19) + (err ? ' ERR ' : ' ') + t.slice(0, /GRUPO/.test(t) ? 2500 : 500)
          const r = (this.ring ||= []); r.push(line); if (r.length > 4000) r.splice(0, 500)
          // log so da chamada de GRUPO: da offer ate a proxima offer (nao e apagado pela 1:1)
          if (/offer de GRUPO/.test(t)) { this.gring = []; this.gOn = true } else if (/offer 1:1/.test(t)) this.gOn = false
          if (this.gOn) { const g = (this.gring ||= []); g.push(line.length > 1500 && !/GRUPO/.test(t) ? line.slice(0, 1500) : line); if (g.length > 8000) this.gOn = false; this.gDirty = 1 }
          if (err || /OPENED|CLOSED|closed|failed|timeout|reject|terminate|accept|connected|ended|offer|exhausted|reconnect/i.test(t)) this.trace(t.slice(0, 170), true)
        }
        const { VoipClient } = await import('../vendor/wacall/lib/index.mjs')
        this.client = new VoipClient({ autoAnswer: false, defaultAudioSource: this.track()?.file || 'silence', defaultDurationMs: 30 * 60_000, loop: true })
        this.client.on('call', call => this.onCall(call))
      }
      await this.client.attach(this.sock)
      this.trace('motor de chamadas pronto')
      try { ws?.off?.('CB:call', hold) } catch {}
      const ended = new Set(buf.filter(x => x.tag === 'terminate').map(x => x.id))
      const late = buf.filter(x => x.tag === 'offer' && !ended.has(x.id) && Date.now() - x.t < 45_000)
      for (const x of late) { this.trace('entregando ligacao que chegou durante o carregamento'); try { this.client.feedCallNode?.(x.node) } catch (e) { this.trace('replay falhou: ' + e.message) } }
      setTimeout(() => { this.st.pending = 0; this.save() }, 3 * 60_000).unref?.()
    })().catch(e => { this.trace('motor de chamadas falhou: ' + e.message); this.st.pending = 0; this.save(); throw e }).finally(() => { this.starting = null })
    return this.starting
  }
  async enable(sock) { this.st.on = true; this.st.crashed = 0; this.save(); await this.attach(sock) }
  disable() { this.st.on = false; this.save(); this.end() }
  onCall(call) {
    const cid = call.callId || ''; if (cid && this.lastCid === cid) return; this.lastCid = cid
    const peer = (call.peerJid || '').split('@')[0].split(':')[0]
    if (!this.st.on) { try { call.reject() } catch {} return }
    const t = this.track()
    this.trace(`ligação de ${peer}: atendendo com ${t ? '"' + t.title + '"' : 'silêncio'}`)
    globalThis.__callMuted = false; globalThis.__onCallMuted = m => this.trace(m ? 'robô silenciado na chamada (música pausada)' : 'robô com som de novo')
    this.call = call; this.peer = peer; this.st.inCall = Date.now(); this.save()
    for (const ev of ['ringing', 'connected']) try { call.on(ev, x => this.trace(`chamada ${ev}${x != null ? ': ' + String(x?.message || x?.state || x).slice(0, 80) : ''}`)) } catch {}
    call.on('ended', r => { const g = globalThis.__gcall; if (g?.group && g.pending) { g.pending = false; g.hist = [...(g.hist || []), `#${g.cur} terminou`].slice(-20); globalThis.__gsave?.() } this.trace(`ligação com ${peer} terminou (${r || 'fim'})`); if (this.call === call) this.call = null; this.st.inCall = 0; this.save() })
    setTimeout(async () => { try { await call.accept(t?.file || 'silence'); this.trace('atendida') } catch (e) { this.trace('erro ao atender: ' + e.message) } }, 150)
  }
  end() { try { this.call?.end() } catch {} this.call = null }
  /** liga para alguem e toca a musica */
  async dial(num) { if (!this.client) throw new Error('Ligue antes com /ligacao on'); const c = await this.client.call(num, { audioSource: this.track()?.file || 'silence', durationMs: 30 * 60_000 }); this.call = c; this.peer = num; this.st.inCall = Date.now(); this.save(); c.on('ended', () => { if (this.call === c) this.call = null; this.st.inCall = 0; this.save() }); return c }

  // ------------------------------------------------------------------ musicas
  track() { const s = this.st, t = s.list.find(x => x.id === s.cur); return t && fs.existsSync(this.file(t)) ? { ...t, file: this.file(t) } : null }
  /** escolhe a musica da playlist: troca na hora se houver chamada em andamento */
  use(t) { const s = this.st; t = s.list.find(x => x.id === t.id) || this.add(t); s.cur = t.id; s.queue = (s.queue || []).filter(q => q.id !== t.id); this.save(); const f = this.file(t); if (this.client && fs.existsSync(f)) return this.client.setAudio(f); return false }
  async ytdlp() {
    const exe = path.join(this.dir, 'yt-dlp')
    if (fs.existsSync(exe) && fs.statSync(exe).size > 1e6) return exe
    const r = await fetch(YTDLP_URL, { signal: AbortSignal.timeout(120_000) }); if (!r.ok) throw new Error('baixar yt-dlp: HTTP ' + r.status)
    fs.writeFileSync(exe, Buffer.from(await r.arrayBuffer())); fs.chmodSync(exe, 0o755); return exe
  }
  /** converte qualquer audio para o formato da ligacao (wav mono 16 kHz, ate 12 min) */
  async toWav(input, name) {
    const out = path.join(this.dir, name + '.wav')
    await run(await this.ffmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', '-i', input, '-t', '720', '-vn', '-af', 'dynaudnorm=f=200:g=11', '-ac', '1', '-ar', '16000', out, '-f', 'f32le', '-ac', '1', '-ar', '16000', out + '.16000x1.f32'], 180_000) // .f32: o motor toca direto do disco
    return out
  }
  async download(target, id, onTitle = () => {}) {
    const exe = await this.ytdlp(), tmpl = path.join(this.dir, id + '.%(ext)s')
    const info = JSON.parse((await run(exe, ['--no-playlist', '--no-warnings', '-f', 'bestaudio/best', '--match-filter', /^https?:/i.test(target) ? 'duration < 1200' : "duration > 70 & duration < 1200 & title !~= '(?i)(slowed|sped.?up|speed.?up|nightcore|8d|reverb|karaok|instrumental|bass.?boost)'", '-N', '8', '--max-filesize', '60M', '-o', tmpl, '--print-json', '--no-simulate', '--extractor-retries', '2', '--socket-timeout', '20', '--max-downloads', '1', '--ignore-errors', target], 300_000, [0, 1, 101])).trim().split('\n').pop())
    const raw = fs.readdirSync(this.dir).find(f => f.startsWith(id + '.') && !f.endsWith('.wav')); if (!raw) throw new Error('não baixou')
    onTitle(info.title); await this.toWav(path.join(this.dir, raw), id); fs.unlinkSync(path.join(this.dir, raw)); return info
  }
  /** busca por nome ou link no YouTube; se falhar, SoundCloud; se falhar, previa de 30 s da Deezer */
  async find(q, onStep = () => {}) {
    const id = 't' + Date.now(), isUrl = /^https?:\/\//i.test(q), errs = []
    const ytOff = Date.now() - (this.st.ytBlocked || 0) < 6 * 3600e3
    const tries = isUrl ? [['link', q]] : [...(ytOff ? [] : [['YouTube', 'ytsearch1:' + q]]), ['SoundCloud', 'scsearch6:' + q]]
    for (const [src, target] of tries) {
      try {
        onStep(`🔎 Procurando no ${src}...`)
        const info = await this.download(target, id, n => onStep(`🎚️ Preparando "${n}"...`))
        return { id, title: info.title, by: info.uploader || info.channel || '', secs: Math.round(info.duration || 0), src: isUrl ? (info.extractor_key || 'link') : src, url: info.webpage_url || '', ref: info.webpage_url || target }
      } catch (e) { if (src === 'YouTube' && /not a bot|Sign in|confirm/i.test(e.full || e.message)) { this.st.ytBlocked = Date.now(); this.save() } errs.push(`${src}: ${e.message.slice(0, 120)}`); this.log.warn(`📞 ${src}: ${e.message.slice(0, 200)}`) }
    }
    // reserva: previa da Deezer (30 s, repete na ligacao)
    onStep('🔎 Procurando na Deezer...')
    const d = (await (await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=5`, { signal: AbortSignal.timeout(15000) })).json()).data?.find(x => x.preview)
    if (!d) throw Object.assign(new Error('Não achei essa música.\n' + errs.join('\n')), { userMsg: 'Não achei essa música em nenhum lugar. 😕' })
    const mp3 = path.join(this.dir, id + '.mp3'); fs.writeFileSync(mp3, Buffer.from(await (await fetch(d.preview)).arrayBuffer()))
    await this.toWav(mp3, id); fs.unlinkSync(mp3)
    return { id, title: d.title, by: d.artist.name, secs: 30, src: 'Deezer (prévia de 30 s)', url: d.link, ref: 'dz:' + d.id, note: errs.join(' · ') }
  }
  async fromBuffer(buf, ext, title) {
    const id = 't' + Date.now(), raw = path.join(this.dir, id + '.' + (ext || 'ogg')); fs.writeFileSync(raw, buf)
    try { await this.toWav(raw, id); return { id, title: title || 'Áudio enviado', by: '', secs: 0, src: 'áudio enviado', ref: '' } } finally { try { fs.unlinkSync(raw) } catch {} }
  }
  ringFile() { return (process.env.DATA_DIR || '/tmp') + '/callring.txt' }
  /** diagnostico: log completo do motor + teste de rede (WebRTC/UDP) */
  async debug() {
    if (this.prevRing === undefined) this.prevRing = null
    const out = { ring: (this.ring || []).slice(-2500), prev: this.prevRing, gring: this.gring || null, gprev: this.gprev || null, crash: this.crash || null, gcall: globalThis.__gcall || null, trace: this.st.trace || [], mem: Math.round(process.memoryUsage().rss / 1e6) }
    try {
      const w = (await import('@roamhq/wrtc')).default
      const pc = new w.RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
      const cands = []; pc.onicecandidate = e => e.candidate && cands.push(e.candidate.candidate.split(' ').slice(2, 8).join(' '))
      pc.createDataChannel('x'); await pc.setLocalDescription(await pc.createOffer())
      await new Promise(r => setTimeout(r, 4000)); pc.close(); out.wrtc = 'ok'; out.ice = cands
    } catch (e) { out.wrtc = 'ERRO: ' + e.message }
    return out
  }
  status() {
    const s = this.st, t = this.track()
    return { on: !!s.on, ready: !!this.client, inCall: !!this.call, peer: this.peer, track: t, vol: this.volume(), queue: this.queue().map(q => q.t), list: s.list.map(x => ({ ...x, ok: fs.existsSync(this.file(x)) })), crashed: s.crashed, trace: s.trace || [], mem: Math.round(process.memoryUsage().rss / 1e6) }
  }
}
