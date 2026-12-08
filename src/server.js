// API HTTP usada pelo app (aba Nuvem) e pelo painel web. Protegida por token.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const PANEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'index.html')

export function startHttp({ port, getToken, claim, wa, cfg, db, engine, log, version }) {
  const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y) }
  const fails = new Map() // ip -> [count, until]

  const send = (res, code, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  const readBody = req => new Promise((ok, bad) => {
    let size = 0; const chunks = []
    req.on('data', c => { size += c.length; if (size > 5_000_000) { bad(new Error('corpo grande demais')); req.destroy() } else chunks.push(c) })
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch { bad(new Error('JSON inválido')) } })
  })

  const status = () => {
    const day = new Date().toISOString().slice(0, 10)
    return {
      ok: true, version, state: wa.state, connected: wa.state === 'open', me: wa.me, qr: wa.qr,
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
    'POST /api/pair': async b => ({ ok: true, code: await wa.pairingCode(b.phone) }),
    'POST /api/logout': async () => { await wa.logout(); return { ok: true } },
    'GET /api/leads': (_, q) => { const since = +(q.get('since') || 0); return { leads: db.d.leads.filter(l => l.at > since).slice(0, +(q.get('limit') || 200)) } },
    'GET /api/contacts': () => ({ contacts: Object.values(db.d.contacts).sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 500) }),
    'POST /api/contact/pause': async b => { db.touchContact(b.chatKey, '', ''); db.setPaused(b.chatKey, b.minutes > 0 ? Date.now() + b.minutes * 60_000 : 0); return { ok: true } },
    'POST /api/reset-runs': async b => { db.restartAll(b.flowId || null); log.info('Reiniciado para todos: próxima mensagem começa do início'); return { ok: true } },
    'GET /api/stats': () => ({ stats: db.d.stats, votes: db.d.votes, daily: db.d.daily }),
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
    if (req.method === 'GET' && ['/site', '/site/', '/criar'].includes(url.pathname)) return send(res, 200, fs.readFileSync(path.join(path.dirname(PANEL), 'site.html'), 'utf8'), 'text/html; charset=utf-8')
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) return send(res, 200, fs.readFileSync(PANEL, 'utf8'), 'text/html; charset=utf-8')
    if (url.pathname === '/health') return send(res, 200, { ok: true, claimable: !getToken() })
    // Primeira conexao (Render): o app cria a senha. Depois disso fica bloqueado.
    if (req.method === 'POST' && url.pathname === '/api/claim') {
      const t = await claim()
      return t ? send(res, 200, { ok: true, token: t }) : send(res, 403, { ok: false, error: 'Este servidor já tem dono. Use o código com a senha.' })
    }
    const route = routes[`${req.method} ${url.pathname}`]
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
