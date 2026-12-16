// Mensagem repetida em grupo: a cada X tempo (minimo 40s) o robo manda 1 ou 2 mensagens no grupo escolhido.
// Varias tarefas ao mesmo tempo, liga/desliga, sobrevive a reinicio (salvo no db).
import { render } from './broadcast.js'
import { brCode, normKey } from './pix.js'
import QRCode from 'qrcode'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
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

const brl = v => 'R$ ' + (+v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const num = v => { const n = +String(v ?? '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0 }
const hourBR = () => +new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hour12: false }) % 24
/** dentro do horario de funcionamento (de..ate, horas de Brasilia; ate < de = vira a noite) */
const inHours = h => { if (!h || h.from == null || h.to == null || h.from === h.to) return true; const n = hourBR(); return h.from < h.to ? n >= h.from && n < h.to : n >= h.from || n < h.to }
/** link wa.me com mensagem pronta */
export const waLink = (phone, text) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}${text ? '?text=' + encodeURIComponent(text) : ''}`

export class Repeat {
  constructor({ db, lines, log, cfg, kv, dataDir }) {
    Object.assign(this, { db, lines, log, cfg, kv, dataDir })
    this.imgs = new Map()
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
  check({ every, msgs, image, shop }) {
    const sec = typeof every === 'number' ? Math.round(every) : parseEvery(every)
    if (!Number.isFinite(sec) || sec < MIN) throw new Error(`O intervalo mínimo é ${MIN} segundos.`)
    if (sec > 30 * 86400) throw new Error('Intervalo máximo: 30 dias.')
    const m = (Array.isArray(msgs) ? msgs : [msgs]).map(x => String(x || '').trim()).filter(Boolean).slice(0, 2)
    if (!m.length && !image && !shop) throw new Error('Escreva a mensagem (ou coloque uma imagem).')
    if (m.some(x => x.length > 4000)) throw new Error('Mensagem muito longa (máx. 4000 letras).')
    return { sec, m }
  }
  /** campos de loja: imagem, Pix (QR), link pro PV, limite de vezes, horario, apagar anterior, marcar todos */
  extras(o, t = {}) {
    const x = {}
    if ('imageId' in o) x.imageId = o.imageId ? String(o.imageId).replace(/[^\w-]/g, '').slice(0, 40) : ''
    if ('pix' in o) {
      const p = o.pix || {}
      x.pix = { on: !!p.on, own: !!p.own, key: String(p.key || '').trim().slice(0, 80), name: String(p.name || '').trim().slice(0, 25), city: String(p.city || '').trim().slice(0, 15), amount: num(p.amount), desc: String(p.desc || '').trim().slice(0, 40) }
      if (x.pix.on) { const k = this.pixKey(x.pix); if (!k.key) throw new Error(x.pix.own ? 'Coloque a chave Pix.' : 'Nenhuma chave Pix no painel (Comandos → Pix). Marque "usar outra chave" e coloque a chave.') }
    }
    if ('pv' in o) { const p = o.pv || {}; x.pv = { on: !!p.on, phone: String(p.phone || '').replace(/\D/g, '').slice(0, 15), text: String(p.text || '').slice(0, 500), label: String(p.label || '').slice(0, 60) } }
    if ('maxTimes' in o) x.maxTimes = Math.max(0, Math.min(100000, Math.round(+o.maxTimes || 0)))
    if ('hours' in o) { const h = o.hours || {}; x.hours = h.on ? { on: true, from: Math.max(0, Math.min(23, +h.from || 0)), to: Math.max(0, Math.min(24, +h.to || 0)) % 24 } : null }
    if ('deletePrev' in o) x.deletePrev = !!o.deletePrev
    if ('mentionAll' in o) x.mentionAll = !!o.mentionAll
    if ('title' in o) x.title = String(o.title || '').slice(0, 60)
    if ('shop' in o) { const s = o.shop || {}; x.shop = s.on ? { on: true, from: Math.max(1, +s.from || 1), to: Math.max(0, +s.to || 0) } : null }
    return x
  }
  pixKey(p) {
    if (p.own) return { key: p.key, name: p.name, city: p.city }
    const m = this.cfg?.data?.pix || {}
    return { key: m.key || '', name: m.name || '', city: m.city || '' }
  }
  /** cria: { line, groups:[{id,name}], every, msgs:[1 ou 2], mode, now, + extras } */
  add(o) {
    if (this.st.tasks.length >= MAX_TASKS) throw new Error(`Máximo de ${MAX_TASKS} anúncios.`)
    const raw = Array.isArray(o.groups) && o.groups.length ? o.groups : [{ id: o.group, name: o.groupName }]
    const seen = new Set(), groups = []
    for (const g of raw) { const id = String((typeof g === 'string' ? g : g?.id) || '').trim(); if (GJ.test(id) && !seen.has(id)) { seen.add(id); groups.push({ id, name: String(g?.name || '').slice(0, 80) }) } }
    if (!groups.length) throw new Error('Escolha pelo menos um grupo.')
    if (groups.length > MAX_GROUPS) throw new Error(`Máximo de ${MAX_GROUPS} grupos por anúncio.`)
    const { sec, m } = this.check({ every: o.every, msgs: o.msgs, image: o.imageId, shop: o.shop?.on })
    const t = { id: Math.random().toString(36).slice(2, 8), line: o.line || 'main', groups, every: sec, msgs: m,
      mode: o.mode === 'alternar' ? 'alternar' : 'ambas', on: true, idx: 0, sent: 0, fails: 0, err: '', created: Date.now(), last: 0, next: Date.now() + (o.now === false ? sec * 1000 : 3000),
      maxTimes: 0, deletePrev: false, mentionAll: false, ...this.extras({ pix: null, pv: null, hours: null, shop: null, imageId: '', ...o }) }
    norm(t); this.st.tasks.push(t); this.save()
    this.log.info(`🛍️ Anúncio criado: ${t.groupName} a cada ${fmtEvery(sec)}`)
    return t
  }
  update(id, o) {
    const t = this.find(id)
    if (o.every != null || o.msgs != null || 'imageId' in o) { const { sec, m } = this.check({ every: o.every ?? t.every, msgs: o.msgs ?? t.msgs, image: 'imageId' in o ? o.imageId : t.imageId, shop: 'shop' in o ? o.shop?.on : t.shop?.on }); if (sec !== t.every || JSON.stringify(m) !== JSON.stringify(t.msgs)) t.idx = 0; t.every = sec; t.msgs = m }
    if (Array.isArray(o.groups) && o.groups.length) { const g = o.groups.map(g => ({ id: String(g.id || g), name: String(g.name || '') })).filter(g => GJ.test(g.id)); if (g.length) t.groups = g.slice(0, MAX_GROUPS) }
    if (o.line) t.line = o.line
    if (o.mode) t.mode = o.mode === 'alternar' ? 'alternar' : 'ambas'
    Object.assign(t, this.extras(o, t))
    if (o.resetCount) { t.sent = 0; t.done = false }
    if (o.on != null) { t.on = !!o.on; if (t.on) { if (t.maxTimes && t.sent >= t.maxTimes) t.sent = 0; t.done = false; t.fails = 0; t.err = ''; t.groups?.forEach(g => { g.fails = 0; g.err = '' }); t.next = Date.now() + 3000 } }
    if (o.every != null && t.on) t.next = Math.min(t.next || Infinity, Date.now() + t.every * 1000)
    norm(t); this.save(); return t
  }
  // ---------------------------------------------------------------- imagens (Redis quando tem, senao disco)
  async saveImage(dataUrl) {
    const m = String(dataUrl || '').match(/^data:image\/[\w+.-]+;base64,(.+)$/)
    if (!m) throw new Error('Imagem inválida.')
    const sharp = (await import('sharp')).default
    const buf = await sharp(Buffer.from(m[1], 'base64')).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 82, mozjpeg: true }).toBuffer()
    const id = crypto.randomBytes(6).toString('hex')
    if (this.kv) await this.kv.set('arn:img:' + id, buf.toString('base64'))
    else { const d = path.join(this.dataDir || './data', 'ads'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, id + '.jpg'), buf) }
    this.imgs.set(id, buf)
    return { id, kb: Math.round(buf.length / 1024) }
  }
  async image(id) {
    if (!id) return null
    if (this.imgs.has(id)) return this.imgs.get(id)
    let buf = null
    if (this.kv) { const b = await this.kv.get('arn:img:' + id).catch(() => null); if (b) buf = Buffer.from(b, 'base64') }
    else { const f = path.join(this.dataDir || './data', 'ads', id + '.jpg'); if (fs.existsSync(f)) buf = fs.readFileSync(f) }
    if (buf) { this.imgs.set(id, buf); if (this.imgs.size > 40) this.imgs.delete(this.imgs.keys().next().value) }
    return buf
  }
  async dropImage(id) { if (!id || this.st.tasks.some(t => t.imageId === id)) return; this.imgs.delete(id); if (this.kv) await this.kv.del('arn:img:' + id).catch(() => {}); else fs.rmSync(path.join(this.dataDir || './data', 'ads', id + '.jpg'), { force: true }) }
  /** texto final: mensagem + preco/Pix + link do PV */
  compose(t, text, last, ctx) {
    let s = render(text, ctx)
    if (t.shop?.on && this.shop && (s.includes('{produtos}') || (t.first ?? true))) { // produtos da loja (linha X ate Y): no lugar de {produtos} ou embaixo da 1a mensagem
      const cat = this.shop.catalog(t.shop.from, t.shop.to, ctx)
      s = s.includes('{produtos}') ? s.split('{produtos}').join(cat) : [s, cat].filter(Boolean).join('\n\n')
    }
    if (last && t.pv?.on) {
      const phone = t.pv.phone || String(this.lines.get(t.line)?.me?.id || '').split('@')[0]
      if (phone) s += `\n\n${t.pv.label || '👉 Chame no PV:'} ${waLink(phone, render(t.pv.text || 'Olá! Vi o anúncio no grupo e quero saber mais 😊', ctx))}`
    }
    return s.trim()
  }
  /** previa do que vai no grupo (painel) */
  preview(o) {
    const t = { msgs: (o.msgs || []).filter(Boolean), line: o.line || 'main', ...this.extras({ pix: null, pv: null, shop: null, ...o }) }
    const ctx = { nome: o.groupName || 'Grupo', numero: '' }
    const out = (t.msgs.length ? t.msgs : ['']).map((m, i) => this.compose({ ...t, first: i === 0 }, m, i === Math.max(0, t.msgs.length - 1), ctx)).filter(Boolean)
    let pix = null
    if (t.pix?.on) { const k = this.pixKey(t.pix); pix = { key: k.key, name: k.name, amount: t.pix.amount, code: brCode({ ...k, amount: t.pix.amount, desc: t.pix.desc }) } }
    return { msgs: out, pix }
  }
  pauseAll(on = false) { let n = 0; for (const t of this.st.tasks) if (t.on !== !!on && !(on && t.done)) { this.update(t.id, { on: !!on }); n++ } return n }
  remove(id) { const t = this.find(id); this.st.tasks = this.st.tasks.filter(x => x !== t); this.save(); this.dropImage(t.imageId); return t }
  async test(id) { const t = this.find(id); await this.fire(t, true); this.save(); return t }
  /** manda para 1 grupo; retorna '' (ok) ou o motivo da falha */
  async fireOne(wa, t, g, list) {
    const meta = await wa.sock.groupMetadata(g.id).catch(e => ({ __err: e }))
    if (meta?.__err || !meta?.id) { g.fails = (g.fails || 0) + 1; return g.err = 'o robô não está mais nesse grupo' }
    g.name = meta.subject || g.name
    const me = [wa.sock.user?.id, wa.sock.user?.lid].map(x => String(x || '').split(/[:@]/)[0]).filter(Boolean)
    const mine = meta.participants?.find(p => [p.id, p.lid, p.phoneNumber].some(x => me.includes(String(x || '').split(/[:@]/)[0])))
    if (meta.announce && mine && !mine.admin) return g.err = 'só admins falam nesse grupo: torne o robô admin'
    const send = async content => { const r = await wa.sock.sendMessage(g.id, content); if (r?.key?.id) { wa.remember?.(r.key.id); keys.push(r.key) } return r }
    if (t.deletePrev && g.keys?.length) for (const k of g.keys) await wa.sock.sendMessage(g.id, { delete: k }).catch(() => {}) // apaga o anuncio anterior
    const keys = [], mentions = t.mentionAll ? (meta.participants || []).map(p => p.id).filter(Boolean) : undefined
    const ctx = { nome: g.name, numero: '' }, img = await this.image(t.imageId)
    if ((img || t.shop?.on) && !list.length) list = ['']
    for (const [i, m] of list.entries()) {
      if (i) await sleep(1500 + Math.random() * 2000)
      const text = this.compose({ ...t, first: i === 0 }, m, i === list.length - 1, ctx)
      if (i === 0 && img) await send({ image: img, caption: text, ...(mentions ? { mentions } : {}) })
      else if (text) await send({ text, ...(mentions && i === 0 ? { mentions } : {}) })
    }
    if (t.pix?.on) { // QR do Pix + copia e cola
      const k = this.pixKey(t.pix)
      if (k.key) {
        const code = brCode({ ...k, amount: t.pix.amount, desc: t.pix.desc, txid: 'AN' + t.id })
        await sleep(1200)
        await send({ image: await QRCode.toBuffer(code, { width: 640, margin: 2 }), caption: `💠 *Pague com Pix*${t.pix.amount ? `\n💰 *${brl(t.pix.amount)}*` : ''}${t.pix.desc ? `\n📝 ${t.pix.desc}` : ''}\n🔑 ${normKey(k.key)}${k.name ? `\n👤 ${k.name}` : ''}\n\nEscaneie o QR ou copie o código abaixo 👇` })
        await sleep(700); await send({ text: code })
      }
    }
    g.keys = keys.slice(-6)
    if (!keys.length) return g.err = 'falha ao enviar'
    g.fails = 0; g.err = ''; g.sent = (g.sent || 0) + 1; return ''
  }
  async fire(t, manual = false) {
    if (this.busy.has(t.id)) { if (manual) throw new Error('Já está enviando este anúncio, aguarde.'); return }
    this.busy.add(t.id)
    try { await this.fireNow(t, manual) } finally { this.busy.delete(t.id) }
  }
  async fireNow(t, manual) {
    norm(t)
    const wa = this.lines.get(t.line)
    if (!wa || wa.state !== 'open') { t.err = 'WhatsApp desconectado: tentando de novo'; t.next = Date.now() + 30_000; return }
    const list = t.mode === 'alternar' && t.msgs.length > 1 ? [t.msgs[t.idx++ % t.msgs.length]] : t.msgs
    const live = t.groups.filter(g => (g.fails || 0) < 3)
    let okN = 0
    for (const [i, g] of live.entries()) {
      if (i) await sleep(2500 + Math.random() * 3500) // varios grupos: um de cada vez, com intervalo
      if (!manual && !t.on) break // pausado no meio do envio
      const e = await this.fireOne(wa, t, g, list).catch(e => g.err = String(e?.message || e).slice(0, 100))
      if (!e) okN++
    }
    const bad = t.groups.filter(g => g.err)
    t.err = bad.length ? bad.map(g => `${g.name || g.id.split('@')[0]}: ${g.err}${(g.fails || 0) >= 3 ? ' (pulado)' : ''}`).join(' · ').slice(0, 300) : ''
    if (okN) { t.sent++; t.fails = 0 } else t.fails++
    if (!manual && t.maxTimes && t.sent >= t.maxTimes) { t.on = false; t.done = true; this.log.info(`🛍️ Anúncio ${t.id} concluído: ${t.sent} envio(s)`) }
    if (!t.groups.some(g => (g.fails || 0) < 3)) { t.on = false; t.err += ' (desligada)'; this.log.warn(`🔁 Repetição ${t.id} desligada: robô fora dos grupos`) }
    norm(t); t.last = Date.now()
    if (!okN && t.on) t.next = Math.max(t.next, Date.now() + Math.max(t.every, 120) * 1000)
  }
  async tick() {
    const now = Date.now()
    for (const t of this.st.tasks) {
      if (!t.on || t.next > now || this.busy.has(t.id)) continue
      if (this.cfg?.data?.botEnabled === false) { t.next = now + 30_000; t.waiting = 'robô pausado'; continue } // robo pausado no painel: anuncios param tambem
      if (t.hours?.on && !inHours(t.hours)) { t.next = now + 60_000; t.waiting = true; continue } // fora do horario: espera abrir
      t.waiting = false
      t.next = now + t.every * 1000 // agenda antes: envio lento nao acumula
      this.fire(t).catch(e => { t.fails++; t.err = String(e?.message || e).slice(0, 100) }).finally(() => this.save())
    }
  }
}
