// /site: a IA (DeepSeek, economica) preenche SO o conteudo (JSON curto) de um modelo pronto,
// o FLUX (Cloudflare/gratis) faz a imagem do topo, e o site e publicado na Vercel. Volta o link.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const hex = (v, d) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : d
const arr = (v, n) => (Array.isArray(v) ? v : []).slice(0, n)

export const SITE_PROMPT = `Você cria o CONTEÚDO de um site (landing page) em português do Brasil a partir do pedido. Responda SÓ JSON válido, sem comentários, neste formato:
{"name":"nome do negócio","emoji":"1 emoji","tagline":"frase curta","headline":"título forte (máx 8 palavras)","subheadline":"1-2 frases","cta":"texto do botão","theme":{"primary":"#hex","accent":"#hex","dark":true},
"stats":[{"n":"+500","l":"clientes"}],"features":[{"icon":"emoji","title":"...","text":"1 frase"}],"services":[{"name":"...","price":"R$ ...","items":["..."],"highlight":false}],
"about":"2-3 frases","testimonials":[{"name":"...","text":"..."}],"faq":[{"q":"...","a":"..."}],"contact":{"whatsapp":"só dígitos com 55 ou vazio","instagram":"@ ou vazio","email":"","address":""},
"heroPrompt":"prompt em inglês para uma foto/ilustração de topo bonita, sem texto"}
Regras: 3 stats, 6 features, 3 services (1 com highlight true), 3 testimonials, 4 faq. Cores combinando com o tipo de negócio. Textos vendedores, curtos, sem inventar endereço/telefone que não foram dados.`

/** HTML completo (modelo pronto, responsivo, animado). */
export function renderSite(c, { hero } = {}) {
  const t = c.theme || {}, P = hex(t.primary, '#7c5cff'), A = hex(t.accent, '#22d3ee'), dark = t.dark !== false
  const bg = dark ? '#0a0b10' : '#f7f7fb', fg = dark ? '#f2f3f7' : '#12131a', mut = dark ? '#a3a7b7' : '#5a5f73', card = dark ? 'rgba(255,255,255,.04)' : '#ffffff', line = dark ? 'rgba(255,255,255,.09)' : 'rgba(18,19,26,.08)'
  const k = c.contact || {}, wa = String(k.whatsapp || '').replace(/\D/g, '')
  const waLink = wa ? `https://wa.me/${wa}?text=${encodeURIComponent('Olá! Vim pelo site 😊')}` : '#contato'
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.name)} – ${esc(c.tagline)}</title><meta name="description" content="${esc(c.subheadline)}">
<meta property="og:title" content="${esc(c.name)}"><meta property="og:description" content="${esc(c.tagline)}">${hero ? '<meta property="og:image" content="hero.jpg">' : ''}
<link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>${esc(c.emoji || '✨')}</text></svg>">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;800&display=swap" rel="stylesheet">
<style>
:root{--p:${P};--a:${A};--bg:${bg};--fg:${fg};--mut:${mut};--card:${card};--line:${line}}
*{box-sizing:border-box;margin:0}html{scroll-behavior:smooth}body{font-family:'Plus Jakarta Sans',system-ui,sans-serif;background:var(--bg);color:var(--fg);line-height:1.6;overflow-x:hidden}
a{color:inherit;text-decoration:none}.w{max-width:1120px;margin:auto;padding:0 22px}
nav{position:fixed;inset:0 0 auto;z-index:9;backdrop-filter:blur(14px);background:color-mix(in srgb,var(--bg) 70%,transparent);border-bottom:1px solid var(--line)}
nav .w{display:flex;align-items:center;justify-content:space-between;height:66px}.logo{font-weight:800;font-size:1.15rem;display:flex;gap:8px;align-items:center}
.nl{display:flex;gap:26px;color:var(--mut);font-weight:600;font-size:.95rem}.nl a:hover{color:var(--fg)}
.btn{display:inline-flex;align-items:center;gap:8px;padding:14px 26px;border-radius:999px;font-weight:800;transition:.25s;cursor:pointer;border:0}
.bp{background:linear-gradient(135deg,var(--p),var(--a));color:#fff;box-shadow:0 10px 40px -10px var(--p)}.bp:hover{transform:translateY(-2px) scale(1.03);box-shadow:0 18px 50px -10px var(--p)}
.bs{border:1px solid var(--line);background:var(--card)}.bs:hover{border-color:var(--p)}
.hero{position:relative;min-height:100vh;display:grid;align-items:center;padding:110px 0 60px;overflow:hidden}
.orb{position:absolute;border-radius:50%;filter:blur(80px);opacity:.55;animation:f 14s ease-in-out infinite alternate}
.o1{width:520px;height:520px;background:var(--p);top:-120px;left:-120px}.o2{width:440px;height:440px;background:var(--a);bottom:-140px;right:-80px;animation-delay:-6s}
@keyframes f{to{transform:translate(80px,60px) scale(1.15)}}
.hg{position:relative;display:grid;grid-template-columns:1.1fr .9fr;gap:48px;align-items:center}
.badge{display:inline-flex;gap:8px;padding:7px 14px;border-radius:999px;border:1px solid var(--line);background:var(--card);font-size:.85rem;font-weight:600;color:var(--mut);margin-bottom:20px}
h1{font-size:clamp(2.4rem,5.6vw,4.3rem);line-height:1.05;font-weight:800;letter-spacing:-.03em}
.gt{background:linear-gradient(120deg,var(--fg) 20%,var(--p) 60%,var(--a));-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{color:var(--mut);font-size:1.15rem;margin:22px 0 32px;max-width:36em}.cta{display:flex;gap:14px;flex-wrap:wrap}
.hv{position:relative;aspect-ratio:1;border-radius:32px;overflow:hidden;border:1px solid var(--line);box-shadow:0 40px 100px -30px var(--p);transform:perspective(900px) rotateY(-8deg) rotateX(4deg);transition:.6s}
.hv:hover{transform:none}.hv img{width:100%;height:100%;object-fit:cover}.hv .em{display:grid;place-items:center;height:100%;font-size:9rem;background:radial-gradient(circle at 30% 30%,var(--p),transparent 60%),radial-gradient(circle at 70% 70%,var(--a),transparent 60%),var(--card)}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:44px}.st b{display:block;font-size:2rem;font-weight:800;background:linear-gradient(135deg,var(--p),var(--a));-webkit-background-clip:text;color:transparent}.st span{color:var(--mut);font-size:.9rem}
section{padding:96px 0}.h2{font-size:clamp(1.8rem,3.6vw,2.7rem);font-weight:800;letter-spacing:-.02em;margin-bottom:12px}.lead{color:var(--mut);max-width:40em;margin-bottom:44px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:18px}
.c{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:28px;transition:.3s;position:relative;overflow:hidden}
.c:hover{transform:translateY(-6px);border-color:color-mix(in srgb,var(--p) 60%,transparent);box-shadow:0 24px 60px -30px var(--p)}
.ic{font-size:2rem;width:58px;height:58px;display:grid;place-items:center;border-radius:16px;background:color-mix(in srgb,var(--p) 18%,transparent);margin-bottom:16px}
.c h3{font-size:1.15rem;margin-bottom:6px}.c p,.c li{color:var(--mut)}
.pr{font-size:2rem;font-weight:800;margin:10px 0 16px}.c ul{list-style:none;padding:0;display:grid;gap:8px;margin-bottom:22px}.c li:before{content:'✓ ';color:var(--a);font-weight:800}
.hl{border:2px solid var(--p);background:linear-gradient(180deg,color-mix(in srgb,var(--p) 16%,transparent),var(--card))}.tag{position:absolute;top:18px;right:18px;background:var(--p);color:#fff;font-size:.75rem;font-weight:800;padding:4px 10px;border-radius:999px}
.q{font-size:1.05rem;color:var(--fg)!important;margin-bottom:16px}.who{font-weight:800;color:var(--p)!important}
details{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 22px;margin-bottom:12px}summary{cursor:pointer;font-weight:700;list-style:none}summary:after{content:'+';float:right;color:var(--p);font-size:1.3rem}details[open] summary:after{content:'–'}details p{color:var(--mut);margin-top:10px}
.band{border-radius:32px;padding:64px 32px;text-align:center;background:linear-gradient(135deg,var(--p),var(--a));color:#fff;position:relative;overflow:hidden}.band p{opacity:.9;margin:10px auto 28px;max-width:34em}.band .btn{background:#fff;color:#111}
footer{padding:40px 0 60px;color:var(--mut);border-top:1px solid var(--line)}footer .w{display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between}
.wa{position:fixed;right:20px;bottom:20px;width:62px;height:62px;border-radius:50%;background:#25d366;display:grid;place-items:center;box-shadow:0 10px 30px rgba(37,211,102,.5);z-index:10;animation:pu 2.4s infinite}
@keyframes pu{0%{box-shadow:0 0 0 0 rgba(37,211,102,.6)}70%{box-shadow:0 0 0 18px rgba(37,211,102,0)}}
.rv{opacity:0;transform:translateY(30px);transition:.8s cubic-bezier(.2,.7,.2,1)}.rv.on{opacity:1;transform:none}
@media(max-width:860px){.hg{grid-template-columns:1fr}.nl,.nb{display:none}.hv{max-width:420px;transform:none}.stats{gap:8px}.st b{font-size:1.5rem}section{padding:70px 0}}
</style></head><body>
<nav><div class="w"><a class="logo" href="#">${esc(c.emoji || '✨')} ${esc(c.name)}</a><div class="nl"><a href="#recursos">Diferenciais</a><a href="#planos">Serviços</a><a href="#faq">Dúvidas</a></div><a class="btn bp nb" style="padding:10px 20px" href="${waLink}">${esc(c.cta || 'Fale conosco')}</a></div></nav>
<header class="hero"><div class="orb o1"></div><div class="orb o2"></div><div class="w hg">
 <div class="rv"><span class="badge">${esc(c.emoji || '✨')} ${esc(c.tagline)}</span><h1 class="gt">${esc(c.headline)}</h1><p class="sub">${esc(c.subheadline)}</p>
 <div class="cta"><a class="btn bp" href="${waLink}">${esc(c.cta || 'Quero agora')} →</a><a class="btn bs" href="#planos">Ver serviços</a></div>
 <div class="stats">${arr(c.stats, 3).map(s => `<div class="st"><b>${esc(s.n)}</b><span>${esc(s.l)}</span></div>`).join('')}</div></div>
 <div class="hv rv">${hero ? `<img src="hero.jpg" alt="${esc(c.name)}">` : `<div class="em">${esc(c.emoji || '✨')}</div>`}</div>
</div></header>
<section id="recursos"><div class="w"><h2 class="h2 rv">Por que escolher a ${esc(c.name)}?</h2><p class="lead rv">${esc(c.about)}</p>
<div class="grid">${arr(c.features, 6).map(f => `<div class="c rv"><div class="ic">${esc(f.icon)}</div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></div>`).join('')}</div></div></section>
<section id="planos" style="padding-top:0"><div class="w"><h2 class="h2 rv">Serviços</h2><p class="lead rv">Escolha o ideal para você.</p>
<div class="grid">${arr(c.services, 3).map(s => `<div class="c rv ${s.highlight ? 'hl' : ''}">${s.highlight ? '<span class="tag">MAIS PEDIDO</span>' : ''}<h3>${esc(s.name)}</h3><div class="pr">${esc(s.price)}</div><ul>${arr(s.items, 5).map(i => `<li>${esc(i)}</li>`).join('')}</ul><a class="btn ${s.highlight ? 'bp' : 'bs'}" href="${waLink}">Quero esse</a></div>`).join('')}</div></div></section>
<section style="padding-top:0"><div class="w"><h2 class="h2 rv">Quem conhece, recomenda</h2><p class="lead rv">⭐⭐⭐⭐⭐</p>
<div class="grid">${arr(c.testimonials, 3).map(r => `<div class="c rv"><p class="q">“${esc(r.text)}”</p><p class="who">— ${esc(r.name)}</p></div>`).join('')}</div></div></section>
<section id="faq" style="padding-top:0"><div class="w" style="max-width:820px"><h2 class="h2 rv">Dúvidas frequentes</h2><p class="lead rv">Tudo o que você precisa saber.</p>
${arr(c.faq, 6).map(f => `<details class="rv"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div></section>
<section id="contato" style="padding-top:0"><div class="w"><div class="band rv"><h2 class="h2">${esc(c.headline)}</h2><p>${esc(c.subheadline)}</p><a class="btn" href="${waLink}">${esc(c.cta || 'Falar agora')} →</a></div></div></section>
<footer><div class="w"><b>${esc(c.emoji || '')} ${esc(c.name)}</b><span>${[k.instagram && `📸 ${esc(k.instagram)}`, k.email && `✉️ ${esc(k.email)}`, k.address && `📍 ${esc(k.address)}`, wa && `📱 +${wa}`].filter(Boolean).join(' · ')}</span><span>© ${new Date().getFullYear()} ${esc(c.name)}</span></div></footer>
${wa ? `<a class="wa" href="${waLink}" aria-label="WhatsApp"><svg width="32" height="32" viewBox="0 0 24 24" fill="#fff"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.5 14.2c-.2.7-1.4 1.3-2 1.4-.5.1-1.2.1-1.9-.1-.4-.1-1-.3-1.7-.6-3-1.3-4.9-4.3-5.1-4.5-.1-.2-1.2-1.6-1.2-3s.8-2.2 1-2.5c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.1 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l2 1c.3.1.5.2.5.3.1.1.1.7-.1 1.4z"/></svg></a>` : ''}
<script>const io=new IntersectionObserver(e=>e.forEach(x=>{if(x.isIntersecting){x.target.classList.add('on');io.unobserve(x.target)}}),{threshold:.12});document.querySelectorAll('.rv').forEach((el,i)=>{el.style.transitionDelay=(i%3)*90+'ms';io.observe(el)})</script>
</body></html>`
}

const slug = s => String(s || 'site').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '') || 'site'

/** Publica na Vercel (API v13, arquivos inline) e espera ficar pronto. Devolve o link publico. */
export async function deployVercel(token, name, files) {
  const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const project = slug(name) // mesmo nome = atualiza o mesmo site quando pedir de novo
  token = String(token || '').trim().replace(/^Bearer\s+/i, ''); H.Authorization = 'Bearer ' + token
  const body = JSON.stringify({ name: project, target: 'production', projectSettings: { framework: null }, files: files.map(f => typeof f.data === 'string' ? { file: f.file, data: f.data } : { file: f.file, data: f.data.toString('base64'), encoding: 'base64' }) })
  const send = team => fetch('https://api.vercel.com/v13/deployments?skipAutoDetectionConfirmation=1' + (team ? '&teamId=' + team : ''), { method: 'POST', headers: H, signal: AbortSignal.timeout(60_000), body })
  let r = await send(), d = await r.json().catch(() => ({})), team = ''
  // token criado para um TIME (escopo de equipe) recusa a conta pessoal: tenta no time
  if (r.status === 403 || r.status === 401) {
    const t = await (await fetch('https://api.vercel.com/v2/teams', { headers: H, signal: AbortSignal.timeout(20_000) })).json().catch(() => ({}))
    for (const tm of (t.teams || []).slice(0, 3)) { r = await send(tm.id); d = await r.json().catch(() => ({})); if (r.ok) { team = tm.id; break } }
  }
  if (!r.ok) {
    const m = d.error?.message || 'HTTP ' + r.status
    throw Object.assign(new Error('Vercel: ' + m), { userMsg: r.status === 403 || r.status === 401 ? 'A Vercel não aceitou o token. Crie outro em vercel.com/account/tokens com *Scope = sua conta (Full Account)* e *sem data de expiração curta*, e cole no painel → Comandos → Token da Vercel.' : 'A Vercel recusou: ' + m })
  }
  let dep = d
  for (let i = 0; i < 40 && !['READY', 'ERROR', 'CANCELED'].includes(dep.readyState); i++) {
    await new Promise(ok => setTimeout(ok, 3000))
    dep = await (await fetch(`https://api.vercel.com/v13/deployments/${d.id}${team ? '?teamId=' + team : ''}`, { headers: H, signal: AbortSignal.timeout(20_000) })).json().catch(() => dep)
  }
  if (dep.readyState === 'ERROR') throw Object.assign(new Error('Vercel: deploy com erro'), { userMsg: 'A Vercel deu erro ao publicar. Tente de novo.' })
  // link limpo: nome-do-site.vercel.app (sem o nome da conta/time). Se ja existir no mundo, tenta variacoes.
  const q = team ? '?teamId=' + team : ''
  const clean = (dep.alias || []).find(a => a === project + '.vercel.app')
  if (clean) return { url: 'https://' + clean, project }
  for (const alias of [project, project + '-site', project + '-oficial', project + '-br', project + '-' + Math.floor(100 + Math.random() * 900)]) {
    const r = await fetch(`https://api.vercel.com/v2/deployments/${d.id}/aliases${q}`, { method: 'POST', headers: H, signal: AbortSignal.timeout(20_000), body: JSON.stringify({ alias: alias + '.vercel.app' }) }).catch(() => null)
    if (r?.ok) return { url: `https://${alias}.vercel.app`, project }
  }
  const host = (dep.alias || []).sort((a, b) => a.length - b.length).find(a => a.endsWith('.vercel.app')) || dep.url || d.url
  return { url: 'https://' + host, project }
}
