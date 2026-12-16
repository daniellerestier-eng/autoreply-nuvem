'use strict'
// Painel: varios numeros, pagina de Comandos (figurinhas, IA de imagem, voz) e laboratorio de teste.
const pairCodes = {}
let phDraft = {}; try { phDraft = JSON.parse(localStorage.arPh || '{}') } catch {}
const pairAuto = {} // id -> ultimo pedido automatico (codigo expirou)
const lineName = k => { const i = String(k).indexOf('~'); if (i < 0) return (S.lines || [])[0]?.name || 'Principal'; return (S.lines || []).find(l => l.id === k.slice(0, i))?.name || k.slice(0, i) }
const stripLine = k => String(k).replace(/^[a-z0-9]+~/, '')

/** Uma resposta do robo como bolha (texto, figurinha, foto, video, audio, documento). */
function replyHtml(x) {
  if (x.type === 'soundsticker') return `<div class="stk snd" onclick="this.querySelector('audio').play()" title="Toque para ouvir"><img src="${x.data}" alt="figurinha com som"><span class="sndi">🔊</span><audio src="${x.audio}"></audio></div>`
  if (x.type === 'sticker') return `<div class="stk"><img src="${x.data}" alt="figurinha"></div>`
  if (x.type === 'image') return `<div class="msg media"><img src="${x.data}" alt="">${x.caption ? `<div>${esc(x.caption)}</div>` : ''}</div>`
  if (x.type === 'video') return `<div class="msg media"><video src="${x.data}" autoplay loop muted playsinline></video></div>`
  if (x.type === 'audio') return `<div class="msg"><div class="mut" style="margin-bottom:6px">🎤 Áudio de voz</div><audio controls src="${x.data}"></audio></div>`
  if (x.type === 'document') return `<div class="msg">📎 <a href="${x.data}" download="${esc(x.name)}">${esc(x.name)}</a></div>`
  return `<div class="msg">${fmtWa(x.text)}</div>`
}
/** *negrito* _italico_ do WhatsApp */
const fmtWa = t => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(^|\s)_([^_\n]+)_/g, '$1<i>$2</i>')

/** Le um arquivo; fotos grandes sao reduzidas (envio rapido). */
async function fileData(file) {
  if (file.type.startsWith('image/') && !file.type.includes('gif') && file.size > 1_500_000) {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas'); c.width = bmp.width * k; c.height = bmp.height * k
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.88)
  }
  if (file.size > 16_000_000) throw new Error('Arquivo grande demais (máx. 16 MB)')
  return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(file) })
}

// ------------------------------------------------------------------ numeros (Inicio)
function linesKey() { return JSON.stringify((S.lines || []).map(l => [l.id, l.state, l.enabled, l.name, l.pair || pairCodes[l.id] ? '' : (l.qr || '').length, pairCodes[l.id] || '', l.pair?.code, l.pair?.expired, l.pair?.accepted])) }
function linesHtml() {
  const L = S.lines || [{ id: 'main', name: 'Principal', state: S.state, me: S.me, qr: S.qr, enabled: true }]
  let h = `<h2>Números de WhatsApp</h2>`
  for (const l of L) {
    const on = l.state === 'open', num = (l.me?.id || '').split('@')[0]
    h += `<div class="card line"><div class="row"><span class="dot ${on ? (l.enabled ? 'on' : 'wait') : l.state === 'qr' || l.state === 'logged_out' ? 'wait' : 'bad'}"></span>
      <div class="grow"><b>${esc(l.name)}</b><div class="mut">${on ? '+' + esc(num) + (l.enabled ? ' · respondendo' : ' · pausado') : l.state === 'qr' || l.state === 'logged_out' ? 'Falta conectar' : 'Conectando…'}</div></div>
      <button class="btn sec sm" data-lmenu="${l.id}">⋯</button></div>`
    if (!on) {
      const pc = l.pair && !l.pair.expired ? l.pair.code : (!l.pair && pairCodes[l.id]) || ''
      if (l.pair?.accepted || l.state === 'pairing') h += `<div class="card center" style="margin-top:10px;background:var(--bg)"><div style="font-size:34px">✅</div><b>Código aceito no celular!</b><p class="mut">Finalizando a conexão… leva até 30 segundos.</p></div>`
      else if (l.pair?.expired) h += `<div class="card center" style="margin-top:10px;background:var(--bg)"><b>⏳ O código anterior expirou</b><p class="mut">Gerando um novo para +${esc(l.pair.phone)}…</p></div>`
      else if (pc) h += `<p class="mut" style="margin:10px 0 6px">1️⃣ No celular do número <b>+${esc(l.pair?.phone || phDraft[l.id] || '')}</b>: <b>WhatsApp → ⋮ (ou Configurações) → Aparelhos conectados → Conectar aparelho</b><br>2️⃣ Toque em <b>Conectar com número de telefone</b> (embaixo da câmera)<br>3️⃣ Digite este código:</p>
        <div class="code" data-copy="${esc(pc)}" title="Toque para copiar" style="cursor:pointer">${esc(pc)}</div>
        <p class="mut center" style="font-size:12.5px">Toque no código para copiar · vale por alguns minutos · <b>não gere outro</b> enquanto digita (o novo cancela este)</p>
        <button class="btn ghost" data-newc="${l.id}" style="width:100%">Trocar número / gerar outro código</button>`
      else h += `<p class="mut" style="margin:10px 0 6px">Digite o número do WhatsApp que vai virar robô (com 55 + DDD) e toque em <b>Gerar código</b>.</p>
        <div class="row"><input data-ph="${l.id}" inputmode="numeric" autocomplete="tel" value="${esc(phDraft[l.id] || '')}" placeholder="Ex: 5511999998888" style="flex:1"><button class="btn" data-pair="${l.id}">Gerar código</button></div>`
      if (l.qr) h += `<details style="margin-top:8px"><summary class="mut">Ou ler QR Code (computador)</summary><div class="center"><img class="qr" src="${l.qr}"></div></details>`
    }
    h += `<div class="lmenu hide" id="lm_${l.id}"><div class="row" style="margin-top:10px">
      <button class="btn sec sm" data-lren="${l.id}">✏️ Renomear</button>
      ${on ? `<button class="btn sec sm" data-lpause="${l.id}">${l.enabled ? '⏸ Pausar este número' : '▶ Voltar a responder'}</button><button class="btn bad sm" data-lout="${l.id}">🔌 Desconectar</button>` : ''}
      ${l.id !== 'main' ? `<button class="btn bad sm" data-ldel="${l.id}">🗑 Remover</button>` : ''}</div></div></div>`
  }
  h += `<button class="btn sec" id="addline" style="width:100%">➕ Adicionar outro número</button>
    <p class="mut center" style="font-size:12.5px">Todos usam a mesma conversa e os mesmos comandos. Na aba Conversa dá para escolher um número só.</p>`
  return h
}
function wireLines(rerender) {
  const keepPh = () => { try { localStorage.arPh = JSON.stringify(phDraft) } catch {} }
  document.querySelectorAll('[data-ph]').forEach(i => { i.oninput = () => { phDraft[i.dataset.ph] = i.value; keepPh() }; i.onkeydown = e => { if (e.key === 'Enter') document.querySelector(`[data-pair="${i.dataset.ph}"]`)?.click() } })
  const ask = async (id, n, btn) => {
    if (btn) { if (btn.disabled) return; btn.disabled = true; btn.textContent = '⏳ Gerando…' }
    try { pairCodes[id] = (await api('/api/pair', { phone: n, line: id })).code; await refresh(); rerender() }
    catch (e) { toast(e.message); if (btn) { btn.disabled = false; btn.textContent = 'Gerar código' } }
  }
  document.querySelectorAll('[data-pair]').forEach(b => b.onclick = () => {
    const id = b.dataset.pair; let n = (document.querySelector(`[data-ph="${id}"]`)?.value || '').replace(/\D/g, '')
    if (n.length >= 10 && n.length <= 11 && !n.startsWith('55') && /^[1-9]{2}9?\d{8}$/.test(n)) n = '55' + n // DDD + numero brasileiro sem o 55
    if (n.length < 10) return toast('Use 55 + DDD + número. Ex: 5511999998888')
    phDraft[id] = n; keepPh(); ask(id, n, b)
  })
  // codigo expirou no servidor: pede outro sozinho (no maximo 1 a cada 20 s)
  for (const l of S.lines || []) if (l.pair?.expired && !l.connected && Date.now() - (pairAuto[l.id] || 0) > 20_000) { pairAuto[l.id] = Date.now(); ask(l.id, l.pair.phone) }
  document.querySelectorAll('[data-copy]').forEach(c => c.onclick = () => { navigator.clipboard?.writeText(c.dataset.copy.replace(/-/g, '')).then(() => toast('Código copiado ✅'), () => {}) })
  document.querySelectorAll('[data-newc]').forEach(b => b.onclick = () => { delete pairCodes[b.dataset.newc]; const l = (S.lines || []).find(x => x.id === b.dataset.newc); if (l) l.pair = null; rerender() })
  document.querySelectorAll('[data-lmenu]').forEach(b => b.onclick = () => document.getElementById('lm_' + b.dataset.lmenu).classList.toggle('hide'))
  document.querySelectorAll('[data-lren]').forEach(b => b.onclick = async () => {
    const l = S.lines.find(x => x.id === b.dataset.lren); const n = window.prompt ? prompt('Nome deste número:', l.name) : null
    if (n) { await api('/api/lines/update', { id: l.id, name: n }); await refresh(); rerender() }
  })
  document.querySelectorAll('[data-lpause]').forEach(b => b.onclick = async () => { const l = S.lines.find(x => x.id === b.dataset.lpause); await api('/api/lines/update', { id: l.id, enabled: !l.enabled }); await refresh(); rerender() })
  document.querySelectorAll('[data-lout]').forEach(b => b.onclick = async () => { if (!confirm('Desconectar este WhatsApp?')) return; await api('/api/logout', { line: b.dataset.lout }); delete pairCodes[b.dataset.lout]; await refresh(); rerender() })
  document.querySelectorAll('[data-ldel]').forEach(b => b.onclick = async () => { if (!confirm('Remover este número do servidor?')) return; await api('/api/lines/remove', { id: b.dataset.ldel }); await refresh(); rerender() })
  bind('addline', async () => {
    const n = window.prompt ? prompt('Nome do novo número (ex: Loja 2, Suporte):', 'Número ' + ((S.lines || []).length + 1)) : 'Novo número'
    if (!n) return
    try { await api('/api/lines/add', { name: n }); toast('Número adicionado. Agora conecte o WhatsApp dele.'); await refresh(); rerender() } catch (e) { toast(e.message) }
  }, 'click')
}

// ------------------------------------------------------------------ COMANDOS
const LAB = [
  ['/fig', '🎨 Figurinha', 'img'], ['/fig bom dia', '💬 Figurinha com texto', 'img'], ['/redonda', '⭕ Redonda', 'img'], ['/semfundo', '✂️ Sem fundo', 'img'],
  ['/figsom', '🔊 Figurinha com som', 'vid'], ['/fig inteira', '🖼️ Sem cortar', 'img'], ['/attp sextou', '🌈 Texto animado'], ['/ttp bom dia', '🔤 Texto'], ['/emoji 😂', '😂 Emoji gigante'], ['/grave', '🐻 Voz grossa', 'aud'], ['/fino', '🐿️ Esquilo', 'aud'],
  ['/anime', '🌸 Anime', 'img'], ['/cartoon', '🖍️ Cartoon', 'img'], ['/3d', '🧸 3D', 'img'], ['/pixel', '👾 Pixel', 'img'], ['/aquarela', '🎨 Aquarela', 'img'], ['/hq', '💥 Quadrinhos', 'img'],
  ['/editar coloque óculos escuros', '✨ Editar', 'img'], ['/resumo', '📄 Ler documento', 'doc'],
  ['/criar um golden retriever astronauta na lua', '🖼️ Criar imagem'], ['/meme quando o cliente responde rápido', '😂 Meme'], ['/figia um pug de óculos fazendo joinha', '🤖 Figurinha por IA'],
  ['/falar Olá! Seu horário está confirmado.', '🔊 Falar'], ['/clima São Paulo', '🌦️ Clima'], ['/cotacao', '💱 Cotação'], ['/cep 01310100', '📮 CEP'], ['/qr https://wa.me/5511999999999', '🔳 QR Code'], ['/wiki Santos Dumont', '📚 Wikipédia'], ['/noticias', '🗞️ Notícias'], ['/pokemon pikachu', '⚡ Pokémon'], ['/ia como fazer bolo de cenoura?', '🤖 Pergunte à IA'], ['/piada', '😂 Piada'], ['/feriados', '🎉 Feriados'], ['/print g1.globo.com', '🖥️ Print de site'], ['/ship Ana e Pedro', '💘 Ship'], ['/procurado', '🤠 Procurado', 'img'], ['/wasted', '💀 Wasted', 'img'], ['/hd', '✨ HD', 'img'], ['/fonte AutoReply', '✍️ Fontes'], ['/ver', '👁️ Ver foto (IA)', 'img'], ['/logo cafeteria Grão de Ouro', '🎨 Logo (SVG)'], ['/quiz', '🧠 Quiz'], ['/receita brigadeiro', '👩‍🍳 Receita'], ['/gato', '🐱 Gato'], ['/serie Breaking Bad', '📺 Série'], ['/cripto eth', '🪙 Cripto'], ['/menu', '📜 Menu']
]
let labFile = null, catalog = null
async function cmd() {
  const m = C.media || (C.media = {}), px = C.pix || (C.pix = {})
  V().innerHTML = `<h1>⚡ Comandos e figurinhas</h1><p class="sub">Seus clientes mandam <b>/fig</b> com uma foto e recebem figurinha na hora. Tem IA de imagem, voz, leitura de PDF e muito mais.</p>
  <div class="card hero">${sw('men', '<b>Comandos ligados</b>', m.enabled !== false)}
    <div class="mut">✅ <b>IA grátis já incluída, sem chave:</b> criar imagem (FLUX), foto em anime/editar (FLUX Kontext), tirar fundo (BiRefNet), voz (Microsoft neural), áudio em texto (Whisper) e resumo/tradução.</div></div>

  <h2>📲 Comandos que VOCÊ digita</h2><div class="card">
   ${sw('mown', 'Funciona em <b>qualquer conversa</b>: você manda <b>/fig</b> no chat com um amigo (ou num grupo) e a figurinha aparece ali mesmo', m.ownerCommands !== false)}
   ${sw('mdel', 'Apagar a minha mensagem do comando depois (fica só o resultado)', !!m.ownerDelete)}
   <p class="mut" style="margin:6px 0 0">Ex.: no chat com seu amigo, responda a foto dele com <b>/semfundo</b> ou mande <b>/criar um gato DJ</b>. Funciona no número conectado ao servidor.</p></div>

  <h2>🧪 Laboratório: teste aqui</h2>
  <div class="card"><div class="row"><label class="btn sec" style="flex:1"><input type="file" id="lf" accept="image/*,video/*,audio/*,application/pdf,text/plain" hidden>📎 <span id="lfn">Escolher foto, vídeo, áudio ou PDF</span></label></div>
   <div id="lprev" class="center"></div>
   <div class="chips" style="margin-top:10px">${LAB.map(([c, l, need]) => `<button class="chip" data-lab="${esc(c)}" data-need="${need || ''}">${l}</button>`).join('')}</div>
   <div class="row"><input id="lc" placeholder="/fig texto em cima | texto embaixo" style="flex:1"><button class="btn" id="lrun">▶ Rodar</button></div>
   <div id="lout" class="chat" style="margin-top:12px"></div></div>

  <h2>Quem pode usar</h2><div class="card">
   <div class="chips">${[['all', 'Todo mundo'], ['list', 'Só números da lista'], ['admins', 'Só administradores']].map(([k, l]) => `<button class="chip ${(m.who || 'all') === k ? 'on' : ''}" data-who="${k}">${l}</button>`).join('')}</div>
   ${m.who === 'list' ? `<label class="f">Números liberados (vírgula)</label><input id="mal" value="${esc(m.allowList)}" placeholder="5511999998888, 5521988887777">` : ''}
   <label class="f">Administradores (podem /status, /robo, /reiniciar, /leads, /enviar e sem limite)</label><input id="madm" value="${esc(m.admins)}" placeholder="5511999998888">
   ${sw('mgr', 'Funcionar também em <b>grupos</b> (só comandos, a conversa automática não roda em grupo)', m.groups !== false)}
   ${sw('mauto', 'Foto ou vídeo <b>sem legenda</b> vira figurinha automaticamente (fora da conversa)', !!m.autoSticker)}
   <label class="f">Limite de comandos de IA por pessoa por dia (0 = sem limite)</label><input id="mlim" type="number" value="${m.dailyLimit ?? 15}"></div>

  <h2>Figurinhas</h2><div class="card">
   <label class="f">Nome do pacote (aparece ao tocar na figurinha)</label><input id="mpk" value="${esc(m.pack)}" placeholder="Ex: Loja do Maycon">
   <label class="f">Autor</label><input id="mau" value="${esc(m.author)}" placeholder="Ex: @maycon">
   ${sw('mpng', 'No /semfundo mandar também o PNG transparente', !!m.bgPng)}
   <label class="f">Título do /menu</label><input id="mmt" value="${esc(m.menuTitle)}"></div>

  <h2>Chaves (opcional)</h2><div class="card">
   <p class="mut">Nada aqui é obrigatório: as IAs grátis já funcionam. Uma chave entra como reserva quando a grátis estiver lotada (ou como principal, se você colocar uma chave só de imagem).</p>
   <label class="f">🐋 Chave DeepSeek (texto + ver fotos + melhora os pedidos de imagem)</label><input id="mds" type="password" placeholder="${m.deepseekKey ? '•••••• (salva — cole outra para trocar)' : 'platform.deepseek.com → API keys (sk-…)'}">
   <p class="mut" style="margin:4px 0 12px">Com ela: /ia, /resumo, /receita, /quiz… respondem pela DeepSeek; /ver e /ocr enxergam fotos; e /criar, /figia, /editar ficam mais caprichados (a DeepSeek escreve o pedido para a IA de imagem). A DeepSeek não desenha imagens: quem desenha continua sendo a IA grátis (FLUX).</p>
   <label class="f">☁️ Cloudflare Workers AI — imagens FLUX.2 de alta qualidade, ~100 grátis por dia, sem marca d'água</label>
   <input id="mcfa" value="${esc(m.cfAccount || '')}" placeholder="Account ID (dash.cloudflare.com → Workers AI → Use REST API)" style="margin-bottom:8px">
   <input id="mcft" type="password" placeholder="${m.cfToken ? '•••••• (salvo)' : 'API token (botão Create a Workers AI API Token)'}">
   <p class="mut" style="margin:4px 0 12px">Com ele: /criar, /figia, /meme, /editar, /anime e estilos usam o FLUX.2 da Cloudflare primeiro (bem melhor que o grátis antigo).</p>
   <label class="f">🚀 Token da Vercel — para o comando /site publicar sites</label><input id="mvt" type="password" placeholder="${m.vercelToken ? '•••••• (salvo)' : 'vercel.com/account/tokens → Create'}">
   ${sw('msfa', 'Clientes também podem usar <b>/site</b> (desligado = só você)', !!m.siteForAll)}
   <label class="f">Token grátis do Hugging Face (aumenta a cota diária grátis)</label><input id="mhf" type="password" placeholder="${m.hfToken ? '•••••• (salvo)' : 'huggingface.co → Settings → Access Tokens (hf_…)'}">
   <div class="chips">${[['gemini', 'Gemini (Nano Banana)'], ['openai', 'ChatGPT (GPT Image)']].map(([k, l]) => `<button class="chip ${(m.imageProvider || 'gemini') === k ? 'on' : ''}" data-ip="${k}">${l}</button>`).join('')}</div>
   <label class="f">Chave só para imagem/voz (opcional)</label><input id="mik" type="password" placeholder="${m.imageKey ? '•••••• (salva)' : 'vazio = usa a chave da aba IA'}">
   <label class="f">Chave remove.bg (opcional, recorte perfeito no /semfundo)</label><input id="mrb" type="password" placeholder="${m.removeBgKey ? '•••••• (salva)' : 'remove.bg → API key (50 grátis/mês)'}">
   <label class="f">Voz do /falar</label><select id="mvo">${[['francisca', 'Francisca (feminina, grátis)'], ['thalita', 'Thalita (feminina, grátis)'], ['antonio', 'Antônio (masculina, grátis)'], ...(m.imageKey ? ((m.imageProvider || 'gemini') === 'openai' ? ['nova', 'coral', 'shimmer', 'onyx'] : ['Kore', 'Aoede', 'Puck', 'Charon']).map(v => [v, v + ' (chave)']) : [])].map(([v, l]) => `<option value="${v}" ${(m.voice || 'francisca') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
   ${sw('mft', 'Áudio do cliente inicia a conversa mesmo sem chave (transcrição grátis)', m.freeTranscribe !== false)}</div>

  <h2>💠 Pix</h2><div class="card">
   ${sw('pxen', 'Ativar comandos de Pix (<b>/pix</b>, <b>/cobrar</b>, <b>/paguei</b>, <b>/aprovar</b>, <b>/vendas</b>…)', px.enabled !== false)}
   <div class="chips" style="margin-top:8px">${[['key', '🔑 Minha chave Pix (grátis, eu aprovo)'], ['gateway', '⚡ Gateway (confirma sozinho)']].map(([k, l]) => `<button class="chip ${(px.mode || 'key') === k ? 'on' : ''}" data-pxm="${k}">${l}</button>`).join('')}</div>
   <label class="f">Chave Pix (CPF, CNPJ, celular, e-mail ou aleatória)</label><input id="pxk" value="${esc(px.key || '')}" placeholder="Ex: +5524999998888 ou seu@email.com">
   <div class="row"><div style="flex:2"><label class="f">Nome do recebedor</label><input id="pxn" value="${esc(px.name || '')}" placeholder="Como aparece no banco"></div><div style="flex:1"><label class="f">Cidade</label><input id="pxc" value="${esc(px.city || '')}" placeholder="Volta Redonda"></div></div>
   ${(px.mode || 'key') === 'gateway' ? `<label class="f">Gateway</label><div class="chips">${[['mercadopago', 'Mercado Pago'], ['abacatepay', 'AbacatePay'], ['openpix', 'Woovi / OpenPix']].map(([k, l]) => `<button class="chip ${(px.gateway || 'mercadopago') === k ? 'on' : ''}" data-pxg="${k}">${l}</button>`).join('')}</div>
   <label class="f">${{ mercadopago: 'Access Token (Mercado Pago → Suas integrações → Credenciais de produção, APP_USR-…)', abacatepay: 'Chave de API (AbacatePay → Integração → API Keys)', openpix: 'AppID (Woovi → API/Plugins → Nova API)' }[px.gateway || 'mercadopago']}</label>
   <input id="pxt" type="password" placeholder="${px.token ? '•••••• (salvo — cole outro para trocar)' : 'cole aqui'}">
   ${(px.gateway || 'mercadopago') === 'mercadopago' ? `<label class="f">E-mail do pagador padrão (o Mercado Pago exige um)</label><input id="pxe" value="${esc(px.email || '')}" placeholder="vendas@sualoja.com">` : ''}
   <p class="mut" style="margin:4px 0 0">Com gateway o robô confere o pagamento a cada 15 s e manda a mensagem de aprovado sozinho. A chave acima vira reserva se o gateway cair.</p>` : '<p class="mut" style="margin:4px 0 0">O cliente paga e manda <b>/paguei</b> (com o comprovante). Você recebe no seu WhatsApp e responde <b>/aprovar ID</b> ou <b>/recusar ID motivo</b>.</p>'}
   <div class="row"><div style="flex:1"><label class="f">Validade (min)</label><input id="pxx" type="number" value="${px.expiresMin ?? 60}"></div><div style="flex:1"><label class="f">Mínimo R$</label><input id="pxmi" type="number" value="${px.minValue ?? 1}"></div><div style="flex:1"><label class="f">Máximo R$</label><input id="pxma" type="number" value="${px.maxValue ?? 10000}"></div></div>
   ${sw('pxfa', 'Clientes podem gerar <b>/pix valor</b> sozinhos (desligado = só você cobra)', px.forAll !== false)}
   ${sw('pxno', 'Me avisar no WhatsApp quando um Pix for pago', px.notifyOwner !== false)}
   <p class="mut" style="margin:10px 0 0">Mensagens — use {nome} {valor} {descricao} {id} {motivo}</p>
   ${[['msgCreated', '💠 Ao gerar a cobrança'], ['msgPaid', '✅ Pagamento aprovado'], ['msgRejected', '❌ Pagamento recusado'], ['msgWaiting', '🕐 Cliente avisou que pagou']].map(([k, l]) => `<label class="f">${l}</label><textarea data-pxt="${k}" rows="3">${esc(px[k] || '')}</textarea>`).join('')}
   <div class="row" style="margin-top:10px"><input id="pxtv" type="number" value="1" style="width:90px"><button class="btn" id="pxtest">🧪 Gerar Pix de teste</button></div><div id="pxout" class="center"></div>
   <h3 style="margin:16px 0 6px">Cobranças</h3><div id="pxlist" class="mut">Carregando…</div></div>

  <h2>Todos os comandos</h2><div class="row"><button class="btn sec" id="cpmenu">📋 Copiar o /menu para divulgar</button></div><div id="cat" style="margin-top:12px">Carregando…</div>`

  const sv = () => { save() }
  // ---- Pix
  bind('pxen', v => { px.enabled = v; sv() }); bind('pxfa', v => { px.forAll = v; sv() }); bind('pxno', v => { px.notifyOwner = v; sv() })
  document.querySelectorAll('[data-pxm]').forEach(b => b.onclick = () => { px.mode = b.dataset.pxm; sv(); cmd() })
  document.querySelectorAll('[data-pxg]').forEach(b => b.onclick = () => { px.gateway = b.dataset.pxg; px.token = ''; sv(); cmd() })
  for (const [id, k] of [['pxk', 'key'], ['pxn', 'name'], ['pxc', 'city'], ['pxe', 'email']]) bind(id, v => { px[k] = v.trim(); sv() }, 'input')
  for (const [id, k] of [['pxx', 'expiresMin'], ['pxmi', 'minValue'], ['pxma', 'maxValue']]) bind(id, v => { px[k] = Math.max(0, +v || 0); sv() }, 'input')
  bind('pxt', v => { if (v.trim()) { px.token = v.trim(); sv() } }, 'input')
  document.querySelectorAll('[data-pxt]').forEach(t => t.oninput = () => { px[t.dataset.pxt] = t.value; sv() })
  const brl = v => 'R$ ' + (+v).toFixed(2).replace('.', ',')
  const pxLoad = async () => {
    const el = $('#pxlist'); if (!el) return
    try {
      const r = await api('/api/pix'), S = { pending: '🕐', waiting: '🔎', paid: '✅', rejected: '❌', expired: '⌛' }
      el.innerHTML = `<div class="chips"><span class="chip">24h ${brl(r.stats.day?.total || 0)}</span><span class="chip">7 dias ${brl(r.stats.week?.total || 0)}</span><span class="chip">30 dias ${brl(r.stats.month?.total || 0)}</span></div>` +
        (r.list.length ? r.list.map(o => `<div class="row" style="align-items:center;border-bottom:1px solid #8882;padding:6px 0"><div style="flex:1">${S[o.status] || '•'} <b>#${o.id}</b> ${brl(o.amount)} · ${esc(o.name || (o.phone ? '+' + o.phone : ''))} <span class="mut">${esc(o.desc || '')}</span></div>${/pending|waiting/.test(o.status) ? `<button class="btn sec" data-pxa="approve" data-id="${o.id}">✅</button><button class="btn sec" data-pxa="reject" data-id="${o.id}">❌</button>` : ''}</div>`).join('') : '<p>Nenhuma cobrança ainda.</p>')
      el.querySelectorAll('[data-pxa]').forEach(b => b.onclick = async () => { const msg = prompt(b.dataset.pxa === 'approve' ? 'Mensagem extra para o cliente (opcional):' : 'Motivo da recusa:'); if (msg === null) return; await api('/api/pix/action', { id: b.dataset.id, action: b.dataset.pxa, msg }); toast('Feito ✔'); pxLoad() })
    } catch (e) { el.textContent = e.message }
  }
  pxLoad()
  $('#pxtest').onclick = async () => { try { await flush(); const r = await api('/api/pix/test', { amount: +$('#pxtv').value || 1 }); $('#pxout').innerHTML = `<img src="${r.qr}" style="width:200px;margin-top:10px;border-radius:12px"><p class="mut">#${r.id} via ${esc(r.via)}</p><textarea rows="3" readonly onclick="this.select()">${esc(r.code)}</textarea>`; pxLoad() } catch (e) { toast(e.message) } }

  bind('men', v => { m.enabled = v; sv() })
  document.querySelectorAll('[data-who]').forEach(b => b.onclick = () => { m.who = b.dataset.who; sv(); cmd() })
  document.querySelectorAll('[data-ip]').forEach(b => b.onclick = () => { m.imageProvider = b.dataset.ip; m.voice = ''; sv(); cmd() })
  for (const [id, k] of [['mal', 'allowList'], ['madm', 'admins'], ['mpk', 'pack'], ['mau', 'author'], ['mmt', 'menuTitle']]) bind(id, v => { m[k] = v; sv() }, 'input')
  bind('mlim', v => { m.dailyLimit = Math.max(0, +v || 0); sv() }, 'input')
  bind('mgr', v => { m.groups = v; sv() }); bind('mauto', v => { m.autoSticker = v; sv() }); bind('mpng', v => { m.bgPng = v; sv() })
  bind('mik', v => { if (v.trim()) { m.imageKey = v.trim(); sv() } }, 'input'); bind('mrb', v => { if (v.trim()) { m.removeBgKey = v.trim(); sv() } }, 'input')
  bind('mvo', v => { m.voice = v; sv() })
  bind('mown', v => { m.ownerCommands = v; sv() }); bind('mdel', v => { m.ownerDelete = v; sv() }); bind('mft', v => { m.freeTranscribe = v; sv() })
  bind('mhf', v => { if (v.trim()) { m.hfToken = v.trim(); sv() } }, 'input'); bind('mds', v => { if (v.trim()) { m.deepseekKey = v.trim(); sv() } }, 'input'); bind('mcfa', v => { m.cfAccount = v.trim(); sv() }, 'input'); bind('mcft', v => { if (v.trim()) { m.cfToken = v.trim(); sv() } }, 'input'); bind('mvt', v => { if (v.trim()) { m.vercelToken = v.trim(); sv() } }, 'input'); bind('msfa', v => { m.siteForAll = v; sv() })

  // laboratorio
  const prev = () => { $('#lprev').innerHTML = labFile ? (labFile.data.startsWith('data:image') ? `<img src="${labFile.data}" style="max-height:160px;border-radius:12px;margin-top:10px">` : `<div class="mut" style="margin-top:8px">📎 ${esc(labFile.name)}</div>`) : '' }
  prev(); if (labFile) $('#lfn').textContent = labFile.name
  $('#lf').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { labFile = { name: f.name, data: await fileData(f) }; $('#lfn').textContent = f.name; prev() } catch (x) { toast(x.message) } }
  document.querySelectorAll('[data-lab]').forEach(b => b.onclick = () => { $('#lc').value = b.dataset.lab; if (b.dataset.need && !labFile) { toast(b.dataset.need === 'vid' ? 'Escolha um vídeo primeiro 📎' : b.dataset.need === 'aud' ? 'Escolha um áudio ou vídeo primeiro 📎' : 'Escolha uma foto primeiro 📎'); $('#lf').click() } else $('#lrun').click() })
  const out = $('#lout')
  $('#lrun').onclick = async () => {
    const t = $('#lc').value.trim(); if (!t) return
    const me = document.createElement('div'); me.className = 'msg me'; me.innerHTML = (labFile?.data.startsWith('data:image') ? `<img src="${labFile.data}" style="max-width:140px;border-radius:8px;display:block;margin-bottom:4px">` : '') + esc(t); out.prepend(me)
    const wait = document.createElement('div'); wait.className = 'msg mut'; wait.textContent = '⏳ Processando…'; out.prepend(wait)
    await flush()
    try {
      const r = await api('/api/media-test', { text: t, file: labFile?.data, fileName: labFile?.name })
      wait.remove(); for (const x of r.replies.slice().reverse()) { const d = document.createElement('div'); d.innerHTML = replyHtml(x); out.prepend(d.firstElementChild) }
    } catch (e) { wait.textContent = '❌ ' + e.message }
  }
  bind('lc', () => {}, 'input'); $('#lc').onkeydown = e => { if (e.key === 'Enter') $('#lrun').click() }

  // catalogo
  try { catalog = catalog || await api('/api/commands') } catch (e) { $('#cat').textContent = e.message; return }
  bind('cpmenu', () => { navigator.clipboard.writeText(catalog.menu); toast('Menu copiado ✅') }, 'click')
  const cats = {}; for (const c of catalog.commands) (cats[c.cat] ||= []).push(c)
  $('#cat').innerHTML = Object.entries(cats).map(([k, list]) => `<div class="card"><b>${esc(k)}</b>${list.map(c => `<div class="cmdrow"><div class="row"><code>/${esc(c.name)}</code>${c.ai ? '<span class="tagai">IA</span>' : ''}${c.admin ? '<span class="tagai">admin</span>' : ''}</div>
    <div>${esc(c.desc)}</div><div class="mut">Ex: ${esc(c.example)}</div>${c.aliases.length ? `<div class="mut" style="font-size:12px">Também: ${c.aliases.map(a => '/' + esc(a)).join(' ')}</div>` : ''}</div>`).join('')}</div>`).join('')
}
