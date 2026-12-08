// ffmpeg embutido (ffmpeg-static): video -> figurinha animada, figurinha animada -> mp4, PCM -> audio de voz.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

let BIN = null
async function bin() {
  if (BIN) return BIN
  try { BIN = (await import('ffmpeg-static')).default } catch { BIN = null }
  if (!BIN || !fs.existsSync(BIN)) throw new Error('ffmpeg não instalado')
  return BIN
}

/** Roda ffmpeg com arquivos temporarios. inputs: [{buf, ext}], args usa {in0},{in1},{out}. */
export async function ffmpeg(inputs, args, outExt, timeoutMs = 60_000) {
  const exe = await bin()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arff-'))
  try {
    const files = inputs.map((x, i) => { const f = path.join(dir, `in${i}.${x.ext}`); fs.writeFileSync(f, x.buf); return f })
    const out = path.join(dir, 'out.' + outExt)
    const a = args.map(s => s.replace(/\{in(\d)\}/g, (_, i) => files[+i]).replace('{out}', out))
    await new Promise((res, rej) => {
      const p = spawn(exe, ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
      let err = ''
      p.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000) })
      const t = setTimeout(() => { p.kill('SIGKILL'); rej(new Error('ffmpeg demorou demais')) }, timeoutMs)
      p.on('close', code => { clearTimeout(t); code === 0 ? res() : rej(new Error('ffmpeg: ' + err.trim().split('\n').pop())) })
      p.on('error', e => { clearTimeout(t); rej(e) })
    })
    return fs.readFileSync(out)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

export const tmpId = () => crypto.randomBytes(4).toString('hex')
