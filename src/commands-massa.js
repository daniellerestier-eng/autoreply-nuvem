// Envio em massa pelo WhatsApp (so administradores). Mesmo motor do painel (src/broadcast.js).
const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const ST = { running: '▶️ enviando', paused: '⏸️ pausado', done: '✅ concluído', cancelled: '⛔ cancelado' }
const lineOf = ctx => ctx.chatKey.includes('~') ? ctx.chatKey.split('~')[0] : 'main'

export function addMassa(add, c) {
  const bc = () => { if (!c.broadcast) throw E('Envio em massa indisponível neste servidor.'); return c.broadcast }
  const status = () => {
    const { job } = bc().view()
    if (!job) return '📣 Nenhum envio em massa. Comece com */massa*.'
    const eta = job.status === 'running' ? Math.round((job.total - job.sent - job.failed - job.skipped) * (job.minDelay + job.maxDelay) / 2 / 60) : 0
    return `📣 *Envio em massa* – ${ST[job.status] || job.status}\n✅ Enviadas: ${job.sent}/${job.total}\n🚫 Sem WhatsApp: ${job.skipped}\n⚠️ Falhas: ${job.failed}` +
      (eta ? `\n⏱️ Falta ≈ ${eta} min` : '') + (job.error ? `\n❗ ${job.error}` : '') +
      (job.status === 'running' ? '\n\n/massapausar · /massacancelar' : job.status === 'paused' ? '\n\n/massacontinuar · /massacancelar' : '')
  }

  add(['massa', 'enviarmassa', 'disparo', 'transmissao', 'enviartodos'], 'Envio em massa',
    'Manda uma mensagem personalizada para uma lista de números e/ou grupos. Use {nome}, {primeiro_nome}, {saudacao}, {campo1} e variações {Oi|Olá}.',
    '/massa Olá {primeiro_nome}, tudo bem?\n---\n5524999998888 João\n24988887777, Maria\nhttps://chat.whatsapp.com/XXXX',
    async (ctx, a) => {
      const txt = String(ctx.text || '').replace(/^\s*[/!.#]\S+\s?/, '') || String(a || '')
      const parts = txt.split(/\n\s*-{3,}\s*\n/)
      if (parts.length < 2 || !parts[0].trim() || !parts[1].trim()) throw E('Como usar:\n*/massa* sua mensagem\n*---*\nlista (um por linha)\n\nEx:\n/massa {saudacao}, {primeiro_nome}! Promoção hoje 🔥\n---\n5524999998888 João\n24988887777, Maria\nhttps://chat.whatsapp.com/XXXX (grupo)\n\nVariáveis: {nome} {primeiro_nome} {numero} {saudacao} {campo1}\nVariação: {Oi|Olá|E aí}')
      const text = parts[0].trim(), list = parts.slice(1).join('\n')
      const pv = bc().preview(list, text)
      if (!pv.count) throw E('Nenhum número ou grupo válido na lista.')
      const r = bc().start({ list, text, line: lineOf(ctx), by: 'whatsapp' })
      bc().onDone = () => ctx.reply.text('🏁 ' + status()).catch(() => {})
      await ctx.reply.text(`📣 Envio iniciado para *${r.total}* destino(s)${pv.groups ? ` (${pv.groups} grupo(s))` : ''}.${r.invalid.length ? `\n⚠️ ${r.invalid.length} linha(s) ignorada(s): ${r.invalid.slice(0, 3).join(' | ')}` : ''}\n\n👀 Prévia:\n${pv.sample[0].msg}\n\nUm de cada vez, a cada 8–20s. Acompanhe com */massastatus*.`)
    }, { admin: true })

  add(['massastatus', 'statusmassa', 'disparostatus'], 'Envio em massa', 'Mostra o andamento do envio em massa.', '/massastatus', async ctx => { await ctx.reply.text(status()) }, { admin: true })
  add(['massapausar', 'pausarmassa'], 'Envio em massa', 'Pausa o envio em massa.', '/massapausar', async ctx => { bc().action('pause'); await ctx.reply.text(status()) }, { admin: true })
  add(['massacontinuar', 'continuarmassa'], 'Envio em massa', 'Continua o envio em massa pausado.', '/massacontinuar', async ctx => { bc().action('resume'); await ctx.reply.text(status()) }, { admin: true })
  add(['massacancelar', 'cancelarmassa', 'pararmassa'], 'Envio em massa', 'Cancela o envio em massa.', '/massacancelar', async ctx => { bc().action('cancel'); await ctx.reply.text(status()) }, { admin: true })
  add(['meusgrupos', 'gruposrobo', 'listagrupos'], 'Envio em massa', 'Lista os grupos em que o robô está (para usar no /massa).', '/meusgrupos', async ctx => {
    const g = await bc().groups(lineOf(ctx))
    if (!g.length) throw E('O robô não está em nenhum grupo.')
    await ctx.reply.text(`👥 *Grupos do robô* (${g.length})\nCopie a linha para a lista do /massa:\n\n` + g.slice(0, 80).map(x => `${x.id} ${x.nome}${x.anuncio ? ' 🔒' : ''}`).join('\n'))
  }, { admin: true })
}
