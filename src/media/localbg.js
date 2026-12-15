// Tirar fundo NO PROPRIO SERVIDOR (sem internet, sem cota, sem chave): modelo U2-Net leve (u2netp, Apache-2.0, 4,7 MB).
// Roda num PROCESSO SEPARADO que abre, recorta e fecha: a memoria volta toda para o sistema,
// e se faltar memoria quem cai e esse processo, nunca o robo.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createRequire as __cr } from 'node:module'
const ortOk = () => { try { __cr(import.meta.url).resolve('onnxruntime-node'); return true } catch { return false } }

const MODEL = { file: 'u2netp.onnx', min: 4_000_000, urls: ['https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx'] }
const SIZE = 320
const SELF = fileURLToPath(import.meta.url)

async function modelPath(dir) {
  const f = path.join(dir || process.env.DATA_DIR || os.tmpdir(), MODEL.file)
  if (fs.existsSync(f) && fs.statSync(f).size > MODEL.min) return f
  let err
  for (const u of MODEL.urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(120_000) })
      if (!r.ok) throw new Error('HTTP ' + r.status)
      fs.writeFileSync(f + '.part', Buffer.from(await r.arrayBuffer())); fs.renameSync(f + '.part', f)
      return f
    } catch (e) { err = e }
  }
  throw new Error('não baixou o modelo de recorte: ' + err?.message)
}

/** Foto -> PNG sem fundo (processo separado, ate 90 s). */
export function localRemoveBg(buf, dir) {
  if (!ortOk()) return Promise.reject(new Error('recorte local indisponível neste servidor'))
  const lane = fn => { const p = (globalThis.__heavyLane || Promise.resolve()).then(fn, fn); globalThis.__heavyLane = p.catch(() => {}); return p }
  return lane(() => removeBgNow(buf, dir))
}
async function removeBgNow(buf, dir) {
  // trava: o recorte precisa de ~250 MB livres; com o robo ja pesado, nao arrisca derrubar o servidor
  if (process.memoryUsage().rss > 250 * 1048576 && !process.env.BIG_RAM) throw Object.assign(new Error('memória alta, recorte local pulado'), { userMsg: 'O servidor está ocupado agora 😅 Tente de novo em 1 minuto.' })
  const model = await modelPath(dir)
  return new Promise((ok, bad) => {
    const p = fork(SELF, ['--bg-worker'], { serialization: 'advanced', execArgv: ['--max-old-space-size=160'], env: { ...process.env, MALLOC_ARENA_MAX: '1', MALLOC_TRIM_THRESHOLD_: '131072', MALLOC_MMAP_THRESHOLD_: '131072' }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    let errTxt = '', done = false
    const end = (f, v) => { if (done) return; done = true; clearTimeout(t); f(v) }
    p.stderr.on('data', d => { errTxt = (errTxt + d).slice(-500) })
    const t = setTimeout(() => { p.kill('SIGKILL'); end(bad, new Error('recorte local demorou demais')) }, 90_000)
    p.on('message', m => m.ok ? end(ok, Buffer.from(m.png)) : end(bad, new Error(m.error)))
    p.on('exit', code => end(bad, new Error(`recorte local parou (${code === null ? 'sem memória' : code}) ${errTxt.trim().split('\n').pop() || ''}`)))
    p.send({ buf, model })
  })
}

// ------------------------------------------------------------------ processo do recorte
async function work(buf, model) {
  const sharp = (await import('sharp')).default
  const ortm = await import('onnxruntime-node'), ort = ortm.InferenceSession ? ortm : ortm.default
  sharp.cache(false); sharp.concurrency(1)
  const s = await ort.InferenceSession.create(model, { intraOpNumThreads: 1, interOpNumThreads: 1, graphOptimizationLevel: 'all', enableCpuMemArena: false, enableMemPattern: false })
  const src = sharp(await sharp(buf).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).png().toBuffer())
  const { width: W, height: H } = await src.metadata()
  const rgb = await src.clone().removeAlpha().resize(SIZE, SIZE, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer()
  let max = 1; for (let i = 0; i < rgb.length; i++) if (rgb[i] > max) max = rgb[i]
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225], N = SIZE * SIZE
  const input = new Float32Array(3 * N)
  for (let p = 0; p < N; p++) for (let c = 0; c < 3; c++) input[c * N + p] = (rgb[p * 3 + c] / max - mean[c]) / std[c]
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
  const pred = out[s.outputNames[0]].data
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < N; i++) { if (pred[i] < lo) lo = pred[i]; if (pred[i] > hi) hi = pred[i] }
  const mask = Buffer.alloc(N); for (let i = 0; i < N; i++) mask[i] = Math.round(255 * (pred[i] - lo) / (hi - lo || 1))
  const { data: alpha, info } = await sharp(mask, { raw: { width: SIZE, height: SIZE, channels: 1 } }).resize(W, H, { fit: 'fill', kernel: 'cubic' }).blur(0.6).toColourspace('b-w').extractChannel(0).raw().toBuffer({ resolveWithObject: true })
  if (info.channels !== 1 || info.width !== W) throw new Error('máscara inválida')
  const rgbFull = await src.clone().removeAlpha().raw().toBuffer()
  const rgba = Buffer.alloc(W * H * 4)
  for (let i = 0, j = 0, k = 0; i < W * H; i++, j += 3, k += 4) {
    rgba[k] = rgbFull[j]; rgba[k + 1] = rgbFull[j + 1]; rgba[k + 2] = rgbFull[j + 2]
    const a = alpha[i]; rgba[k + 3] = a < 18 ? 0 : a > 235 ? 255 : a
  }
  return sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer()
}

if (process.argv.includes('--bg-worker')) {
  try { fs.writeFileSync('/proc/self/oom_score_adj', '1000') } catch {} // se faltar memoria, morre este processo e nao o robo
  process.once('message', async ({ buf, model }) => {
    try { process.send({ ok: true, png: await work(Buffer.from(buf), model) }, () => process.exit(0)) }
    catch (e) { process.send({ ok: false, error: e.message }, () => process.exit(0)) }
  })
}
