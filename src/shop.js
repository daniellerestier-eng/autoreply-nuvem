// Loja: produtos numerados (1 linha por produto). No grupo: /comprar 2 -> link wa.me seguro pro PV.
// No PV: /comprar 2 -> boas-vindas (personalizavel) + Pix do produto + aviso de entrega automatica.
// Pagou (gateway confirma sozinho, ou dono /aprovar) -> o robo entrega o produto (texto fixo ou 1 item do estoque).
import { render } from './broadcast.js'
import { waLink } from './repeat.js'
const brl = v => 'R$ ' + (+v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const num = v => { const n = +String(v ?? '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0 }
const NUM = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟']
const badge = n => NUM[n] || `*${n}.*`

export const DEFAULT_TEXTS = {
  storeName: 'Minha Loja',
  catalogHead: '🛍️ *{loja}*',
  catalogFoot: '🛒 Para comprar, digite */comprar* + o número\nEx: */comprar 1*',
  groupBuy: '🔒 {primeiro_nome}, para continuar sua compra de *{produto}* com segurança, toque no link abaixo e chame no privado 👇\n\n{link}',
  welcome: '👋 Olá, {primeiro_nome}! Bem-vindo(a) à *{loja}* 🛍️\n\nVocê escolheu:\n{numero_produto} *{produto}*\n{descricao}\n💰 *{preco}*\n\nVou gerar seu Pix agora 👇',
  autoNote: '⚡ *Entrega automática!* Assim que o pagamento for confirmado, você recebe o produto aqui mesmo, na hora.',
  delivered: '✅ *Pagamento confirmado!* Obrigado pela compra, {primeiro_nome} 💚\n\n📦 *{produto}*\n{entrega}',
  outOfStock: '⏳ Pagamento confirmado! O estoque de *{produto}* acabou agora há pouco, o dono já foi avisado e vai te entregar em instantes.',
  soldOut: '😕 *{produto}* está esgotado no momento. Veja outras opções com */loja*.'
}

export class Shop {
  constructor({ db, log, lines, pix }) {
    Object.assign(this, { db, log, lines, pix })
    this.st = (db.d.shop ||= { products: [], texts: {}, sales: 0, total: 0 })
    this.st.texts ||= {}
    if (pix) pix.onPaid = p => this.deliver(p).catch(e => this.log.warn('entrega: ' + e.message))
  }
  save() { this.db.save?.() }
  get T() { return { ...DEFAULT_TEXTS, ...Object.fromEntries(Object.entries(this.st.texts).filter(([, v]) => String(v || '').trim())) } }
  view() { return { products: this.st.products.map((p, i) => ({ ...p, n: i + 1, stockLeft: p.mode === 'estoque' ? (p.stock || []).length : null })), texts: this.st.texts, defaults: DEFAULT_TEXTS, sales: this.st.sales || 0, total: this.st.total || 0, pixReady: !!this.pix?.ready?.() } }
  /** salva produtos + textos vindos do painel */
  update({ products, texts }) {
    if (Array.isArray(products)) {
      if (products.length > 200) throw new Error('Máximo de 200 produtos.')
      this.st.products = products.map((p, i) => {
        const price = num(p.price)
        const name = String(p.name || '').trim().slice(0, 80)
        if (!name) throw new Error(`Produto da linha ${i + 1} sem nome.`)
        if (!price) throw new Error(`"${name}" (linha ${i + 1}) sem preço.`)
        const stock = Array.isArray(p.stock) ? p.stock : String(p.stock || '').split(/\r?\n/)
        return { name, price, desc: String(p.desc || '').trim().slice(0, 500), mode: p.mode === 'estoque' ? 'estoque' : 'fixo', delivery: String(p.delivery || '').slice(0, 3000),
          stock: stock.map(s => String(s).trim()).filter(Boolean).slice(0, 5000), off: !!p.off, sold: +p.sold || 0 }
      })
    }
    if (texts && typeof texts === 'object') for (const k of Object.keys(DEFAULT_TEXTS)) if (k in texts) this.st.texts[k] = String(texts[k] ?? '').slice(0, 2000)
    this.save(); return this.view()
  }
  product(n) { const p = this.st.products[(+n || 0) - 1]; return p && !p.off ? p : null }
  available(p) { return p.mode !== 'estoque' || (p.stock || []).length > 0 }
  /** linhas do catalogo (de..ate, 1 = primeira linha) */
  rows(from = 1, to = 0) {
    const ps = this.st.products, a = Math.max(1, +from || 1), b = Math.min(ps.length, +to || ps.length), out = []
    for (let i = a; i <= b; i++) { const p = ps[i - 1]; if (p && !p.off) out.push(`${badge(i)} *${p.name}* — ${brl(p.price)}${this.available(p) ? '' : ' _(esgotado)_'}`) }
    return out
  }
  catalog(from, to, ctx = {}) {
    const L = this.rows(from, to), T = this.T
    if (!L.length) return ''
    const first = this.st.products.findIndex((p, i) => i + 1 >= (+from || 1) && !p.off) + 1 || 1
    return [this.fill(T.catalogHead, ctx), L.join('\n'), this.fill(T.catalogFoot, ctx).split('*/comprar 1*').join(`*/comprar ${first}*`)].filter(s => s.trim()).join('\n\n')
  }
  vars(ctx, p, n) {
    return { nome: ctx.nome ?? ctx.name ?? '', numero: ctx.numero ?? ctx.phone ?? '', campos: [], loja: this.T.storeName,
      ...(p ? { produto: p.name, preco: brl(p.price), descricao: p.desc || '', numero_produto: badge(n) } : {}) }
  }
  fill(tpl, ctx, p, n, extra = {}) {
    const v = { ...this.vars(ctx, p, n), ...extra }
    let s = String(tpl || '')
    for (const [k, val] of Object.entries(v)) if (typeof val === 'string') s = s.split('{' + k + '}').join(val)
    return render(s, { nome: v.nome, numero: v.numero }).replace(/\n[ \t]*(?=\n)/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  }
  botPhone(line = 'main') { return String(this.lines.get(line)?.me?.id || this.lines.get('main')?.me?.id || '').split(/[:@]/)[0] }

  /** /comprar N  (grupo -> link pro PV; privado -> boas-vindas + Pix) */
  async buy(ctx, arg) {
    const n = +String(arg || '').match(/\d+/)?.[0]
    if (!this.st.products.length) return ctx.reply.text('🛍️ A loja ainda não tem produtos.')
    if (!n) return ctx.reply.text(this.catalog(1, 0, ctx) || '🛍️ Nenhum produto disponível.')
    const p = this.product(n)
    if (!p) return ctx.reply.text(`❓ Não existe o produto ${n}. Veja a lista com */loja*.`)
    if (!this.available(p)) return ctx.reply.text(this.fill(this.T.soldOut, ctx, p, n))
    if (ctx.group) {
      const phone = this.botPhone(ctx.line)
      const link = waLink(phone, `/comprar ${n}`)
      return ctx.reply.text(this.fill(this.T.groupBuy, ctx, p, n, { link }))
    }
    if (!this.pix?.ready?.()) { this.log.warn('loja: Pix não configurado'); return ctx.reply.text('😕 O pagamento ainda não está configurado nesta loja. Já avisei o dono!') }
    await ctx.reply.text(this.fill(this.T.welcome, ctx, p, n))
    const r = await this.pix.create({ amount: p.price, desc: p.name, chatKey: ctx.chatKey, name: ctx.name || '', phone: ctx.phone || '', by: 'loja' })
    r.p.shop = { n, name: p.name }; this.save()
    const head = `💠 *Pix de ${brl(p.price)}* · pedido #${r.p.id}` + (r.link ? `\n🔗 ${r.link}` : '') + '\n\nEscaneie o QR ou copie o código abaixo 👇' +
      (r.p.via === 'key' ? `\n\n_Depois de pagar, mande */paguei ${r.p.id}* com o comprovante._` : '')
    await ctx.reply.image(r.qr, head)
    await ctx.reply.text(r.code)
    await ctx.reply.text(this.fill(this.T.autoNote, ctx, p, n))
    this.log.info(`🛒 Pedido #${r.p.id}: ${p.name} ${brl(p.price)} (${ctx.name || ctx.phone || ''})`)
  }
  /** pagamento confirmado -> entrega */
  async deliver(o) {
    if (!o.shop || o.delivered) return
    const p = this.st.products[o.shop.n - 1]?.name === o.shop.name ? this.st.products[o.shop.n - 1] : this.st.products.find(x => x.name === o.shop.name)
    const ctx = { nome: o.name || '', numero: o.phone || '' }
    o.delivered = Date.now()
    this.st.sales = (this.st.sales || 0) + 1; this.st.total = Math.round(((this.st.total || 0) + o.amount) * 100) / 100
    if (!p) { this.save(); return this.pix.toOwner(`📦 Pedido #${o.id} pago mas o produto "${o.shop.name}" não existe mais. Entregue manualmente.`) }
    p.sold = (p.sold || 0) + 1
    let entrega = p.delivery || ''
    if (p.mode === 'estoque') {
      const item = (p.stock || []).shift()
      if (!item) { this.save(); await this.pix.send(o.chatKey, { text: this.fill(this.T.outOfStock, ctx, p, o.shop.n) }); return this.pix.toOwner(`⚠️ Pedido #${o.id} pago (${p.name}) e o *estoque acabou*. Entregue manualmente para ${o.name || o.phone}.`) }
      entrega = (entrega ? entrega + '\n\n' : '') + item
      if (p.stock.length <= 2) this.pix.toOwner(`📉 Estoque de *${p.name}*: ${p.stock.length} restante(s).`).catch(() => {})
    }
    this.save()
    await this.pix.send(o.chatKey, { text: this.fill(this.T.delivered, ctx, p, o.shop.n, { entrega }) })
    this.log.info(`📦 Pedido #${o.id} entregue: ${p.name}`)
  }
}
