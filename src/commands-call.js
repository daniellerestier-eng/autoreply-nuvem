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
    const cl = c.callLine?.list().find(l => l.id === c.callLine.get())
    return `📞 *Música na ligação*\n${cl?.me ? `☎️ Ligue para: *+${cl.me.id.split('@')[0]}* (${cl.name})\n` : ''}\n${s.on ? '🟢 LIGADA – atendo as chamadas e toco a música' : '🔴 DESLIGADA'}${s.on && !s.ready ? ' (iniciando o motor...)' : ''}\n${s.inCall ? `🎙️ Em chamada agora com ${s.peer}\n` : ''}🎵 ${s.track ? `*${s.track.title}*${s.track.by ? ' – ' + s.track.by : ''}` : 'nenhuma música escolhida (fica em silêncio)'}\n${s.queue?.length ? `⏭️ Fila: ${s.queue.length} (próxima: *${s.queue[0].title}*)\n` : ''}${volIcon(s.vol)} Volume: ${s.vol}%\n💾 Memória do servidor: ${s.mem} MB${s.crashed ? `\n⚠️ Foi desligada sozinha em ${new Date(s.crashed).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} porque o servidor reiniciou (falta de memória).` : ''}\n\n• /ligacao on · /ligacao off\n• /ligacao numero 2 – escolhe qual número atende\n• /tocarligacao nome, link ou número (ou responda um áudio)\n• /playlistligacao · /proximaligacao\n• /filaligacao nome – toca depois da atual\n• /volumeligacao 40 · /baixarligacao · /aumentarligacao\n• /desligarchamada · /ligar número`
  }

  add(['ligacao', 'atenderligacao', 'chamada'], cat, 'Liga/desliga o robô atender as ligações de voz e tocar música. Sem nada mostra o status.', '/ligacao on  ·  /ligacao off  ·  /ligacao', async (ctx, a) => {
    const m = cm()
    // qual numero atende as ligacoes com musica (o motor roda em um so)
    const nm = a.trim().match(/^(numero|número|linha|num)\s*(.*)$/i)
    if (nm && c.callLine) {
      const ls = c.callLine.list(), q = nm[2].trim(), dg = q.replace(/\D/g, '')
      const pickL = !q ? null : /^(principal|main|1)$/i.test(q) ? ls.find(l => l.id === 'main') : /^\d$/.test(q) ? ls[+q - 1] : ls.find(l => (dg.length >= 6 && String(l.me?.id || '').startsWith(dg.replace(/^0+/, ''))) || l.name.toLowerCase() === q.toLowerCase())
      const show = ls.map((l, i) => `${i + 1}. ${l.name} ${l.me ? '+' + l.me.id.split('@')[0] : '(não conectado)'}${l.id === c.callLine.get() ? '  ← atende ligação' : ''}`).join('\n')
      if (!pickL) return ctx.reply.text(`📞 *Número que atende as ligações com música*\n\n${show}\n\nTroque com */ligacao numero 2* (ou o número: */ligacao numero +13653914546*).`)
      if (!pickL.connected) throw E(`O número "${pickL.name}" não está conectado. Conecte ele no painel primeiro.\n\n${show}`)
      if (pickL.id === c.callLine.get()) return ctx.reply.text(`✅ *${pickL.name}* (+${pickL.me.id.split('@')[0]}) já é o número que atende as ligações.`)
      c.callLine.set(pickL.id)
      await ctx.reply.text(`♻️ Agora quem atende as ligações com música é *${pickL.name}* (+${pickL.me.id.split('@')[0]}).\nReiniciando o motor de chamadas (≈1 min)... Depois é só ligar para esse número.`)
      if (c.restart) setTimeout(() => c.restart(), 2000); return
    }
    if (/^(on|ligar|ativar|sim)$/i.test(a.trim())) {
      const h = await live(ctx)('📞 Ligando o motor de chamadas... ⏳ (leva uns segundos)')
      try { await m.enable(c.sockOf?.()) } catch (e) { m.disable(); throw E('Não consegui ligar o motor de chamadas: ' + e.message) }
      return h.update(statusText() + '\n\n✅ Pronto! Ligue para este número e eu atendo tocando a música.')
    }
    if (/^(off|desligar|desativar|nao|não)$/i.test(a.trim())) { m.disable(); return ctx.reply.text('🔴 Música na ligação desligada. As ligações voltam ao normal.\n_(o motor sai da memória no próximo reinício do servidor)_') }
    await ctx.reply.text(statusText())
  }, { admin: true })

  const volIcon = v => v <= 0 ? '🔇' : v < 40 ? '🔈' : v < 80 ? '🔉' : '🔊'
  const norm = x => (x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim()
  const lista = () => { const s = cm().status(); return s.list.length ? s.list.map((t, i) => `${t.id === cm().st.cur ? '▶️' : `${i + 1}.`} ${t.title}${t.by ? ' – ' + t.by : ''}${t.secs ? ` (${mmss(t.secs)})` : ''}${t.ok ? '' : ' ⏳'}`).join('\n') : '_(vazia)_' }
  /** acha na playlist por numero ou por pedaco do nome */
  const pick = a => { const l = cm().st.list; if (/^\d{1,2}$/.test(a.trim())) return l[+a - 1]; const q = norm(a); if (q.length <= 2) return null; const w = q.split(/\s+/), h = t => norm(t.title + ' ' + t.by); return l.find(t => h(t).includes(q)) || l.find(t => w.every(x => h(t).includes(x))) }
  const fila = () => { const q = cm().queue(); return q.length ? q.map((x, i) => `${i + 1}. ${x.t.title}${x.t.by ? ' – ' + x.t.by : ''}${x.t.secs ? ` (${mmss(x.t.secs)})` : ''}`).join('\n') : '_(vazia)_' }
  const tocar = async (ctx, t, h) => {
    const m = cm(), swapped = m.use(t)
    const msg = card(t, `${swapped ? '🔄 *Trocada ao vivo na chamada!*' : m.st.on ? '✅ Vai tocar na próxima ligação.' : '✅ Escolhida. Ative com */ligacao on*.'}${t.note ? '\n_(YouTube/SoundCloud bloquearam o servidor; usei a prévia)_' : ''}\n\n🎶 *Playlist* (troque com /tocarligacao número):\n${lista()}${m.queue().length ? `\n\n⏭️ *Fila* (toca quando a atual acabar):\n${fila()}` : ''}`)
    return h ? h.update(msg) : ctx.reply.text(msg)
  }

  add(['tocarligacao', 'musicaligacao', 'tocarnaligacao'], cat, 'Escolhe a música da ligação: nome (YouTube → SoundCloud → Deezer), link, número da playlist, ou responda um áudio/MP3. Em chamada troca na hora.', '/tocarligacao Evidências Chitãozinho  ·  /tocarligacao 2  ·  /tocarligacao https://soundcloud.com/...', async (ctx, a) => {
    const m = cm(), x = [ctx.media, ctx.quoted].find(v => v && ['audio', 'video', 'document'].includes(v.kind))
    a = (a || '').trim()
    if (!a && !x) { const t = m.track(); return ctx.reply.text((t ? card(t) : '🎵 Nenhuma música escolhida.') + `\n\n🎶 *Playlist:*\n${lista()}\n\nUse */tocarligacao nome da música*, um número da lista, ou responda um áudio.`) }
    const old = a && !x && pick(a)
    if (old) { if (!m.status().list.find(t => t.id === old.id)?.ok) throw E('⏳ Essa ainda está sendo baixada, espere um pouco.'); return tocar(ctx, old) }
    if (/^\d{1,2}$/.test(a) && !x) throw E(`Não tem a música ${a} na playlist.\n\n🎶 *Playlist:*\n${lista()}`)
    // motor carregado: a memoria do servidor nao aguenta baixar junto -> reinicia rapido, baixa com o motor parado e religa
    if (m.heavy) {
      if (m.call) throw E(`📞 Em chamada só dá pra trocar entre as músicas que já estão na playlist (a memória do servidor não aguenta baixar agora):\n\n${lista()}\n\nUse */tocarligacao número*. Para adicionar outra, adicione fora da chamada.`)
      const job = { jid: ctx.chat || ctx.jid || ctx.from, q: a }
      if (x && !a) { const buf = await x.download(); if (buf.length > 4e6) throw E('Áudio grande demais (máx. 4 MB) com o motor ligado. Desligue com /ligacao off e mande de novo.'); Object.assign(job, { b64: buf.toString('base64'), ext: extOf(x), title: x.fileName || 'Áudio enviado' }) }
      if (!c.restart) throw E('Desligue com /ligacao off, reinicie o servidor e escolha a música.')
      Object.assign(m.st, { job, resume: m.st.on ? 1 : 0, on: false }); m.save()
      await ctx.reply.text(`♻️ *Baixando ${a ? `"${a.slice(0, 60)}"` : 'o áudio'}...*\n\nPara caber na memória, o robô reinicia rapidinho (≈1 min), baixa a música com o motor de chamadas parado e religa sozinho. Te aviso aqui quando estiver pronta! 🎵`)
      setTimeout(() => c.restart(), 2500); return
    }
    const h = await live(ctx)('🎵 Buscando a música... ⏳')
    let t
    if (x && !a) { await h.update('🎚️ Preparando o seu áudio...'); t = await m.fromBuffer(await x.download(), extOf(x), x.fileName || 'Áudio enviado') }
    else t = await m.find(a, s => h.update(`🎵 *${a.slice(0, 60)}*\n\n${s}`).catch(() => {}))
    await tocar(ctx, t, h)
  }, { admin: true, heavy: true })

  add(['playlistligacao', 'listaligacao', 'musicasligacao'], cat, 'Mostra as músicas guardadas para a ligação (até 10).', '/playlistligacao', async ctx => {
    const t = cm().track(); await ctx.reply.text(`🎶 *Playlist da ligação*\n\n${lista()}\n\n${t ? `▶️ Tocando: *${t.title}*\n` : ''}• /tocarligacao número – troca (ao vivo se estiver em chamada)\n• /proximaligacao – pula para a próxima\n• /filaligacao nome – toca depois da atual\n• /tirarligacao número – remove`)
  }, { admin: true })

  add(['proximaligacao', 'pularligacao', 'nextligacao'], cat, 'Pula para a próxima música: a 1ª da fila (/filaligacao) ou, sem fila, a próxima da playlist. Troca ao vivo na chamada.', '/proximaligacao', async ctx => {
    const m = cm(), l = m.status().list.filter(t => t.ok); if (!l.length) throw E('A playlist está vazia. Use */tocarligacao nome da música*.')
    const q = m.queue().find(y => l.some(t => t.id === y.t.id)); if (q) return tocar(ctx, q.t)
    const i = l.findIndex(t => t.id === m.st.cur); return tocar(ctx, l[(i + 1) % l.length])
  }, { admin: true })

  // fila: escolhe a PROXIMA pelo nome; ela entra sozinha quando a atual acabar (o tocador emenda sem cortar nem buraco)
  add(['filaligacao', 'proximaligacaoaovivo', 'depoisligacao', 'emseguidaligacao', 'enfileirarligacao', 'filamusica'], cat, 'Escolhe a PRÓXIMA música pelo nome: ela começa sozinha quando a atual terminar (sem cortar). Sem nada mostra a fila.', '/filaligacao Evidências  ·  /filaligacao 3  ·  /filaligacao  ·  /filaligacao limpar', async (ctx, a) => {
    const m = cm(), x = [ctx.media, ctx.quoted].find(v => v && ['audio', 'video', 'document'].includes(v.kind)), now = m.track()
    a = (a || '').trim()
    const help = '• /filaligacao nome – entra na fila\n• /filaligacao tirar 2 · /filaligacao limpar\n• /proximaligacao – pula já para a próxima da fila'
    if (!a && !x) { const l = m.left(); return ctx.reply.text(`⏭️ *Fila da ligação*\n\n${now ? `▶️ Agora: *${now.title}*${l != null ? ` (faltam ${mmss(l) || '0:00'})` : ''}\n\n` : ''}${fila()}\n\n${help}`) }
    if (/^(limpar|apagar|cancelar|zerar|esvaziar)$/i.test(a)) { const n = m.clearQueue(); return ctx.reply.text(n ? `🧹 Fila limpa (${n} música${n > 1 ? 's' : ''}).` : 'A fila já estava vazia.') }
    const rm = a.match(/^(?:tirar|tira|remover|remove|apagar)\s+(\d{1,2})$/i)
    if (rm) { const t = m.unqueue(+rm[1] - 1); if (!t) throw E(`Não tem a ${rm[1]}ª na fila.\n\n⏭️ *Fila:*\n${fila()}`); return ctx.reply.text(`🗑️ *${t.title}* saiu da fila.\n\n⏭️ *Fila:*\n${fila()}`) }
    if (m.queue().length >= 10) throw E('A fila já tem 10 músicas. Use */filaligacao limpar* ou espere tocar.')
    const pronto = async (t, h) => {
      const now = m.track(); if (!now) return tocar(ctx, t, h) // nada tocando: ela ja vira a atual (a busca pode ter demorado: confere de novo)
      const r = m.enqueue(t, ctx.chat || ctx.jid || ctx.from), l = m.left(), before = m.queue().slice(0, r.pos - 1).reduce((n, y) => n + (y.t.secs || 0), 0)
      const when = m.call && l != null ? `▶️ Começa quando *${now.title}* terminar – em ≈ ${mmss(l + before) || '0:00'}${r.pos > 1 ? ` (depois de ${r.pos - 1} da fila)` : ''}` : `✅ Na ligação, toca depois de *${now.title}*${r.pos > 1 ? ` e de mais ${r.pos - 1} da fila` : ''}.`
      const msg = card(r.t, `${when}${t.note ? '\n_(YouTube/SoundCloud bloquearam o servidor; usei a prévia)_' : ''}\n\n⏭️ *Fila:*\n${fila()}\n\n${help}`).replace('🎵 *Música da ligação*', `⏭️ *Próxima da ligação* (posição ${r.pos})`)
      return h ? h.update(msg) : ctx.reply.text(msg)
    }
    let t = a && !x && pick(a)
    if (t) { if (!m.status().list.find(y => y.id === t.id)?.ok) throw E('⏳ Essa ainda está sendo baixada, espere um pouco.'); return pronto(t) }
    if (/^\d{1,2}$/.test(a) && !x) throw E(`Não tem a música ${a} na playlist.\n\n🎶 *Playlist:*\n${lista()}`)
    if (m.heavy) throw E(`📞 A memória do servidor não aguenta baixar agora. Ponha na fila uma que já está na playlist:\n\n${lista()}\n\nUse */filaligacao número*.`)
    const h = await live(ctx)('⏭️ Buscando a próxima música... ⏳')
    if (x && !a) { await h.update('🎚️ Preparando o seu áudio...'); t = await m.fromBuffer(await x.download(), extOf(x), x.fileName || 'Áudio enviado') }
    else t = await m.find(a, s => h.update(`⏭️ *${a.slice(0, 60)}*\n\n${s}`).catch(() => {}))
    return pronto(t, h)
  }, { admin: true, heavy: true })

  add(['tirarligacao', 'removerligacao'], cat, 'Remove uma música da playlist da ligação.', '/tirarligacao 2', async (ctx, a) => {
    const m = cm(), t = pick(a || ''); if (!t) throw E(`Diga o número da música.\n\n${lista()}`)
    m.remove(m.st.list.indexOf(t)); await ctx.reply.text(`🗑️ *${t.title}* removida.\n\n🎶 *Playlist:*\n${lista()}`)
  }, { admin: true })

  // volume da musica da ligacao: vale NA HORA (ate no meio da chamada) e fica salvo para as proximas
  const STEP = 20
  const volume = async (ctx, a, dir = 0) => {
    const m = cm(), cur = m.volume(), raw = (a || '').trim(), t = norm(raw)
    let v = null, rel
    if ((rel = raw.match(/^([+-])\s*(\d{1,3})\s*%?$/))) v = cur + (rel[1] === '+' ? 1 : -1) * +rel[2]
    else if ((rel = raw.match(/^(\d{1,3})\s*%?$/))) v = +rel[1]
    else if (/^\++$/.test(raw)) v = cur + STEP * raw.length
    else if (/^-+$/.test(raw)) v = cur - STEP * raw.length
    else if (/^(mais|aumenta|aumentar|sobe|subir|alto|altura)$/.test(t)) v = cur + STEP
    else if (/^(menos|baixa|baixar|abaixa|abaixar|diminui|diminuir|desce|descer)$/.test(t)) v = cur - STEP
    else if (/^(mudo|silencio|zero|0)$/.test(t)) v = 0
    else if (/^(baixinho|baixo|fundo|de fundo)$/.test(t)) v = 30
    else if (/^(medio|meio|metade)$/.test(t)) v = 60
    else if (/^(normal|padrao|original|cheio)$/.test(t)) v = 100
    else if (/^(max|maximo|maxima|bombando|estourado)$/.test(t)) v = 150
    else if (!raw && dir) v = cur + dir * STEP
    else if (raw) throw E(`Não entendi o volume "${raw.slice(0, 20)}". Use um número de 0 a 150.\nEx: */volumeligacao 40* · */volumeligacao -* · */volumeligacao normal*`)
    const set = v === null ? cur : m.setVolume(v)
    const n = Math.round(Math.min(set, 100) / 10), bar = '▮'.repeat(n) + '▯'.repeat(10 - n) + (set > 100 ? ` +${set - 100}%` : '')
    const when = v === null ? '' : m.call ? '\n🎙️ *Mudou ao vivo na chamada!*' : '\n✅ Vale já para a próxima ligação.'
    const edge = v !== null && v !== set ? (set === 0 ? '\n_(já está no mínimo)_' : '\n_(o máximo é 150%)_') : ''
    await ctx.reply.text(`${volIcon(set)} *Volume da música na ligação: ${set}%*\n${bar}${when}${edge}${set > 100 ? '\n_Acima de 100% pode distorcer._' : ''}\n\n• /volumeligacao 40 – escolhe (0 a 150)\n• /baixarligacao · /aumentarligacao – de ${STEP} em ${STEP}\n• /volumeligacao normal – volta ao original`)
  }
  c.callVolume = volume
  add(['volumeligacao', 'volligacao', 'somligacao', 'volumemusica'], cat, 'Volume da música na ligação, de 0 a 150% (100 = original). Muda na hora, até no meio da chamada, e fica salvo.', '/volumeligacao 40  ·  /volumeligacao -  ·  /volumeligacao normal', (ctx, a) => volume(ctx, a), { admin: true })
  add(['baixarligacao', 'abaixarligacao', 'baixarvolume', 'abaixarvolume', 'menosvolume'], cat, `Abaixa ${STEP}% do volume da música na ligação (ao vivo).`, '/baixarligacao', (ctx, a) => volume(ctx, a, -1), { admin: true })
  add(['aumentarligacao', 'aumentarvolume', 'maisvolume', 'subirvolume'], cat, `Aumenta ${STEP}% do volume da música na ligação (ao vivo).`, '/aumentarligacao', (ctx, a) => volume(ctx, a, +1), { admin: true })

  add(['desmutarligacao', 'dessilenciarligacao', 'somligacaoon'], cat, 'Se alguém silenciou o robô na chamada, ele fica mudo (música pausada). Este comando tira o silêncio.', '/desmutarligacao', async ctx => {
    const m = cm(); if (!m.call) return ctx.reply.text('Nenhuma ligação em andamento.')
    try { m.call.mute?.(false) } catch {} globalThis.__callMuted = false; await ctx.reply.text('🔊 Robô com som de novo na chamada.')
  }, { admin: true })

  add(['diarioligacao', 'logligacao'], cat, 'Mostra o que aconteceu nas últimas ligações (para achar problemas).', '/diarioligacao  ·  /diarioligacao limpar', async (ctx, a) => {
    if (/limpar|apagar/i.test(a || '')) { cm().st.trace = []; cm().save(); return ctx.reply.text('🧹 Diário limpo.') }
    const l = cm().status().trace; await ctx.reply.text(`📋 *Diário das ligações*\n\n${l.length ? l.slice(-25).join('\n') : '_(nada ainda)_'}`)
  }, { admin: true })

  add(['desligarchamada', 'encerrarligacao', 'desligar'], cat, 'Encerra a ligação que está tocando música agora.', '/desligarchamada', async ctx => {
    const m = cm(); if (!m.call) return ctx.reply.text('Nenhuma ligação em andamento.'); m.end(); await ctx.reply.text('📴 Ligação encerrada.')
  }, { admin: true })

  add(['ligar', 'ligarpara', 'telefonar'], cat, 'O robô liga para um número e toca a música escolhida.', '/ligar 5524999998888', async (ctx, a) => {
    const m = cm(), n = (a || '').replace(/\D/g, '') || (ctx.targets?.[0] || '').split('@')[0]
    if (n.length < 10) throw E('Diga o número com DDD. Ex: */ligar 24999998888* · de fora: */ligar +13055551234*')
    if (!m.client) throw E('Ligue antes o motor com */ligacao on*.')
    const intl = /^\s*(\+|00)/.test(a || ''), num = intl ? n.replace(/^00/, '') : n.length <= 11 ? '55' + n : n, t = m.track() // +1..., +44...: numero de fora, sem 55
    await m.dial(num); await ctx.reply.text(`📞 Ligando para ${num}${t ? ` e tocando *${t.title}*` : ''}...`)
  }, { admin: true })
}
