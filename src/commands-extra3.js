// /site (gera e publica um site na Vercel) e /logo (a IA desenha em SVG, sem limite de imagem).
import sharp from 'sharp'
import { imageSticker } from './media/sticker.js'
import { SITE_PROMPT, renderSite, deployVercel } from './site.js'

const E = msg => Object.assign(new Error(msg), { userMsg: msg })
const jsonOf = t => { const m = String(t || '').match(/\{[\s\S]*\}/); if (!m) throw new Error('sem JSON'); return JSON.parse(m[0]) }

export function addExtra3(add, c) {
  const st = () => c.studio
  /** Texto da IA: DeepSeek (modo JSON, barato) > outras chaves > gratis. */
  const askJson = async (system, user) => {
    if (st().dsKey()) { try { return jsonOf(await st().ds([{ role: 'system', content: system }, { role: 'user', content: user }], 90_000, { response_format: { type: 'json_object' }, max_tokens: 2500 })) } catch (e) { c.log?.warn('DeepSeek JSON: ' + e.message) } }
    return jsonOf(await st().textRaw(c.ai, system, user))
  }

  add(['site', 'criarsite', 'landing', 'pagina'], 'IA', 'Cria um site completo do seu negócio e publica na Vercel (manda o link). Precisa do token da Vercel em Comandos.', '/site Pizzaria do Zé, delivery em Volta Redonda, zap 24999999999', async (ctx, a) => {
    const m = c.m
    if (!m.siteForAll && !ctx.isAdmin) throw E('Só o dono do robô pode criar sites. 😉')
    if (!m.vercelToken) throw E('Para publicar sites, coloque o token da Vercel no painel: Comandos → Token da Vercel (vercel.com/account/tokens).')
    const brief = [a, ctx.quoted?.kind === 'text' ? ctx.quoted.text : ''].filter(Boolean).join('\n')
    if (brief.length < 6) throw E('Descreva o negócio. Ex: */site Barbearia Estilo, corte e barba em Niterói, zap 21999999999, instagram @estilo*')
    await ctx.reply.text('🛠️ Criando seu site… (leva ~1 minuto)')
    const content = await askJson(SITE_PROMPT, brief.slice(0, 2000))
    if (!content.name) throw E('A IA não montou o site agora. Tente de novo.')
    content.contact ||= {}
    if (!String(content.contact.whatsapp || '').replace(/\D/g, '') && /^\d{12,13}$/.test(ctx.phone || '')) content.contact.whatsapp = ctx.phone
    let hero = null
    try {
      const img = await Promise.race([st().generate(content.heroPrompt || `${content.name}, ${content.tagline}, professional photo`, 1024), new Promise((_, no) => setTimeout(() => no(new Error('tempo')), 70_000))])
      hero = await sharp(img).resize(1200, 1200, { fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true }).toBuffer()
    } catch (e) { c.log?.warn('site sem imagem: ' + e.message) }
    const html = renderSite(content, { hero: !!hero })
    const { url } = await deployVercel(m.vercelToken, content.name, [{ file: 'index.html', data: html }, ...(hero ? [{ file: 'hero.jpg', data: hero }] : [])])
    await ctx.reply.text(`🚀 *Site no ar!*\n\n${content.emoji || '✨'} *${content.name}*\n🔗 ${url}\n\n_Quer mudar algo? Mande /site de novo com mais detalhes._`)
  }, { heavy: true, ai: true })

  add(['logo', 'svg', 'vetor', 'icone'], 'IA de imagem', 'A IA desenha um logo/ilustração em vetor (SVG) — sem limite de imagens. Melhor com DeepSeek.', '/logo cafeteria Grão de Ouro  ·  /logo fig gato ninja', async (ctx, a) => {
    if (!a) throw E('O que desenhar? Ex: */logo pet shop Patinhas, cores azul e amarelo*')
    const fig = /^fig\b/i.test(a), idea = a.replace(/^fig\s*/i, '')
    const r = await st().textRaw(c.ai, 'You are a world-class vector designer. Output ONLY one complete SVG (viewBox="0 0 512 512", width="512" height="512") — no markdown, no explanation. Modern flat/gradient style, bold shapes, centered, harmonious palette, soft shadows via gradients, rounded geometry. If the idea is a brand, make a logo mark plus the name in a clean font-family="Arial, Helvetica, sans-serif" (font-weight bold). Use <defs> gradients. No external images, no scripts, no filters except feGaussianBlur.', idea)
    let svg = (String(r).match(/<svg[\s\S]*<\/svg>/i) || [])[0]
    if (!svg) throw E('A IA não desenhou agora. Tente de novo.')
    svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\s(xlink:)?href="(?!#)[^"]*"/gi, '').replace(/\son\w+="[^"]*"/gi, '')
    let png
    try { png = await sharp(Buffer.from(svg), { density: 144 }).resize(1024, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer() } catch { throw E('O desenho veio com defeito. Tente de novo.') }
    if (fig) return ctx.reply.sticker(await imageSticker(png, { ...c.pack(ctx), full: true }))
    await ctx.reply.image(await sharp(png).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer(), '🎨 ' + idea.slice(0, 80))
    await ctx.reply.document(Buffer.from(svg), 'logo.svg', 'image/svg+xml')
  }, { heavy: true, ai: true })
}
