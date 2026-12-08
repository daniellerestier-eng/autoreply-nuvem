// Motor do FUNIL na nuvem - porta do FlowEngine.kt (mesmas regras, mesmas mensagens).
// O "transporte" (WhatsApp ou simulador) e injetado: send(chatKey, text), sendPoll(chatKey, title, opts, multi).
import { lineOf } from './lines.js'
import { parseSelection, validate, matchesAny, render, pollText, localNow, norm } from './text.js'

export class Engine {
  constructor({ cfg, db, ai, log, transport }) {
    Object.assign(this, { cfg, db, ai, log, transport })
    this.nextSlot = new Map()
    this.busy = new Set()
    this.timer = setInterval(() => { try { this.tick() } catch (e) { this.log.error('lembrete: ' + e.message) } }, 60_000)
    this.timer.unref?.()
  }
  get c() { return this.cfg.data }
  get st() { return this.c.settings }
  flows() { return (this.c.flows || []).filter(f => f.enabled !== false && ((f.steps || []).length || (f.welcome || '').trim())) }
  findFlow(id) { return (this.c.flows || []).find(f => f.id === id) || null }
  stepIndex(flow, id) { return (flow.steps || []).findIndex(s => s.id === id) }
  key(step, i) { return (step.key || '').trim() || `etapa${i + 1}` }
  r(tpl, chatKey, answers) { return render(tpl, { contact: this.db.contact(chatKey), chatKey, answers, tz: this.st.timezone, test: chatKey.startsWith('test:') }) }

  // ------------------------------------------------------------- entrada
  /** Mensagem de texto recebida. Retorna true se o funil tratou. */
  async handle(m) {
    const { chatKey } = m
    const isNew = this.db.touchContact(chatKey, m.name, m.phone)
    if (!this.c.botEnabled) { this.log.info(`Robô desligado - "${m.name || chatKey}" não respondido`); return true }
    if (this.lineEnabled && !this.lineEnabled(lineOf(chatKey))) return true
    if (this.isBlocked(chatKey, m.phone)) { this.log.info(`"${chatKey}" bloqueado`); return true }
    if (this.db.isPaused(chatKey)) { this.log.info(`"${m.name || chatKey}" em atendimento humano - bot em silêncio`); return true }
    const text = String(m.text || '').trim()
    if (!text) return true

    let s = this.db.session(chatKey)
    if (s && s.status !== 'active') s = null
    if (s && Date.now() - s.updatedAt > this.st.timeoutMinutes * 60_000) { s.status = 'expired'; this.db.saveSession(s); s = null }

    if (this.c.flowsEnabled) {
      if (matchesAny(text, this.st.humanKeywords)) { this.handoff(chatKey, s && this.findFlow(s.flowId), s); return true }
      if (s) {
        const flow = this.findFlow(s.flowId)
        if (!flow) { s.status = 'cancelled'; this.db.saveSession(s) }
        else {
          if (this.busy.has(chatKey)) return true
          if (matchesAny(text, this.st.cancelKeywords, true)) {
            s.status = 'cancelled'; this.db.saveSession(s); this.db.bumpStat(flow.id, 'cancelled')
            this.say(chatKey, '❌ Questionário cancelado. Se precisar, é só chamar!')
          } else if (matchesAny(text, this.st.restartKeywords, true)) this.start(flow, chatKey)
          else if (matchesAny(text, this.st.backKeywords, true)) this.goBack(flow, s)
          else await this.processAnswer(flow, s, text)
          return true
        }
      }
      if (this.st.respectWorkHours && !this.withinWorkHours()) {
        this.log.info('Fora do horário de funcionamento')
        if (this.st.outsideHoursMessage) this.sayOncePerDay(chatKey, this.st.outsideHoursMessage)
        return true
      }
      const flow = this.pickFlow(chatKey, text)
      if (flow) { this.start(flow, chatKey); return true }
    }
    // Sem conversa para iniciar: IA responde (se ligada).
    if (this.ai.isConfigured()) {
      const q = this.ai.gate(text)
      if (q == null) return true
      const reply = await this.ai.chat(chatKey, q)
      if (reply) this.say(chatKey, reply)
      return true
    }
    if (isNew) this.log.info(`Nenhuma resposta configurada para "${m.name || chatKey}"`)
    return false
  }

  /** Voto em ENQUETE DO WHATSAPP (ja decifrado): nomes das opcoes marcadas. */
  async handleVote(chatKey, pollInfo, selectedNames) {
    if (!this.c.botEnabled || this.db.isPaused(chatKey)) return
    const s = this.db.session(chatKey)
    if (!s || s.status !== 'active' || s.stepId !== pollInfo.stepId || s.flowId !== pollInfo.flowId) {
      this.log.info(`Voto antigo/ fora da etapa ignorado (${chatKey})`); return
    }
    const flow = this.findFlow(s.flowId); if (!flow) return
    const idx = this.stepIndex(flow, s.stepId); if (idx < 0) return
    const step = flow.steps[idx]
    const opts = pollInfo.options || step.options.map(o => this.r(o.text, chatKey, s.answers))
    const sel = selectedNames.map(n => opts.indexOf(n)).filter(i => i >= 0)
    if (!sel.length) return // voto retirado
    if (step.multi) {
      // Enquete de varias opcoes: espera o cliente terminar de marcar (cada toque gera um voto).
      clearTimeout(this.multiTimers?.get(chatKey))
      ;(this.multiTimers ||= new Map()).set(chatKey, setTimeout(() => {
        this.multiTimers.delete(chatKey)
        const fresh = this.db.session(chatKey)
        if (fresh && fresh.status === 'active' && fresh.stepId === step.id) this.applyPoll(flow, fresh, step, idx, sel)
      }, 6000))
      return
    }
    this.applyPoll(flow, s, step, idx, sel.slice(0, 1))
  }

  /** Bloqueados: numeros (final do numero) ou nomes, separados por virgula. */
  isBlocked(chatKey, phone) {
    const items = String(this.st.blocked || '').split(',').map(s => s.trim()).filter(Boolean)
    const digits = (phone || chatKey).replace(/\D/g, '')
    const name = norm(this.db.contact(chatKey)?.name || '')
    return items.some(b => /^[\d\s+()-]+$/.test(b) ? (b.replace(/\D/g, '').length >= 6 && digits.endsWith(b.replace(/\D/g, ''))) : (name && name.includes(norm(b))))
  }

  pickFlow(chatKey, text) {
    const flows = this.flows()
    if (!flows.length) return null
    const kw = flows.find(f => f.trigger === 'keyword' && (!f.lineId || f.lineId === lineOf(chatKey)) && matchesAny(text, f.keywords))
    if (kw) return kw
    const now = Date.now()
    const line = lineOf(chatKey)
    for (const f of flows.filter(f => f.trigger !== 'keyword' && (!f.lineId || f.lineId === line || chatKey.startsWith('test:')))) {
      const last = this.db.lastRun(chatKey, f.id)
      const rh = f.repeatHours ?? 24
      if (last === 0 || (rh >= 0 && now - last > rh * 3_600_000)) return f
      this.log.info(`Conversa "${f.name}" não reiniciada para ${chatKey}: já fez há ${Math.round((now - last) / 60000)} min`)
    }
    return null
  }

  // ------------------------------------------------------------- execucao
  start(flow, chatKey) {
    const now = Date.now()
    const s = { chatKey, flowId: flow.id, stepId: '', answers: {}, status: 'active', createdAt: now, updatedAt: now, reminded: false, invalidCount: 0, history: [] }
    this.db.saveSession(s); this.db.markRun(chatKey, flow.id); this.db.bumpStat(flow.id, 'started')
    this.log.info(`Conversa "${flow.name}" iniciada para ${chatKey}`)
    if ((flow.welcome || '').trim()) this.say(chatKey, this.r(flow.welcome, chatKey, s.answers))
    this.goTo(flow, s, 0)
  }

  goTo(flow, s, start) {
    let idx = start, guard = 0
    const steps = flow.steps || []
    while (idx >= 0 && idx < steps.length && guard++ < 60) {
      const step = steps[idx]
      if (step.type === 'message') {
        this.say(s.chatKey, this.r(step.text, s.chatKey, s.answers), (step.delay || 0) * 1000)
        idx = this.nextIndex(flow, step, idx); continue
      }
      Object.assign(s, { stepId: step.id, invalidCount: 0, reminded: false, updatedAt: Date.now() })
      this.db.saveSession(s)
      this.sendPrompt(flow, step, s)
      return
    }
    this.finish(flow, s)
  }

  nextIndex(flow, step, idx) {
    if (step.next) {
      if (step.next === 'end') return Infinity
      const i = this.stepIndex(flow, step.next); if (i >= 0) return i
    }
    return idx + 1
  }

  sendPrompt(flow, step, s, prefix = '') {
    const title = this.r(step.text, s.chatKey, s.answers)
    const delay = (step.delay || 0) * 1000
    if (step.type === 'poll') {
      const opts = step.options.map(o => this.r(o.text, s.chatKey, s.answers))
      const native = (flow.pollMode || 'native') === 'native' && opts.length >= 2 && opts.length <= 12 && this.transport.sendPoll
      if (native && !prefix) {
        this.enqueue(s.chatKey, delay, async () => {
          const ok = await this.transport.sendPoll(s.chatKey, title, opts, !!step.multi, { flowId: flow.id, stepId: step.id })
          if (!ok) { this.log.warn('Enquete falhou - enviando em texto'); await this.transport.send(s.chatKey, pollText(title, opts, step.multi)) }
        })
      } else this.say(s.chatKey, prefix + pollText(title, opts, step.multi), delay)
    } else {
      const hint = { yesno: '\n_(responda Sim ou Não)_', date: '\n_(ex: 25/12/2026)_', email: '\n_(ex: nome@email.com)_' }[step.validation] || ''
      this.say(s.chatKey, prefix + title + hint, delay)
    }
  }

  async processAnswer(flow, s, text) {
    const idx = this.stepIndex(flow, s.stepId)
    if (idx < 0) { this.goTo(flow, s, 0); return }
    const step = flow.steps[idx]
    const sincePrompt = Date.now() - s.updatedAt
    s.updatedAt = Date.now()
    if (step.type === 'poll') {
      const opts = step.options.map(o => this.r(o.text, s.chatKey, s.answers))
      const sel = parseSelection(text, opts, !!step.multi)
      if (sel.length) { this.applyPoll(flow, s, step, idx, sel); return }
      if (sincePrompt < 7000 && s.invalidCount === 0) { this.log.info(`Mensagem logo após a enquete ignorada ("${text.slice(0, 20)}")`); return }
      if (this.st.aiUnderstandAnswers && this.ai.isConfigured()) {
        this.busy.add(s.chatKey)
        try {
          const r = await this.ai.classifyOption(step.text, opts, text, !!step.multi)
          const fresh = this.db.session(s.chatKey)
          if (!fresh || fresh.status !== 'active' || fresh.stepId !== step.id) return
          r.length ? this.applyPoll(flow, fresh, step, idx, r) : this.invalid(flow, fresh, step)
        } finally { this.busy.delete(s.chatKey) }
      } else this.invalid(flow, s, step)
      return
    }
    const v = validate(text, step.validation)
    if (v == null) { this.invalid(flow, s, step); return }
    s.answers[this.key(step, idx)] = v
    s.history.push(step.id)
    this.goTo(flow, s, this.nextIndex(flow, step, idx))
  }

  applyPoll(flow, s, step, idx, sel) {
    const chosen = sel.map(i => step.options[i]).filter(Boolean)
    if (!chosen.length) return
    s.answers[this.key(step, idx)] = chosen.map(o => o.text).join(', ')
    s.history.push(step.id)
    for (const o of chosen) {
      this.db.addVote(flow.id, step.id, o.text)
      if (o.tag) o.tag.split(',').forEach(t => this.db.addTag(s.chatKey, t))
      if ((o.reply || '').trim()) this.say(s.chatKey, this.r(o.reply, s.chatKey, s.answers))
    }
    this.log.info(`${s.chatKey} escolheu ${chosen.map(o => o.text).join(', ')}`)
    if (chosen.some(o => o.human)) { this.db.saveSession(s); this.handoff(s.chatKey, flow, s, !chosen.some(o => (o.reply || '').trim())); return }
    // Varias opcoes marcadas: so encerra se TODAS encerram
    if (chosen.every(o => o.end)) { this.finish(flow, s); return }
    const jump = chosen.find(o => o.goto)?.goto
    const next = jump === 'end' ? Infinity : jump && this.stepIndex(flow, jump) >= 0 ? this.stepIndex(flow, jump) : this.nextIndex(flow, step, idx)
    this.goTo(flow, s, next)
  }

  invalid(flow, s, step) {
    s.invalidCount++; s.updatedAt = Date.now()
    if (s.invalidCount >= 5) { s.status = 'cancelled'; this.db.saveSession(s); this.db.bumpStat(flow.id, 'cancelled'); this.log.warn(`${s.chatKey} saiu da conversa após respostas inválidas`); return }
    this.db.saveSession(s)
    const msg = step.type === 'poll' ? this.st.invalidText : ({
      number: 'Por favor, envie apenas números. 🔢', email: 'Esse e-mail parece inválido. Pode conferir? 📧',
      phone: 'Envie um telefone com DDD (ex: 11 91234-5678). 📱', date: 'Envie a data no formato dd/mm/aaaa. 📅',
      yesno: 'Responda apenas *Sim* ou *Não*. 🙂'
    }[step.validation] || 'Pode responder com um pouco mais de detalhe?')
    if (s.invalidCount % 2 === 0) this.sendPrompt(flow, step, s, msg + '\n\n'); else this.say(s.chatKey, msg)
  }

  goBack(flow, s) {
    const prev = s.history.pop()
    if (!prev) { this.say(s.chatKey, 'Você já está na primeira pergunta. 🙂'); const st = flow.steps.find(x => x.id === s.stepId); if (st) this.sendPrompt(flow, st, s); return }
    const i = this.stepIndex(flow, prev); if (i < 0) return
    delete s.answers[this.key(flow.steps[i], i)]
    this.say(s.chatKey, '↩️ Voltando…')
    this.goTo(flow, s, i)
  }

  async finish(flow, s) {
    Object.assign(s, { status: 'done', updatedAt: Date.now() }); this.db.saveSession(s)
    this.db.bumpStat(flow.id, 'completed')
    const c = this.db.contact(s.chatKey)
    const name = c?.name || s.chatKey
    const ordered = {}
    flow.steps.forEach((st, i) => { const k = this.key(st, i); if (k in s.answers) ordered[k] = s.answers[k] })
    Object.assign(ordered, s.answers)
    let text = this.r(flow.final || '', s.chatKey, s.answers)
    if (flow.aiFinal && this.ai.isConfigured()) text = (await this.ai.writeFinal(flow, name, ordered)) || text
    if (text) this.say(s.chatKey, text)
    this.db.addLead({ chatKey: s.chatKey, name, phone: c?.phone || '', flowId: flow.id, flowName: flow.name, answers: ordered, finalText: text, tags: c?.tags || [] })
    this.log.info(`Conversa "${flow.name}" concluída por ${name}`)
    this.onLead?.(name, flow, ordered)
  }

  handoff(chatKey, flow, s, sendMessage = true) {
    if (s) { s.status = 'human'; s.updatedAt = Date.now(); this.db.saveSession(s) }
    if (flow) this.db.bumpStat(flow.id, 'human')
    this.db.addTag(chatKey, 'humano')
    if (sendMessage) this.say(chatKey, this.r(this.st.humanMessage, chatKey, s?.answers || {}))
    if (!chatKey.startsWith('test:')) this.db.setPaused(chatKey, Date.now() + this.st.humanPauseMinutes * 60_000)
    this.log.info(`${chatKey} pediu atendente humano`)
    this.onHuman?.(chatKey)
  }

  withinWorkHours() {
    const st = this.st
    if (!st.workHoursEnabled) return true
    const h = localNow(st.timezone).hour
    return st.workStartHour <= st.workEndHour ? h >= st.workStartHour && h < st.workEndHour : h >= st.workStartHour || h < st.workEndHour
  }

  sayOncePerDay(chatKey, text) {
    const c = this.db.contact(chatKey); const day = new Date().toISOString().slice(0, 10)
    if (!c || c.outsideSent === day) return
    c.outsideSent = day; this.db.save()
    this.say(chatKey, this.r(text, chatKey, {}))
  }

  // ------------------------------------------------------------- envio em ordem, com pausa "humana"
  reserve(chatKey, extraMs) {
    const base = this.st.typingDelayMs ?? 1500
    const jitter = base > 0 ? Math.round(base * (0.6 + Math.random() * 0.8)) : 0
    const now = Date.now()
    const at = Math.max(now, this.nextSlot.get(chatKey) || 0) + jitter + extraMs
    this.nextSlot.set(chatKey, at)
    return at - now
  }
  enqueue(chatKey, extraMs, fn) {
    const wait = this.reserve(chatKey, extraMs)
    // encadeia por conversa: a proxima so sai depois que a anterior foi entregue
    const t0 = Date.now()
    const prev = this.chain?.get(chatKey) || Promise.resolve()
    const p = prev.then(() => new Promise(r => setTimeout(r, Math.max(0, wait - (Date.now() - t0))))).then(fn).catch(e => this.log.error('envio: ' + e.message))
    ;(this.chain ||= new Map()).set(chatKey, p)
    return p
  }
  say(chatKey, text, extraMs = 0) {
    if (!text || !String(text).trim()) return
    this.enqueue(chatKey, extraMs, () => this.transport.send(chatKey, text))
  }
  /** Espera todas as mensagens pendentes (testes). */
  async drain() { for (let i = 0; i < 5; i++) await Promise.all([...(this.chain?.values() || [])]) }

  tick() {
    if (!this.c.flowsEnabled || !this.c.botEnabled) return
    const now = Date.now()
    for (const s of this.db.activeSessions()) {
      const idle = now - s.updatedAt
      if (idle > this.st.timeoutMinutes * 60_000) { s.status = 'expired'; this.db.saveSession(s); continue }
      if (this.st.reminderMinutes > 0 && !s.reminded && idle > this.st.reminderMinutes * 60_000) {
        s.reminded = true; this.db.saveSession(s)
        this.say(s.chatKey, this.r(this.st.reminderText, s.chatKey, s.answers))
      }
    }
  }
  stop() { clearInterval(this.timer) }
}
