// Envio em massa: lista de numeros (com nome e campos extras) + mensagem personalizada.
// Envia um por vez, com intervalo aleatorio (parece humano, protege o numero), pausa/continua/cancela
// e continua sozinho depois de um reinicio do servidor.
const MAX = 1000
const sleep = ms => new Promise(r => setTimeout(r, ms))
const rnd = (a, b) => a + Math.random() * (b - a)

/** "5524999998888 Joao", "Joao;24999998888;Centro", "+1 305 555 1234 - Ana" -> { numero, nome, campos } */
export function parseList(text) {
  const out = [], bad = [], seen = new Set()
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    // grupo: link de convite ou id (123...@g.us), com nome opcional
    const gl = line.match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,})/), gj = line.match(/\b(\d{6,}(?:-\d+)?@g\.us)\b/)
    if (gl || gj) {
      const k = gj ? gj[1] : 'convite:' + gl[1]
      if (!seen.has(k)) { seen.add(k); out.push({ grupo: k, numero: '', nome: line.replace(gl?.[0] || gj[0], ' ').replace(/https?:\/\/\S*/g, '').replace(/^[\s;,|\-–:]+|[\s;,|\-–:]+$/g, ''), campos: [] }) }
      continue
    }
    const parts = line.split(/\s*[;,\t|]\s*/).filter(Boolean)
    let numero = '', intl = false, rest = []
    for (const p of parts) {
      const d = p.replace(/[\s().-]/g, '')
      if (!numero && /^(\+|00)?\d{8,15}$/.test(d)) { intl = /^(\+|00)/.test(d); numero = d.replace(/^\+|^00/, '') }
      else rest.push(p)
    }
    if (!numero) { // numero e nome no mesmo pedaco: "Joao 24 99999-8888"
      const m = line.match(/(\+|00)?[\d\s().-]{8,22}\d/)
      const d = m ? m[0].replace(/[\s().-]/g, '') : ''
      if (/^(\+|00)?\d{8,15}$/.test(d)) { intl = /^(\+|00)/.test(d); numero = d.replace(/^\+|^00/, ''); rest = [line.replace(m[0], ' ').replace(/^[\s\-–:]+|[\s\-–:]+$/g, '')].filter(Boolean) }
    }
    if (!numero) { bad.push(line); continue }
    if (!intl && numero.length <= 11) numero = '55' + numero // brasileiro sem DDI
    if (seen.has(numero)) continue
    seen.add(numero)
    const nome = (rest.shift() || '').replace(/^[\s\-–:]+|[\s\-–:]+$/g, '')
    out.push({ numero, nome, campos: rest })
  }
  return { contacts: out, invalid: bad }
}

const saudacao = () => { const h = +new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hour12: false }); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite' }

/** {nome} {primeiro_nome} {numero} {saudacao} {campo1}.. e variacoes {Oi|Ola|E ai} (cada pessoa recebe uma) */
export function render(tpl, c) {
  const nome = c.nome || ''
  const v = { nome, primeiro_nome: nome.split(/\s+/)[0] || '', numero: c.numero, saudacao: saudacao() }
  c.campos?.forEach((x, i) => { v['campo' + (i + 1)] = x })
  let s = String(tpl || '').replace(/\{\s*([a-z_]+\d*)\s*\}/gi, (m, k) => { k = k.toLowerCase(); return k in v ? v[k] : /^campo\d+$/.test(k) ? '' : m })
  s = s.replace(/\{([^{}]*\|[^{}]*)\}/g, (m, o) => { const a = o.split('|'); return a[Math.floor(Math.random() * a.length)] })
  return s.replace(/[ \t]+([,.!?])/g, '$1').replace(/ {2,}/g, ' ').replace(/^ +| +$/gm, '') // sem nome: "Ola , tudo" -> "Ola, tudo"
}

export class Broadcast {
  constructor({ db, lines, log }) {
    Object.assign(this, { db, lines, log })
    this.st = (db.d.broadcast ||= { job: null, history: [] })
    if (this.st.job?.status === 'running') setTimeout(() => this.run(), 30_000) // reinicio: continua de onde parou
  }
  save() { this.db.save?.() }
  view() {
    const j = this.st.job
    const job = j && { id: j.id, status: j.status, line: j.line, text: j.text, total: j.items.length, sent: j.sent, failed: j.failed, skipped: j.skipped, pos: j.pos, startedAt: j.startedAt, endedAt: j.endedAt, next: j.next, minDelay: j.minDelay, maxDelay: j.maxDelay, error: j.error,
      items: j.items.map(i => ({ numero: i.numero || (i.grupo?.startsWith('convite:') ? 'grupo (link)' : 'grupo'), nome: i.nome, grupo: !!i.grupo, st: i.st, err: i.err })) }
    return { job, history: this.st.history.slice(0, 10) }
  }
  preview(list, text) {
    const { contacts, invalid } = parseList(list)
    return { count: contacts.length, invalid, groups: contacts.filter(c => c.grupo).length, sample: contacts.slice(0, 5).map(c => ({ numero: c.numero || 'grupo', nome: c.nome, msg: render(text, c) })) }
  }
  start({ list, text, line = 'main', minDelay = 8, maxDelay = 20, by = 'painel' }) {
    if (this.st.job?.status === 'running' || this.st.job?.status === 'paused') throw new Error('Já existe um envio em andamento. Cancele ou espere terminar.')
    if (!String(text || '').trim()) throw new Error('Escreva a mensagem.')
    const { contacts, invalid } = parseList(list)
    if (!contacts.length) throw new Error('Nenhum número ou grupo válido na lista.')
    if (contacts.length > MAX) throw new Error(`No máximo ${MAX} destinos por envio (a lista tem ${contacts.length}).`)
    const wa = this.lines.get(line)
    if (!wa || wa.state !== 'open') throw new Error('Esse número de WhatsApp não está conectado.')
    minDelay = Math.max(3, +minDelay || 8); maxDelay = Math.max(minDelay, +maxDelay || 20)
    this.st.job = { id: Date.now().toString(36), status: 'running', line, text, minDelay, maxDelay, by, startedAt: Date.now(), pos: 0, sent: 0, failed: 0, skipped: 0,
      items: contacts.map(c => ({ ...c, st: 'pending' })) }
    this.save()
    this.log.info(`📣 Envio em massa iniciado: ${contacts.length} destino(s)${invalid.length ? `, ${invalid.length} linha(s) ignorada(s)` : ''}`)
    this.run()
    return { ok: true, total: contacts.length, invalid }
  }
  action(a) {
    const j = this.st.job
    if (!j) throw new Error('Nenhum envio.')
    if (a === 'pause' && j.status === 'running') j.status = 'paused'
    else if (a === 'resume' && j.status === 'paused') { j.status = 'running'; this.save(); this.run() }
    else if (a === 'cancel' && (j.status === 'running' || j.status === 'paused')) this.finish('cancelled')
    else if (a === 'clear' && !['running', 'paused'].includes(j.status)) this.st.job = null
    this.save()
    return this.view()
  }
  finish(status) {
    const j = this.st.job
    j.status = status; j.endedAt = Date.now(); j.next = 0
    this.st.history.unshift({ id: j.id, at: j.startedAt, endedAt: j.endedAt, status, total: j.items.length, sent: j.sent, failed: j.failed, skipped: j.skipped, text: j.text.slice(0, 120) })
    this.st.history = this.st.history.slice(0, 20)
    this.save()
    this.log.info(`📣 Envio em massa ${status === 'done' ? 'concluído' : 'cancelado'}: ${j.sent} enviada(s), ${j.skipped} sem WhatsApp, ${j.failed} falha(s)`)
    this.onDone?.(j)
  }
  /** grupos em que o robo esta (para escolher no painel) */
  async groups(line = 'main') {
    const wa = this.lines.get(line)
    if (!wa || wa.state !== 'open') throw new Error('Esse número de WhatsApp não está conectado.')
    const all = await wa.sock.groupFetchAllParticipating()
    return Object.values(all).map(g => ({ id: g.id, nome: g.subject || '', membros: g.participants?.length || g.size || 0, anuncio: !!g.announce }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  }
  async sendGroup(wa, j, it) {
    let jid = it.grupo
    if (jid.startsWith('convite:')) { // link: descobre o grupo (o robo precisa ser membro)
      const info = await wa.sock.groupGetInviteInfo(jid.slice(8)).catch(() => null)
      if (!info?.id) { it.st = 'failed'; it.err = 'link de grupo inválido ou expirado'; j.failed++; return }
      jid = info.id; it.nome ||= info.subject || ''
    }
    const meta = await wa.sock.groupMetadata(jid).catch(() => null)
    const me = String(wa.sock.user?.id || '').split(/[:@]/)[0], meLid = String(wa.sock.user?.lid || '').split(/[:@]/)[0]
    const mine = meta?.participants?.find(p => [p.id, p.lid, p.phoneNumber].some(x => { const n = String(x || '').split(/[:@]/)[0]; return n && (n === me || n === meLid) }))
    if (!meta || !mine) { it.st = 'failed'; it.err = 'o robô não está nesse grupo'; j.failed++; return }
    if (meta.announce && !mine.admin) { it.st = 'failed'; it.err = 'só admins falam nesse grupo'; j.failed++; return }
    it.nome ||= meta.subject || ''
    const key = j.line === 'main' ? jid : `${j.line}~${jid}`
    const ok = await wa.send(key, render(j.text, { ...it, nome: it.nome || meta.subject || '' }))
    if (ok) { it.st = 'sent'; j.sent++ } else { it.st = 'failed'; it.err = 'WhatsApp offline'; j.failed++ }
  }
  async run() {
    if (this.running) return
    this.running = true
    try {
      for (;;) {
        const j = this.st.job
        if (!j || j.status !== 'running') return
        const it = j.items.find(i => i.st === 'pending')
        if (!it) return this.finish('done')
        const wa = this.lines.get(j.line)
        if (!wa || wa.state !== 'open') { j.error = 'WhatsApp desconectado: aguardando reconectar'; j.next = Date.now() + 30_000; this.save(); await sleep(30_000); continue }
        j.error = ''
        j.pos = j.items.indexOf(it) + 1
        try {
          if (it.grupo) await this.sendGroup(wa, j, it)
          else {
          const [r] = await wa.sock.onWhatsApp(it.numero).catch(() => [null])
          if (r && !r.exists) { it.st = 'skipped'; it.err = 'sem WhatsApp'; j.skipped++ }
          else {
            const jid = r?.jid || it.numero + '@s.whatsapp.net'
            const key = j.line === 'main' ? jid : `${j.line}~${jid}`
            const ok = await wa.send(key, render(j.text, it))
            if (ok) { it.st = 'sent'; j.sent++ } else { it.st = 'failed'; it.err = 'WhatsApp offline'; j.failed++ }
          }
          }
        } catch (e) { it.st = 'failed'; it.err = String(e?.message || e).slice(0, 80); j.failed++ }
        it.at = Date.now()
        const wait = j.items.some(i => i.st === 'pending') && it.st !== 'skipped' ? rnd(j.minDelay, j.maxDelay) * 1000 : 1000
        j.next = Date.now() + wait
        this.save()
        await sleep(wait)
      }
    } finally { this.running = false }
  }
}
