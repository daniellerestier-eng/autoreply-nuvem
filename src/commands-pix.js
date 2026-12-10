// Categoria Pix: cobrar, mandar cobranca, cliente avisa que pagou, dono aprova/recusa com mensagem propria, relatorios.
import QRCode from 'qrcode'
import { brCode, parseValue, money, GATEWAYS } from './pix.js'

const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const ST = { pending: '🕐 aguardando', waiting: '🔎 conferindo', paid: '✅ pago', rejected: '❌ recusado', expired: '⌛ expirado' }
const when = t => new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function addPix(add, c) {
  const px = () => {
    const p = c.pix, m = c.cfg.data.pix || {}
    if (!p || m.enabled === false) throw E('O Pix está desligado. Ative no painel → Comandos → Pix.')
    if (!p.ready()) throw E('O Pix ainda não foi configurado. No painel → Comandos → Pix: coloque sua *chave Pix + nome + cidade* ou o *token do gateway*.')
    return p
  }
  const canCharge = ctx => (c.cfg.data.pix?.forAll !== false) || ctx.isAdmin
  const lineOf = ctx => ctx.chatKey.includes('~') ? ctx.chatKey.split('~')[0] + '~' : ''
  const parse = a => { const v = parseValue(a); const desc = String(a || '').replace(/^\s*(r\$\s*)?[\d.,]+\s*/i, '').trim(); return { v, desc } }
  const sendCharge = async (ctx, r, to) => {
    const m = c.cfg.data.pix, p = r.p
    const head = c.pix.fill(m.msgCreated, p) + (r.link ? `\n🔗 ${r.link}` : '') + (p.via === 'key' ? `\n\n_Depois de pagar, mande */paguei ${p.id}* (pode anexar o comprovante)._` : `\n\n_A confirmação é automática assim que o pagamento cair._ ⚡`)
    if (to) { await c.pix.send(to, { image: r.qr, caption: head }); await c.pix.send(to, { text: r.code }) }
    else { await ctx.reply.image(r.qr, head); await ctx.reply.text(r.code) }
  }

  add(['pix', 'pagar', 'cobranca'], 'Pix', 'Gera um Pix com QR Code + Copia e Cola. Com gateway, confirma o pagamento sozinho.', '/pix 25,90 pizza grande', async (ctx, a) => {
    const { v, desc } = parse(a)
    if (!v) throw E('Qual valor? Ex: */pix 25,90 pizza grande*\nSem valor: */pixchave*')
    if (!canCharge(ctx)) throw E('🔒 Só o dono gera cobranças.')
    const p = px()
    // dono gerando no chat do cliente -> o pedido fica no nome do cliente
    const r = await p.create({ amount: v, desc, chatKey: ctx.chatKey, name: ctx.owner ? '' : ctx.name, phone: ctx.owner ? '' : ctx.phone, by: ctx.owner ? 'dono' : 'cliente' })
    await sendCharge(ctx, r)
  }, { heavy: false })

  add(['pixchave', 'chavepix', 'minhachave'], 'Pix', 'Mostra a chave Pix + QR sem valor (a pessoa digita quanto quer).', '/pixchave', async ctx => {
    const m = c.cfg.data.pix || {}
    if (!m.key || !m.name) throw E('Nenhuma chave Pix cadastrada no painel → Comandos → Pix.')
    const code = brCode({ key: m.key, name: m.name, city: m.city })
    await ctx.reply.image(await QRCode.toBuffer(code, { width: 720, margin: 2 }), `💠 *Chave Pix*\n${m.key}\n👤 ${m.name}\n\nEscaneie o QR ou copie o código abaixo.`)
    await ctx.reply.text(code)
  })

  add(['cobrar', 'enviarpix'], 'Pix', 'Manda uma cobrança Pix direto no WhatsApp do cliente.', '/cobrar 24999999999 50 mensalidade de dezembro', async (ctx, a) => {
    const mt = String(a || '').match(/^\s*(\+\d{8,15}|\+?\d{12,13}|\(?\d{2}\)?\s?9?\s?\d{4}-?\d{4})\s+(.+)$/)
    let num = mt ? mt[1].replace(/\D/g, '') : '', rest = mt ? mt[2] : a
    if (!num && ctx.targets?.[0]) num = ctx.targets[0].split('@')[0]
    if (!num) throw E('Use: */cobrar 24999999999 50 descrição*')
    if (num.length <= 11 && !/^\+/.test(mt?.[1] || '')) num = '55' + num // +1..., +44...: numero de fora fica como esta
    const { v, desc } = parse(rest)
    if (!v) throw E('Faltou o valor. Ex: */cobrar 24999999999 50 mensalidade*')
    const to = lineOf(ctx) + num + '@s.whatsapp.net'
    const r = await px().create({ amount: v, desc, chatKey: to, phone: num, name: '', by: 'dono' })
    await sendCharge(ctx, r, to)
    await ctx.reply.text(`📤 Cobrança *#${r.p.id}* de ${money(v)} enviada para +${num}.`)
  }, { admin: true })

  add(['paguei', 'pago', 'comprovante'], 'Pix', 'Avisa que pagou (anexe ou responda o comprovante). O dono confere e aprova.', '/paguei A1B2C3', async (ctx, a) => {
    const p = c.pix
    if (!p) throw E('Pix desligado.')
    let o = a ? p.find(a.split(/\s+/)[0]) : null
    if (!o) o = p.list.find(x => x.chatKey === ctx.chatKey && x.status === 'pending')
    if (!o) throw E('Não achei um pedido aberto. Mande */paguei CÓDIGO* (o código vem na cobrança, ex: #A1B2C3).')
    if (o.status === 'paid') return ctx.reply.text(`✅ O pedido #${o.id} já está pago. Obrigado!`)
    o.status = 'waiting'; o.name ||= ctx.name; o.phone ||= ctx.phone; o.claimedAt = Date.now(); c.db.save()
    await ctx.reply.text(p.fill(c.cfg.data.pix.msgWaiting, o))
    let img = null
    const md = ctx.media?.kind === 'image' ? ctx.media : ctx.quoted?.kind === 'image' ? ctx.quoted : null
    if (md) img = await md.download().catch(() => null)
    await p.toOwner(`🧾 *${o.name || 'Cliente'}* (+${o.phone || '?'}) diz que pagou o pedido *#${o.id}* – ${money(o.amount)}\n${o.desc || ''}\n\nConfira no banco e responda:\n✅ */aprovar ${o.id}*\n❌ */recusar ${o.id} motivo*`, img)
  })

  add(['aprovar', 'confirmar', 'aprovarpix'], 'Pix', 'Aprova um pagamento e manda a mensagem de agradecimento (pode personalizar).', '/aprovar A1B2C3 Seu pedido sai em 30 min!', async (ctx, a) => {
    const [id, ...msg] = String(a || '').trim().split(/\s+/)
    const o = c.pix?.find(id)
    if (!o) throw E('Pedido não encontrado. Use */pagamentos* para ver os códigos.')
    if (o.status === 'paid') throw E(`O pedido #${o.id} já está aprovado.`)
    const extra = msg.join(' ')
    await c.pix.markPaid(o, 'manual', extra ? c.cfg.data.pix.msgPaid + '\n\n' + extra : '')
    await ctx.reply.text(`✅ Pedido *#${o.id}* aprovado (${money(o.amount)}). Cliente avisado.`)
  }, { admin: true })

  add(['recusar', 'negar', 'recusarpix'], 'Pix', 'Recusa um pagamento com o motivo (o cliente recebe a mensagem).', '/recusar A1B2C3 valor não caiu', async (ctx, a) => {
    const [id, ...why] = String(a || '').trim().split(/\s+/)
    const o = c.pix?.find(id)
    if (!o) throw E('Pedido não encontrado.')
    await c.pix.reject(o, why.join(' '))
    await ctx.reply.text(`❌ Pedido *#${o.id}* recusado. Cliente avisado.`)
  }, { admin: true })

  add(['statuspix', 'pedido', 'meupedido'], 'Pix', 'Mostra a situação de um pedido Pix.', '/statuspix A1B2C3', async (ctx, a) => {
    const p = c.pix; if (!p) throw E('Pix desligado.')
    let o = a ? p.find(a) : p.list.find(x => x.chatKey === ctx.chatKey)
    if (!o || (!ctx.isAdmin && o.chatKey !== ctx.chatKey)) throw E('Pedido não encontrado.')
    if (o.status === 'pending' && o.gid && GATEWAYS[o.via] && c.cfg.data.pix.token) {
      const s = await GATEWAYS[o.via].status(c.cfg.data.pix.token, o.gid).catch(() => 'pending')
      if (s === 'paid') await p.markPaid(o, 'auto')
    }
    await ctx.reply.text(`💠 *Pedido #${o.id}*\n${money(o.amount)} ${o.desc ? '· ' + o.desc : ''}\n${ST[o.status] || o.status}\n📅 ${when(o.created)}${o.paidAt ? '\n💰 pago ' + when(o.paidAt) : ''}`)
  })

  add(['pagamentos', 'pedidos', 'pendentes'], 'Pix', 'Lista as últimas cobranças (filtro: pendentes, pagos).', '/pagamentos pendentes', async (ctx, a) => {
    const p = c.pix; if (!p) throw E('Pix desligado.')
    const f = /pend|abert|confer/i.test(a) ? x => /pending|waiting/.test(x.status) : /pag|aprov/i.test(a) ? x => x.status === 'paid' : () => true
    const l = p.list.filter(f).slice(0, 15)
    if (!l.length) return ctx.reply.text('Nenhuma cobrança por aqui ainda. Crie com */pix 10 teste*')
    await ctx.reply.text('💠 *Cobranças*\n\n' + l.map(o => `${ST[o.status]?.split(' ')[0] || '•'} *#${o.id}* ${money(o.amount)} · ${o.name || (o.phone ? '+' + o.phone : '—')}${o.desc ? ' · ' + o.desc.slice(0, 30) : ''} · ${when(o.created)}`).join('\n') + '\n\n_/aprovar ID · /recusar ID motivo · /statuspix ID_')
  }, { admin: true })

  add(['vendas', 'faturamento', 'caixa'], 'Pix', 'Resumo do que entrou por Pix: hoje, 7 dias e mês.', '/vendas', async ctx => {
    const p = c.pix; if (!p) throw E('Pix desligado.')
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })), off = Date.now() - now.getTime()
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() + off
    const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime() + off
    const r = [['Hoje', day], ['7 dias', Date.now() - 7 * 864e5], ['Mês', month]].map(([n, t]) => { const s = p.stats(t); return `*${n}:* ${money(s.total)} (${s.n} pagamento${s.n === 1 ? '' : 's'})` })
    const pend = p.list.filter(x => /pending|waiting/.test(x.status))
    await ctx.reply.text(`📈 *Vendas por Pix*\n\n${r.join('\n')}\n\n🕐 Em aberto: ${pend.length} · ${money(pend.reduce((s, x) => s + x.amount, 0))}`)
  }, { admin: true })

  add(['cancelarpix', 'cancelarpedido'], 'Pix', 'Cancela uma cobrança em aberto (sem avisar o cliente).', '/cancelarpix A1B2C3', async (ctx, a) => {
    const o = c.pix?.find(a); if (!o) throw E('Pedido não encontrado.')
    o.status = 'expired'; c.db.save(); await ctx.reply.text(`🗑️ Cobrança #${o.id} cancelada.`)
  }, { admin: true })

  add(['dividir', 'racha', 'rachar'], 'Pix', 'Divide uma conta entre várias pessoas e gera o Pix de cada parte.', '/dividir 180 4 churrasco', async (ctx, a) => {
    const mt = String(a || '').match(/^\s*(?:r\$\s*)?([\d.,]+)\s+(\d{1,2})\s*(.*)$/i)
    if (!mt) throw E('Use: */dividir 180 4 churrasco* (valor total e número de pessoas)')
    const total = parseValue(mt[1]), n = +mt[2]
    if (!total || n < 2) throw E('Informe o total e pelo menos 2 pessoas.')
    const part = Math.ceil(total / n * 100) / 100
    await ctx.reply.text(`🧮 ${money(total)} ÷ ${n} = *${money(part)}* por pessoa`)
    const m = c.cfg.data.pix || {}
    if (m.key && m.name && m.enabled !== false) {
      const code = brCode({ key: m.key, name: m.name, city: m.city, amount: part, desc: mt[3] })
      await ctx.reply.image(await QRCode.toBuffer(code, { width: 720, margin: 2 }), `💠 Pix de ${money(part)} ${mt[3] ? '· ' + mt[3] : ''}`)
      await ctx.reply.text(code)
    }
  })

  add(['pixcopia', 'qrpix', 'lerpix'], 'Pix', 'Lê um código Pix Copia e Cola e mostra para quem vai e o valor.', '/lerpix 00020126...', async (ctx, a) => {
    const t = (a || (ctx.quoted?.kind === 'text' ? ctx.quoted.text : '')).replace(/[\r\n]/g, '').trim()
    if (!/^000201/.test(t)) throw E('Cole o código Pix (começa com 000201…) ou responda a mensagem com ele.')
    const tags = {}; const walk = (s, pre = '') => { for (let i = 0; i + 4 <= s.length;) { const id = s.slice(i, i + 2), n = +s.slice(i + 2, i + 4), v = s.slice(i + 4, i + 4 + n); tags[pre + id] = v; if (['26', '62'].includes(id) && !pre) walk(v, id + '.'); i += 4 + n } }
    walk(t)
    await ctx.reply.text(`💠 *Código Pix*\n👤 ${tags['59'] || '?'} – ${tags['60'] || ''}\n🔑 ${tags['26.01'] || (tags['26.25'] ? 'cobrança dinâmica (banco/gateway)' : '?')}\n💰 ${tags['54'] ? money(tags['54']) : 'valor livre'}${tags['26.02'] ? '\n📝 ' + tags['26.02'] : ''}${tags['62.05'] && tags['62.05'] !== '***' ? '\n🆔 ' + tags['62.05'] : ''}`)
  })
}
