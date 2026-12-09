// Mudanca de servidor (ex.: Render gratis -> Oracle Cloud gratis).
// Servidor antigo: gera um codigo de uso unico, entrega todos os dados (login do WhatsApp incluso) e vira PONTE:
// para de usar o WhatsApp e repassa o painel/app/API para o servidor novo (o link antigo continua valendo).
import crypto from 'node:crypto'

const KEY = 'arn:migrate', MOVED = 'arn:moved'
const HOP = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'accept-encoding'])

export async function makeMigrate({ kv, lines, log }) {
  let moved = kv ? JSON.parse((await kv.get(MOVED)) || 'null') : null
  const getCode = async () => kv ? JSON.parse((await kv.get(KEY)) || 'null') : null
  const okCode = async (c, ttl = 7 * 864e5) => { const m = await getCode(); return m && c && m.code.length === String(c).length && crypto.timingSafeEqual(Buffer.from(m.code), Buffer.from(String(c))) && Date.now() - m.at < ttl }

  /** copia todas as chaves arn:* (texto e hash) */
  const dump = async () => {
    const out = {}
    for await (const batch of kv.scanIterator({ MATCH: 'arn:*', COUNT: 200 })) {
      for (const k of [].concat(batch)) {
        if (k === KEY || k === MOVED) continue
        const t = await kv.type(k)
        if (t === 'string') out[k] = { t, v: await kv.get(k) }
        else if (t === 'hash') out[k] = { t, v: await kv.hGetAll(k) }
      }
    }
    return out
  }

  /** rotas que nao usam a senha principal (usam o codigo) */
  const pre = async (req, res, url, send, readBody) => {
    const p = url.pathname
    if (p === '/api/migrate/export' && req.method === 'GET') {
      if (!(await okCode(url.searchParams.get('code')))) return send(res, 403, { ok: false, error: 'código inválido' }), true
      const data = await dump()
      // daqui em diante o WhatsApp e do servidor novo
      moved = { at: Date.now(), url: moved?.url || '' }; await kv.set(MOVED, JSON.stringify(moved))
      for (const w of [...(lines.map?.values() || [])]) try { await w?.stop() } catch {}
      log.info(`🚚 Dados entregues ao servidor novo (${Object.keys(data).length} chaves). Este servidor agora é só ponte.`)
      return send(res, 200, { ok: true, data }), true
    }
    if (p === '/api/migrate/where' && req.method === 'POST') {
      const b = await readBody(req)
      if (!(await okCode(b.code, Infinity))) return send(res, 403, { ok: false, error: 'código inválido' }), true
      if (!/^https:\/\/[a-z0-9.-]+$/i.test(b.url || '')) return send(res, 400, { ok: false, error: 'url inválida' }), true
      moved = { ...(moved || { at: Date.now() }), url: b.url, seen: Date.now() }; await kv.set(MOVED, JSON.stringify(moved))
      return send(res, 200, { ok: true }), true
    }
    // ponte: repassa tudo para o servidor novo
    if (moved && p !== '/health' && !p.startsWith('/api/migrate/')) {
      if (!moved.url) return send(res, 503, { ok: false, error: 'Mudando de servidor... volte em 1 minuto.' }), true
      try {
        const chunks = []; for await (const c of req) chunks.push(c)
        const headers = {}; for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) headers[k] = v
        const r = await fetch(moved.url + req.url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks), redirect: 'manual', signal: AbortSignal.timeout(600_000) })
        const h = {}; r.headers.forEach((v, k) => { if (!HOP.has(k) && k !== 'content-encoding') h[k] = v })
        res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()))
      } catch (e) { send(res, 502, { ok: false, error: 'Servidor novo não respondeu: ' + e.message }) }
      return true
    }
    return false
  }

  const routes = {
    /** gera o codigo de mudanca (vale 7 dias, ate usar) */
    'POST /api/migrate/code': async () => { if (!kv) throw new Error('sem banco'); const m = { code: crypto.randomBytes(12).toString('base64url'), at: Date.now() }; await kv.set(KEY, JSON.stringify(m)); return { ok: true, code: m.code } },
    /** desfaz: este servidor volta a usar o WhatsApp (desligue o novo antes) */
    'POST /api/migrate/undo': async () => { await kv.del(MOVED); moved = null; setTimeout(() => process.exit(1), 500); return { ok: true } },
    'GET /api/migrate/status': async () => ({ ok: true, moved })
  }
  return { pre, routes, get moved() { return moved } }
}

/** servidor novo: grava os dados recebidos no Redis local */
export async function importInto(kv, data) {
  let n = 0
  for (const [k, { t, v }] of Object.entries(data)) {
    await kv.del(k)
    if (t === 'string') await kv.set(k, v)
    else if (t === 'hash' && Object.keys(v).length) await kv.hSet(k, v)
    n++
  }
  return n
}
