// Vigia: se o processo principal travar (motor de chamada bloqueando a thread), mata e o systemd reinicia.
import { Worker } from 'node:worker_threads'
const LIMIT = +process.env.WATCHDOG_SEC || 90 // o motor de chamada pode segurar a thread ~45s ao iniciar
const beat = new Int32Array(new SharedArrayBuffer(4))
const tick = () => Atomics.store(beat, 0, Math.floor(Date.now() / 1000))
tick(); setInterval(tick, 2000).unref()
if (process.env.RENDER !== 'true' || process.env.WATCHDOG) {
  const w = new Worker(`
    const { workerData: { beat, limit, pid } } = require('node:worker_threads')
    const fs = require('node:fs'), t0 = Date.now()
    setInterval(() => {
      if (Date.now() - t0 < 180000) return
      const late = Math.floor(Date.now() / 1000) - Atomics.load(beat, 0)
      if (late > limit) {
        try { fs.appendFileSync(process.env.DATA_DIR ? process.env.DATA_DIR + '/watchdog.log' : '/tmp/arn-watchdog.log', new Date().toISOString() + ' travado ' + late + 's, reiniciando\\n') } catch {}
        console.error('[watchdog] processo travado ha ' + late + 's, reiniciando')
        process.kill(pid, 'SIGKILL')
      }
    }, 5000)`, { eval: true, workerData: { beat, limit: LIMIT, pid: process.pid } })
  w.unref(); w.on('error', () => {})
}
