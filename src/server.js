// API HTTP usada pelo app (aba Nuvem) e pelo painel web. Protegida por token.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const PANEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'index.html')

export function startHttp({ migrate, port, getToken, claim, wa, lines, cfg, db, engine, commands, studio, log, version }) {
  const line = id => { const w = lines.get(id || 'main'); if (!w) throw new Error('Número não existe'); return w }
  /** Roda um comando sem WhatsApp (painel: testar figurinha, IA...). Devolve o que seria enviado. */
  const fakeRun = async (text, file) => {
    const out = []
    const media = file ? { kind: file.kind || 'image', mime: file.mime, fileName: file.name, animated: false, download: async () => file.buf } : null
    const ctx = {
      chatKey: 'test:painel', phone: '', name: 'Teste', text, owner: true, isAdmin: true, inFlow: false, media, quoted: null, react() {}, sendTo: async () => true,
      reply: {
        text: async t => out.push({ type: 'text', text: t }),
        live: async t => { const o = { type: 'text', text: t, live: true }; out.push(o); return { update: async x => { o.text = x; o.edits = (o.edits || 0) + 1 }, remove: async () => { const i = out.indexOf(o); if (i >= 0) out.splice(i, 1) } } },
        mention: async t => out.push({ type: 'text', text: t }),
        poll: async (n, v) => out.push({ type: 'text', text: `📊 *${n}*\n` + v.map(x => '○ ' + x).join('\n') }),
        soundSticker: async (w, o) => out.push({ type: 'soundsticker', data: 'data:image/webp;base64,' + w.toString('base64'), audio: 'data:audio/ogg;base64,' + o.toString('base64') }),
        sticker: async b => out.push({ type: 'sticker', data: 'data:image/webp;base64,' + b.toString('base64') }),
        image: async (b, caption) => out.push({ type: 'image', caption, data: 'data:image/' + (b[0] === 0x89 ? 'png' : 'jpeg') + ';base64,' + b.toString('base64') }),
        video: async (b, caption) => out.push({ type: 'video', caption, data: 'data:video/mp4;base64,' + b.toString('base64') }),
        audio: async b => out.push({ type: 'audio', data: 'data:audio/ogg;base64,' + b.toString('base64') }),
        document: async (b, name, mime) => out.push({ type: 'document', name, data: `data:${mime};base64,` + b.toString('base64') })
      }
    }
    const handled = await commands.handle(ctx, true)
    return handled ? out : null
  }
  const fileOf = b => {
    if (!b.file) return null
    const m = String(b.file).match(/^data:([^;]+);base64,(.*)$/s); if (!m) throw new Error('arquivo inválido')
    const mime = m[1], kind = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? (mime.includes('gif') ? 'gif' : 'video') : mime.startsWith('audio/') ? 'audio' : 'document'
    return { buf: Buffer.from(m[2], 'base64'), mime, kind, name: b.fileName || '' }
  }
  const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y) }
  const fails = new Map() // ip -> [count, until]

  const send = (res, code, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  const readBody = req => new Promise((ok, bad) => {
    let size = 0; const chunks = []
    req.on('data', c => { size += c.length; if (size > 25_000_000) { bad(new Error('corpo grande demais')); req.destroy() } else chunks.push(c) })
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch { bad(new Error('JSON inválido')) } })
  })

  const status = () => {
    const day = new Date().toISOString().slice(0, 10)
    return {
      ok: true, version, state: wa.state, connected: wa.state === 'open', me: wa.me, qr: wa.qr,
      lines: lines.status(), mediaReady: studio.ready(), commands: commands.list.filter(c => !c.hidden).length,
      uptimeSec: Math.round(process.uptime()), connectedSinceSec: wa.connectedAt ? Math.round((Date.now() - wa.connectedAt) / 1000) : 0,
      botEnabled: cfg.data.botEnabled, flowsEnabled: cfg.data.flowsEnabled, flows: (cfg.data.flows || []).length,
      aiReady: engine.ai.isConfigured(), configUpdatedAt: cfg.data.updatedAt || 0, configSource: cfg.data.configSource || 'app',
      today: db.d.daily[day] || { received: 0, sent: 0, leads: 0 },
      contacts: Object.keys(db.d.contacts).length, leads: db.d.leads.length,
      activeSessions: db.activeSessions().length, memMb: Math.round(process.memoryUsage().rss / 1048576)
    }
  }

  const routes = {
    'GET /api/status': () => status(),
    'GET /api/config': () => cfg.publicView(),
    'POST /api/config': async b => { cfg.update(b); log.info(`Configuração recebida do app (${(cfg.data.flows || []).length} conversas)`); return { ok: true, updatedAt: cfg.data.updatedAt } },
    'POST /api/bot': async b => { cfg.update({ botEnabled: !!b.enabled }); log.info(`Robô ${b.enabled ? 'LIGADO' : 'DESLIGADO'} pelo app`); return { ok: true } },
    'POST /api/pair': async b => ({ ok: true, code: await line(b.line).pairingCode(b.phone) }),
    'POST /api/logout': async b => { await line(b.line).logout(); return { ok: true } },
    'POST /api/lines/add': async b => ({ ok: true, line: await lines.add(b.name) }),
    'POST /api/lines/remove': async b => { await lines.remove(b.id); return { ok: true } },
    'POST /api/lines/update': async b => { lines.rename(b.id, b.name, b.enabled); return { ok: true } },
    'GET /api/commands': () => ({ ok: true, commands: commands.catalog(), menu: commands.menu({ isAdmin: true }) }),
    'POST /api/live-test': async b => ({ ok: true, ...(await line(b.line).liveTest(b.to)) }),
    'POST /api/media-test': async b => {
      const r = await fakeRun(String(b.text || ''), fileOf(b))
      if (!r) return { ok: false, error: 'Isso não é um comando. Comece com / (ex: /fig)' }
      return { ok: true, replies: r }
    },
    'GET /api/leads': (_, q) => { const since = +(q.get('since') || 0); return { leads: db.d.leads.filter(l => l.at > since).slice(0, +(q.get('limit') || 200)) } },
    'GET /api/contacts': () => ({ contacts: Object.values(db.d.contacts).sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 500) }),
    'POST /api/contact/pause': async b => { db.touchContact(b.chatKey, '', ''); db.setPaused(b.chatKey, b.minutes > 0 ? Date.now() + b.minutes * 60_000 : 0); return { ok: true } },
    'POST /api/reset-runs': async b => { db.restartAll(b.flowId || null); log.info('Reiniciado para todos: próxima mensagem começa do início'); return { ok: true } },
    'GET /api/pix': () => { const p = commands.pix; if (!p) return { ok: true, list: [], stats: {} }; return { ok: true, list: p.list.slice(0, 60).map(({ code, ...o }) => o), stats: { day: p.stats(Date.now() - 864e5), week: p.stats(Date.now() - 7 * 864e5), month: p.stats(Date.now() - 30 * 864e5) } } },
    'POST /api/pix/action': async b => { const p = commands.pix, o = p?.find(b.id); if (!o) throw new Error('pedido não encontrado'); if (b.action === 'approve') await p.markPaid(o, 'manual', b.msg ? cfg.data.pix.msgPaid + '\n\n' + b.msg : ''); else if (b.action === 'reject') await p.reject(o, b.msg || ''); else { o.status = 'expired'; db.save() } return { ok: true } },
    'POST /api/pix/test': async b => { const p = commands.pix; if (!p?.ready()) throw new Error('Configure a chave Pix ou o gateway primeiro'); const r = await p.create({ amount: +b.amount || 1, desc: 'Teste do painel', chatKey: 'test:pix', name: 'Teste', by: 'dono' }); return { ok: true, id: r.p.id, via: r.p.via, code: r.code, qr: 'data:image/png;base64,' + r.qr.toString('base64'), link: r.link } },
    'GET /api/stats': () => ({ stats: db.d.stats, votes: db.d.votes, daily: db.d.daily }),
    'GET /api/broadcast': () => ({ ok: true, ...commands.broadcast.view() }),
    'GET /api/broadcast/groups': async (_, q) => ({ ok: true, groups: await commands.broadcast.groups(q.get('line') || 'main') }),
    'POST /api/broadcast/preview': async b => ({ ok: true, ...commands.broadcast.preview(b.list, b.text) }),
    'POST /api/broadcast/start': async b => ({ ok: true, ...commands.broadcast.start(b) }),
    'POST /api/broadcast/action': async b => ({ ok: true, ...commands.broadcast.action(b.action) }),
    'GET /api/repeat': () => ({ ok: true, tasks: commands.repeat.list() }),
    'POST /api/repeat/add': async b => ({ ok: true, task: commands.repeat.add(b) }),
    'POST /api/repeat/update': async b => ({ ok: true, task: commands.repeat.update(b.id, b) }),
    'POST /api/repeat/remove': async b => ({ ok: true, task: commands.repeat.remove(b.id) }),
    'POST /api/repeat/test': async b => { const t = await commands.repeat.test(b.id); return { ok: !t.err, task: t, error: t.err || undefined } },
    'POST /api/repeat/image': async b => ({ ok: true, ...(await commands.repeat.saveImage(b.data)) }),
    'GET /api/repeat/image': async (_, q) => { const buf = await commands.repeat.image(q.get('id')); if (!buf) throw new Error('Imagem não encontrada'); return { ok: true, data: 'data:image/jpeg;base64,' + buf.toString('base64') } },
    'GET /api/shop': () => ({ ok: true, ...commands.shop.view() }),
    'POST /api/shop': async b => ({ ok: true, ...commands.shop.update(b) }),
    'POST /api/repeat/pauseall': async b => ({ ok: true, n: commands.repeat.pauseAll(b.on) }),
    'POST /api/repeat/preview': async b => ({ ok: true, ...commands.repeat.preview(b) }),
    'GET /api/calldebug': async () => ({ ok: true, ...(await commands.callmusic?.debug()) }),
    'GET /api/logs': () => ({ lines: log.lines.slice(-200) }),
    'POST /api/ai-test': async b => {
      if (!engine.ai.isConfigured()) return { ok: false, error: 'Ligue a IA e coloque a chave primeiro' }
      const q = engine.ai.gate(String(b.text || ''))
      if (q == null) return { ok: true, reply: '(modo "só comandos": a IA ficaria em silêncio. Comece com um dos comandos.)' }
      return { ok: true, reply: await engine.ai.chat('test:ai', q) || '(sem resposta - confira a chave)' }
    },
    // Simulador: roda a mensagem no motor com uma conversa ficticia e devolve as respostas.
    'POST /api/test': async b => {
      const chatKey = 'test:' + (b.session || 'app')
      if (b.reset) { db.resetContact(chatKey); return { ok: true, replies: [] } }
      if (/^[/!.#]\s*[a-z]/i.test(String(b.text || '').trim()) || b.file) { const r = await fakeRun(String(b.text || ''), fileOf(b)); if (r) return { ok: true, replies: r } }
      const out = []
      engine.testOut.set(chatKey, out)
      await engine.handle({ chatKey, name: 'Cliente Teste', phone: '', text: String(b.text || '') })
      await engine.drain()
      engine.testOut.delete(chatKey)
      return { ok: true, replies: out }
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    if (req.method === 'OPTIONS') return send(res, 204, '')
    if (migrate && url.pathname !== '/health' && await migrate.pre(req, res, url, send, readBody)) return
    if (req.method === 'GET' && ['/site', '/site/', '/criar'].includes(url.pathname)) return send(res, 200, fs.readFileSync(path.join(path.dirname(PANEL), 'site.html'), 'utf8'), 'text/html; charset=utf-8')
    if (req.method === 'GET' && url.pathname === '/cmd.js') return send(res, 200, fs.readFileSync(path.join(path.dirname(PANEL), 'cmd.js'), 'utf8'), 'text/javascript; charset=utf-8')
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) return send(res, 200, fs.readFileSync(PANEL, 'utf8'), 'text/html; charset=utf-8')
    if (req.method === 'GET' && ['/instalar', '/instalar/', '/servidor'].includes(url.pathname)) { // pagina publica: botao que cria um servidor novo no Render
      const repo = process.env.INSTALL_REPO || 'https://github.com/daniellerestier-eng/autoreply-nuvem'
      return send(res, 200, fs.readFileSync(path.join(path.dirname(PANEL), 'instalar.html'), 'utf8').replace('__DEPLOY__', JSON.stringify('https://render.com/deploy?repo=' + repo)), 'text/html; charset=utf-8')
    }
    if (url.pathname === '/health') return send(res, 200, { ok: true, claimable: !getToken() })
    // Primeira conexao (Render): o app cria a senha. Depois disso fica bloqueado.
    if (req.method === 'POST' && url.pathname === '/api/claim') {
      const t = await claim()
      return t ? send(res, 200, { ok: true, token: t }) : send(res, 403, { ok: false, error: 'Este servidor já tem dono. Use o código com a senha.' })
    }
    const route = routes[`${req.method} ${url.pathname}`] || migrate?.routes[`${req.method} ${url.pathname}`]
    if (!route) return send(res, 404, { ok: false, error: 'rota não existe' })

    const ip = req.socket.remoteAddress
    const f = fails.get(ip)
    if (f && f[0] >= 10 && f[1] > Date.now()) return send(res, 429, { ok: false, error: 'Muitas tentativas. Espere 10 minutos.' })
    const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('token') || ''
    const token = getToken()
    if (!token || !safeEq(given, token)) {
      fails.set(ip, [(f?.[0] || 0) + 1, Date.now() + 600_000])
      return send(res, 401, { ok: false, error: 'Senha (token) errada' })
    }
    fails.delete(ip)
    try {
      const body = req.method === 'POST' ? await readBody(req) : {}
      send(res, 200, await route(body, url.searchParams))
    } catch (e) {
      log.warn(`API ${url.pathname}: ${e.message}`)
      send(res, 400, { ok: false, error: e.message })
    }
  })
  server.listen(port, '0.0.0.0', () => log.info(`Painel/API ouvindo na porta ${port}`))
  return server
}
