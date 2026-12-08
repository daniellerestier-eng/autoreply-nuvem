// Cloudflare Workers AI: FLUX.2 [klein] (gera e edita) com cota GRATIS diaria (10 mil neurons/dia ~ 90-170 imagens).
// Precisa so do Account ID e de um API token (Workers AI) da conta gratis da Cloudflare.
const BASE = (acct, model) => `https://api.cloudflare.com/client/v4/accounts/${acct}/ai/run/@cf/black-forest-labs/${model}`

async function run(acct, token, model, body, ms) {
  const r = await fetch(BASE(acct, model), { method: 'POST', headers: { Authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) }, body: body instanceof FormData ? body : JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.result?.image) {
    const msg = j.errors?.[0]?.message || `HTTP ${r.status}`
    if (r.status === 429 || /neuron|quota|limit/i.test(msg)) throw Object.assign(new Error('Cloudflare: cota grátis de hoje acabou'), { quota: true })
    throw new Error('Cloudflare: ' + msg)
  }
  return Buffer.from(j.result.image, 'base64')
}

/** Texto (e ate 1 foto de referencia) -> imagem. size: lado em px. */
export async function cfImage({ acct, token }, prompt, { image, size = 1024 } = {}) {
  const f = new FormData()
  f.append('prompt', String(prompt).slice(0, 2000)); f.append('width', String(size)); f.append('height', String(size))
  if (image) f.append('input_image_0', new Blob([image], { type: 'image/jpeg' }), 'in.jpg')
  try { return await run(acct, token, 'flux-2-klein-4b', f, 90_000) } catch (e) {
    if (image || e.quota) throw e
    return run(acct, token, 'flux-1-schnell', { prompt: String(prompt).slice(0, 2000), steps: 6 }, 90_000) // reserva mais barata
  }
}
