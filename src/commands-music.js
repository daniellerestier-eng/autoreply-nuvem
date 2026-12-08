// 50 comandos de MUSICA: catalogo (Deezer/iTunes/MusicBrainz), letras (LRCLIB), radios, teoria musical,
// estudio de audio (ffmpeg) e jogos/IA.
import sharp from 'sharp'
import { ffmpeg } from './media/ffmpeg.js'
import { E, get, json, buf, pick, shuffle, esc, FONT, quoteOr, norm, wrap, mmss, extOf, voice, synth, probe, pcm } from './cmdkit.js'

const CAT = 'Música', STUDIO = 'Estúdio de áudio', THEORY = 'Teoria musical'
const dz = async p => { const j = await json('https://api.deezer.com' + p); if (j?.error) throw E('Não achei no catálogo de músicas.'); return j }
const fans = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' mi' : n >= 1e3 ? Math.round(n / 1e3) + ' mil' : String(n)
const ano = d => String(d || '').slice(0, 4)
async function artistOf(q) { const r = (await dz(`/search/artist?q=${encodeURIComponent(q)}&limit=1`)).data?.[0]; if (!r) throw E(`Não achei o artista "${q}".`); return r }
async function trackOf(q) {
  const l = ((await dz(`/search?q=${encodeURIComponent(q)}&limit=15`)).data || []).filter(t => t.readable !== false)
  if (!l.length) throw E(`Não achei a música "${q}".`)
  // a mais popular entre as que batem com o titulo pedido (evita covers/versoes)
  const nq = norm(q), exact = l.filter(t => nq.includes(norm(t.title_short || t.title)) || norm(t.title_short || t.title).includes(nq))
  return (exact.length ? exact : l).sort((a, b) => (b.rank || 0) - (a.rank || 0))[0]
}
async function lyricsOf(q, synced) {
  // 1) descobre a musica certa (mais popular) no Deezer e pede a letra exata; 2) busca livre
  const t = await trackOf(q).catch(() => null)
  if (t) { const g = await json(`https://lrclib.net/api/get?track_name=${encodeURIComponent(t.title_short || t.title)}&artist_name=${encodeURIComponent(t.artist.name)}`, 15000).catch(() => null); if (g?.plainLyrics && (!synced || g.syncedLyrics)) return g }
  const l = await json(`https://lrclib.net/api/search?q=${encodeURIComponent(t ? `${t.title_short} ${t.artist.name}` : q)}`, 15000).catch(() => [])
  const ok = (Array.isArray(l) ? l : []).filter(x => x.plainLyrics && !x.instrumental)
  return (synced && ok.find(x => x.syncedLyrics)) || ok[0] || null
}

// ------------------------------------------------------------------ teoria musical
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E', 'E#': 'F', 'B#': 'C' }
const PT = { do: 'C', re: 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B' }
const PTN = { C: 'Dó', 'C#': 'Dó#', D: 'Ré', 'D#': 'Ré#', E: 'Mi', F: 'Fá', 'F#': 'Fá#', G: 'Sol', 'G#': 'Sol#', A: 'Lá', 'A#': 'Lá#', B: 'Si' }
/** "C#", "Bb", "Lá", "sol#" -> indice 0..11 */
function noteIdx(s) {
  s = String(s || '').trim(); const n = norm(s).replace('♯', '#').replace('♭', 'b')
  const pt = n.match(/^(do|re|mi|fa|sol|la|si)([#b]?)/); let k = pt ? PT[pt[1]] + (pt[2] || '') : s[0]?.toUpperCase() + (s.slice(1).match(/^[#b♯♭]/)?.[0] || '').replace('♯', '#').replace('♭', 'b')
  k = FLAT[k] || k; const i = NOTES.indexOf(k); return i
}
const CHORDS = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], '7M': [0, 4, 7, 11], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m7M: [0, 3, 7, 11], dim: [0, 3, 6], '°': [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], 'ø': [0, 3, 6, 10], aug: [0, 4, 8], '+': [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], sus: [0, 5, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 9: [0, 4, 7, 10, 14], add9: [0, 4, 7, 14], m9: [0, 3, 7, 10, 14], '7M9': [0, 4, 7, 11, 14], 11: [0, 4, 7, 10, 14, 17], 13: [0, 4, 7, 10, 14, 21], '7(9)': [0, 4, 7, 10, 14], 5: [0, 7] }
const CHNAME = { '': 'maior', m: 'menor', 7: 'com sétima', '7M': 'com sétima maior', maj7: 'com sétima maior', m7: 'menor com sétima', dim: 'diminuto', '°': 'diminuto', dim7: 'diminuto com sétima', m7b5: 'meio-diminuto', 'ø': 'meio-diminuto', aug: 'aumentado', '+': 'aumentado', sus2: 'suspenso 2ª', sus4: 'suspenso 4ª', sus: 'suspenso 4ª', 6: 'com sexta', m6: 'menor com sexta', 9: 'com nona', add9: 'com nona adicionada', m9: 'menor com nona', 5: 'power chord' }
const SCALES = { maior: [0, 2, 4, 5, 7, 9, 11], menor: [0, 2, 3, 5, 7, 8, 10], 'pentatonica maior': [0, 2, 4, 7, 9], 'pentatonica menor': [0, 3, 5, 7, 10], pentatonica: [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10], harmonica: [0, 2, 3, 5, 7, 8, 11], melodica: [0, 2, 3, 5, 7, 9, 11], dorica: [0, 2, 3, 5, 7, 9, 10], frigia: [0, 1, 3, 5, 7, 8, 10], lidia: [0, 2, 4, 6, 7, 9, 11], mixolidia: [0, 2, 4, 5, 7, 9, 10], locria: [0, 1, 3, 5, 6, 8, 10], cromatica: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
const INTERVALS = ['uníssono', '2ª menor', '2ª maior', '3ª menor', '3ª maior', '4ª justa', 'trítono', '5ª justa', '6ª menor', '6ª maior', '7ª menor', '7ª maior', 'oitava']
const freq = midi => 440 * 2 ** ((midi - 69) / 12)
const CHORD_RE = /^([A-G][#b]?)((?:m(?!aj)|maj7|7M|dim7?|aug|sus[24]?|add9|m7b5|[°ø+]|\d+|\(\d+\)|M)*)(\/([A-G][#b]?))?$/
function parseChord(t) { const m = String(t).trim().match(CHORD_RE); if (!m) return null; const root = noteIdx(m[1]); const q = m[2]; const f = CHORDS[q] ?? CHORDS[q.replace(/\((\d+)\)/, '$1')] ?? null; return root < 0 ? null : { root, q, f, bass: m[4] ? noteIdx(m[4]) : null } }
const chordName = (r, q) => NOTES[r] + q
function transposeText(text, n, flats) {
  const names = flats ? ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] : NOTES
  return text.replace(/\S+/g, tok => { const c = tok.match(CHORD_RE); if (!c) return tok; const r = noteIdx(c[1]); if (r < 0) return tok; const out = names[(r + n + 120) % 12] + c[2]; return c[4] ? out + '/' + names[(noteIdx(c[4]) + n + 120) % 12] : out })
}
/** soma de senoides com decaimento (som de "piano" simples) */
const pluck = (fs, secs = 3, gap = 0) => fs.map((f, i) => `if(gte(t,${(i * gap).toFixed(3)}),(${(0.6 / Math.sqrt(fs.length)).toFixed(3)})*(sin(2*PI*${f.toFixed(2)}*t)+0.3*sin(4*PI*${f.toFixed(2)}*t))*exp(-1.6*(t-${(i * gap).toFixed(3)})),0)`).join('+') || '0'

let HITS = null
/** Sucessos do Brasil (playlist Top Brasil do Deezer), cache de 6 h; reserva: ranking mundial. */
async function hits() {
  if (HITS && HITS.at > Date.now() - 6 * 3600e3) return HITS.l
  let l = []
  try { const p = (await dz('/search/playlist?q=top%20brasil&limit=10')).data?.find(x => /^top brasil$/i.test(x.title.trim())); if (p) l = (await dz(`/playlist/${p.id}/tracks?limit=100`)).data || [] } catch {}
  if (l.length < 20) l = (await dz('/chart/0/tracks?limit=100')).data
  HITS = { at: Date.now(), l: l.filter(t => t.preview) }; return HITS.l
}

export function addMusic(add, c) {
  const ai = (s, u) => c.studio.text(c.ai, s, u)
  const sendTrack = async (ctx, t, extra = '') => {
    const cap = `🎵 *${t.title}*\n👤 ${t.artist?.name || ''}\n💿 ${t.album?.title || ''}${t.duration ? '\n⏱️ ' + mmss(t.duration) : ''}${extra}\n🔗 ${t.link}`
    const cover = t.album?.cover_xl || t.album?.cover_big
    if (cover) await ctx.reply.image(await sharp(await buf(cover)).resize(720).jpeg({ quality: 88 }).toBuffer(), cap).catch(() => ctx.reply.text(cap)); else await ctx.reply.text(cap)
    if (t.preview) await ctx.reply.audio(await voice(await buf(t.preview), 'mp3', 'afade=t=out:st=27:d=3'))
  }
  const media = async (ctx, how) => { const x = await c.need(ctx, ['audio', 'video', 'document'], how); return { ...x, ext: x.kind === 'document' ? (x.fileName?.split('.').pop() || 'mp3') : extOf(x) } }

  // ---------------------------------------------------------------- catalogo
  add(['top', 'paradas', 'hits', 'top10'], CAT, 'As músicas mais tocadas agora (Brasil ou mundo).', '/top  ·  /top mundo', async (ctx, a) => {
    let l = null, t = '🇧🇷 Top Brasil'
    if (!/mundo|global|world/i.test(a)) { const p = (await dz('/search/playlist?q=top%20brasil&limit=10')).data?.find(x => /^top brasil$/i.test(x.title.trim())); if (p) l = (await dz(`/playlist/${p.id}/tracks?limit=15`)).data }
    if (!l?.length) { l = (await dz('/chart/0/tracks?limit=15')).data; t = '🌍 Top Mundo' }
    await ctx.reply.text(`🔥 *${t}*\n\n` + l.map((x, i) => `${i + 1}. *${x.title_short || x.title}* – ${x.artist.name}`).join('\n') + '\n\n_Ouça a prévia: /tocar nome da música_')
  })
  add(['artista', 'cantor', 'cantora', 'banda'], CAT, 'Foto, fãs e maiores sucessos de um artista.', '/artista Anitta', async (ctx, a) => {
    if (!a) throw E('Qual artista? Ex: */artista Jorge e Mateus*')
    const r = await artistOf(a), [full, top] = await Promise.all([dz('/artist/' + r.id), dz(`/artist/${r.id}/top?limit=5`)])
    const cap = `🎤 *${full.name}*\n❤️ ${fans(full.nb_fan)} fãs no Deezer\n💿 ${full.nb_album} álbuns\n\n*Sucessos:*\n` + top.data.map((t, i) => `${i + 1}. ${t.title_short}`).join('\n') + `\n\n🔗 ${full.link}`
    await ctx.reply.image(await sharp(await buf(full.picture_xl)).resize(720).jpeg({ quality: 88 }).toBuffer(), cap).catch(() => ctx.reply.text(cap))
  })
  add(['album', 'disco', 'cd'], CAT, 'Capa e faixas de um álbum.', '/album Tropicália', async (ctx, a) => {
    if (!a) throw E('Qual álbum? Ex: */album acústico ao vivo*')
    const s = (await dz(`/search/album?q=${encodeURIComponent(a)}&limit=1`)).data?.[0]; if (!s) throw E('Não achei esse álbum.')
    const al = await dz('/album/' + s.id)
    const cap = `💿 *${al.title}*\n👤 ${al.artist.name}\n📅 ${al.release_date?.split('-').reverse().join('/') || ''}${al.label ? ' · ' + al.label : ''}\n⏱️ ${mmss(al.duration)} · ${al.nb_tracks} faixas\n\n` + al.tracks.data.slice(0, 25).map((t, i) => `${i + 1}. ${t.title_short} (${mmss(t.duration)})`).join('\n') + `\n\n🔗 ${al.link}`
    await ctx.reply.image(await sharp(await buf(al.cover_xl)).resize(720).jpeg({ quality: 88 }).toBuffer(), cap.slice(0, 1000)).catch(() => ctx.reply.text(cap))
  })
  add(['discografia', 'albuns', 'discos'], CAT, 'Lista de álbuns de um artista, do mais novo ao mais antigo.', '/discografia Legião Urbana', async (ctx, a) => {
    if (!a) throw E('De quem? Ex: */discografia Marília Mendonça*')
    const r = await artistOf(a), l = (await dz(`/artist/${r.id}/albums?limit=100`)).data
    const seen = new Set(), al = l.filter(x => x.record_type === 'album' && !seen.has(norm(x.title)) && seen.add(norm(x.title))).sort((x, y) => (y.release_date || '').localeCompare(x.release_date || ''))
    await ctx.reply.text(`💿 *Discografia – ${r.name}*\n\n` + (al.length ? al : l).slice(0, 40).map(x => `• ${ano(x.release_date)} – ${x.title}`).join('\n'))
  })
  add(['parecidos', 'similares', 'relacionados'], CAT, 'Artistas parecidos (para descobrir músicas novas).', '/parecidos Henrique e Juliano', async (ctx, a) => {
    if (!a) throw E('Parecidos com quem? Ex: */parecidos Coldplay*')
    const r = await artistOf(a), l = (await dz(`/artist/${r.id}/related?limit=12`)).data
    if (!l?.length) throw E('Não achei artistas parecidos.')
    await ctx.reply.text(`🎧 *Quem curte ${r.name} também ouve:*\n\n` + l.map(x => `• *${x.name}* – ${fans(x.nb_fan)} fãs`).join('\n'))
  })
  add(['capa', 'capamusica', 'artwork'], CAT, 'Capa do álbum em alta resolução.', '/capa Thriller Michael Jackson', async (ctx, a) => {
    if (!a) throw E('De qual música ou álbum? Ex: */capa bohemian rhapsody*')
    const t = await trackOf(a)
    await ctx.reply.image(await buf(t.album.cover_xl), `💿 ${t.album.title} – ${t.artist.name}`)
  })
  add(['musicasde', 'sucessos', 'topartista'], CAT, 'As 10 músicas mais tocadas de um artista.', '/musicasde Ivete Sangalo', async (ctx, a) => {
    if (!a) throw E('De quem? Ex: */musicasde Zé Neto e Cristiano*')
    const r = await artistOf(a), l = (await dz(`/artist/${r.id}/top?limit=10`)).data
    await ctx.reply.text(`🏆 *Top 10 – ${r.name}*\n\n` + l.map((t, i) => `${i + 1}. *${t.title_short}* (${mmss(t.duration)})`).join('\n'))
  })
  add(['lancamentos', 'novidades', 'novasmusicas'], CAT, 'Álbuns e singles lançados agora.', '/lancamentos', async ctx => {
    let l = (await dz('/editorial/0/releases?limit=15')).data, t = '🆕 *Lançamentos*'
    if (!l?.length) { l = (await dz('/chart/0/albums?limit=15')).data; t = '💿 *Álbuns em alta*' }
    await ctx.reply.text(t + '\n\n' + l.map(x => `• *${x.title}* – ${x.artist?.name || ''} ${x.release_date ? '(' + x.release_date.split('-').reverse().slice(0, 2).join('/') + ')' : ''}`).join('\n'))
  })
  add(['radioartista', 'mixartista', 'estilode'], CAT, 'Uma seleção de músicas no estilo de um artista (rádio do artista).', '/radioartista Gusttavo Lima', async (ctx, a) => {
    if (!a) throw E('De quem? Ex: */radioartista Djavan*')
    const r = await artistOf(a), l = (await dz(`/artist/${r.id}/radio?limit=15`)).data
    await ctx.reply.text(`📻 *Rádio ${r.name}*\n\n` + l.map((t, i) => `${i + 1}. ${t.title_short} – ${t.artist.name}`).join('\n'))
  })
  add(['playlists', 'buscarplaylist'], CAT, 'Procura playlists prontas no Deezer.', '/playlists churrasco', async (ctx, a) => {
    if (!a) throw E('Sobre o quê? Ex: */playlists academia*')
    const l = (await dz(`/search/playlist?q=${encodeURIComponent(a)}&limit=8`)).data
    if (!l.length) throw E('Não achei playlists.')
    await ctx.reply.text(`🎶 *Playlists: ${a}*\n\n` + l.map(p => `• *${p.title}* (${p.nb_tracks} músicas)\n  ${p.link}`).join('\n'))
  })
  add(['versus', 'vs', 'comparar'], CAT, 'Compara dois artistas (fãs e álbuns).', '/versus Anitta x Ludmilla', async (ctx, a) => {
    const [x, y] = a.split(/\s+(?:x|vs|versus|contra|e)\s+|\s*[,|]\s*/i).map(s => s.trim()).filter(Boolean)
    if (!y) throw E('Use: */versus Artista 1 x Artista 2*')
    const [A, B] = await Promise.all([artistOf(x), artistOf(y)]), [fa, fb] = await Promise.all([dz('/artist/' + A.id), dz('/artist/' + B.id)])
    const w = fa.nb_fan === fb.nb_fan ? '🤝 Empate!' : `🏆 *${fa.nb_fan > fb.nb_fan ? fa.name : fb.name}* tem mais fãs`
    await ctx.reply.text(`⚔️ *${fa.name}* vs *${fb.name}*\n\n❤️ Fãs: ${fans(fa.nb_fan)} × ${fans(fb.nb_fan)}\n💿 Álbuns: ${fa.nb_album} × ${fb.nb_album}\n\n${w}`)
  })
  add(['sortearmusica', 'musicaaleatoria', 'surpresa'], CAT, 'Sorteia uma música do momento e toca a prévia.', '/sortearmusica', async ctx => {
    await sendTrack(ctx, pick(await hits()))
  }, { heavy: true })
  add(['faixa', 'infomusica', 'musicainfo'], CAT, 'Ficha técnica de uma música: BPM, lançamento, popularidade.', '/faixa Evidências', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */faixa Asa Branca*')
    const s = await trackOf(a), t = await dz('/track/' + s.id)
    await ctx.reply.text(`🎼 *${t.title}*\n👤 ${(t.contributors || [t.artist]).map(x => x.name).join(', ')}\n💿 ${t.album.title}\n📅 ${t.release_date?.split('-').reverse().join('/') || '?'}\n⏱️ ${mmss(t.duration)}${t.bpm ? '\n🥁 ' + Math.round(t.bpm) + ' BPM' : ''}\n📈 Popularidade: ${Math.round(t.rank / 10000)}/100${t.explicit_lyrics ? '\n🔞 Letra explícita' : ''}\n🔗 ${t.link}`)
  })
  add(['links', 'ondeouvir', 'streaming'], CAT, 'Links da música no Spotify, YouTube, Deezer e Apple Music.', '/links Garota de Ipanema', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */links Tempo Perdido*')
    const t = await trackOf(a), q = encodeURIComponent(`${t.title} ${t.artist.name}`)
    const it = await json(`https://itunes.apple.com/search?media=music&country=BR&limit=1&term=${q}`).catch(() => null)
    await ctx.reply.text(`🎵 *${t.title}* – ${t.artist.name}\n\n🟢 Spotify: https://open.spotify.com/search/${q}\n🔴 YouTube: https://www.youtube.com/results?search_query=${q}\n🟣 Deezer: ${t.link}${it?.results?.[0]?.trackViewUrl ? '\n🍎 Apple Music: ' + it.results[0].trackViewUrl.split('?')[0] : ''}`)
  })
  add(['origem', 'biografia', 'bio2'], CAT, 'De onde é o artista e desde quando (MusicBrainz).', '/origem Sepultura', async (ctx, a) => {
    if (!a) throw E('De quem? Ex: */origem Raça Negra*')
    const r = (await json(`https://musicbrainz.org/ws/2/artist?query=${encodeURIComponent(a)}&fmt=json&limit=1`)).artists?.[0]
    if (!r) throw E('Não achei esse artista.')
    const T = { Person: 'Artista solo', Group: 'Grupo/banda', Orchestra: 'Orquestra', Choir: 'Coral', Duo: 'Dupla' }
    await ctx.reply.text(`📜 *${r.name}*${r.disambiguation ? ' _(' + r.disambiguation + ')_' : ''}\n👥 ${T[r.type] || r.type || '?'}\n📍 ${r.area?.name || r.country || '?'}${r['begin-area']?.name && r['begin-area'].name !== r.area?.name ? ' (' + r['begin-area'].name + ')' : ''}\n📅 Desde ${r['life-span']?.begin?.split('-').reverse().join('/') || '?'}${r['life-span']?.ended ? ' até ' + (r['life-span'].end || '?').split('-').reverse().join('/') : ''}${r.tags?.length ? '\n🏷️ ' + r.tags.sort((x, y) => y.count - x.count).slice(0, 6).map(t => t.name).join(', ') : ''}`)
  })
  add(['podcast', 'podcasts'], CAT, 'Procura podcasts (com link para ouvir).', '/podcast nerdcast', async (ctx, a) => {
    if (!a) throw E('Qual podcast? Ex: */podcast flow*')
    const l = (await json(`https://itunes.apple.com/search?media=podcast&country=BR&limit=5&term=${encodeURIComponent(a)}`)).results
    if (!l.length) throw E('Não achei podcasts.')
    await ctx.reply.text('🎙️ *Podcasts*\n\n' + l.map(p => `• *${p.collectionName}*\n  ${p.artistName} · ${p.trackCount} episódios · ${p.primaryGenreName}\n  ${p.collectionViewUrl.split('?')[0]}`).join('\n\n'))
  })

  // ---------------------------------------------------------------- letras
  add(['letrasync', 'lrc', 'letratempo'], CAT, 'Letra com o tempo de cada verso (para cantar junto).', '/letrasync Evidências', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */letrasync Ainda Bem*')
    const r = await lyricsOf(a, true); if (!r) throw E('Não achei a letra dessa música.')
    const body = r.syncedLyrics ? r.syncedLyrics.replace(/\[(\d+):(\d+)\.\d+\]/g, '`$1:$2`') : r.plainLyrics
    await ctx.reply.text(`🎤 *${r.trackName}* – ${r.artistName}\n\n${body.slice(0, 3500)}`)
  })
  add(['traduzirletra', 'letratraduzida', 'traducao'], CAT, 'Letra de uma música traduzida para o português.', '/traduzirletra Imagine John Lennon', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */traduzirletra Yellow Coldplay*')
    const r = await lyricsOf(a); if (!r) throw E('Não achei a letra dessa música.')
    const t = await ai('Traduza a letra de música para português do Brasil, verso por verso, mantendo as estrofes. Só a tradução.', r.plainLyrics.slice(0, 3500))
    await ctx.reply.text(`🌎 *${r.trackName}* – ${r.artistName}\n\n${t}`)
  }, { ai: true })
  add(['sobremusica', 'significadomusica', 'explicamusica'], CAT, 'A IA explica o significado e a história de uma música.', '/sobremusica Faroeste Caboclo', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */sobremusica Construção Chico Buarque*')
    const r = await lyricsOf(a)
    await ctx.reply.text('📖 ' + await ai('Você é um crítico musical brasileiro. Explique o significado da música (tema, contexto, curiosidades) em até 1200 caracteres, formato WhatsApp, com título em *negrito*. Se não tiver certeza de algum fato, não invente.', `Música: ${a}${r ? `\nArtista: ${r.artistName}\nLetra:\n${r.plainLyrics.slice(0, 2500)}` : ''}`))
  }, { ai: true })
  add(['qualmusica', 'quemcanta', 'achamusica'], CAT, 'Descobre a música por um trecho da letra.', '/qualmusica eu entro em parafuso', async (ctx, a) => {
    const t = quoteOr(ctx, a); if (!t) throw E('Mande um trecho da letra. Ex: */qualmusica quando eu digo que deixei de te amar*')
    const l = await json(`https://lrclib.net/api/search?q=${encodeURIComponent(t)}`).catch(() => [])
    const hit = l.find(x => norm(x.plainLyrics || '').includes(norm(t).slice(0, 40)))
    if (hit) return ctx.reply.text(`🎯 *${hit.trackName}* – ${hit.artistName}${hit.albumName ? '\n💿 ' + hit.albumName : ''}\n\n_Ouça: /tocar ${hit.trackName} ${hit.artistName}_`)
    const g = await ai('Identifique a música brasileira ou internacional pelo trecho de letra. Responda só "Música – Artista" (até 3 possibilidades, uma por linha). Se não souber, diga "não sei".', t)
    await ctx.reply.text('🤔 *Pode ser:*\n' + g + '\n\n_Confirme com /tocar nome da música_')
  }, { ai: true })
  add(['trecholetra', 'versoaleatorio', 'estrofe'], CAT, 'Um trecho aleatório da letra de uma música.', '/trecholetra Tempo Perdido', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */trecholetra Pais e Filhos*')
    const r = await lyricsOf(a); if (!r) throw E('Não achei a letra.')
    const st = r.plainLyrics.split(/\n\s*\n/).filter(s => s.trim().split('\n').length >= 2)
    await ctx.reply.text(`🎶 _${(pick(st.length ? st : [r.plainLyrics]).trim().split('\n').slice(0, 6).join('\n'))}_\n\n— *${r.trackName}*, ${r.artistName}`)
  })
  add(['letraimagem', 'cardletra', 'letrapost'], CAT, 'Transforma um trecho de música num post bonito com a capa do álbum.', '/letraimagem Evidências', async (ctx, a) => {
    if (!a) throw E('Qual música? Ex: */letraimagem Lança Perfume*')
    const [r, t] = await Promise.all([lyricsOf(a), trackOf(a).catch(() => null)]); if (!r) throw E('Não achei a letra.')
    const st = r.plainLyrics.split(/\n\s*\n/).map(s => s.trim().split('\n').slice(0, 4)).filter(s => s.length >= 2), lines = pick(st.length ? st : [r.plainLyrics.split('\n').slice(0, 4)])
    const bg = t?.album?.cover_xl ? await sharp(await buf(t.album.cover_xl)).resize(1080, 1080).blur(30).modulate({ brightness: 0.55 }).png().toBuffer() : await sharp({ create: { width: 1080, height: 1080, channels: 3, background: '#2b1055' } }).png().toBuffer()
    const ls = lines.flatMap(l => wrap(l, 26)).slice(0, 8), y0 = 540 - ls.length * 38
    const svg = `<svg width="1080" height="1080" xmlns="http://www.w3.org/2000/svg">${ls.map((l, i) => `<text x="540" y="${y0 + i * 80}" font-family="${FONT}" font-size="58" font-weight="bold" text-anchor="middle" fill="#fff">${esc(l)}</text>`).join('')}<text x="540" y="980" font-family="${FONT}" font-size="34" text-anchor="middle" fill="#fff" opacity=".85">${esc(r.trackName + ' — ' + r.artistName)}</text></svg>`
    await ctx.reply.image(await sharp(bg).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 90 }).toBuffer())
  }, { heavy: true })

  // ---------------------------------------------------------------- radios
  const radios = async (a, limit = 8) => {
    const world = /mundo|global/i.test(a), q = a.replace(/mundo|global/i, '').trim()
    const base = 'https://de1.api.radio-browser.info/json/stations/search?hidebroken=true&order=clickcount&reverse=true&limit=' + limit + (world ? '' : '&countrycode=BR')
    let l = q ? await json(base + '&tag=' + encodeURIComponent(norm(q))) : await json(base)
    if (q && !l.length) l = await json(base + '&name=' + encodeURIComponent(q))
    return l
  }
  add(['radios', 'radioonline', 'fm'], CAT, 'Rádios online por estilo ou nome (com link para ouvir).', '/radios sertanejo  ·  /radios jovem pan', async (ctx, a) => {
    const l = await radios(a); if (!l.length) throw E('Não achei rádios. Tente outro estilo: sertanejo, rock, gospel, pagode, jazz…')
    await ctx.reply.text('📻 *Rádios online*\n\n' + l.map(r => `• *${r.name.trim()}*${r.state ? ' – ' + r.state : ''}\n  ${r.tags?.split(',').slice(0, 3).join(', ') || ''} ${r.bitrate ? '· ' + r.bitrate + 'kbps' : ''}\n  ${r.url_resolved}`).join('\n\n') + '\n\n_Ouça um pedaço aqui: /ouvirradio nome_')
  })
  add(['ouvirradio', 'escutarradio', 'aovivo'], CAT, 'Grava 20 segundos de uma rádio AO VIVO e manda como áudio.', '/ouvirradio jovem pan', async (ctx, a) => {
    if (!a) throw E('Qual rádio? Ex: */ouvirradio band fm*')
    const l = await radios(a, 5); if (!l.length) throw E('Não achei essa rádio.')
    let last
    for (const r of l.filter(x => !/\.m3u8|\.pls|\.m3u(\?|$)/i.test(x.url_resolved)).slice(0, 3)) {
      try {
        // baixa ~20 s do stream pelo Node (o ffmpeg embutido nao abre https) e converte
        const ctl = new AbortController(), res = await fetch(r.url_resolved, { headers: { 'User-Agent': 'AutoReplyBot/3.0', 'Icy-MetaData': '0' }, signal: ctl.signal })
        if (!res.ok || !res.body) throw new Error('HTTP ' + res.status)
        const want = Math.max(160_000, ((r.bitrate || 64) * 1000 / 8) * 22), chunks = []; let got = 0; const t0 = Date.now()
        for await (const ch of res.body) { chunks.push(ch); got += ch.length; if (got >= want || Date.now() - t0 > 30_000) break }
        ctl.abort()
        const ext = /aac|mp4/i.test(r.codec || res.headers.get('content-type') || '') ? 'aac' : /ogg|opus/i.test(r.codec || '') ? 'ogg' : 'mp3'
        const out = await ffmpeg([{ buf: Buffer.concat(chunks), ext }], ['-i', '{in0}', '-t', '20', '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '48k', '{out}'], 'ogg', 45_000)
        if (out.length < 8000) throw new Error('sem áudio')
        await ctx.reply.text(`📻 *${r.name.trim()}* – ao vivo agora\n🔗 ${r.url_resolved}`); return ctx.reply.audio(out)
      } catch (e) { last = e }
    }
    throw E('A rádio não respondeu agora (' + (last?.message || '').slice(0, 40) + '). Tente outra.')
  }, { heavy: true })

  // ---------------------------------------------------------------- teoria musical
  add(['acorde', 'acordes', 'chord'], THEORY, 'Notas de um acorde + o som dele.', '/acorde Am7  ·  /acorde G/B', async (ctx, a) => {
    const ch = parseChord(a.trim().split(/\s+/)[0] || ''); if (!ch || !ch.f) throw E('Mande o acorde. Ex: */acorde C*, */acorde F#m7*, */acorde Bb7M*')
    const notes = ch.f.map(i => NOTES[(ch.root + i) % 12]), bass = ch.bass != null ? NOTES[ch.bass] : null
    await ctx.reply.text(`🎸 *${a.trim().split(/\s+/)[0]}* – ${PTN[NOTES[ch.root]]} ${CHNAME[ch.q] || ch.q}\n\nNotas: *${notes.join(' – ')}*\n(${notes.map(n => PTN[n]).join(', ')})${bass ? `\nBaixo: *${bass}* (${PTN[bass]})` : ''}`)
    const midis = ch.f.map(i => 48 + ch.root + i); if (ch.bass != null) midis.unshift(36 + ch.bass)
    await ctx.reply.audio(await synth(pluck(midis.map(freq), 3, 0.07), 3.2))
  })
  add(['escala', 'escalas', 'scale'], THEORY, 'Notas de uma escala (maior, menor, pentatônica, blues, modos…).', '/escala A pentatonica menor', async (ctx, a) => {
    const [n, ...rest] = a.trim().split(/\s+/), r = noteIdx(n || ''), name = norm(rest.join(' ')) || 'maior'
    const k = Object.keys(SCALES).find(s => s === name) || Object.keys(SCALES).find(s => s.startsWith(name) || name.startsWith(s))
    if (r < 0 || !k) throw E('Ex: */escala C maior*, */escala E pentatonica menor*, */escala D dorica*\nEscalas: ' + Object.keys(SCALES).join(', '))
    const notes = SCALES[k].map(i => NOTES[(r + i) % 12])
    await ctx.reply.text(`🎼 *Escala de ${NOTES[r]} ${k}*\n\n${notes.join(' – ')}\n(${notes.map(x => PTN[x]).join(', ')})`)
    await ctx.reply.audio(await synth(pluck([...SCALES[k], 12].map(i => freq(60 + r + i)), (SCALES[k].length + 1) * 0.35 + 1.2, 0.35), (SCALES[k].length + 1) * 0.35 + 1.4))
  })
  add(['transpor', 'transpose', 'mudartom'], THEORY, 'Muda o tom de uma cifra (acordes) em semitons.', '/transpor +2 C G Am F  ·  responda uma cifra com /transpor -1', async (ctx, a) => {
    const m = String(a).match(/^\s*([+-]?\d+)\s*([\s\S]*)$/); if (!m) throw E('Use: */transpor +2 C G Am F* (ou responda uma cifra com */transpor -1*)')
    const txt = m[2] || (ctx.quoted?.kind === 'text' ? ctx.quoted.text : ''); if (!txt.trim()) throw E('Mande os acordes depois do número.')
    await ctx.reply.text(`🎚️ *Tom ${+m[1] > 0 ? '+' : ''}${+m[1]}*\n\n${transposeText(txt, +m[1], /b/.test(txt))}`)
  })
  add(['nota', 'tom', 'frequencia'], THEORY, 'Toca uma nota musical e mostra a frequência (ex: A4 = 440 Hz).', '/nota A4  ·  /nota Dó', async (ctx, a) => {
    const m = a.trim().match(/^(\S+?)(-?\d)?$/), r = m ? noteIdx(m[1]) : -1; if (r < 0) throw E('Ex: */nota A4*, */nota C#5*, */nota Sol*')
    const oct = m[2] != null ? +m[2] : 4, f = freq((oct + 1) * 12 + r)
    await ctx.reply.text(`🎵 *${NOTES[r]}${oct}* (${PTN[NOTES[r]]}) = *${f.toFixed(2)} Hz*`)
    await ctx.reply.audio(await synth(`0.6*sin(2*PI*${f}*t)*min(1,t*20)*min(1,(3-t)*4)`, 3))
  })
  add(['metronomo', 'metronome', 'click'], THEORY, 'Metrônomo de 30 segundos no BPM que você quiser.', '/metronomo 120  ·  /metronomo 90 3/4', async (ctx, a) => {
    const bpm = Math.max(30, Math.min(260, +(a.match(/\d+/)?.[0] || 100))), beats = +(a.match(/(\d)\/4/)?.[1] || 4), p = 60 / bpm
    await ctx.reply.text(`⏱️ *${bpm} BPM* · compasso ${beats}/4`)
    await ctx.reply.audio(await synth(`if(lt(mod(t,${p}),0.04),0.8*sin(2*PI*if(lt(mod(t,${p * beats}),0.04),1600,1000)*t)*exp(-60*mod(t,${p})),0)`, 30))
  })
  add(['afinador', 'afinar', 'afinacao'], THEORY, 'Notas para afinar violão/guitarra (padrão ou outra afinação) e ukulele.', '/afinador  ·  /afinador ukulele  ·  /afinador drop d', async (ctx, a) => {
    const T = { padrao: [['E2', 40], ['A2', 45], ['D3', 50], ['G3', 55], ['B3', 59], ['E4', 64]], 'drop d': [['D2', 38], ['A2', 45], ['D3', 50], ['G3', 55], ['B3', 59], ['E4', 64]], 'meio tom abaixo': [['D#2', 39], ['G#2', 44], ['C#3', 49], ['F#3', 54], ['A#3', 58], ['D#4', 63]], ukulele: [['G4', 67], ['C4', 60], ['E4', 64], ['A4', 69]], baixo: [['E1', 28], ['A1', 33], ['D2', 38], ['G2', 43]], cavaquinho: [['D4', 62], ['G4', 67], ['B4', 71], ['D5', 74]] }
    const k = Object.keys(T).find(x => norm(a).includes(x.split(' ')[0])) || 'padrao', l = T[k]
    await ctx.reply.text(`🎸 *Afinação ${k}*\n${l.map(([n], i) => `${l.length - i}ª corda: *${n}*`).reverse().join('\n')}\n\n_Cada nota toca 2,5 s, da mais grave para a mais aguda._`)
    await ctx.reply.audio(await synth(l.map(([, m], i) => `if(between(t,${i * 2.5},${i * 2.5 + 2.4}),0.6*(sin(2*PI*${freq(m).toFixed(2)}*t)+0.4*sin(4*PI*${freq(m).toFixed(2)}*t))*exp(-0.8*(t-${i * 2.5})),0)`).join('+'), l.length * 2.5))
  })
  add(['campoharmonico', 'campo', 'harmonia'], THEORY, 'Campo harmônico de um tom (os acordes que combinam).', '/campoharmonico G  ·  /campoharmonico Am', async (ctx, a) => {
    const t = a.trim(), r = noteIdx(t), minor = /m(?!aj)|menor/i.test(t.slice(1)); if (r < 0) throw E('Ex: */campoharmonico C* ou */campoharmonico Em*')
    const S = minor ? SCALES.menor : SCALES.maior, Q = minor ? ['m', 'dim', '', 'm', 'm', '', ''] : ['', 'm', 'm', '', '', 'm', 'dim'], Q7 = minor ? ['m7', 'm7b5', '7M', 'm7', 'm7', '7M', '7'] : ['7M', 'm7', 'm7', '7M', '7', 'm7', 'm7b5'], G = minor ? ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'] : ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°']
    await ctx.reply.text(`🎹 *Campo harmônico de ${NOTES[r]}${minor ? 'm' : ''}*\n\n` + S.map((i, k) => `${G[k].padEnd(4)} *${chordName((r + i) % 12, Q[k])}*  (${chordName((r + i) % 12, Q7[k])})`).join('\n') + `\n\n_Mais usados: ${minor ? 'i – iv – v – VI – VII' : 'I – IV – V – vi'}_`)
  })
  add(['intervalo', 'distancianotas'], THEORY, 'Intervalo entre duas notas.', '/intervalo C G', async (ctx, a) => {
    const [x, y] = a.trim().split(/[\s,x-]+/), i = noteIdx(x), j = noteIdx(y); if (i < 0 || j < 0) throw E('Ex: */intervalo C E*')
    const d = (j - i + 12) % 12
    await ctx.reply.text(`📏 De *${NOTES[i]}* até *${NOTES[j]}*: ${d} semitons = *${INTERVALS[d]}*\n(descendo: ${12 - d === 12 ? 0 : 12 - d} semitons = ${INTERVALS[(12 - d) % 12]})`)
    await ctx.reply.audio(await synth(pluck([freq(60 + i), freq(60 + i + d)], 2.6, 0.8), 2.8))
  })
  add(['progressao', 'progressoes', 'sequencia'], THEORY, 'Progressões de acordes famosas no tom que você quiser.', '/progressao D', async (ctx, a) => {
    const r = noteIdx(a.trim() || 'C'); if (r < 0) throw E('Ex: */progressao G*')
    const deg = { I: [0, ''], ii: [2, 'm'], iii: [4, 'm'], IV: [5, ''], V: [7, ''], vi: [9, 'm'], bVII: [10, ''], 'V7': [7, '7'], 'ii7': [2, 'm7'], 'I7M': [0, '7M'] }
    const P = [['Pop / sertanejo', 'I V vi IV'], ['Sertanejo sofrência', 'vi IV I V'], ['Anos 50 / doo-wop', 'I vi IV V'], ['Rock / blues', 'I IV V'], ['Rock clássico', 'I bVII IV I'], ['Jazz / bossa', 'ii7 V7 I7M'], ['Balada', 'I iii IV V'], ['Canon (Pachelbel)', 'I V vi iii IV I IV V']]
    await ctx.reply.text(`🎶 *Progressões em ${NOTES[r]}*\n\n` + P.map(([n, p]) => `*${n}*\n${p.split(' ').map(d => chordName((r + deg[d][0]) % 12, deg[d][1])).join(' – ')}  _(${p.replace(/ /g, '-')})_`).join('\n\n'))
  })

  // ---------------------------------------------------------------- estudio de audio
  add(['bpm', 'andamento', 'tempo2'], STUDIO, 'Descobre o BPM (andamento) de uma música.', 'responda uma música com /bpm', async ctx => {
    const x = await media(ctx, '*Responda uma música* (áudio ou vídeo) com /bpm.'), SR = 11025, H = 256
    const s = await pcm(x.buf, x.ext, SR, 60); if (s.length < SR * 5) throw E('Mande pelo menos 5 segundos de música.')
    const n = Math.floor(s.length / H), env = new Float32Array(n)
    let prev = 0; for (let i = 0; i < n; i++) { let e = 0; for (let k = 0; k < H; k++) e += s[i * H + k] ** 2; const l = Math.log1p(e * 100); env[i] = Math.max(0, l - prev); prev = l }
    const fps = SR / H, best = { bpm: 0, v: -1 }
    for (let bpm = 60; bpm <= 200; bpm += 0.5) { const lag = fps * 60 / bpm, L = Math.floor(lag), fr = lag - L; let v = 0; for (let i = 0; i + L + 1 < n; i++) v += env[i] * (env[i + L] * (1 - fr) + env[i + L + 1] * fr); v *= 1 + 0.15 * Math.exp(-(((bpm - 120) / 50) ** 2)); if (v > best.v) best.bpm = bpm, best.v = v }
    const b = Math.round(best.bpm), feel = b < 80 ? 'lenta 🐢' : b < 110 ? 'moderada 🚶' : b < 140 ? 'animada 💃' : 'rápida 🏃'
    await ctx.reply.text(`🥁 *≈ ${b} BPM* (${feel})\n_Pode ser também ${Math.round(b / 2)} ou ${Math.round(b * 2)} dependendo de como você conta._`)
  }, { heavy: true })
  add(['semvoz', 'karaoke', 'playback'], STUDIO, 'Tira a voz da música (karaokê). Mande a música como ARQUIVO (mp3) — áudio de voz não tem estéreo.', 'responda uma música (arquivo) com /semvoz', async ctx => {
    const x = await media(ctx, '*Responda uma música* (de preferência o arquivo mp3) com /semvoz.')
    const p = await probe(x.buf); if (p.channels < 2) throw E('Essa música está em mono 😕 Para tirar a voz, mande o *arquivo* da música (mp3/m4a, em estéreo) e responda com /semvoz.')
    const out = await ffmpeg([{ buf: x.buf, ext: x.ext }], ['-t', '600', '-i', '{in0}', '-vn', '-af', 'pan=stereo|c0=c0-c1|c1=c1-c0,highpass=f=60,volume=1.6,alimiter=limit=0.95', '-c:a', 'libmp3lame', '-b:a', '160k', '{out}'], 'mp3', 180_000)
    await ctx.reply.document(out, 'karaoke.mp3', 'audio/mpeg')
  }, { heavy: true })
  add(['onda', 'waveform', 'formadeonda'], STUDIO, 'Imagem da forma de onda do áudio.', 'responda um áudio com /onda', async ctx => {
    const x = await media(ctx, '*Responda um áudio* com /onda.')
    const png = await ffmpeg([{ buf: x.buf, ext: x.ext }], ['-t', '600', '-i', '{in0}', '-filter_complex', 'aformat=channel_layouts=mono,showwavespic=s=1400x420:colors=0x25D366,pad=1440:460:20:20:color=0x111b21', '-frames:v', '1', '{out}'], 'png', 90_000)
    await ctx.reply.image(png, '〰️ Forma de onda')
  }, { heavy: true })
  add(['espectro', 'espectrograma', 'spectrum'], STUDIO, 'Espectrograma do áudio (as frequências ao longo do tempo).', 'responda um áudio com /espectro', async ctx => {
    const x = await media(ctx, '*Responda um áudio* com /espectro.')
    await ctx.reply.image(await ffmpeg([{ buf: x.buf, ext: x.ext }], ['-t', '600', '-i', '{in0}', '-lavfi', 'showspectrumpic=s=1200x500:legend=1:color=intensity', '{out}'], 'png', 90_000), '🌈 Espectrograma')
  }, { heavy: true })
  add(['statusaudio', 'audiovideo', 'videoonda'], STUDIO, 'Transforma um áudio em vídeo com ondas animadas (para postar no status). Até 30 s.', 'responda um áudio com /statusaudio texto opcional', async (ctx, a) => {
    const x = await media(ctx, '*Responda um áudio* com /statusaudio.')
    const col = pick(['0x7b2ff7', '0x0f9b8e', '0xe94057', '0x1a2a6c', '0xf27121']), title = esc(a.slice(0, 30)).replace(/:/g, '\\:').replace(/'/g, '')
    const vf = `[0:a]showwaves=s=480x200:mode=cline:rate=15:colors=white@0.95[w];color=c=${col}:s=480x480:r=15[bg];[bg][w]overlay=0:140:shortest=1${title ? `,drawtext=text='${title}':fontcolor=white:fontsize=28:x=(w-text_w)/2:y=390` : ''},format=yuv420p[v]`
    const out = await ffmpeg([{ buf: x.buf, ext: x.ext }], ['-t', '30', '-i', '{in0}', '-filter_complex', vf, '-map', '[v]', '-map', '0:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', 'faststart', '{out}'], 'mp4', 180_000)
    await ctx.reply.video(out, '🎬 Pronto para o status!')
  }, { heavy: true })
  add(['normalizar', 'nivelar', 'masterizar'], STUDIO, 'Deixa o volume do áudio no nível certo (padrão de streaming).', 'responda um áudio com /normalizar', async ctx => {
    const x = await media(ctx, '*Responda um áudio* com /normalizar.')
    await ctx.reply.audio(await voice(x.buf, x.ext, 'loudnorm=I=-14:TP=-1.5:LRA=11'))
  }, { heavy: true })
  add(['fade', 'suavizar', 'fadeout'], STUDIO, 'Entrada e saída suaves (fade in/out) no áudio.', 'responda um áudio com /fade', async ctx => {
    const x = await media(ctx, '*Responda um áudio* com /fade.'), d = (await probe(x.buf)).dur || 30, f = Math.min(3, d / 4)
    await ctx.reply.audio(await voice(x.buf, x.ext, `afade=t=in:d=${f.toFixed(2)},afade=t=out:st=${Math.max(0, d - f).toFixed(2)}:d=${f.toFixed(2)}`))
  }, { heavy: true })
  add(['loop', 'repetir', 'loopaudio'], STUDIO, 'Repete o áudio várias vezes (até 10).', 'responda um áudio com /loop 3', async (ctx, a) => {
    const x = await media(ctx, '*Responda um áudio* com /loop 3.'), n = Math.max(2, Math.min(10, +(a.match(/\d+/)?.[0] || 3)))
    await ctx.reply.audio(await voice(x.buf, x.ext, null, ['-stream_loop', String(n - 1)], 600))
  }, { heavy: true })
  add(['8bit', 'retro', 'videogame'], STUDIO, 'Áudio com som de videogame antigo (8-bit).', 'responda um áudio com /8bit', async ctx => {
    const x = await media(ctx, '*Responda um áudio* com /8bit.')
    await ctx.reply.audio(await voice(x.buf, x.ext, 'aresample=11025,acrusher=bits=6:mode=lin:aa=0:samples=4,aresample=48000,volume=0.8'))
  }, { heavy: true })
  add(['vinil', 'vitrola', 'disco2'], STUDIO, 'Som de disco de vinil antigo (chiado + timbre de vitrola).', 'responda um áudio com /vinil', async ctx => {
    const x = await media(ctx, '*Responda um áudio* com /vinil.'), d = Math.min(600, (await probe(x.buf)).dur || 60)
    const out = await ffmpeg([{ buf: x.buf, ext: x.ext }], ['-t', '600', '-i', '{in0}', '-filter_complex', `[0:a]aformat=channel_layouts=mono,highpass=f=200,lowpass=f=4500,acompressor=threshold=-18dB:ratio=3[m];anoisesrc=c=pink:a=0.015:d=${d.toFixed(1)}:r=48000,aformat=channel_layouts=mono[n];[m][n]amix=inputs=2:duration=first:normalize=0[o]`, '-map', '[o]', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', '{out}'], 'ogg', 150_000)
    await ctx.reply.audio(out)
  }, { heavy: true })
  add(['debaixodagua', 'abafado', 'piscina'], STUDIO, 'Som abafado, como se estivesse debaixo d\'água / na festa ao lado.', 'responda um áudio com /abafado', async ctx => {
    const x = await media(ctx, '*Responda um áudio* com /abafado.')
    await ctx.reply.audio(await voice(x.buf, x.ext, 'lowpass=f=450,lowpass=f=450,aecho=0.8:0.6:60:0.35,volume=2'))
  }, { heavy: true })

  // ---------------------------------------------------------------- jogos e IA
  add(['quizmusica', 'adivinhemusica', 'qualeamusica'], CAT, 'Toca 15 s de um sucesso e todo mundo vota em quem canta. Resposta em 30 s.', '/quizmusica', async ctx => {
    const l = await hits(), t = pick(l)
    const others = shuffle([...new Set(l.map(x => x.artist.name).filter(n => n !== t.artist.name))]).slice(0, 3)
    await ctx.reply.audio(await voice(await buf(t.preview), 'mp3', 'afade=t=out:st=13:d=2', [], 15))
    const opts = shuffle([t.artist.name, ...others])
    if (ctx.reply.poll) await ctx.reply.poll('🎧 Quem canta essa?', opts); else await ctx.reply.text('🎧 *Quem canta essa?*\n' + opts.map((o, i) => `${'ABCD'[i]}) ${o}`).join('\n'))
    setTimeout(() => ctx.reply.text(`✅ Era *${t.title_short}* – *${t.artist.name}*! 🎉`).catch(() => {}), 30_000).unref?.()
  }, { heavy: true })
  add(['hitsdoano', 'musicasde19', 'nostalgia'], CAT, 'Os maiores sucessos de um ano (Brasil e mundo).', '/hitsdoano 1998', async (ctx, a) => {
    const y = +(a.match(/\d{4}/)?.[0] || 0); if (y < 1950 || y > new Date().getFullYear()) throw E('Qual ano? Ex: */hitsdoano 2005*')
    await ctx.reply.text(`📼 *Hits de ${y}*\n\n` + await ai('Liste os maiores sucessos musicais do ano pedido: 10 do Brasil e 5 internacionais, formato "• Música – Artista". Só fatos que você tem certeza. Títulos *Brasil* e *Mundo* em negrito.', String(y)))
  }, { ai: true })
  add(['playlist', 'criarplaylist', 'setlist'], CAT, 'A IA monta uma playlist para o momento (com links).', '/playlist churrasco com a família', async (ctx, a) => {
    if (!a) throw E('Para qual momento? Ex: */playlist treino pesado*, */playlist viagem de carro anos 2000*')
    const r = await c.studio.textRaw(c.ai, 'Monte uma playlist de 10 músicas reais e conhecidas para o momento pedido (prefira músicas brasileiras se fizer sentido). Responda SÓ as linhas, no formato: Música - Artista', a)
    const lines = String(r).split('\n').map(l => l.replace(/^[\d.)•*\s-]+/, '').trim()).filter(l => l.includes('-')).slice(0, 10)
    if (!lines.length) throw E('A IA não montou a playlist agora. Tente de novo.')
    const found = await Promise.all(lines.map(l => dz(`/search?q=${encodeURIComponent(l)}&limit=1`).then(j => j.data?.[0]).catch(() => null)))
    await ctx.reply.text(`🎧 *Playlist: ${a}*\n\n` + lines.map((l, i) => `${i + 1}. *${l}*${found[i] ? '\n   ' + found[i].link : ''}`).join('\n'))
  }, { ai: true })
  add(['compor', 'compositor', 'letranova'], CAT, 'A IA compõe uma letra de música inédita no estilo que você pedir.', '/compor sertanejo sobre saudade da ex', async (ctx, a) => {
    if (!a) throw E('Qual estilo e tema? Ex: */compor funk sobre segunda-feira*')
    await ctx.reply.text('✍️ ' + await ai('Você é um compositor brasileiro de sucesso. Escreva uma letra de música INÉDITA no estilo e tema pedidos: título em *negrito*, estrofes, *[Refrão]* marcado, rimas naturais, sem copiar músicas existentes. Sugira no fim os acordes do refrão.', a))
  }, { ai: true })
  add(['rimas', 'rima', 'rimar'], CAT, 'Palavras que rimam (para compor, rap, poesia).', '/rimas coração', async (ctx, a) => {
    if (!a) throw E('Rima com o quê? Ex: */rimas saudade*')
    await ctx.reply.text(`🎤 *Rimas com "${a}"*\n\n` + await ai('Liste 30 palavras em português do Brasil que rimam com a palavra pedida, agrupadas em *Rimas perfeitas* e *Rimas aproximadas*, separadas por vírgula. Só palavras reais.', a))
  }, { ai: true })
  add(['nomebanda', 'nomedebanda', 'nomeartistico'], CAT, 'Ideias de nome para banda, dupla ou nome artístico.', '/nomebanda dupla sertaneja de irmãos', async (ctx, a) => {
    await ctx.reply.text('🎸 ' + await ai('Crie 12 nomes criativos (banda, dupla ou nome artístico) para o pedido, com 1 linha explicando cada. Numere.', a || 'banda de rock brasileira'))
  }, { ai: true })
}
