// 50 comandos gerais: mundo e ciencia (APIs sem chave), mapas, esportes, calculadoras do dia a dia,
// sorteios e diversao, e IA para o dia a dia.
import crypto from 'node:crypto'
import sharp from 'sharp'
import { E, get, json, buf, pick, shuffle, quoteOr, norm, num, brl, geocode, mapImage, km } from './cmdkit.js'

const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const nowBR = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
const dt = s => { const m = String(s).match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/); if (!m) return null; let y = m[3] ? +m[3] : nowBR().getFullYear(); if (y < 100) y += 2000; return new Date(y, +m[2] - 1, +m[1]) }
const pct = s => num(String(s).replace('%', ''))
const TAROT = [['O Louco', 'novos começos, liberdade, um salto de fé'], ['O Mago', 'poder pessoal, iniciativa, você tem as ferramentas'], ['A Sacerdotisa', 'intuição, segredos, ouça sua voz interior'], ['A Imperatriz', 'abundância, criatividade, cuidado'], ['O Imperador', 'estrutura, liderança, estabilidade'], ['O Hierofante', 'tradição, aprendizado, conselhos'], ['Os Enamorados', 'escolhas do coração, união, valores'], ['O Carro', 'vitória, determinação, seguir em frente'], ['A Força', 'coragem, paciência, domínio de si'], ['O Eremita', 'reflexão, busca interior, pausa'], ['A Roda da Fortuna', 'mudanças, ciclos, sorte virando'], ['A Justiça', 'equilíbrio, verdade, consequências'], ['O Enforcado', 'nova perspectiva, espera, entrega'], ['A Morte', 'fim de ciclo, transformação (não é morte literal!)'], ['A Temperança', 'moderação, harmonia, paciência'], ['O Diabo', 'apegos, tentações, se libertar'], ['A Torre', 'mudança repentina, revelação, recomeço'], ['A Estrela', 'esperança, cura, inspiração'], ['A Lua', 'ilusões, medos, confie na intuição'], ['O Sol', 'alegria, sucesso, clareza'], ['O Julgamento', 'despertar, renovação, chamado'], ['O Mundo', 'realização, conclusão, plenitude']]
const BISCOITO = ['Uma grande oportunidade vai bater na sua porta. Atenda!', 'Quem planta gentileza colhe amizade.', 'O melhor ainda está por vir.', 'Sua persistência vai ser recompensada em breve.', 'Hoje é um ótimo dia para começar algo novo.', 'Alguém pensa em você com carinho agora.', 'Um sorriso seu vai mudar o dia de alguém.', 'Dinheiro inesperado pode aparecer. Use com sabedoria!', 'Não tenha medo de pedir ajuda: é sinal de força.', 'Uma viagem vai trazer boas surpresas.', 'Seus sonhos estão mais perto do que você imagina.', 'Descanse: até a terra precisa de pausa para florescer.', 'A paciência é a chave que abre essa porta.', 'Seu talento vai ser reconhecido.', 'Diga sim para o novo esta semana.', 'Uma amizade antiga vai voltar com força.', 'O universo está organizando algo bom para você.', 'Coragem: o primeiro passo é sempre o mais difícil.', 'Você é mais forte do que pensa.', 'Boas notícias chegam por mensagem. 😉']

export function addExtra5(add, c) {
  const ai = (s, u) => c.studio.text(c.ai, s, u)
  const where = async a => { if (!a) throw E('Qual lugar? Ex: */mapa Cristo Redentor*'); return geocode(a) }

  // ---------------------------------------------------------------- mundo e ciencia
  add(['terremoto', 'terremotos', 'sismo'], 'Pesquisa', 'Terremotos fortes das últimas 24 h no mundo.', '/terremoto', async ctx => {
    const f = (await json('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson')).features.sort((a, b) => b.properties.mag - a.properties.mag).slice(0, 8)
    if (!f.length) return ctx.reply.text('🌍 Nenhum terremoto forte (4,5+) nas últimas 24 h.')
    await ctx.reply.text('🌋 *Terremotos (24 h, magnitude 4,5+)*\n\n' + f.map(q => `• *${q.properties.mag.toFixed(1)}* – ${q.properties.place}\n  ${new Date(q.properties.time).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${q.properties.tsunami ? ' · ⚠️ alerta de tsunami' : ''}`).join('\n'))
  })
  add(['iss', 'estacaoespacial', 'satelite'], 'Pesquisa', 'Onde está a Estação Espacial Internacional agora (com mapa).', '/iss', async ctx => {
    const s = await json('https://api.wheretheiss.at/v1/satellites/25544'), co = await json(`https://api.wheretheiss.at/v1/coordinates/${s.latitude},${s.longitude}`).catch(() => ({}))
    const img = await mapImage([{ lat: s.latitude, lon: s.longitude, label: 'ISS' }], { zoom: 3 })
    await ctx.reply.image(img, `🛰️ *Estação Espacial Internacional*\n📍 ${s.latitude.toFixed(2)}, ${s.longitude.toFixed(2)}${co.country_code && co.country_code !== '??' ? ' (sobre ' + co.country_code + ')' : ' (sobre o oceano)'}\n🚀 ${Math.round(s.velocity).toLocaleString('pt-BR')} km/h · ${Math.round(s.altitude)} km de altura\n${s.visibility === 'daylight' ? '☀️ no lado iluminado' : '🌙 no lado escuro'}`)
  }, { heavy: true })
  add(['nasa', 'astronomia', 'fotodoespaco'], 'Pesquisa', 'A foto astronômica do dia da NASA, explicada em português.', '/nasa', async ctx => {
    let j = await json('https://api.nasa.gov/planetary/apod?api_key=DEMO_KEY&thumbs=true', 12000).catch(() => null)
    if (!j?.url) { // reserva: acervo de imagens da NASA (sem chave)
      const q = pick(['nebula', 'galaxy', 'hubble deep field', 'james webb', 'jupiter', 'saturn rings', 'mars surface', 'earth from space', 'aurora from space', 'supernova', 'astronaut spacewalk'])
      const it = shuffle((await json(`https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=image&page_size=40`)).collection.items.filter(i => i.links?.[0]?.href))[0]
      if (!it) throw E('A NASA não respondeu agora. Tente mais tarde. 🚀')
      const d = it.data[0]; j = { title: d.title, explanation: String(d.description || '').replace(/<[^>]+>/g, '').slice(0, 1500), media_type: 'image', url: it.links[0].href.replace('~thumb', '~medium') }
    }
    const txt = await ai('Traduza e resuma para português do Brasil em até 500 caracteres, tom de divulgação científica. Comece com o título traduzido em *negrito*.', `${j.title}\n${j.explanation}`).catch(() => `*${j.title}*\n${j.explanation.slice(0, 500)}`)
    const u = j.media_type === 'image' ? j.url : j.thumbnail_url
    if (u) await ctx.reply.image(await sharp(await buf(u, 30000).catch(() => buf(u.replace('~medium', '~thumb')))).resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer(), `🔭 ${txt}`); else await ctx.reply.text(`🔭 ${txt}\n${j.url}`)
  }, { heavy: true })
  add(['hoje', 'nestedia', 'historia2'], 'Pesquisa', 'O que aconteceu neste dia na história.', '/hoje  ·  /hoje 25/12', async (ctx, a) => {
    const d = dt(a) || nowBR(), mm = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0')
    let l = []
    try { l = (await json(`https://api.wikimedia.org/feed/v1/wikipedia/pt/onthisday/selected/${mm}/${dd}`)).selected || [] } catch {}
    if (!l.length) try { l = (await json(`https://pt.wikipedia.org/api/rest_v1/feed/onthisday/selected/${mm}/${dd}`)).selected || [] } catch {}
    const head = `📜 *${+dd} de ${MES[+mm - 1]} na história*\n\n`
    if (l.length) return ctx.reply.text(head + shuffle(l).slice(0, 8).sort((x, y) => x.year - y.year).map(e => `• *${e.year}* – ${e.text}`).join('\n'))
    await ctx.reply.text(head + await ai('Liste 6 fatos históricos REAIS e verificáveis que aconteceram nessa data (dia e mês), no formato "• *ano* – fato". Se não tiver certeza de um fato, não inclua.', `${+dd} de ${MES[+mm - 1]}`))
  })
  add(['mapa', 'localizar', 'ondefica'], 'Pesquisa', 'Mapa de qualquer lugar (endereço, cidade, ponto turístico).', '/mapa Cristo Redentor', async (ctx, a) => {
    const p = await where(a)
    await ctx.reply.image(await mapImage([p], { zoom: /\d/.test(a) || a.split(/\s+/).length > 2 ? 16 : 13 }), `📍 ${p.name}\n🗺️ https://www.google.com/maps?q=${p.lat},${p.lon}`)
  }, { heavy: true })
  add(['distancia', 'rota', 'quantoskm'], 'Pesquisa', 'Distância e tempo de carro entre dois lugares (com mapa da rota).', '/distancia Volta Redonda até Rio de Janeiro', async (ctx, a) => {
    const [x, y] = a.split(/\s+(?:até|ate|para|pra|a|x|->)\s+|\s*[|;]\s*/i).map(s => s.trim()).filter(Boolean)
    if (!y) throw E('Use: */distancia Cidade A até Cidade B*')
    const A = await geocode(x); await new Promise(r => setTimeout(r, 1100)); const B = await geocode(y)
    let r = null; try { r = (await json(`https://router.project-osrm.org/route/v1/driving/${A.lon},${A.lat};${B.lon},${B.lat}?overview=simplified&geometries=geojson`)).routes?.[0] } catch {}
    const line = r?.geometry?.coordinates?.map(([lon, lat]) => ({ lat, lon }))
    const h = r ? Math.floor(r.duration / 3600) : 0, m = r ? Math.round(r.duration % 3600 / 60) : 0
    const cap = `🚗 *${x} → ${y}*\n📏 Em linha reta: ${km(A, B).toFixed(0)} km${r ? `\n🛣️ De carro: *${(r.distance / 1000).toFixed(0)} km* · ⏱️ *${h ? h + 'h ' : ''}${m}min*` : ''}\n🗺️ https://www.google.com/maps/dir/${A.lat},${A.lon}/${B.lat},${B.lon}`
    try { await ctx.reply.image(await mapImage([{ ...A, label: 'A' }, { ...B, label: 'B' }], { line }), cap) } catch { await ctx.reply.text(cap) }
  }, { heavy: true })
  add(['ar', 'qualidadear', 'poluicao'], 'Pesquisa', 'Qualidade do ar e índice UV de uma cidade.', '/ar São Paulo', async (ctx, a) => {
    const p = await geocode(a || 'São Paulo')
    const j = (await json(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.lat}&longitude=${p.lon}&current=us_aqi,pm2_5,pm10,uv_index,ozone`)).current
    const q = j.us_aqi, L = q <= 50 ? '🟢 Boa' : q <= 100 ? '🟡 Moderada' : q <= 150 ? '🟠 Ruim para sensíveis' : q <= 200 ? '🔴 Ruim' : '🟣 Muito ruim'
    await ctx.reply.text(`🌬️ *Qualidade do ar – ${p.name.split(',')[0]}*\n\n${L} (índice ${q})\nPM2,5: ${j.pm2_5} µg/m³ · PM10: ${j.pm10} µg/m³\n☀️ Índice UV: ${j.uv_index?.toFixed(1)} ${j.uv_index >= 8 ? '(muito alto – use protetor!)' : j.uv_index >= 6 ? '(alto)' : j.uv_index >= 3 ? '(moderado)' : '(baixo)'}`)
  })
  add(['sol', 'nascerdosol', 'pordosol'], 'Pesquisa', 'Horário do nascer e pôr do sol (e duração do dia).', '/sol Florianópolis', async (ctx, a) => {
    const p = await geocode(a || 'São Paulo'), r = (await json(`https://api.sunrise-sunset.org/json?lat=${p.lat}&lng=${p.lon}&formatted=0`)).results
    const f = s => new Date(s).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
    await ctx.reply.text(`☀️ *Sol hoje – ${p.name.split(',')[0]}*\n\n🌅 Nasce: *${f(r.sunrise)}*\n🌇 Põe: *${f(r.sunset)}*\n🌤️ Meio-dia solar: ${f(r.solar_noon)}\n⏳ Duração do dia: ${Math.floor(r.day_length / 3600)}h${String(Math.round(r.day_length % 3600 / 60)).padStart(2, '0')}\n📸 Hora dourada: ~${f(new Date(new Date(r.sunset) - 3600e3))}\n_(horário de Brasília)_`)
  })
  const tr = async (t, rule) => { try { return await ai(`Traduza para português do Brasil. ${rule} Formato WhatsApp, sem introdução.`, t) } catch { return t } }
  add(['drink', 'drinks', 'coquetel'], 'Diversão', 'Uma receita de drink aleatória (ou pelo nome).', '/drink  ·  /drink mojito', async (ctx, a) => {
    const j = a ? await json(`https://www.thecocktaildb.com/api/json/v1/1/search.php?s=${encodeURIComponent(a)}`) : await json('https://www.thecocktaildb.com/api/json/v1/1/random.php')
    const d = j.drinks?.[0]; if (!d) throw E('Não achei esse drink.')
    const ing = Array.from({ length: 15 }, (_, i) => d['strIngredient' + (i + 1)] && `• ${d['strMeasure' + (i + 1)] || ''} ${d['strIngredient' + (i + 1)]}`.replace(/\s+/g, ' ')).filter(Boolean).join('\n')
    const txt = await tr(`*${d.strDrink}* (${d.strAlcoholic})\n\nIngredientes:\n${ing}\n\nPreparo:\n${d.strInstructions}`, 'Mantenha o nome do drink original. Converta medidas para ml quando possível.')
    await ctx.reply.image(await buf(d.strDrinkThumb), '🍹 ' + txt.slice(0, 1000))
  }, { ai: true })
  add(['pratododia', 'oquecomer', 'pratoaleatorio'], 'Diversão', 'Sugestão de prato do mundo (com receita).', '/pratododia', async ctx => {
    const m = (await json('https://www.themealdb.com/api/json/v1/1/random.php')).meals[0]
    const ing = Array.from({ length: 20 }, (_, i) => m['strIngredient' + (i + 1)] && `• ${m['strMeasure' + (i + 1)] || ''} ${m['strIngredient' + (i + 1)]}`.replace(/\s+/g, ' ')).filter(Boolean).join('\n')
    const txt = await tr(`*${m.strMeal}* (${m.strArea})\n\nIngredientes:\n${ing}\n\nModo de preparo:\n${m.strInstructions.slice(0, 1500)}`, 'Converta medidas para o padrão brasileiro (xícaras, colheres, gramas). Resuma o preparo em passos numerados.')
    await ctx.reply.image(await buf(m.strMealThumb), '🍽️ ' + txt.slice(0, 1000))
    if (txt.length > 1000) await ctx.reply.text(txt.slice(1000))
  }, { ai: true })

  // ---------------------------------------------------------------- esportes
  add(['f1', 'formula1', 'formulaum'], 'Pesquisa', 'Classificação da Fórmula 1 e a próxima corrida.', '/f1', async ctx => {
    const [s, cal] = await Promise.all([json('https://api.jolpi.ca/ergast/f1/current/driverStandings.json'), json('https://api.jolpi.ca/ergast/f1/current.json').catch(() => null)])
    const L = s.MRData.StandingsTable.StandingsLists[0], now = Date.now()
    const next = cal?.MRData.RaceTable.Races.find(r => new Date(r.date + 'T' + (r.time || '12:00:00Z')).getTime() > now)
    await ctx.reply.text(`🏎️ *Fórmula 1 ${L.season}* (após ${L.round}ª etapa)\n\n` + L.DriverStandings.slice(0, 10).map(d => `${d.position}. *${d.Driver.givenName} ${d.Driver.familyName}* (${d.Constructors[0]?.name}) – ${d.points} pts`).join('\n') + (next ? `\n\n🏁 *Próxima:* ${next.raceName}\n📅 ${new Date(next.date + 'T' + (next.time || '12:00:00Z')).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (Brasília)` : ''))
  })
  const team = async a => { if (!a) throw E('Qual time? Ex: */time Flamengo*'); const t = (await json(`https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(a)}`)).teams?.find(x => x.strSport === 'Soccer') || null; if (!t) throw E('Não achei esse time.'); return t }
  add(['time', 'clube', 'escudo'], 'Pesquisa', 'Escudo e informações de um time de futebol.', '/time Corinthians', async (ctx, a) => {
    const t = await team(a)
    const cap = `⚽ *${t.strTeam}*\n🏟️ ${t.strStadium || '?'}${t.intStadiumCapacity ? ' (' + (+t.intStadiumCapacity).toLocaleString('pt-BR') + ' lugares)' : ''}\n📅 Fundado em ${t.intFormedYear || '?'}\n🏆 ${t.strLeague || ''}\n📍 ${t.strLocation || t.strCountry || ''}${t.strDescriptionPT ? '\n\n' + t.strDescriptionPT.slice(0, 500) + '…' : ''}`
    const logo = t.strBadge || t.strTeamBadge
    if (logo) await ctx.reply.image(await sharp(await buf(logo)).flatten({ background: '#fff' }).resize(600, 600, { fit: 'contain', background: '#fff' }).jpeg().toBuffer(), cap); else await ctx.reply.text(cap)
  })
  add(['proximojogo', 'proximosjogos', 'agenda'], 'Pesquisa', 'Próximos jogos e últimos resultados de um time.', '/proximojogo Palmeiras', async (ctx, a) => {
    const t = await team(a)
    const [nx, ls] = await Promise.all([json(`https://www.thesportsdb.com/api/v1/json/123/eventsnext.php?id=${t.idTeam}`).catch(() => ({})), json(`https://www.thesportsdb.com/api/v1/json/123/eventslast.php?id=${t.idTeam}`).catch(() => ({}))])
    const f = e => new Date(`${e.dateEvent}T${e.strTime || '00:00:00'}Z`).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    const next = (nx.events || []).slice(0, 3).map(e => `• ${f(e)} – *${e.strHomeTeam} x ${e.strAwayTeam}* (${e.strLeague})`)
    const last = (ls.results || []).slice(0, 3).map(e => `• ${e.dateEvent.split('-').reverse().slice(0, 2).join('/')} – ${e.strHomeTeam} *${e.intHomeScore ?? '?'} x ${e.intAwayScore ?? '?'}* ${e.strAwayTeam}`)
    if (!next.length && !last.length) throw E('Não achei jogos desse time agora.')
    await ctx.reply.text(`⚽ *${t.strTeam}*\n\n${next.length ? '*Próximos jogos*\n' + next.join('\n') + '\n\n' : ''}${last.length ? '*Últimos resultados*\n' + last.join('\n') : ''}`)
  })

  // ---------------------------------------------------------------- calculadoras do dia a dia
  add(['porcentagem', 'percentual', 'porcento'], 'Calculadoras', 'Porcentagens: "15% de 200", "30 de 200" (quanto %), "de 50 para 65" (variação).', '/porcentagem 15% de 200', async (ctx, a) => {
    let m
    if ((m = a.match(/([\d.,]+)\s*%\s*(?:de|of)?\s*([\d.,]+)/i))) return ctx.reply.text(`🧮 ${m[1]}% de ${m[2]} = *${(pct(m[1]) * num(m[2]) / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}*`)
    if ((m = a.match(/de\s+([\d.,]+)\s+(?:para|pra|a)\s+([\d.,]+)/i))) { const x = num(m[1]), y = num(m[2]), v = (y - x) / x * 100; return ctx.reply.text(`📈 De ${m[1]} para ${m[2]}: *${v >= 0 ? '+' : ''}${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%*`) }
    if ((m = a.match(/([\d.,]+)\s+(?:de|em|\/)\s+([\d.,]+)/i))) return ctx.reply.text(`🧮 ${m[1]} é *${(num(m[1]) / num(m[2]) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%* de ${m[2]}`)
    throw E('Exemplos: */porcentagem 15% de 200*, */porcentagem 30 de 200*, */porcentagem de 50 para 65*')
  })
  add(['regra3', 'regradetres', 'proporcao'], 'Calculadoras', 'Regra de três: se A está para B, C está para X.', '/regra3 2 10 5', async (ctx, a) => {
    const n = (a.match(/[\d.,]+/g) || []).map(num); if (n.length < 3 || !n[0]) throw E('Use: */regra3 A B C* (se A → B, então C → ?). Ex: */regra3 2 10 5*')
    await ctx.reply.text(`🧮 Se *${n[0]}* → *${n[1]}*\nentão *${n[2]}* → *${(n[1] * n[2] / n[0]).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}*\n\n_(inversa: ${(n[0] * n[1] / n[2]).toLocaleString('pt-BR', { maximumFractionDigits: 4 })})_`)
  })
  add(['juros', 'rendimento', 'investimento'], 'Calculadoras', 'Juros compostos (e simples): valor, taxa ao mês e meses. Aporte mensal opcional.', '/juros 1000 1% 12  ·  /juros 0 1% 120 aporte 300', async (ctx, a) => {
    const n = (a.replace(/aporte.*$/i, '').match(/[\d.,]+%?/g) || []), C = num(n[0] || 0), i = pct(n[1] || 0) / 100, t = Math.round(num(n[2] || 0)), ap = num(a.match(/aporte\s+([\d.,]+)/i)?.[1] || 0)
    if (!t || (!C && !ap)) throw E('Use: */juros VALOR TAXA% MESES* (ex: */juros 1000 1% 12*). Com aporte: */juros 0 0,9% 60 aporte 200*')
    const fv = C * (1 + i) ** t + (i ? ap * (((1 + i) ** t - 1) / i) : ap * t), inv = C + ap * t
    await ctx.reply.text(`💰 *Juros compostos*\nInicial ${brl(C)}${ap ? ` + ${brl(ap)}/mês` : ''} · ${(i * 100).toLocaleString('pt-BR')}% a.m. · ${t} meses\n\nTotal investido: ${brl(inv)}\nJuros ganhos: *${brl(fv - inv)}*\nValor final: *${brl(fv)}*${!ap ? `\n\n_(juros simples daria ${brl(C * (1 + i * t))})_` : ''}`)
  })
  add(['parcelas', 'financiamento', 'emprestimo'], 'Calculadoras', 'Valor da parcela de um financiamento/empréstimo (tabela Price).', '/parcelas 5000 12x 2,5%', async (ctx, a) => {
    const P = num(a.match(/^\s*(?:r\$\s*)?([\d.,]+)/i)?.[1] || 0), n = +(a.match(/(\d+)\s*x/i)?.[1] || a.match(/[\d.,]+/g)?.[1] || 0), i = pct(a.match(/([\d.,]+)\s*%/)?.[1] || 0) / 100
    if (!P || !n) throw E('Use: */parcelas VALOR 12x TAXA%* (ex: */parcelas 5000 12x 2,5%*)')
    const pmt = i ? P * i / (1 - (1 + i) ** -n) : P / n
    await ctx.reply.text(`🏦 *Financiamento*\n${brl(P)} em ${n}x · ${(i * 100).toLocaleString('pt-BR')}% a.m.\n\nParcela: *${brl(pmt)}*\nTotal pago: ${brl(pmt * n)}\nJuros: *${brl(pmt * n - P)}* (${((pmt * n / P - 1) * 100).toFixed(1).replace('.', ',')}% a mais)\nCET anual ≈ ${(((1 + i) ** 12 - 1) * 100).toFixed(1).replace('.', ',')}%`)
  })
  add(['gorjeta', 'taxaservico', 'dividirconta'], 'Calculadoras', 'Calcula gorjeta/taxa de serviço e divide a conta.', '/gorjeta 180 10% 4', async (ctx, a) => {
    const v = num(a.match(/[\d.,]+/)?.[0] || 0), p = a.match(/([\d.,]+)\s*%/) ? pct(a.match(/([\d.,]+)\s*%/)[1]) : 10, ppl = +(a.replace(/[\d.,]+\s*%/, '').match(/[\d.,]+/g)?.[1] || 1)
    if (!v) throw E('Use: */gorjeta VALOR 10% PESSOAS* (ex: */gorjeta 180 10% 4*)')
    const t = v * (1 + p / 100)
    await ctx.reply.text(`🧾 Conta: ${brl(v)}\n💁 Serviço ${p}%: ${brl(v * p / 100)}\n*Total: ${brl(t)}*${ppl > 1 ? `\n👥 Por pessoa (${ppl}): *${brl(t / ppl)}*` : ''}`)
  })
  add(['desconto', 'promocao', 'off'], 'Calculadoras', 'Preço com desconto (ou quanto % foi o desconto).', '/desconto 250 15%  ·  /desconto 250 199', async (ctx, a) => {
    const v = num(a.match(/[\d.,]+/)?.[0] || 0), pm = a.match(/([\d.,]+)\s*%/), x = a.match(/[\d.,]+/g)?.[1]
    if (!v || (!pm && !x)) throw E('Use: */desconto PREÇO 15%* ou */desconto PREÇO_ANTIGO PREÇO_NOVO*')
    if (pm) { const p = pct(pm[1]); return ctx.reply.text(`🏷️ ${brl(v)} com ${p}% off\nVocê economiza ${brl(v * p / 100)}\n*Paga: ${brl(v * (1 - p / 100))}*`) }
    const n = num(x); await ctx.reply.text(`🏷️ De ${brl(v)} por ${brl(n)}\nDesconto de *${((1 - n / v) * 100).toFixed(1).replace('.', ',')}%* (${brl(v - n)})`)
  })
  add(['combustivel', 'alcoolougasolina', 'etanol'], 'Calculadoras', 'Álcool ou gasolina? Compara pelo preço (regra dos 70%).', '/combustivel 3,99 5,89', async (ctx, a) => {
    const [e, g] = (a.match(/[\d.,]+/g) || []).map(num); if (!e || !g) throw E('Use: */combustivel PREÇO_ETANOL PREÇO_GASOLINA* (ex: */combustivel 3,99 5,89*)')
    const r = e / g
    await ctx.reply.text(`⛽ Etanol ${brl(e)} ÷ Gasolina ${brl(g)} = *${(r * 100).toFixed(1).replace('.', ',')}%*\n\n${r < 0.7 ? '✅ *Abasteça com ETANOL* (compensa abaixo de 70%)' : '✅ *Abasteça com GASOLINA*'}\n_Etanol vale a pena até ${brl(g * 0.7)}_`)
  })
  add(['consumo', 'custoviagem', 'gastoviagem'], 'Calculadoras', 'Quanto vai gastar de combustível numa viagem.', '/consumo 450km 12km/l 5,89', async (ctx, a) => {
    const [d, k, p] = (a.match(/[\d.,]+/g) || []).map(num); if (!d || !k) throw E('Use: */consumo DISTÂNCIA_KM KM_POR_LITRO PREÇO* (ex: */consumo 450 12 5,89*)')
    const l = d / k
    await ctx.reply.text(`🚗 ${d} km a ${k} km/l\n⛽ *${l.toFixed(1).replace('.', ',')} litros*${p ? `\n💸 Custo: *${brl(l * p)}* (ida e volta: ${brl(l * p * 2)})` : ''}`)
  })
  add(['horas', 'somarhoras', 'bancodehoras'], 'Calculadoras', 'Soma e subtrai horas (banco de horas, ponto).', '/horas 8:30 + 1:45 - 0:20', async (ctx, a) => {
    const t = [...a.matchAll(/([+-]?)\s*(\d+):(\d{2})/g)]; if (!t.length) throw E('Use: */horas 8:30 + 1:45 - 0:20*')
    const m = t.reduce((s, x) => s + (x[1] === '-' ? -1 : 1) * (+x[2] * 60 + +x[3]), 0), ab = Math.abs(m)
    await ctx.reply.text(`⏱️ Total: *${m < 0 ? '-' : ''}${Math.floor(ab / 60)}:${String(ab % 60).padStart(2, '0')}* (${(m / 60).toFixed(2).replace('.', ',')} h)`)
  })
  add(['diasuteis', 'uteis', 'diastrabalho'], 'Calculadoras', 'Dias úteis entre duas datas (desconta fins de semana e feriados nacionais).', '/diasuteis 01/12/2026 31/12/2026', async (ctx, a) => {
    const ds = a.match(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/g) || []; const A = dt(ds[0] || ''), B = ds[1] ? dt(ds[1]) : nowBR()
    if (!A) throw E('Use: */diasuteis 01/12/2026 31/12/2026*')
    const [x, y] = A < B ? [A, B] : [B, A], fer = new Set()
    for (let yr = x.getFullYear(); yr <= y.getFullYear(); yr++) try { (await json(`https://brasilapi.com.br/api/feriados/v1/${yr}`)).forEach(f => fer.add(f.date)) } catch {}
    let u = 0, total = 0, fe = 0
    for (let d = new Date(x); d <= y; d.setDate(d.getDate() + 1)) { total++; const iso = d.toISOString().slice(0, 10), wd = d.getDay(); if (wd && wd < 6) { if (fer.has(iso)) fe++; else u++ } }
    await ctx.reply.text(`📅 ${x.toLocaleDateString('pt-BR')} → ${y.toLocaleDateString('pt-BR')}\n\n💼 *${u} dias úteis*\n📆 ${total} dias corridos\n🎉 ${fe} feriado(s) em dia de semana`)
  })
  add(['semana', 'semanadoano', 'diadoano'], 'Calculadoras', 'Em que semana do ano estamos (e quanto falta para acabar o ano).', '/semana  ·  /semana 15/08/2026', async (ctx, a) => {
    const d = dt(a) || nowBR(), y0 = new Date(d.getFullYear(), 0, 1), doy = Math.floor((d - y0) / 864e5) + 1
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); const wk = Math.ceil(((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / 864e5 + 1) / 7)
    const days = (d.getFullYear() % 4 === 0 && d.getFullYear() % 100) || d.getFullYear() % 400 === 0 ? 366 : 365
    await ctx.reply.text(`🗓️ ${d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}\n\n📌 Semana *${wk}* do ano\n📍 Dia *${doy}* de ${days}\n⏳ Faltam ${days - doy} dias para o ano acabar (${(doy / days * 100).toFixed(1).replace('.', ',')}% do ano já foi)`)
  })

  // ---------------------------------------------------------------- sorteios
  const listOf = a => a.split(/[,;\n]|\s+e\s+/).map(s => s.trim()).filter(Boolean)
  add(['times', 'separartimes', 'equipes'], 'Diversão', 'Divide pessoas em times aleatórios.', '/times 2 Ana, Bia, Caio, Duda, Edu, Fabi', async (ctx, a) => {
    const n = +(a.match(/^\s*(\d+)/)?.[1] || 2), l = shuffle(listOf(a.replace(/^\s*\d+\s*/, '')))
    if (l.length < n) throw E('Use: */times 2 Ana, Bia, Caio, Duda* (número de times e os nomes)')
    const T = Array.from({ length: n }, () => []); l.forEach((p, i) => T[i % n].push(p))
    await ctx.reply.text('⚽ *Times sorteados*\n\n' + T.map((t, i) => `*Time ${i + 1}*: ${t.join(', ')}`).join('\n'))
  })
  add(['embaralhar', 'ordem', 'misturar'], 'Diversão', 'Embaralha uma lista (ordem aleatória).', '/embaralhar Ana, Bia, Caio, Duda', async (ctx, a) => {
    const l = listOf(quoteOr(ctx, a)); if (l.length < 2) throw E('Mande os itens separados por vírgula.')
    await ctx.reply.text('🔀 *Ordem sorteada*\n\n' + shuffle(l).map((x, i) => `${i + 1}. ${x}`).join('\n'))
  })
  add(['aleatorio', 'numero', 'loteria'], 'Diversão', 'Números aleatórios ou palpites de loteria (megasena, lotofacil, quina).', '/aleatorio 1 100  ·  /aleatorio megasena', async (ctx, a) => {
    const L = { megasena: [6, 60], mega: [6, 60], lotofacil: [15, 25], quina: [5, 80], lotomania: [50, 100], duplasena: [6, 50], timemania: [10, 80] }, k = Object.keys(L).find(x => norm(a).replace(/\s|-/g, '').includes(x))
    const uniq = (q, max, min = 1) => { const s = new Set(); while (s.size < q) s.add(min + Math.floor(Math.random() * (max - min + 1))); return [...s].sort((x, y) => x - y) }
    if (k) return ctx.reply.text(`🍀 *Palpite ${k}*\n\n${uniq(...L[k]).map(n => String(n).padStart(2, '0')).join(' – ')}\n\n_Boa sorte! (é só um sorteio aleatório)_`)
    const n = (a.match(/\d+/g) || []).map(Number); const [min, max] = n.length >= 2 ? [n[0], n[1]] : [1, n[0] || 100], q = Math.min(50, n[2] || 1)
    if (max < min || max - min + 1 < q) throw E('Intervalo inválido. Ex: */aleatorio 1 100*')
    await ctx.reply.text(`🎲 ${q > 1 ? uniq(q, max, min).join(', ') : '*' + (min + Math.floor(Math.random() * (max - min + 1))) + '*'}  _(de ${min} a ${max})_`)
  })
  add(['biscoito', 'sorte', 'biscoitodasorte'], 'Diversão', 'Biscoito da sorte com uma mensagem e números da sorte.', '/biscoito', async ctx => {
    const s = new Set(); while (s.size < 6) s.add(1 + Math.floor(Math.random() * 60))
    await ctx.reply.text(`🥠 _"${pick(BISCOITO)}"_\n\n🍀 Números da sorte: ${[...s].sort((x, y) => x - y).join(' · ')}`)
  })
  add(['tarot', 'cartas', 'taro'], 'Diversão', 'Tiragem de 3 cartas de tarô: passado, presente e futuro (só por diversão).', '/tarot  ·  /tarot amor', async (ctx, a) => {
    const c3 = shuffle(TAROT).slice(0, 3).map(c => [...c, Math.random() < 0.25])
    await ctx.reply.text(`🔮 *Tarô${a ? ' – ' + a : ''}*\n\n` + ['⏪ Passado', '⏺️ Presente', '⏩ Futuro'].map((p, i) => `${p}: *${c3[i][0]}*${c3[i][2] ? ' (invertida)' : ''}\n_${c3[i][2] ? 'cuidado com o excesso ou a falta de: ' : ''}${c3[i][1]}_`).join('\n\n') + '\n\n_✨ Só para diversão!_')
  })
  add(['avaliar', 'nota10', 'rate'], 'Diversão', 'O robô dá uma nota de 0 a 10 para qualquer coisa.', '/avaliar meu corte de cabelo', async (ctx, a) => {
    if (!a) throw E('Avaliar o quê? Ex: */avaliar minha comida*')
    const n = crypto.createHash('md5').update(norm(a) + new Date().toDateString()).digest()[0] % 11
    await ctx.reply.text(`📊 *${a}*: ${'⭐'.repeat(Math.round(n / 2)) || '💀'} *${n}/10*\n${['Hmm… melhor nem comentar 😬', 'Precisa de MUITA melhora 😅', 'Dá pra salvar, eu acho 🤔', 'Meio fraco… 😐', 'Aceitável 🙂', 'Na média, ok 👍', 'Bom! 😊', 'Muito bom! 😎', 'Excelente! 🤩', 'Sensacional! 🔥', 'PERFEITO! 🏆👑'][n]}`)
  })
  add(['roletarussa', 'roleta', 'arriscar'], 'Diversão', 'Roleta russa de brincadeira (1 chance em 6).', '/roletarussa', async ctx => {
    await ctx.reply.text(Math.random() < 1 / 6 ? '💥 *BANG!* Você perdeu! 💀\n_(paga o próximo refri 😂)_' : `🔫 *click…* Você sobreviveu! 😅 ${pick(['Sorte hoje!', 'Ufa!', 'Passa a vez!', 'Escapou por pouco!'])}`)
  })

  // ---------------------------------------------------------------- IA do dia a dia
  const iaCmd = (names, desc, ex, sys, empty) => add(names, 'IA', desc, ex, async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t && empty) throw E(empty)
    await ctx.reply.text(await ai(sys + ' Responda em português do Brasil, formatado para WhatsApp (*negrito*, listas com •), sem introdução.', t || 'surpreenda'))
  }, { ai: true })
  iaCmd(['nomebebe', 'nomesbebe', 'nomedebebe'], 'Ideias de nomes de bebê com significado.', '/nomebebe menina, curto, começa com A', 'Sugira 10 nomes de bebê conforme o pedido, com origem e significado em 1 linha cada.', 'Menino ou menina? Algum estilo? Ex: */nomebebe menino bíblico*')
  iaCmd(['presente', 'presentes', 'oquedar'], 'Ideias de presente para qualquer pessoa e orçamento.', '/presente mãe que gosta de plantas até R$ 100', 'Sugira 8 ideias de presente criativas e possíveis de comprar no Brasil, com faixa de preço, para a pessoa/orçamento descritos.', 'Para quem? Ex: */presente namorado gamer até R$ 200*')
  iaCmd(['desculpa', 'desculpas', 'pedirdesculpa'], 'Escreve uma mensagem de desculpas sincera (ou uma desculpa engraçada).', '/desculpa esqueci o aniversário da minha namorada', 'Escreva 1 mensagem de desculpas sincera e carinhosa pronta para enviar, e depois 1 versão bem-humorada, para a situação.', 'O que aconteceu? Ex: */desculpa cheguei atrasado no encontro*')
  iaCmd(['parabens', 'aniversario2', 'felicitar'], 'Mensagem de parabéns personalizada (aniversário, formatura, conquista).', '/parabens minha mãe, 60 anos, ama viajar', 'Escreva 2 mensagens de parabéns (uma emocionante e uma divertida) personalizadas com os detalhes dados, com emojis, prontas para enviar.', 'Para quem? Ex: */parabens meu amigo João, 30 anos*')
  iaCmd(['zoar', 'zoeira', 'roast'], 'Uma zoeira leve e engraçada (sem ofensa) sobre o tema.', '/zoar meu amigo que sempre chega atrasado', 'Faça 3 zoeiras leves, criativas e engraçadas sobre o tema, SEM ofensas, preconceito ou palavrões. Humor de grupo de amigos.', 'Zoar o quê? Ex: */zoar quem acorda tarde*')
  iaCmd(['emojificar', 'emojis', 'comemoji'], 'Enfeita seu texto com emojis.', '/emojificar bom dia grupo, hoje tem churrasco', 'Reescreva o texto adicionando emojis relevantes e divertidos (sem exagero), mantendo o texto.', 'Mande o texto ou responda uma mensagem com */emojificar*')
  iaCmd(['explica', 'explicar', 'eli5'], 'Explica qualquer assunto de forma simples, como para uma criança.', '/explica como funciona a inflação', 'Explique de forma simples, com analogia do dia a dia, como se fosse para alguém de 12 anos, em até 700 caracteres.', 'O que explicar? Ex: */explica o que é blockchain*')
  iaCmd(['treino', 'academia', 'exercicios'], 'Monta um treino (academia ou em casa).', '/treino em casa sem equipamento, 30 min, iniciante', 'Monte um treino seguro conforme o pedido: aquecimento, exercícios com séries x repetições, descanso e alongamento. Lembre de consultar um profissional se tiver limitações.', 'Que tipo? Ex: */treino peito e tríceps intermediário*')
  iaCmd(['cardapio', 'cardapiosemanal', 'marmita'], 'Cardápio da semana (simples e barato).', '/cardapio semana barata para 2 pessoas', 'Monte um cardápio de 7 dias (almoço e jantar) com comida brasileira simples, e no final uma *lista de compras* agrupada.', null)
  iaCmd(['viagem', 'roteiro', 'turismo'], 'Roteiro de viagem dia a dia.', '/viagem 3 dias em Gramado em julho', 'Monte um roteiro de viagem por dia (manhã, tarde, noite), com dicas de comida, transporte e custo aproximado. Não invente nomes de estabelecimentos.', 'Para onde e quantos dias? Ex: */viagem 4 dias em Salvador*')
  iaCmd(['apelido', 'apelidos', 'nickname'], 'Apelidos criativos para alguém ou para jogo.', '/apelido Gabriel', 'Crie 12 apelidos criativos e carinhosos/engraçados (e alguns nicks para jogos) para o nome ou pessoa descrita.', 'Para quem? Ex: */apelido Fernanda*')
  iaCmd(['acrostico', 'acrostico2'], 'Acróstico com um nome (cada letra começa um verso).', '/acrostico MARIA', 'Escreva um acróstico carinhoso com a palavra/nome pedido: cada verso começa com uma letra, com a letra inicial em *negrito*.', 'Qual nome? Ex: */acrostico LUCAS*')
  iaCmd(['email', 'emailformal', 'carta'], 'Escreve um e-mail/carta formal pronta.', '/email pedir aumento ao meu chefe', 'Escreva um e-mail profissional e educado para a situação: *Assunto*, saudação, corpo objetivo e despedida. Use [colchetes] para dados a preencher.', 'Sobre o quê? Ex: */email cancelar assinatura*')
  iaCmd(['proscontras', 'vantagens', 'devo'], 'Prós e contras de uma decisão.', '/proscontras comprar carro ou usar aplicativo', 'Liste prós e contras equilibrados da decisão, depois uma *conclusão* com o que considerar. Seja prático.', 'Qual decisão? Ex: */proscontras mudar de emprego*')
  iaCmd(['ideias', 'brainstorm', 'ideia'], 'Chuva de ideias para qualquer coisa.', '/ideias nomes para minha loja de doces', 'Dê 12 ideias criativas e variadas para o pedido, numeradas, cada uma com 1 linha.', 'Ideias para o quê? Ex: */ideias festa de aniversário de 7 anos*')
  iaCmd(['entrevista', 'vaga', 'emprego'], 'Perguntas prováveis de entrevista de emprego com dicas de resposta.', '/entrevista vaga de recepcionista', 'Liste as 8 perguntas mais prováveis de entrevista para a vaga e, para cada uma, uma dica curta de como responder bem.', 'Qual vaga? Ex: */entrevista vendedor de loja*')
  iaCmd(['mensagem', 'textopronto', 'escrevapramim'], 'Escreve uma mensagem pronta para qualquer ocasião (condolências, convite, cobrança educada…).', '/mensagem cobrar um cliente de forma educada', 'Escreva 2 versões da mensagem pedida (uma mais formal, uma mais leve), prontas para enviar no WhatsApp.', 'Para qual ocasião? Ex: */mensagem convidar para o chá de bebê*')
  add(['resumirlink', 'resumosite', 'lerlink'], 'IA', 'Resume uma notícia ou página da internet a partir do link.', '/resumirlink https://...', async (ctx, a) => {
    const u = quoteOr(ctx, a).match(/https?:\/\/\S+/)?.[0]; if (!u) throw E('Mande o link. Ex: */resumirlink https://g1.globo.com/...*')
    const r = await get(u, 20000).catch(() => null); if (!r?.ok) throw E('Não consegui abrir esse link.')
    const html = (await r.text()).slice(0, 600_000)
    const title = html.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() || ''
    const text = html.replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim()
    if (text.length < 200) throw E('Essa página não tem texto que eu consiga ler.')
    await ctx.reply.text(`📰 *${title.slice(0, 120)}*\n\n` + await ai('Resuma a página em português do Brasil: 1 frase principal em *negrito* e depois 5 tópicos com •. No fim, 1 linha com "🔍 Ponto de atenção" se houver algo importante (opinião, propaganda, dado duvidoso).', text.slice(0, 12000)))
  }, { ai: true })
  add(['legendainsta', 'legendafoto', 'caption'], 'IA', 'Cria legendas para o post (pode mandar a foto!).', '/legendainsta foto na praia com amigos  ·  mande a foto com /legendainsta', async (ctx, a) => {
    const sys = 'Crie 5 legendas curtas para Instagram (estilos variados: engraçada, inspiradora, romântica/afetiva, minimalista, com trocadilho), com emojis e 3 hashtags cada. Numere.'
    const img = [ctx.media, ctx.quoted].find(x => x && ['image', 'sticker'].includes(x.kind))
    if (img && c.studio.dsKey?.()) { try { const d = await c.studio.see(await img.download(), 'Descreva esta foto em 2 frases (pessoas, lugar, clima).'); return ctx.reply.text(await ai(sys, `Foto: ${d}\nContexto: ${a || ''}`)) } catch {} }
    if (!a) throw E('Descreva o post ou mande a foto. Ex: */legendainsta pôr do sol na praia*')
    await ctx.reply.text(await ai(sys, a))
  }, { ai: true })
}
