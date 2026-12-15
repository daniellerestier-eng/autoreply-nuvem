// Transcricao de audio NO PROPRIO SERVIDOR (sem cota, sem chave): Whisper "base" (OpenAI, MIT) em ONNX quantizado,
// rodando no mesmo onnxruntime do recorte de fundo. Processo separado (~280 MB) que abre, transcreve e fecha.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fork, execFile } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { createRequire as __cr } from 'node:module'
const ortOk = () => { try { __cr(import.meta.url).resolve('onnxruntime-node'); return true } catch { return false } }

const REPO = 'https://huggingface.co/onnx-community/whisper-base/resolve/main/'
const FILES = [['onnx/encoder_model_quantized.onnx', 'wb-enc.onnx', 20e6], ['onnx/decoder_model_quantized.onnx', 'wb-dec.onnx', 45e6], ['tokenizer.json', 'wb-tok.json', 4e5]]
const SELF = fileURLToPath(import.meta.url)
const dirOf = d => d || process.env.DATA_DIR || os.tmpdir()

let fetching = null
/** Baixa o modelo (~78 MB) uma vez; chamado no inicio para o 1o audio ja sair rapido. */
export function whisperFiles(dir) {
  const d = dirOf(dir)
  const paths = FILES.map(([, f]) => path.join(d, f))
  if (FILES.every(([, , min], i) => fs.existsSync(paths[i]) && fs.statSync(paths[i]).size > min)) return Promise.resolve(paths)
  return (fetching ||= (async () => {
    for (const [i, [src, , min]] of FILES.entries()) {
      if (fs.existsSync(paths[i]) && fs.statSync(paths[i]).size > min) continue
      const r = await fetch(REPO + src, { signal: AbortSignal.timeout(180_000) })
      if (!r.ok) throw new Error('modelo de voz HTTP ' + r.status)
      await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(paths[i] + '.part')); fs.renameSync(paths[i] + '.part', paths[i])
    }
    // vocabulario compacto (so o que a decodificacao usa): o processo de voz nao precisa ler o tokenizer inteiro
    const T = JSON.parse(fs.readFileSync(paths[2], 'utf8')), id2 = []
    for (const [t, i] of Object.entries(T.model.vocab)) id2[i] = t
    for (const a of T.added_tokens) id2[a.id] = a.content
    fs.writeFileSync(paths[2], JSON.stringify({ compact: id2 }))
    return paths
  })().finally(() => { fetching = null }))
}

// um processo pesado por vez (recorte e voz dividem a fila)
const lane = fn => { const p = (globalThis.__heavyLane || Promise.resolve()).then(fn, fn); globalThis.__heavyLane = p.catch(() => {}); return p }

/** Audio (ogg/mp3/qualquer) -> texto em portugues. */
export function localTranscribe(buf, { dir, lang = 'pt', maxSec = 300 } = {}) {
  if (!ortOk()) return Promise.reject(new Error('voz local indisponível neste servidor'))
  return lane(async () => {
    if (process.memoryUsage().rss > 260 * 1048576 && !process.env.BIG_RAM) throw Object.assign(new Error('memória alta, voz local pulada'), { userMsg: 'O servidor está ocupado agora 😅 Tente de novo em 1 minuto.' })
    const [enc, dec, tok] = await whisperFiles(dir)
    const ff = (await import('ffmpeg-static')).default
    const pcm = await new Promise((ok, bad) => {
      const p = execFile(ff, ['-loglevel', 'error', '-i', 'pipe:0', '-t', String(maxSec), '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'], { encoding: 'buffer', maxBuffer: 64 << 20 }, (e, out) => e ? bad(e) : ok(out))
      p.stdin.on('error', () => {}); p.stdin.end(buf)
    })
    if (pcm.length < 16000 * 4 * 0.3) return ''
    const t0 = Date.now()
    const hs = await runChild({ phase: 'enc', pcm, enc }, 40_000 + pcm.length / 64000 * 3000)
    if (!hs.length) return ''
    const text = await runChild({ phase: 'dec', hs, dec, tok, lang }, 40_000 + hs.length * 40_000)
    if (process.env.WDBG) fs.appendFileSync(process.env.WDBG, 'total ' + (Date.now() - t0) + 'ms\n')
    return text
  })
}
// cada fase num processo novo: o pico de memoria e o de uma fase so (~320 MB), e tudo volta ao sistema no fim
function runChild(msg, ms) {
  return new Promise((ok, bad) => {
    const p = fork(SELF, ['--asr-worker'], { serialization: 'advanced', execArgv: ['--max-old-space-size=96'], env: { ...process.env, MALLOC_ARENA_MAX: '1', MALLOC_TRIM_THRESHOLD_: '131072', MALLOC_MMAP_THRESHOLD_: '131072' }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    let errTxt = '', done = false
    const end = (f, v) => { if (done) return; done = true; clearTimeout(t); f(v) }
    p.stderr.on('data', d => { errTxt = (errTxt + d).slice(-500) })
    const t = setTimeout(() => { p.kill('SIGKILL'); end(bad, new Error('transcrição local demorou demais')) }, ms)
    p.on('message', m => m.ok ? end(ok, m.out) : end(bad, new Error(m.error)))
    p.on('exit', code => end(bad, new Error(`transcrição local parou (${code === null ? 'sem memória' : code}) ${errTxt.trim().split('\n').pop() || ''}`)))
    p.send(msg)
  })
}

// ------------------------------------------------------------------ espectrograma (igual ao do Whisper)
const SR = 16000, NFFT = 400, HOP = 160, NMEL = 80, FRAMES = 3000, CHUNK = SR * 30
const hzToMel = f => f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27)
const melToHz = m => m < 15 ? m * (200 / 3) : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15))
function melFilters() {
  const nb = NFFT / 2 + 1, fft = Array.from({ length: nb }, (_, i) => i * SR / 2 / (nb - 1))
  const lo = hzToMel(0), hi = hzToMel(8000), mel = Array.from({ length: NMEL + 2 }, (_, i) => melToHz(lo + (hi - lo) * i / (NMEL + 1)))
  const W = new Float32Array(NMEL * nb)
  for (let m = 0; m < NMEL; m++) {
    const en = 2 / (mel[m + 2] - mel[m])
    for (let k = 0; k < nb; k++) {
      const a = (fft[k] - mel[m]) / (mel[m + 1] - mel[m]), b = (mel[m + 2] - fft[k]) / (mel[m + 2] - mel[m + 1])
      W[m * nb + k] = Math.max(0, Math.min(a, b)) * en
    }
  }
  return W
}
// FFT de tamanho misto (400 = 2^4 * 5^2), recursiva
function fft(re, im) {
  const n = re.length; if (n === 1) return [re, im]
  const p = n % 2 === 0 ? 2 : n % 5 === 0 ? 5 : n, m = n / p
  if (p === n) { // DFT direta
    const R = new Float64Array(n), I = new Float64Array(n)
    for (let k = 0; k < n; k++) for (let t = 0; t < n; t++) { const a = -2 * Math.PI * k * t / n; R[k] += re[t] * Math.cos(a) - im[t] * Math.sin(a); I[k] += re[t] * Math.sin(a) + im[t] * Math.cos(a) }
    return [R, I]
  }
  const subs = []
  for (let r = 0; r < p; r++) { const sr = new Float64Array(m), si = new Float64Array(m); for (let j = 0; j < m; j++) { sr[j] = re[j * p + r]; si[j] = im[j * p + r] } subs.push(fft(sr, si)) }
  const R = new Float64Array(n), I = new Float64Array(n)
  for (let k = 0; k < n; k++) for (let r = 0; r < p; r++) {
    const [sr, si] = subs[r], a = -2 * Math.PI * r * k / n, c = Math.cos(a), s = Math.sin(a), x = sr[k % m], y = si[k % m]
    R[k] += x * c - y * s; I[k] += x * s + y * c
  }
  return [R, I]
}
export function logMel(audio) {
  const x = new Float32Array(CHUNK); x.set(audio.subarray(0, CHUNK))
  const pad = NFFT / 2, L = CHUNK + 2 * pad, xp = new Float32Array(L)
  for (let i = 0; i < L; i++) { let j = i - pad; if (j < 0) j = -j; else if (j >= CHUNK) j = 2 * (CHUNK - 1) - j; xp[i] = x[j] }
  const win = Float64Array.from({ length: NFFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / NFFT))
  const W = melFilters(), nb = NFFT / 2 + 1, out = new Float32Array(NMEL * FRAMES)
  const used = Math.min(FRAMES, Math.ceil(audio.length / HOP) + 3), zero = Math.log10(1e-10)
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT), pw = new Float64Array(nb)
  let max = -Infinity
  for (let f = 0; f < FRAMES; f++) {
    if (f >= used) { for (let m = 0; m < NMEL; m++) out[m * FRAMES + f] = zero; continue }
    for (let i = 0; i < NFFT; i++) { re[i] = xp[f * HOP + i] * win[i]; im[i] = 0 }
    const [R, I] = fft(re, im)
    for (let k = 0; k < nb; k++) pw[k] = R[k] * R[k] + I[k] * I[k]
    for (let m = 0; m < NMEL; m++) { let s = 0; for (let k = 0; k < nb; k++) s += W[m * nb + k] * pw[k]; const v = Math.log10(Math.max(s, 1e-10)); out[m * FRAMES + f] = v; if (v > max) max = v }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], max - 8) + 4) / 4
  return out
}

// ------------------------------------------------------------------ tokenizer (BPE de bytes do GPT-2) so para decodificar
function byteDecoder() {
  const bs = []; for (let i = 33; i <= 126; i++) bs.push(i); for (let i = 161; i <= 172; i++) bs.push(i); for (let i = 174; i <= 255; i++) bs.push(i)
  const cs = [...bs]; let n = 0; for (let b = 0; b < 256; b++) if (!bs.includes(b)) { bs.push(b); cs.push(256 + n++) }
  const m = new Map(); bs.forEach((b, i) => m.set(String.fromCharCode(cs[i]), b)); return m
}

const R = n => process.env.WDBG && fs.appendFileSync(process.env.WDBG, n + ' rss ' + (process.memoryUsage().rss / 1e6 | 0) + ' pico ' + (fs.readFileSync('/proc/self/status', 'utf8').match(/VmHWM:\s+(\d+)/)?.[1] / 1000 | 0) + '\n')
const OPT = { intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false, enableMemPattern: false, executionMode: 'sequential', graphOptimizationLevel: 'disabled' }
const ORT = async () => { const m = await import('onnxruntime-node'); return m.InferenceSession ? m : m.default }

/** Fase 1: audio -> estados do encoder (um por trecho de 30 s com som). */
export async function encode({ pcm, enc }) {
  const ort = await ORT(), raw = Buffer.from(pcm), audio = new Float32Array(raw.length / 4)
  for (let i = 0; i < audio.length; i++) audio[i] = raw.readFloatLE(i * 4)
  const E = await ort.InferenceSession.create(enc, OPT), hs = []
  for (let off = 0; off < audio.length; off += CHUNK) {
    const piece = audio.subarray(off, off + CHUNK)
    if (piece.length < SR * 0.3) break
    let peak = 0; for (let i = 0; i < piece.length; i += 8) peak = Math.max(peak, Math.abs(piece[i])); if (peak < 0.005) continue // silencio
    const o = (await E.run({ input_features: new ort.Tensor('float32', logMel(piece), [1, NMEL, FRAMES]) })).last_hidden_state
    hs.push({ data: Float32Array.from(o.data), dims: o.dims })
  }
  R('encoder'); return hs
}

/** Fase 2: estados -> texto (decodificacao gulosa, so a ultima posicao interessa). */
export async function decodeText({ hs, dec, tok, lang }) {
  const ort = await ORT()
  const tj = JSON.parse(fs.readFileSync(tok, 'utf8')), special = new Map()
  let id2 = tj.compact
  if (!id2) { id2 = []; for (const [t, i] of Object.entries(tj.model.vocab)) id2[i] = t; for (const a of tj.added_tokens) id2[a.id] = a.content }
  for (let i = 50257; i < id2.length; i++) if (id2[i]) special.set(id2[i], i)
  const EOT = special.get('<|endoftext|>')
  const prompt = [special.get('<|startoftranscript|>'), special.get(`<|${lang}|>`) ?? special.get('<|pt|>'), special.get('<|transcribe|>'), special.get('<|notimestamps|>')]
  const bd = byteDecoder()
  const decode = ids => Buffer.from(ids.filter(i => i < EOT).flatMap(i => [...id2[i]].map(ch => bd.get(ch) ?? 32))).toString('utf8')
  const D = await ort.InferenceSession.create(dec, OPT), parts = []
  for (const hh of hs) {
    const h = new ort.Tensor('float32', hh.data, hh.dims), ids = [...prompt]
    for (let step = 0; step < 200; step++) {
      const out = (await D.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]), encoder_hidden_states: h }, ['logits'])).logits
      const V = out.dims[2], base = (ids.length - 1) * V, L = out.data
      let best = -1, bv = -Infinity
      for (let v = 0; v < V; v++) { if (v > EOT || (step === 0 && (v === EOT || v === 220))) continue; if (L[base + v] > bv) { bv = L[base + v]; best = v } }
      if (best === EOT) break
      ids.push(best)
      const g = ids.slice(prompt.length); if (g.length > 24 && g.slice(-8).join() === g.slice(-16, -8).join() && g.slice(-8).join() === g.slice(-24, -16).join()) { ids.length -= 16; break } // repeticao
    }
    parts.push(decode(ids.slice(prompt.length)).trim())
  }
  R('decoder'); return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

if (process.argv.includes('--asr-worker')) {
  try { fs.writeFileSync('/proc/self/oom_score_adj', '1000') } catch {} // se faltar memoria, morre este processo e nao o robo
  process.once('message', async m => {
    try { process.send({ ok: true, out: m.phase === 'enc' ? await encode(m) : await decodeText(m) }, () => process.exit(0)) }
    catch (e) { process.send({ ok: false, error: e.message }, () => process.exit(0)) }
  })
}
