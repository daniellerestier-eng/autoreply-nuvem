// Armazenamento: Redis (Render Key Value gratis) quando REDIS_URL existe; senao, arquivos.
import { proto, initAuthCreds, BufferJSON, useMultiFileAuthState } from 'baileys'
import fs from 'node:fs'
import path from 'node:path'

const AUTH = 'arn:auth'

export async function openKv(log) {
  const url = process.env.REDIS_URL
  if (!url) return null
  const { createClient } = await import('redis')
  const c = createClient({ url, socket: { reconnectStrategy: n => Math.min(500 * n, 5000) } })
  c.on('error', e => log?.warn('Redis: ' + e.message))
  for (let i = 1; ; i++) {
    try { await c.connect(); break } catch (e) { if (i >= 8) throw e; log?.warn(`Redis ainda ligando (${i})…`); await new Promise(r => setTimeout(r, 3000)) }
  }
  log?.info('Dados salvos no Redis (sobrevivem a reinícios)')
  return c
}

/** Estado de login do WhatsApp no Redis (mesmo formato do useMultiFileAuthState). */
export async function useKvAuthState(kv, AUTH = 'arn:auth') {
  const read = async field => { const v = await kv.hGet(AUTH, field); return v ? JSON.parse(v, BufferJSON.reviver) : null }
  const creds = (await read('creds')) || initAuthCreds()
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const out = {}
          if (!ids.length) return out
          const vals = await kv.hmGet(AUTH, ids.map(id => `${type}-${id}`))
          ids.forEach((id, i) => {
            if (!vals[i]) return
            let v = JSON.parse(vals[i], BufferJSON.reviver)
            if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v)
            out[id] = v
          })
          return out
        },
        set: async data => {
          const put = {}, del = []
          for (const type in data) for (const id in data[type]) {
            const v = data[type][id]
            if (v) put[`${type}-${id}`] = JSON.stringify(v, BufferJSON.replacer); else del.push(`${type}-${id}`)
          }
          const m = kv.multi()
          if (Object.keys(put).length) m.hSet(AUTH, put)
          if (del.length) m.hDel(AUTH, del)
          await m.exec()
        }
      }
    },
    saveCreds: () => kv.hSet(AUTH, 'creds', JSON.stringify(creds, BufferJSON.replacer))
  }
}

export function authBackend(kv, dir, line = 'main') {
  const folder = path.join(dir, line === 'main' ? 'auth' : 'auth-' + line)
  const hash = line === 'main' ? AUTH : AUTH + ':' + line
  return kv
    ? { load: () => useKvAuthState(kv, hash), clear: () => kv.del(hash) }
    : { load: () => useMultiFileAuthState(folder), clear: async () => fs.rmSync(folder, { recursive: true, force: true }) }
}
