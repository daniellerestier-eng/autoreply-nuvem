// Persistencia simples em JSON (atomica: grava em .tmp e renomeia). Sem dependencias nativas.
import fs from 'node:fs'
import path from 'node:path'

export class JsonStore {
  /** kv = { client, key, raw } para guardar no Redis em vez de arquivo. */
  constructor(file, defaults, kv = null) {
    this.file = file
    this.kv = kv
    this.timer = null
    let loaded = {}
    if (kv) { try { loaded = kv.raw ? JSON.parse(kv.raw) : {} } catch { /* vazio */ } }
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      try { loaded = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* primeiro uso */ }
    }
    this.data = { ...structuredClone(defaults), ...loaded }
  }
  save() {
    if (this.timer) return
    this.timer = setTimeout(() => { this.timer = null; this.flush() }, 400)
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    if (this.kv) { this.kv.client.set(this.kv.key, JSON.stringify(this.data)).catch(() => {}); return }
    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(this.data))
    fs.renameSync(tmp, this.file)
  }
}

/** Banco do robo: contatos, sessoes do funil, leads, estatisticas, memoria da IA, enquetes. */
export class BotDb {
  constructor(dir, kv = null) {
    this.s = new JsonStore(path.join(dir, 'db.json'), {
      contacts: {}, sessions: {}, runs: {}, leads: [], stats: {}, votes: {}, memory: {}, polls: {}, daily: {}
    }, kv)
    this.d = this.s.data
  }
  save() { this.s.save() }

  touchContact(chatKey, name, phone) {
    const now = Date.now()
    let c = this.d.contacts[chatKey]
    const isNew = !c
    if (!c) c = this.d.contacts[chatKey] = { chatKey, name: '', phone: '', tags: [], pausedUntil: 0, firstSeen: now, lastSeen: now, msgs: 0 }
    if (name && !/^\+?\d+$/.test(name)) c.name = name
    if (phone) c.phone = phone
    c.lastSeen = now; c.msgs = (c.msgs || 0) + 1
    this.bumpDaily('received')
    this.save()
    return isNew
  }
  contact(chatKey) { return this.d.contacts[chatKey] || null }
  addTag(chatKey, tag) {
    const c = this.d.contacts[chatKey]; const t = String(tag).trim()
    if (c && t && !c.tags.includes(t)) { c.tags.push(t); this.save() }
  }
  setPaused(chatKey, until) { const c = this.d.contacts[chatKey]; if (c) { c.pausedUntil = until; this.save() } }
  isPaused(chatKey) { const c = this.d.contacts[chatKey]; return !!c && c.pausedUntil > Date.now() }

  session(chatKey) { return this.d.sessions[chatKey] || null }
  saveSession(s) { this.d.sessions[s.chatKey] = s; this.save() }
  activeSessions() { return Object.values(this.d.sessions).filter(s => s.status === 'active') }
  resetContact(chatKey) { delete this.d.sessions[chatKey]; for (const k of Object.keys(this.d.runs)) if (k.startsWith(chatKey + '|')) delete this.d.runs[k]; delete this.d.memory[chatKey]; this.save() }

  lastRun(chatKey, flowId) { return this.d.runs[chatKey + '|' + flowId] || 0 }
  markRun(chatKey, flowId) { this.d.runs[chatKey + '|' + flowId] = Date.now(); this.save() }
  clearRuns(flowId) { for (const k of Object.keys(this.d.runs)) if (!flowId || k.endsWith('|' + flowId)) delete this.d.runs[k]; this.save() }
  /** Reiniciar para todos: a proxima mensagem de cada cliente comeca da 1a mensagem (boas-vindas). */
  restartAll(flowId) {
    for (const k of Object.keys(this.d.runs)) if (!flowId || k.endsWith('|' + flowId)) delete this.d.runs[k]
    for (const [k, s] of Object.entries(this.d.sessions)) if (!flowId || s.flowId === flowId) delete this.d.sessions[k]
    for (const c of Object.values(this.d.contacts)) c.pausedUntil = 0
    this.d.memory = {}
    this.save()
  }

  bumpStat(flowId, field) {
    const st = this.d.stats[flowId] ||= { started: 0, completed: 0, cancelled: 0, human: 0 }
    st[field] = (st[field] || 0) + 1; this.save()
  }
  bumpDaily(field) {
    const day = new Date().toISOString().slice(0, 10)
    const d = this.d.daily[day] ||= { received: 0, sent: 0, leads: 0 }
    d[field] = (d[field] || 0) + 1
    const days = Object.keys(this.d.daily).sort(); while (days.length > 60) delete this.d.daily[days.shift()]
  }
  addVote(flowId, stepId, option) {
    const k = flowId + '|' + stepId; const v = this.d.votes[k] ||= {}
    v[option] = (v[option] || 0) + 1; this.save()
  }
  addLead(lead) {
    this.d.leads.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), ...lead })
    if (this.d.leads.length > 2000) this.d.leads.length = 2000
    this.bumpDaily('leads'); this.save()
  }
  lastLeadAnswers(chatKey) { return this.d.leads.find(l => l.chatKey === chatKey)?.answers || null }

  memory(chatKey, turns) { return (this.d.memory[chatKey] || []).slice(-turns * 2) }
  remember(chatKey, role, text, turns) {
    const m = this.d.memory[chatKey] ||= []
    m.push([role, String(text).slice(0, 1500)])
    while (m.length > turns * 2) m.shift()
    this.save()
  }

  putPoll(id, info) {
    this.d.polls[id] = { ...info, at: Date.now() }
    const ids = Object.keys(this.d.polls)
    if (ids.length > 1500) ids.sort((a, b) => this.d.polls[a].at - this.d.polls[b].at).slice(0, ids.length - 1500).forEach(i => delete this.d.polls[i])
    this.save()
  }
  poll(id) { return this.d.polls[id] || null }
}
