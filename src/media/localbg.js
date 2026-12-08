// Tirar fundo NO PROPRIO SERVIDOR (sem internet, sem cota, sem chave): modelo Silueta (U2-Net, Apache-2.0).
// O modelo (~44 MB) e baixado uma vez do Hugging Face e fica em cache. Roda em ~1-3 s na CPU.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const MODEL_URL = 'https://huggingface.co/jellybox/silueta/resolve/main/silueta_320.onnx'
const SIZE = 320
let session = null, loading = null, idleTimer = null

async function modelPath(dir) {
  const f = path.join(dir || process.env.DATA_DIR || os.tmpdir(), 'silueta_320.onnx')
  if (fs.existsSync(f) && fs.statSync(f).size > 40_000_000) return f
  const r = await fetch(MODEL_URL, { signal: AbortSignal.timeout(180_000) })
  if (!r.ok) throw new Error('não baixou o modelo de recorte (HTTP ' + r.status + ')')
  fs.writeFileSync(f + '.part', Buffer.from(await r.arrayBuffer())); fs.renameSync(f + '.part', f)
  return f
}

async function getSession(dir) {
  if (session) return session
  loading ||= (async () => {
    const ort = await import('onnxruntime-node')
    session = await ort.InferenceSession.create(await modelPath(dir), { intraOpNumThreads: 1, interOpNumThreads: 1, graphOptimizationLevel: 'all', enableCpuMemArena: false })
    return session
  })().finally(() => { loading = null })
  return loading
}
/** Solta a memoria do modelo depois de 3 min sem uso (plano gratis tem pouca RAM). */
function scheduleRelease() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(async () => { try { await session?.release?.() } catch {} session = null }, 900_000)
  idleTimer.unref?.()
}

export async function localRemoveBg(buf, dir) {
  const ort = await import('onnxruntime-node')
  const s = await getSession(dir)
  const src = sharp(buf).rotate()
  const { width: W, height: H } = await src.metadata().then(m => (m.orientation || 1) >= 5 ? { width: m.height, height: m.width } : m)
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
  scheduleRelease()
  return sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer()
}
