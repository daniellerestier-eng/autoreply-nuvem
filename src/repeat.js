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

const GJ = /^\d{6,}(-\d+)?@g\.us$/, MAX_GROUPS = 50
// tarefa antiga (1 grupo) -> lista de grupos; groupName = resumo para mostrar
function norm(t) {
  if (!Array.isArray(t.groups)) t.groups = t.group ? [{ id: t.group, name: t.groupName || '' }] : []
  t.group = t.groups[0]?.id || ''
  t.groupName = t.groups.length > 1 ? `${t.groups.length} grupos: ` + t.groups.map(g => g.name || g.id.split('@')[0]).join(', ').slice(0, 120) : (t.groups[0]?.name || '')
  return t
}

export class Repeat {
  constructor({ db, lines, log }) {
    Object.assign(this, { db, lines, log })
    this.st = (db.d.repeat ||= { tasks: [] })
    this.busy = new Set()
    const now = Date.now()
    for (const t of this.st.tasks) { norm(t); if (t.on && (!t.next || t.next < now)) t.next = now + 20_000 } // reinicio: retoma sem rajada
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
    const raw = Array.isArray(o.groups) && o.groups.length ? o.groups : [{ id: o.group, name: o.groupName }]
    const seen = new Set(), groups = []
    for (const g of raw) { const id = String((typeof g === 'string' ? g : g?.id) || '').trim(); if (GJ.test(id) && !seen.has(id)) { seen.add(id); groups.push({ id, name: String(g?.name || '').slice(0, 80) }) } }
    if (!groups.length) throw new Error('Escolha pelo menos um grupo.')
    if (groups.length > MAX_GROUPS) throw new Error(`Máximo de ${MAX_GROUPS} grupos por repetição.`)
    const { sec, m } = this.check(o)
    const t = { id: Math.random().toString(36).slice(2, 8), line: o.line || 'main', groups, every: sec, msgs: m,
      mode: o.mode === 'alternar' ? 'alternar' : 'ambas', on: true, idx: 0, sent: 0, fails: 0, err: '', created: Date.now(), last: 0, next: Date.now() + (o.now === false ? sec * 1000 : 3000) }
    norm(t); this.st.tasks.push(t); this.save()
    this.log.info(`🔁 Repetição criada: ${t.groupName || t.group} a cada ${fmtEvery(sec)} (${m.length} msg)`)
    return t
  }
  update(id, o) {
    const t = this.find(id)
    if (o.every != null || o.msgs != null) { const { sec, m } = this.check({ every: o.every ?? t.every, msgs: o.msgs ?? t.msgs }); t.every = sec; t.msgs = m; t.idx = 0 }
    if (o.mode) t.mode = o.mode === 'alternar' ? 'alternar' : 'ambas'
    if (o.on != null) { t.on = !!o.on; if (t.on) { t.fails = 0; t.err = ''; t.groups?.forEach(g => { g.fails = 0; g.err = '' }); t.next = Date.now() + 3000 } }
    if (o.every != null && t.on) t.next = Math.min(t.next || Infinity, Date.now() + t.every * 1000)
    this.save(); return t
  }
  remove(id) { const t = this.find(id); this.st.tasks = this.st.tasks.filter(x => x !== t); this.save(); return t }
  /** manda para 1 grupo; retorna '' (ok) ou o motivo da falha */
  async fireOne(wa, t, g, list) {
    const key = t.line === 'main' ? g.id : `${t.line}~${g.id}`
    const meta = await wa.sock.groupMetadata(g.id).catch(e => ({ __err: e }))
    if (meta?.__err || !meta?.id) { g.fails = (g.fails || 0) + 1; return g.err = 'o robô não está mais nesse grupo' }
    g.name = meta.subject || g.name
    const me = [wa.sock.user?.id, wa.sock.user?.lid].map(x => String(x || '').split(/[:@]/)[0]).filter(Boolean)
    const mine = meta.participants?.find(p => [p.id, p.lid, p.phoneNumber].some(x => me.includes(String(x || '').split(/[:@]/)[0])))
    if (meta.announce && mine && !mine.admin) return g.err = 'só admins falam nesse grupo: torne o robô admin'
    let ok = true
    for (const [i, m] of list.entries()) {
      if (i) await sleep(1500 + Math.random() * 2000)
      ok = (await wa.send(key, render(m, { nome: g.name, numero: '' }))) && ok
    }
    if (!ok) return g.err = 'falha ao enviar'
    g.fails = 0; g.err = ''; g.sent = (g.sent || 0) + 1; return ''
  }
  async fire(t) {
    norm(t)
    const wa = this.lines.get(t.line)
    if (!wa || wa.state !== 'open') { t.err = 'WhatsApp desconectado: tentando de novo'; t.next = Date.now() + 30_000; return }
    const list = t.mode === 'alternar' && t.msgs.length > 1 ? [t.msgs[t.idx++ % t.msgs.length]] : t.msgs
    const live = t.groups.filter(g => (g.fails || 0) < 3)
    let okN = 0
    for (const [i, g] of live.entries()) {
      if (i) await sleep(2500 + Math.random() * 3500) // varios grupos: um de cada vez, com intervalo
      const e = await this.fireOne(wa, t, g, list).catch(e => g.err = String(e?.message || e).slice(0, 100))
      if (!e) okN++
    }
    const bad = t.groups.filter(g => g.err)
    t.err = bad.length ? bad.map(g => `${g.name || g.id.split('@')[0]}: ${g.err}${(g.fails || 0) >= 3 ? ' (pulado)' : ''}`).join(' · ').slice(0, 300) : ''
    if (okN) { t.sent++; t.fails = 0 } else t.fails++
    if (!t.groups.some(g => (g.fails || 0) < 3)) { t.on = false; t.err += ' (desligada)'; this.log.warn(`🔁 Repetição ${t.id} desligada: robô fora dos grupos`) }
    norm(t); t.last = Date.now()
    if (!okN && t.on) t.next = Math.max(t.next, Date.now() + Math.max(t.every, 120) * 1000)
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
