// Varios numeros de WhatsApp no mesmo servidor. O principal ("main") usa o chatKey puro
// (compativel com tudo que ja existia); os outros usam "<id>~<jid>".
import { WhatsApp } from './wa.js'
import { authBackend } from './kv.js'

export const MAX_LINES = +(process.env.MAX_LINES || 3)
export const lineOf = chatKey => { const i = String(chatKey).indexOf('~'); return i > 0 ? chatKey.slice(0, i) : 'main' }

export class Lines {
  constructor({ kv, dir, db, cfg, log, wire }) {
    Object.assign(this, { kv, dir, db, cfg, log, wire })
    this.map = new Map()
  }
  defs() { return [{ id: 'main', name: this.cfg.data.mainLineName || 'Principal', enabled: this.cfg.data.mainLineEnabled !== false }, ...(this.cfg.data.lines || [])] }
  get(id = 'main') { return this.map.get(id) }
  main() { return this.map.get('main') }
  route(chatKey) { return this.map.get(lineOf(chatKey)) || this.main() }
  enabled(id) { const d = this.defs().find(x => x.id === id); return d ? d.enabled !== false : true }

  open(def) {
    const wa = new WhatsApp({
      dir: this.dir, db: this.db, log: def.id === 'main' ? this.log : this.log.child?.(def.name) || this.log,
      getSettings: () => this.cfg.data.settings, getMedia: () => this.cfg.data.media || {},
      auth: authBackend(this.kv, this.dir, def.id), lineId: def.id, prefix: def.id === 'main' ? '' : def.id + '~'
    })
    this.wire(wa)
    this.map.set(def.id, wa)
    wa.start().catch(e => this.log.error(`Número "${def.name}": falha ao iniciar - ${e.message}`))
    return wa
  }
  startAll() { for (const d of this.defs()) this.open(d) }

  async add(name) {
    const lines = this.cfg.data.lines || []
    if (lines.length + 1 >= MAX_LINES) throw new Error(`Máximo de ${MAX_LINES} números neste servidor (memória do plano grátis).`)
    let n = 2; while (lines.some(l => l.id === 'n' + n)) n++
    const def = { id: 'n' + n, name: String(name || `Número ${n}`).slice(0, 40), enabled: true }
    this.cfg.data.lines = [...lines, def]; this.cfg.s.flush()
    this.open(def)
    this.log.info(`➕ Número "${def.name}" adicionado`)
    return def
  }
  async remove(id) {
    if (id === 'main') throw new Error('O número principal não pode ser removido (use Desconectar).')
    const wa = this.map.get(id)
    if (wa) { try { await wa.logout() } catch {} await wa.stop(); this.map.delete(id) }
    this.cfg.data.lines = (this.cfg.data.lines || []).filter(l => l.id !== id); this.cfg.s.flush()
  }
  rename(id, name, enabled) {
    if (id === 'main') { if (name) this.cfg.data.mainLineName = String(name).slice(0, 40) }
    else this.cfg.data.lines = (this.cfg.data.lines || []).map(l => l.id === id ? { ...l, ...(name ? { name: String(name).slice(0, 40) } : {}), ...(typeof enabled === 'boolean' ? { enabled } : {}) } : l)
    if (id === 'main' && typeof enabled === 'boolean') this.cfg.data.mainLineEnabled = enabled
    this.cfg.s.flush()
  }
  status() {
    return this.defs().map(d => {
      const wa = this.map.get(d.id)
      return { id: d.id, name: d.name, enabled: d.enabled !== false, state: wa?.state || 'starting', connected: wa?.state === 'open', me: wa?.me || null, qr: wa?.qr || null, pair: wa?.pairInfo?.() || null }
    })
  }
}
