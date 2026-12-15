// Mensagem repetida em grupo pelo WhatsApp (so administradores). Motor: src/repeat.js
import { fmtEvery, parseEvery } from './repeat.js'
const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const HELP = 'Como usar (mande *dentro do grupo*):\n*/repetir* 5m sua mensagem\n\nCom 2 mensagens:\n/repetir 10m primeira mensagem\n---\nsegunda mensagem\n\nTempo: 40s (mínimo), 5m, 1h, 1h30m\nPara mandar uma de cada vez, escreva *alternar* depois do tempo:\n/repetir 10m alternar msg 1\n---\nmsg 2\n\nNo privado do robô, cole o link de 1 ou mais grupos depois do tempo:\n/repetir 1h https://chat.whatsapp.com/XXXX https://chat.whatsapp.com/YYYY sua mensagem\n\nVer: */repeticoes* · Parar: */repetirparar* id · Apagar: */repetirapagar* id'

export function addRepetir(add, c) {
  const rp = () => { if (!c.repeat) throw E('Função indisponível neste servidor.'); return c.repeat }
  const line = t => `*${t.id}* ${t.on ? '🟢' : '⏸️'} ${t.groupName || t.group} · a cada ${fmtEvery(t.every)} · ${t.msgs.length} msg${t.msgs.length > 1 ? (t.mode === 'alternar' ? ' (alterna)' : ' (as duas)') : ''} · ${t.sent}x enviada${t.err ? `\n   ❗ ${t.err}` : ''}`
  const pick = (a, onlyOn) => {
    const id = String(a || '').trim().split(/\s+/)[0], ts = rp().list()
    if (/^(todas|tudo|all)$/i.test(id)) return ts
    if (id) return [rp().find(id)]
    if (ts.length === 1) return ts
    throw E('Diga qual: ' + (ts.length ? ts.filter(t => onlyOn == null || t.on === onlyOn).map(t => '*' + t.id + '*').join(', ') + ' ou *todas*' : 'nenhuma tarefa criada.'))
  }

  add(['repetir', 'repetirmsg', 'agendar', 'automatico', 'loopmsg'], 'Mensagem repetida', 'A cada X tempo (mínimo 40s) o robô manda 1 ou 2 mensagens no grupo.', '/repetir 30m Promoção do dia! 🔥', async ctx => {
    let txt = String(ctx.text || '').replace(/^\s*[/!.#]\S+\s?/, '').trim()
    const tm = txt.match(/^(\d+(?:[.,]\d+)?\s*(?:h|m|s|min|seg)?(?:\s*\d+\s*(?:m|min|s|seg))?)(?=\s|$)/i)
    if (!tm) throw E(HELP)
    const every = parseEvery(/^\d+$/.test(tm[1].trim()) ? tm[1] + 'm' : tm[1]) // so numero = minutos
    txt = txt.slice(tm[0].length).trim()
    let mode = 'ambas'
    if (/^alternar\b/i.test(txt)) { mode = 'alternar'; txt = txt.replace(/^alternar\b\s*/i, '') }
    const wa = rp().lines.get(ctx.line || 'main'), groups = []
    for (;;) { // um ou varios grupos (links ou ids) logo depois do tempo
      const gl = txt.match(/^\S*chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,})\S*[\s,]*/), gj = txt.match(/^(\d{6,}(?:-\d+)?@g\.us)[\s,]*/)
      if (gl) { const info = await wa?.sock?.groupGetInviteInfo(gl[1]).catch(() => null); if (!info?.id) throw E('Link de grupo inválido ou expirado: ' + gl[0].trim()); groups.push({ id: info.id, name: info.subject || '' }); txt = txt.slice(gl[0].length) }
      else if (gj) { groups.push({ id: gj[1], name: '' }); txt = txt.slice(gj[0].length) }
      else break
    }
    if (!groups.length && ctx.group) groups.push({ id: ctx.jid, name: '' })
    if (!groups.length) throw E('Mande o comando *dentro do grupo* ou cole o(s) link(s) do(s) grupo(s) depois do tempo.\n\n' + HELP)
    for (const g of groups) if (!g.name) g.name = (await wa?.sock?.groupMetadata(g.id).catch(() => null))?.subject || ''
    const groupName = groups.length > 1 ? groups.length + ' grupos' : groups[0].name
    const msgs = txt.split(/\n\s*-{3,}\s*\n/).map(s => s.trim()).filter(Boolean)
    if (!msgs.length) throw E(HELP)
    if (msgs.length > 2) throw E('No máximo 2 mensagens (separe com uma linha ---).')
    let t
    try { t = rp().add({ line: ctx.line || 'main', groups, every, msgs, mode, now: false }) } catch (e) { throw E(e.message) }
    await ctx.reply.text(`🔁 Pronto! A cada *${fmtEvery(t.every)}* vou mandar ${msgs.length === 1 ? 'a mensagem' : mode === 'alternar' ? 'uma das 2 mensagens (alternando)' : 'as 2 mensagens'} em *${groupName || 'este grupo'}*.\nPrimeiro envio em ${fmtEvery(t.every)}.\n\nID: *${t.id}* · Parar: */repetirparar ${t.id}* · Ver: */repeticoes*`)
  }, { admin: true })

  add(['repeticoes', 'repetições', 'repetirlista', 'agendados'], 'Mensagem repetida', 'Lista as mensagens repetidas.', '/repeticoes', async ctx => {
    const ts = rp().list()
    await ctx.reply.text(ts.length ? `🔁 *Mensagens repetidas* (${ts.length})\n\n${ts.map(line).join('\n')}\n\n/repetirparar id · /repetirligar id · /repetirapagar id` : '🔁 Nenhuma mensagem repetida. Crie com */repetir* dentro do grupo.')
  }, { admin: true })
  add(['repetirparar', 'pararrepetir', 'repetiroff'], 'Mensagem repetida', 'Pausa uma mensagem repetida (id ou "todas").', '/repetirparar abc123', async (ctx, a) => {
    const ts = pick(a ?? String(ctx.text || '').replace(/^\s*[/!.#]\S+\s?/, ''), true); ts.forEach(t => rp().update(t.id, { on: false }))
    await ctx.reply.text(`⏸️ Pausada(s): ${ts.map(t => t.id).join(', ')}`)
  }, { admin: true })
  add(['repetirligar', 'repetiron', 'continuarrepetir'], 'Mensagem repetida', 'Liga de novo uma mensagem repetida.', '/repetirligar abc123', async (ctx, a) => {
    const ts = pick(a ?? String(ctx.text || '').replace(/^\s*[/!.#]\S+\s?/, ''), false); ts.forEach(t => rp().update(t.id, { on: true }))
    await ctx.reply.text(`🟢 Ligada(s): ${ts.map(t => t.id).join(', ')}`)
  }, { admin: true })
  add(['repetirapagar', 'apagarrepetir', 'repetirdel'], 'Mensagem repetida', 'Apaga uma mensagem repetida.', '/repetirapagar abc123', async (ctx, a) => {
    const ts = pick(a ?? String(ctx.text || '').replace(/^\s*[/!.#]\S+\s?/, '')); ts.forEach(t => rp().remove(t.id))
    await ctx.reply.text(`🗑️ Apagada(s): ${ts.map(t => t.id).join(', ')}`)
  }, { admin: true })
}
