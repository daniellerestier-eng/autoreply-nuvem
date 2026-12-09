// No Render: troca este processo pelo supervisor de atualizacao rapida (scripts/live.sh). Roda antes de tudo.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const sh = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'live.sh')
if (process.env.RENDER && !process.env.ARN_LIVE && !process.env.NO_LIVE && typeof process.execve === 'function' && fs.existsSync(sh)) {
  try { process.execve('/bin/bash', ['bash', sh], process.env) } catch (e) { console.error('live: ' + e.message) }
}
