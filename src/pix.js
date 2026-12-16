// Pix: BR Code (Copia e Cola) gerado aqui com a chave do dono, ou cobranca por gateway
// (Mercado Pago, AbacatePay, Woovi/OpenPix) com confirmacao AUTOMATICA. Guarda os pedidos e avisa quando pagam.
import crypto from 'node:crypto'
import QRCode from 'qrcode'

// ------------------------------------------------------------------ BR Code (padrao EMV do Banco Central)
const f = (id, v) => id + String(v.length).padStart(2, '0') + v
const clean = (s, n) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').trim().slice(0, n)
function crc16(s) {
  let c = 0xFFFF
  for (const b of Buffer.from(s, 'utf8')) { c ^= b << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF }
  return c.toString(16).toUpperCase().padStart(4, '0')
}
const cpfOk = d => { if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false; for (const n of [9, 10]) { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); if ((s * 10 % 11) % 10 !== +d[n]) return false } return true }
/** Normaliza a chave: telefone vira +55..., CPF/CNPJ so digitos, email e aleatoria como estao. */
export function normKey(k) {
  k = String(k || '').trim()
  if (/@/.test(k) || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(k)) return k.toLowerCase()
  const d = k.replace(/\D/g, '')
  if (/^\+/.test(k) || (d.length >= 12 && d.length <= 13 && d.startsWith('55'))) return '+' + d
  if ((d.length === 10 || d.length === 11) && !cpfOk(d)) return '+55' + d // telefone sem DDI
  return d || k
}
export const crc = crc16
export function brCode({ key, name, city, amount, txid, desc }) {
  const acc = f('00', 'br.gov.bcb.pix') + f('01', normKey(key)) + (desc ? f('02', clean(desc, 40)) : '')
  let p = f('00', '01') + f('26', acc) + f('52', '0000') + f('53', '986') + (amount ? f('54', (+amount).toFixed(2)) : '') +
    f('58', 'BR') + f('59', clean(name, 25) || 'RECEBEDOR') + f('60', clean(city, 15) || 'BRASIL') + f('62', f('05', (clean(txid, 25).replace(/[^A-Za-z0-9]/g, '') || '***')))
  p += '6304'
  return p + crc16(p)
}

// ------------------------------------------------------------------ gateways
const H = (t, extra = {}) => ({ 'Content-Type': 'application/json', ...extra, Authorization: t })
async function call(url, opts) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(25_000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}: ${JSON.stringify(j).slice(0, 200)}`), { status: r.status })
  return j
}
export const GATEWAYS = {
  mercadopago: {
    label: 'Mercado Pago',
    async create(t, { amount, desc, id, email, minutes }) {
      const j = await call('https://api.mercadopago.com/v1/payments', { method: 'POST', headers: H('Bearer ' + t, { 'X-Idempotency-Key': id }),
        body: JSON.stringify({ transaction_amount: +amount.toFixed(2), description: desc || 'Pedido ' + id, payment_method_id: 'pix', external_reference: id,
          date_of_expiration: new Date(Date.now() + minutes * 60_000).toISOString().replace('Z', '-00:00'), payer: { email: email || 'cliente@exemplo.com' } }) })
      const d = j.point_of_interaction?.transaction_data || {}
      return { gid: String(j.id), code: d.qr_code, qr: d.qr_code_base64 ? Buffer.from(d.qr_code_base64, 'base64') : null, link: d.ticket_url }
    },
    async status(t, gid) { const j = await call('https://api.mercadopago.com/v1/payments/' + gid, { headers: H('Bearer ' + t) }); return j.status === 'approved' ? 'paid' : /cancel|reject|refund|charged_back|expired/.test(j.status) ? 'cancelled' : 'pending' }
  },
  abacatepay: {
    label: 'AbacatePay',
    async create(t, { amount, desc, id, minutes }) {
      const j = await call('https://api.abacatepay.com/v1/pixQrCode/create', { method: 'POST', headers: H('Bearer ' + t),
        body: JSON.stringify({ amount: Math.round(amount * 100), expiresIn: minutes * 60, description: (desc || 'Pedido ' + id).slice(0, 37), metadata: { externalId: id } }) })
      const d = j.data || {}
      return { gid: d.id, code: d.brCode, qr: d.brCodeBase64 ? Buffer.from(d.brCodeBase64.split(',').pop(), 'base64') : null }
    },
    async status(t, gid) { const j = await call('https://api.abacatepay.com/v1/pixQrCode/check?id=' + encodeURIComponent(gid), { headers: H('Bearer ' + t) }); const s = j.data?.status; return s === 'PAID' ? 'paid' : /EXPIRED|CANCELLED/.test(s) ? 'cancelled' : 'pending' }
  },
  openpix: {
    label: 'Woovi / OpenPix',
    async create(t, { amount, desc, id, minutes }) {
      const j = await call('https://api.openpix.com.br/api/v1/charge', { method: 'POST', headers: H(t), body: JSON.stringify({ correlationID: id, value: Math.round(amount * 100), comment: (desc || 'Pedido ' + id).slice(0, 140), expiresIn: minutes * 60 }) })
      const c = j.charge || {}
      return { gid: c.correlationID || id, code: c.brCode || j.brCode, link: c.paymentLinkUrl, qrUrl: c.qrCodeImage }
    },
    async status(t, gid) { const j = await call('https://api.openpix.com.br/api/v1/charge/' + encodeURIComponent(gid), { headers: H(t) }); const s = j.charge?.status; return s === 'COMPLETED' ? 'paid' : s === 'EXPIRED' ? 'cancelled' : 'pending' }
  }
}

const brl = v => 'R$ ' + (+v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const money = brl
/** "25", "25,90", "R$ 1.234,56", "1234.5" -> numero */
export function parseValue(s) {
  const m = String(s || '').match(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/); if (!m) return 0
  const t = m[1]; return +(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : (/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t))
}

// ------------------------------------------------------------------ gerenciador
export class Pix {
  constructor({ cfg, db, log, send, ownerKey }) { this.cfg = cfg; this.db = db; this.log = log; this.send = send; this.ownerKey = ownerKey; this.timer = null }
  get m() { return this.cfg.data.pix || {} }
  get list() { return (this.db.d.pix ||= []) }
  get usesGateway() { return this.m.mode === 'gateway' && !!this.m.token && !!GATEWAYS[this.m.gateway] }
  ready() { return this.usesGateway || !!(this.m.key && this.m.name) }
  find(id) { id = String(id || '').replace(/^#/, '').toUpperCase(); return this.list.find(p => p.id === id) }
  fill(tpl, p, extra = {}) {
    const v = { id: p.id, valor: brl(p.amount), descricao: p.desc || '', nome: p.name || 'cliente', motivo: '', ...extra }
    return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '').replace(/\n{3,}/g, '\n\n').trim()
  }

  /** Cria uma cobranca. Devolve o pedido + QR (png) + codigo copia e cola. */
  async create({ amount, desc, chatKey, name, phone, by }) {
    const m = this.m
    if (!(amount > 0)) throw Object.assign(new Error(), { userMsg: 'Valor inválido. Ex: */pix 25,90 pizza grande*' })
    if (amount < (+m.minValue || 0.01) || amount > (+m.maxValue || 1e6)) throw Object.assign(new Error(), { userMsg: `O valor precisa ficar entre ${brl(m.minValue || 0.01)} e ${brl(m.maxValue || 1e6)}.` })
    const id = crypto.randomBytes(3).toString('hex').toUpperCase()
    const p = { id, amount: +amount.toFixed(2), desc: String(desc || '').slice(0, 120), chatKey, name, phone, by, status: 'pending', created: Date.now(), via: 'key' }
    let code, qr, link
    if (this.usesGateway) {
      const g = GATEWAYS[m.gateway]
      try {
        const r = await g.create(m.token, { amount: p.amount, desc: p.desc, id, email: m.email, minutes: +m.expiresMin || 60 })
        code = r.code; qr = r.qr; link = r.link; p.gid = r.gid; p.via = m.gateway
      } catch (e) {
        this.log.warn('Pix gateway falhou: ' + e.message)
        if (!(m.key && m.name)) throw Object.assign(e, { userMsg: e.status === 401 || e.status === 403 ? 'O token do gateway Pix está inválido. Confira no painel (aba Pix).' : 'O gateway Pix não respondeu agora. Tente de novo em instantes.' })
      }
    }
    if (!code) code = brCode({ key: m.key, name: m.name, city: m.city, amount: p.amount, txid: id, desc: p.desc })
    if (!qr) qr = await QRCode.toBuffer(code, { width: 720, margin: 2, errorCorrectionLevel: 'M' })
    p.code = code; p.link = link || ''
    this.list.unshift(p); if (this.list.length > 500) this.list.length = 500
    this.db.save(); this.watch()
    return { p, qr, code, link }
  }

  /** Marca pago (gateway confirmou ou o dono aprovou) e manda a mensagem personalizada. */
  async markPaid(p, how = 'manual', note = '') {
    if (p.status === 'paid') return false
    p.status = 'paid'; p.paidAt = Date.now(); p.paidHow = how; this.db.save()
    await this.send(p.chatKey, { text: this.fill(note || this.m.msgPaid, p) }).catch(e => this.log.warn('pix aviso: ' + e.message))
    if (this.m.notifyOwner && how === 'auto') await this.toOwner(`💰 *Pix recebido!* ${brl(p.amount)} – ${p.name || p.phone || ''}\nPedido #${p.id} ${p.desc ? '· ' + p.desc : ''}`)
    this.log.info(`💰 Pix #${p.id} pago (${how}) ${brl(p.amount)}`)
    if (p.shop) await this.onPaid?.(p) // loja: entrega automatica
    return true
  }
  async reject(p, reason = '') {
    p.status = 'rejected'; p.rejectedAt = Date.now(); this.db.save()
    await this.send(p.chatKey, { text: this.fill(this.m.msgRejected, p, { motivo: reason }) }).catch(() => {})
  }
  async toOwner(text, image) {
    const k = this.ownerKey?.(); if (!k) return
    await this.send(k, image ? { image, caption: text } : { text }).catch(() => {})
  }

  /** Confere os pedidos do gateway a cada 15 s enquanto houver pendentes (ate expirar). */
  watch() {
    if (this.timer || !this.usesGateway) return
    this.timer = setInterval(() => this.tick().catch(e => this.log.warn('pix: ' + e.message)), 15_000); this.timer.unref?.()
  }
  async tick() {
    const m = this.m, g = GATEWAYS[m.gateway], limit = Date.now() - ((+m.expiresMin || 60) + 10) * 60_000
    const pend = this.list.filter(p => p.status === 'pending' && p.gid && p.via === m.gateway && p.created > limit)
    if (!pend.length || !g || !m.token) { clearInterval(this.timer); this.timer = null; return }
    for (const p of pend.slice(0, 10)) {
      const s = await g.status(m.token, p.gid).catch(() => 'pending')
      if (s === 'paid') await this.markPaid(p, 'auto')
      else if (s === 'cancelled') { p.status = 'expired'; this.db.save() }
    }
  }
  stats(from) {
    const paid = this.list.filter(p => p.status === 'paid' && (p.paidAt || 0) >= from)
    return { n: paid.length, total: paid.reduce((a, p) => a + p.amount, 0), pend: this.list.filter(p => p.status === 'pending' && p.created >= from).length }
  }
}
