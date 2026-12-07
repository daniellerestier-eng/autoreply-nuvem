// Interpretacao de texto - porta fiel do FlowEngine.kt do app (mesmo comportamento).
export const norm = s => String(s ?? '').normalize('NFD').replace(/\p{Mn}+/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

const KEYCAPS = { '0️⃣': 0, '1️⃣': 1, '2️⃣': 2, '3️⃣': 3, '4️⃣': 4, '5️⃣': 5, '6️⃣': 6, '7️⃣': 7, '8️⃣': 8, '9️⃣': 9, '🔟': 10 }
const ORDINALS = [['primeir', 1], ['segund', 2], ['terceir', 3], ['quart', 4], ['quint', 5], ['sext', 6], ['setim', 7], ['oitav', 8], ['non', 9], ['decim', 10]]
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// \b do JS nao entende acentos; usamos fronteira por "nao letra/numero".
const W = '[^\\p{L}\\p{N}_]'

export const emojiNumber = n => n >= 0 && n <= 9 ? `${n}️⃣` : n === 10 ? '🔟' : `*${n}.*`

export function pollText(title, options, multi) {
  let s = `📊 *${title.trim()}*\n\n`
  options.forEach((o, i) => { s += `${emojiNumber(i + 1)} ${o}\n` })
  return s + '\n' + (multi ? '_Responda com os números (pode escolher mais de um, ex: 1, 3)_' : '_Responda com o número da opção_')
}

function similarity(a, b) {
  if (!a || !b) return 0
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length)
}

/** Indices (0-based) escolhidos numa resposta em texto. */
export function parseSelection(raw, options, multi) {
  const n = options.length
  if (!n) return []
  let text = String(raw).trim()
  for (const [k, v] of Object.entries(KEYCAPS)) text = text.split(k).join(` ${v} `)
  const t = norm(text).replace(/[*_]/g, '')
  const result = new Set()
  const out = () => multi ? [...result] : [[...result][0]]

  if (/^[\d\s,;./+e-]+$/.test(t) && /\d/.test(t)) {
    for (const m of t.match(/\d+/g)) { const v = +m; if (v >= 1 && v <= n) result.add(v - 1) }
    if (result.size) return out()
  }
  const normOpts = options.map(o => norm(o).replace(/\*/g, ''))
  for (let i = 0; i < n; i++) if (normOpts[i] && t === normOpts[i]) return [i]
  normOpts.map((o, i) => ({ o, i }))
    .filter(({ o }) => o.length >= 3 && new RegExp(`(^|${W})${esc(o)}($|${W})`, 'u').test(t))
    .sort((a, b) => b.o.length - a.o.length).forEach(({ i }) => result.add(i))
  if (result.size) return out()
  const m3 = t.match(/(?:opcao|numero|n[ºo]|item)\s*(\d+)/)
  if (m3) { const v = +m3[1]; if (v >= 1 && v <= n) return [v - 1] }
  if (t.split(' ').length <= 4) {
    if (new RegExp(`(^|${W})ultim`, 'u').test(t)) return [n - 1]
    for (const [k, v] of ORDINALS) if (new RegExp(`(^|${W})${k}[oa]s?($|${W})`, 'u').test(t) && v <= n) return [v - 1]
  }
  if (t.length >= 3) {
    let best = -1, score = 0
    normOpts.forEach((o, i) => { const s = similarity(t, o); if (s > score) { score = s; best = i } })
    if (best >= 0 && score >= 0.78) return [best]
  }
  return []
}

export function validate(raw, rule) {
  const t = String(raw).trim()
  switch (rule) {
    case 'number': return t.match(/-?\d+([.,]\d+)?/)?.[0] ?? null
    case 'email': return t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0]?.toLowerCase() ?? null
    case 'phone': { const d = t.replace(/\D/g, ''); return d.length >= 10 && d.length <= 13 ? d : null }
    case 'date': {
      const m = t.match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/)
      return m && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12 ? m[0] : null
    }
    case 'yesno': {
      const n = norm(t)
      if (/^(s|sim|ss|claro|quero|pode|isso|ok|yes|com certeza)(?![\p{L}\p{N}])/u.test(n)) return 'Sim'
      if (/^(n|nao|nn|no|nunca|agora nao)(?![\p{L}\p{N}])/u.test(n)) return 'Não'
      return null
    }
    default: return t || null
  }
}

export function matchesAny(text, csv, exact = false) {
  const n = norm(text)
  return String(csv || '').split(',').map(norm).filter(Boolean).some(k =>
    n === k || n.startsWith(k + ' ') || (!exact && k.length >= 4 && new RegExp(`(^|${W})${esc(k)}($|${W})`, 'u').test(n)))
}

const pad = v => String(v).padStart(2, '0')
/** Hora local do dono (fuso configurado no app, padrao Sao Paulo). */
export function localNow(tz = 'America/Sao_Paulo') {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date()).map(x => [x.type, x.value]))
  return { day: p.day, month: p.month, year: p.year, hour: +p.hour % 24, minute: p.minute }
}

export function render(template, { contact, chatKey, answers, tz, test }) {
  if (!template || !String(template).trim()) return ''
  const raw = (contact?.name || '') || (test ? 'Cliente Teste' : '')
  const name = /\p{L}/u.test(raw) ? raw.replace(/^~/, '').trim() : ''
  const first = name.split(' ')[0] || ''
  const now = localNow(tz)
  const greet = now.hour >= 5 && now.hour <= 11 ? 'Bom dia' : now.hour >= 12 && now.hour <= 17 ? 'Boa tarde' : 'Boa noite'
  const list = Object.entries(answers || {}).map(([k, v]) => `• *${k.replace(/_/g, ' ')}*: ${v}`).join('\n')
  let out = String(template)
    .replaceAll('{nome}', name).replaceAll('{primeiro_nome}', first)
    .replaceAll('{telefone}', contact?.phone || '').replaceAll('{saudacao}', greet)
    .replaceAll('{data}', `${now.day}/${now.month}/${now.year}`).replaceAll('{hora}', `${pad(now.hour)}:${now.minute}`)
    .replaceAll('{respostas}', list)
  for (const [k, v] of Object.entries(answers || {})) out = out.replaceAll(`{${k}}`, String(v))
  return out.replace(/,\s*([!?.])/g, '$1').replace(/ {2,}/g, ' ').trim()
}
