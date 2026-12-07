// Registro em memoria (ultimas 400 linhas) + console (journalctl).
export function makeLog() {
  const lines = []
  const add = (level, msg) => {
    const e = { t: Date.now(), level, msg: String(msg) }
    lines.push(e); if (lines.length > 400) lines.shift()
    console.log(`[${new Date(e.t).toISOString()}] ${level.toUpperCase()} ${e.msg}`)
  }
  return { lines, info: m => add('info', m), warn: m => add('warn', m), error: m => add('error', m) }
}
