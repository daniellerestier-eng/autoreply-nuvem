// Mensagem repetida em grupo: a cada X tempo (minimo 40s) o robo manda 1 ou 2 mensagens no grupo escolhido.
// Varias tarefas ao mesmo tempo, liga/desliga, sobrevive a reinicio (salvo no db).
import { render } from './broadcast.js'
const MIN = 40, MAX_TASKS = 30
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** "40s" "5m" "1h30m" "90" (sem unidade = segundos) -> segundos */
export function parseEvery(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(',', '.')
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(+s)
  let t = 0, ok = false
  for (const [, n, u] of s.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hora|horas|m|min|mins|minuto|minutos|s|seg|segs|segundo|segundos)(?![a-z])/g)) { ok = true; t += +n * (u[0] === 'h' ? 3600 : u[0] === 'm' ? 60 : 1) }
  return ok ? Math.round(t) : NaN
}
export const fmtEvery = s => s % 3600 === 0 ? `${s / 3600}h` : s >= 3600 ? `${Math.floor(s / 3600)}h${Math.round(s % 3600 / 60)}min` : s % 60 === 0 ? `${s / 60} min` : s > 60 ? `${Math.floor(s / 60)}min${s % 60}s` : `${s}s`

export class Repeat {
  constructor({ db, lines, log }) {
    Object.assign(this, { db, lines, log })
    this.st = (db.d.repeat ||= { tasks: [] })
    this.busy = new Set()
    const now = Date.now()
    for (const t of this.st.tasks) if (t.on && (!t.next || t.next < now)) t.next = now + 20_000 // reinicio: retoma sem rajada
    this.timer = setInterval(() => this.tick(), 2000)
    this.timer.unref?.()
  }
  save() { this.db.save?.() }
  list() { return this.st.tasks }
  find(id) { const t = this.st.tasks.find(x => x.id === String(id)); if (!t) throw new Error('Tarefa não encontrada.'); return t }
  check({ every, msgs }) {
    const sec = typeof every === 'number' ? Math.round(every) : parseEvery(every)
    if (!Number.isFinite(sec) || sec < MIN) throw new Error(`O intervalo mínimo é ${MIN} segundos.`)
    if (sec > 30 * 86400) throw new Error('Intervalo máximo: 30 dias.')
    const m = (Array.isArray(msgs) ? msgs : [msgs]).map(x => String(x || '').trim()).filter(Boolean).slice(0, 2)
    if (!m.length) throw new Error('Escreva pelo menos 1 mensagem.')
    if (m.some(x => x.length > 4000)) throw new Error('Mensagem muito longa (máx. 4000 letras).')
    return { sec, m }
  }
  /** cria: { line, group, groupName, every (seg ou "5m"), msgs:[1 ou 2], mode:'ambas'|'alternar', now } */
  add(o) {
    if (this.st.tasks.length >= MAX_TASKS) throw new Error(`Máximo de ${MAX_TASKS} tarefas.`)
    const group = String(o.group || '').trim()
    if (!/^\d{6,}(-\d+)?@g\.us$/.test(group)) throw new Error('Escolha um grupo.')
    const { sec, m } = this.check(o)
    const t = { id: Math.random().toString(36).slice(2, 8), line: o.line || 'main', group, groupName: String(o.groupName || '').slice(0, 80), every: sec, msgs: m,
      mode: o.mode === 'alternar' ? 'alternar' : 'ambas', on: true, idx: 0, sent: 0, fails: 0, err: '', created: Date.now(), last: 0, next: Date.now() + (o.now === false ? sec * 1000 : 3000) }
    this.st.tasks.push(t); this.save()
    this.log.info(`🔁 Repetição criada: ${t.groupName || t.group} a cada ${fmtEvery(sec)} (${m.length} msg)`)
    return t
  }
  update(id, o) {
    const t = this.find(id)
    if (o.every != null || o.msgs != null) { const { sec, m } = this.check({ every: o.every ?? t.every, msgs: o.msgs ?? t.msgs }); t.every = sec; t.msgs = m; t.idx = 0 }
    if (o.mode) t.mode = o.mode === 'alternar' ? 'alternar' : 'ambas'
    if (o.on != null) { t.on = !!o.on; if (t.on) { t.fails = 0; t.err = ''; t.next = Date.now() + 3000 } }
    if (o.every != null && t.on) t.next = Math.min(t.next || Infinity, Date.now() + t.every * 1000)
    this.save(); return t
  }
  remove(id) { const t = this.find(id); this.st.tasks = this.st.tasks.filter(x => x !== t); this.save(); return t }
  async fire(t) {
    const wa = this.lines.get(t.line)
    if (!wa || wa.state !== 'open') { t.err = 'WhatsApp desconectado: tentando de novo'; t.next = Date.now() + 30_000; return }
    const key = t.line === 'main' ? t.group : `${t.line}~${t.group}`
    const meta = await wa.sock.groupMetadata(t.group).catch(e => ({ __err: e }))
    if (meta?.__err || !meta?.id) { // saiu do grupo / grupo apagado
      t.fails++; t.err = 'o robô não está mais nesse grupo'
      if (t.fails >= 3) { t.on = false; t.err += ' (desligada)'; this.log.warn(`🔁 Repetição ${t.id} desligada: ${t.err}`) }
      t.next = Date.now() + Math.max(t.every, 120) * 1000; return
    }
    t.groupName = meta.subject || t.groupName
    const me = [wa.sock.user?.id, wa.sock.user?.lid].map(x => String(x || '').split(/[:@]/)[0]).filter(Boolean)
    const mine = meta.participants?.find(p => [p.id, p.lid, p.phoneNumber].some(x => me.includes(String(x || '').split(/[:@]/)[0])))
    if (meta.announce && mine && !mine.admin) { t.err = 'só admins podem falar nesse grupo: torne o robô admin'; t.next = Date.now() + Math.max(t.every, 120) * 1000; return }
    const list = t.mode === 'alternar' && t.msgs.length > 1 ? [t.msgs[t.idx++ % t.msgs.length]] : t.msgs
    let ok = true
    for (const [i, m] of list.entries()) {
      if (i) await sleep(1500 + Math.random() * 2000)
      ok = (await wa.send(key, render(m, { nome: t.groupName, numero: '' }))) && ok
    }
    if (ok) { t.sent++; t.fails = 0; t.err = '' } else { t.fails++; t.err = 'falha ao enviar' }
    t.last = Date.now()
  }
  async tick() {
    const now = Date.now()
    for (const t of this.st.tasks) {
      if (!t.on || t.next > now || this.busy.has(t.id)) continue
      this.busy.add(t.id)
      t.next = now + t.every * 1000 // agenda antes: envio lento nao acumula
      this.fire(t).catch(e => { t.fails++; t.err = String(e?.message || e).slice(0, 100) })
        .finally(() => { this.busy.delete(t.id); this.save() })
    }
  }
}
