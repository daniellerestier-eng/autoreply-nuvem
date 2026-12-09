// Comandos da musica na ligacao (so administradores).
const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const mmss = s => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''
const extOf = x => x.kind === 'video' ? 'mp4' : /mpeg|mp3/.test(x.mime || '') ? 'mp3' : /mp4|m4a|aac/.test(x.mime || '') ? 'm4a' : /wav/.test(x.mime || '') ? 'wav' : x.kind === 'document' ? (x.fileName?.split('.').pop() || 'mp3') : 'ogg'

export function addCall(add, c) {
  const cat = 'Ligação'
  const cm = () => { if (!c.callmusic) throw E('Música na ligação indisponível neste servidor.'); return c.callmusic }
  const live = ctx => ctx.reply.live ? t => ctx.reply.live(t) : async t => { await ctx.reply.text(t); return { update: x => ctx.reply.text(x) } }
  const card = (t, extra = '') => `🎵 *Música da ligação*\n\n💿 *${t.title}*${t.by ? '\n🎤 ' + t.by : ''}${t.secs ? '\n⏱️ ' + mmss(t.secs) : ''}\n📦 ${t.src}${t.url ? '\n🔗 ' + t.url : ''}${extra ? '\n\n' + extra : ''}`
  const statusText = () => {
    const s = cm().status()
    return `📞 *Música na ligação*\n\n${s.on ? '🟢 LIGADA – atendo as chamadas e toco a música' : '🔴 DESLIGADA'}${s.on && !s.ready ? ' (iniciando o motor...)' : ''}\n${s.inCall ? `🎙️ Em chamada agora com ${s.peer}\n` : ''}🎵 ${s.track ? `*${s.track.title}*${s.track.by ? ' – ' + s.track.by : ''}` : 'nenhuma música escolhida (fica em silêncio)'}\n💾 Memória do servidor: ${s.mem} MB${s.crashed ? `\n⚠️ Foi desligada sozinha em ${new Date(s.crashed).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} porque o servidor reiniciou (falta de memória).` : ''}\n\n• /ligacao on · /ligacao off\n• /tocarligacao nome ou link (ou responda um áudio)\n• /desligarchamada · /ligar número`
  }

  add(['ligacao', 'atenderligacao', 'chamada'], cat, 'Liga/desliga o robô atender as ligações de voz e tocar música. Sem nada mostra o status.', '/ligacao on  ·  /ligacao off  ·  /ligacao', async (ctx, a) => {
    const m = cm()
    if (/^(on|ligar|ativar|sim)$/i.test(a.trim())) {
      const h = await live(ctx)('📞 Ligando o motor de chamadas... ⏳ (leva uns segundos)')
      try { await m.enable(c.sockOf?.()) } catch (e) { m.disable(); throw E('Não consegui ligar o motor de chamadas: ' + e.message) }
      return h.update(statusText() + '\n\n✅ Pronto! Ligue para este número e eu atendo tocando a música.')
    }
    if (/^(off|desligar|desativar|nao|não)$/i.test(a.trim())) { m.disable(); return ctx.reply.text('🔴 Música na ligação desligada. As ligações voltam ao normal.\n_(o motor sai da memória no próximo reinício do servidor)_') }
    await ctx.reply.text(statusText())
  }, { admin: true })

  add(['tocarligacao', 'musicaligacao', 'tocarnaligacao'], cat, 'Escolhe a música da ligação: nome (YouTube → SoundCloud → Deezer), link do YouTube/SoundCloud, ou responda um áudio/MP3. Se estiver em chamada, troca na hora.', '/tocarligacao Evidências Chitãozinho  ·  /tocarligacao https://youtu.be/...', async (ctx, a) => {
    const m = cm(), x = [ctx.media, ctx.quoted].find(v => v && ['audio', 'video', 'document'].includes(v.kind))
    if (!a && !x) { const t = m.track(); return ctx.reply.text(t ? card(t, 'Para trocar: */tocarligacao nome da música*') : '🎵 Nenhuma música escolhida.\nUse */tocarligacao nome da música* ou responda um áudio.') }
    const h = await live(ctx)('🎵 Buscando a música... ⏳')
    let t
    if (x && !a) { await h.update('🎚️ Preparando o seu áudio...'); t = await m.fromBuffer(await x.download(), extOf(x), x.fileName || 'Áudio enviado') }
    else t = await m.find(a, s => h.update(`🎵 *${a.slice(0, 60)}*\n\n${s}`).catch(() => {}))
    const swapped = m.use(t)
    await h.update(card(t, `${swapped ? '🔄 *Trocada ao vivo na chamada!*' : m.st.on ? '✅ Vai tocar na próxima ligação.' : '✅ Escolhida. Ative com */ligacao on*.'}${t.note ? '\n_(YouTube/SoundCloud bloquearam o servidor; usei a prévia)_' : ''}`))
  }, { admin: true, heavy: true })

  add(['desligarchamada', 'encerrarligacao', 'desligar'], cat, 'Encerra a ligação que está tocando música agora.', '/desligarchamada', async ctx => {
    const m = cm(); if (!m.call) return ctx.reply.text('Nenhuma ligação em andamento.'); m.end(); await ctx.reply.text('📴 Ligação encerrada.')
  }, { admin: true })

  add(['ligar', 'ligarpara', 'telefonar'], cat, 'O robô liga para um número e toca a música escolhida.', '/ligar 5524999998888', async (ctx, a) => {
    const m = cm(), n = (a || '').replace(/\D/g, '') || (ctx.targets?.[0] || '').split('@')[0]
    if (n.length < 10) throw E('Diga o número com DDD. Ex: */ligar 5524999998888*')
    if (!m.client) throw E('Ligue antes o motor com */ligacao on*.')
    const num = n.length <= 11 ? '55' + n : n, t = m.track()
    await m.dial(num); await ctx.reply.text(`📞 Ligando para ${num}${t ? ` e tocando *${t.title}*` : ''}...`)
  }, { admin: true })
}
