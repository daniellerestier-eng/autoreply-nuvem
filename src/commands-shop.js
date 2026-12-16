// Loja no WhatsApp: /loja (lista numerada), /comprar N (grupo -> link seguro pro PV; PV -> boas-vindas + Pix + entrega automatica)
const E = msg => Object.assign(new Error(msg), { userMsg: msg })
export function addShop(add, c) {
  const sh = () => { if (!c.shop) throw E('Loja indisponível.'); return c.shop }
  add(['comprar', 'compra', 'quero', 'eucompro'], 'Loja', 'Compra um produto da loja pelo número da lista.', '/comprar 1', async (ctx, a) => sh().buy(ctx, a))
  add(['limpa', 'limpar', 'apagarmsgs', 'clear'], 'Moderação', 'Apaga as últimas N mensagens da conversa ou do grupo, para todos (no grupo o robô precisa ser admin).', '/limpa 10', async (ctx, a) => {
    const n = Math.min(100, Math.max(1, parseInt(String(a || '1').match(/\d+/)?.[0] || '1', 10)))
    if (!ctx.wa?.clean) throw E('Indisponível aqui.')
    const r = await ctx.wa.clean(ctx.jid, n, { group: !!ctx.group, skipId: ctx.msgKey?.id })
    await ctx.wa.clean(ctx.jid, 1, { group: !!ctx.group }).catch(() => {}) // apaga o proprio /limpa
    if (!r.found) return ctx.reply.text('🧹 Não achei mensagens recentes aqui (só consigo apagar as que chegaram depois que o robô ligou).').then(m => m)
    const warn = ctx.group && !r.admin && r.me ? `\n⚠️ Não sou admin deste grupo: para todos só saíram as minhas; as dos outros sumiram só para mim. Me torne admin para apagar as de todos.` : ''
    const pv = !ctx.group && r.me ? `\nℹ️ ${r.me} mensagem(ns) da outra pessoa foram apagadas só para você (o WhatsApp não deixa apagar a mensagem do outro para todos numa conversa).` : ''
    if (warn || pv || r.fail) await ctx.reply.text(`🧹 Apaguei ${r.all + r.me} mensagem(ns)${r.fail ? ` · ${r.fail} não deu (muito antigas?)` : ''}.${warn}${pv}`)
  }, { admin: true })
  add(['loja', 'produtos', 'catalogo', 'catálogo', 'vitrine'], 'Loja', 'Mostra os produtos da loja, um por linha, com número e preço.', '/loja', async ctx => {
    const t = sh().catalog(1, 0, ctx)
    await ctx.reply.text(t || '🛍️ A loja ainda não tem produtos.')
  })
}
