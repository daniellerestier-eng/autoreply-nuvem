// Conexao com o WhatsApp via Baileys (protocolo do WhatsApp Web / "aparelho conectado").
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import pino from 'pino'
import QRCode from 'qrcode'
import { sendSoundSticker } from './media/soundsticker.js'
import makeWASocket, {
  Browsers, DisconnectReason, makeCacheableSignalKeyStore, fetchLatestBaileysVersion,
  isJidGroup, jidNormalizedUser, BufferJSON, downloadMediaMessage
} from 'baileys'

const sleep = ms => new Promise(r => setTimeout(r, ms))

export class WhatsApp {
  constructor({ dir, db, log, getSettings, getMedia, auth, lineId = 'main', prefix = '' }) {
    Object.assign(this, { dir, db, log, getSettings, getMedia: getMedia || (() => ({})), auth, lineId, prefix })
    this.authDir = path.join(dir, 'auth')
    this.state = 'starting' // starting | qr | connecting | open | logged_out
    this.qr = null; this.qrRaw = null; this.me = null; this.lastError = ''
    this.botSent = new Map() // ids enviados pelo robo (para diferenciar do dono digitando)
    this.onMessage = async () => {}
    this.unread = new Map()
    this.onVote = async () => {}
    this.onCommand = async () => false
    this.retries = 0
    this.connectedAt = 0
  }

  /** reconecta depois de `ms` (cancelavel: pedir codigo reconecta na hora) */
  schedule(ms) {
    clearTimeout(this.restartTimer)
    this.restartTimer = setTimeout(() => { this.restartTimer = null; this.start().catch(e => { this.log.warn('reconectar: ' + e.message); this.schedule(5000) }) }, ms)
  }
  async start() {
    clearTimeout(this.restartTimer); this.restartTimer = null
    if (this.stopped) return
    try { this.sock?.ev?.removeAllListeners?.(); this.sock?.end?.(undefined) } catch {}
    const { state, saveCreds } = await this.auth.load()
    // codigo pedido mas nunca pareado: sem isso o socket novo tenta "logar" com o numero, toma 401 e apaga tudo
    const c = state.creds
    if (c?.me && c.pairingCode && !c.registered && !c.account && !c.platform) { delete c.me; delete c.pairingCode }
    let version
    try { version = (await fetchLatestBaileysVersion()).version } catch { /* usa a versao embutida */ }
    const logger = pino({ level: process.env.WA_LOG || 'silent' })
    const sock = makeWASocket({
      version, logger,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      browser: Browsers.macOS('Chrome'),
      markOnlineOnConnect: false, // o celular continua recebendo as notificacoes normalmente
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      qrTimeout: 60_000, // cada QR vive 60s (padrao 20s): sem login o socket dura ~6 min e o codigo de pareamento nao morre no meio
      getMessage: async key => this.storedMessage(key.id)
    })
    this.sock = sock; this.creds = state.creds
    sock.ev.on('creds.update', saveCreds)
    sock.ev.on('connection.update', u => { if (sock === this.sock) this.onConnection(u) }) // socket antigo (substituido) nao mexe no estado
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const m of messages) this.logMsg(m)
      for (const m of messages) {
        // 'append' = mensagem que VOCE mandou de outro aparelho (celular): so as recentes, para comandos do dono
        if (type !== 'notify' && !(type === 'append' && m.key?.fromMe && Date.now() / 1000 - Number(m.messageTimestamp || 0) < 120)) continue
        this.onUpsert(m).catch(e => this.log.error('msg: ' + e.message))
      }
    })
    sock.ev.on('messages.update', ups => { for (const u of ups) if (u.update?.pollUpdates) this.onPollUpdate(u).catch(e => this.log.error('voto: ' + e.message)) })
  }

  /** ultimas mensagens de cada conversa (para o /limpa) */
  logMsg(m) {
    const jid = m?.key?.remoteJid, x = m?.message
    if (!jid || !x || x.protocolMessage || x.reactionMessage || x.pollUpdateMessage || jid === 'status@broadcast') return
    const L = (this.chatLog ||= new Map())
    let a = L.get(jid); if (!a) { a = []; L.set(jid, a); if (L.size > 400) L.delete(L.keys().next().value) }
    if (a.some(k => k.key.id === m.key.id)) return
    a.push({ key: m.key, ts: Number(m.messageTimestamp || 0) || Math.floor(Date.now() / 1000) }); if (a.length > 300) a.shift()
  }
  /** apaga as ultimas n mensagens da conversa (para todos quando o WhatsApp deixa) */
  async clean(jid, n, { group = false, skipId = '' } = {}) {
    const a = (this.chatLog?.get(jid) || []).filter(k => k.key.id !== skipId)
    const pick = a.slice(-n).reverse()
    let admin = false
    if (group) {
      const meta = await this.sock.groupMetadata(jid).catch(() => null)
      const me = [this.sock.user?.id, this.sock.user?.lid].map(x => String(x || '').split(/[:@]/)[0]).filter(Boolean)
      admin = !!meta?.participants?.find(p => [p.id, p.lid, p.phoneNumber].some(x => me.includes(String(x || '').split(/[:@]/)[0])))?.admin
    }
    const r = { all: 0, me: 0, fail: 0, found: pick.length, admin }
    for (const { key, ts } of pick) {
      try {
        if (key.fromMe || (group && admin)) { await this.sock.sendMessage(jid, { delete: key }); r.all++ }
        else { await this.sock.chatModify({ deleteForMe: { deleteMedia: true, key, timestamp: ts } }, jid); r.me++ } // conversa: o WhatsApp so deixa apagar a mensagem do outro para voce
      } catch { r.fail++ }
      await sleep(250)
    }
    const del = new Set(pick.map(p => p.key.id)); this.chatLog.set(jid, (this.chatLog.get(jid) || []).filter(k => !del.has(k.key.id)))
    return r
  }
  /** Desliga este numero de vez (removido do painel). */
  async stop() { this.stopped = true; try { this.sock?.end(undefined) } catch {} this.state = 'logged_out' }

  async onConnection({ connection, lastDisconnect, qr, isNewLogin }) {
    if (this.stopped) return
    if (qr) {
      if (this.state !== 'qr') this.qrAt = Date.now() // inicio deste socket sem login
      this.state = 'qr'; this.qrRaw = qr
      this.qr = await QRCode.toDataURL(qr, { margin: 1, width: 360 })
    }
    if (isNewLogin) { this.state = 'pairing'; this.pair && (this.pair.done = Date.now()); this.log.info('📲 Código aceito no celular: finalizando conexão…') }
    if (connection === 'connecting' && !['qr', 'pairing'].includes(this.state)) this.state = 'connecting'
    if (connection === 'open') {
      this.state = 'open'; this.qr = null; this.qrRaw = null; this.retries = 0; this.connectedAt = Date.now(); this.pair = null
      this.me = { id: jidNormalizedUser(this.sock.user?.id || ''), name: this.sock.user?.name || '' }
      this.log.info(`✅ WhatsApp conectado: ${this.me.id.split('@')[0]}`)
      try { this.onOpen?.(this.sock) } catch (e) { this.log.warn('onOpen: ' + e.message) }
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      this.lastError = lastDisconnect?.error?.message || ''
      if (code === DisconnectReason.loggedOut) {
        this.log.warn('WhatsApp desconectado pelo celular - conecte de novo')
        this.state = 'logged_out'; this.me = null
        await this.auth.clear()
        this.pair = null; return this.schedule(1500)
      }
      // 515 = celular aceitou o codigo/QR: o WhatsApp pede para reconectar JA (esperar aqui fazia o celular desistir)
      if (code === DisconnectReason.restartRequired) { this.state = 'pairing'; this.log.info('🔄 Reiniciando conexão após o pareamento'); return this.schedule(300) }
      const unpaired = !this.me && !this.creds?.account && !this.creds?.registered
      if (unpaired) { // sem login (QR expirou etc.): volta logo, sem espera crescente
        this.state = 'connecting'
        const p = this.pair
        if (p && !p.done && Date.now() - p.at < 10 * 60_000) p.expired = true // codigo antigo morreu: o painel avisa e gera outro
        this.log.info(`Aguardando conexão do WhatsApp (${code || this.lastError || 'QR expirou'})`)
        return this.schedule(1000)
      }
      this.state = 'connecting'
      const wait = Math.min(60_000, 2000 * 2 ** Math.min(this.retries++, 5))
      this.log.warn(`Conexão caiu (${code || this.lastError}). Reconectando em ${Math.round(wait / 1000)}s`)
      this.schedule(wait)
    }
  }

  /** Codigo de 8 letras para conectar SEM QR (WhatsApp > Aparelhos conectados > Conectar com número). */
  async pairingCode(phone) {
    const digits = String(phone).replace(/\D/g, '')
    if (digits.length < 10) throw new Error('Número inválido. Use código do país + número, ex: 5511912345678 (Brasil) ou 13055551234 (EUA)')
    if (this.state === 'open') throw new Error('Já está conectado')
    const p = this.pair
    // clique duplo / painel aberto em 2 lugares: devolve o mesmo codigo (pedir outro invalida o anterior)
    if (p && p.phone === digits && !p.expired && !p.done && p.sock === this.sock && Date.now() - p.at < 90_000) return p.code
    if (this.pending) return this.pending
    return (this.pending = (async () => {
      // socket velho/quase expirando ou esperando reconectar: abre um novo na hora (codigo dura o socket inteiro, ~6 min)
      if (this.state !== 'qr' || !this.qrAt || Date.now() - this.qrAt > 4 * 60_000) { this.qrAt = 0; await this.start() }
      for (let i = 0; i < 40 && this.state !== 'qr'; i++) await sleep(500)
      if (this.state !== 'qr') throw new Error('O WhatsApp não respondeu. Tente de novo em alguns segundos.')
      let raw
      for (let t = 0; ; t++) {
        try { raw = await this.sock.requestPairingCode(digits); break } catch (e) { if (t >= 2) throw new Error('Não consegui gerar o código: ' + e.message); await sleep(1500) }
      }
      const code = raw.match(/.{1,4}/g).join('-')
      this.pair = { phone: digits, code, at: Date.now(), sock: this.sock }
      this.log.info(`🔑 Código de conexão gerado para +${digits}`)
      return code
    })().finally(() => { this.pending = null }))
  }
  /** estado do pareamento para o painel (sem o socket) */
  pairInfo() {
    const p = this.pair
    if (!p || this.state === 'open') return null
    return { phone: p.phone, code: p.code, at: p.at, expired: !!p.expired, accepted: !!p.done }
  }

  async logout() {
    try { await this.sock?.logout() } catch { /* ja estava fora */ }
    await this.auth.clear()
  }

  // ----------------------------------------------------------------- recebimento
  textOf(msg) {
    const m = msg.message || {}
    const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message || m
    return inner.conversation || inner.extendedTextMessage?.text || inner.imageMessage?.caption || inner.videoMessage?.caption ||
      inner.buttonsResponseMessage?.selectedDisplayText || inner.listResponseMessage?.title || inner.templateButtonReplyMessage?.selectedDisplayText ||
      inner.documentMessage?.caption || ''
  }
  /** Tipo de midia sem texto: audio, imagem, video, figurinha... */
  mediaOf(msg) {
    const m = msg.message || {}
    let inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m
    inner = inner.audioStickerMessage?.message || inner
    if (inner.stickerMessage) return { kind: 'sticker', label: '😀 [figurinha]', animated: !!inner.stickerMessage.isAnimated, sound: !!inner.stickerMessage.audioMessage }
    if (inner.audioMessage) return { kind: 'audio', label: '🎤 [áudio]', mime: inner.audioMessage.mimetype || 'audio/ogg' }
    if (inner.imageMessage) return { kind: 'image', label: '📷 [foto]', mime: inner.imageMessage.mimetype }
    if (inner.videoMessage) return { kind: inner.videoMessage.gifPlayback ? 'gif' : 'video', label: '🎥 [vídeo]', mime: inner.videoMessage.mimetype, seconds: inner.videoMessage.seconds }
    if (inner.stickerMessage) return { kind: 'sticker', label: '😀 [figurinha]', animated: !!inner.stickerMessage.isAnimated }
    if (inner.documentMessage) return { kind: 'document', label: '📄 [documento]', mime: inner.documentMessage.mimetype, fileName: inner.documentMessage.fileName }
    if (inner.locationMessage || inner.liveLocationMessage) return { kind: 'location', label: '📍 [localização]' }
    if (inner.contactMessage || inner.contactsArrayMessage) return { kind: 'contact', label: '👤 [contato]' }
    return null
  }

  chatKeyOf(key) {
    const alt = key.remoteJidAlt && key.remoteJidAlt.endsWith('@s.whatsapp.net') ? key.remoteJidAlt : null
    return this.prefix + jidNormalizedUser(alt || key.remoteJid)
  }
  /** chatKey (com prefixo do numero) -> jid do WhatsApp */
  jid(chatKey) { return this.prefix && chatKey.startsWith(this.prefix) ? chatKey.slice(this.prefix.length) : chatKey }

  async dl(message, key) {
    message = message.audioStickerMessage?.message || message.ephemeralMessage?.message?.audioStickerMessage?.message || message
    try { return await downloadMediaMessage({ key, message }, 'buffer', {}, { logger: undefined, reuploadRequest: this.sock.updateMediaMessage }) }
    catch (e) {
      if (/directPath|media URL|404|410/i.test(e.message || '')) throw Object.assign(e, { userMsg: 'Não consegui baixar esse arquivo (o WhatsApp não mandou o link dele). Mande o arquivo de novo e responda ELE com o comando. 🙏' })
      throw e
    }
  }
  /** Guarda as ultimas mensagens com midia: a citacao as vezes vem sem o link do arquivo, ai baixamos pelo original. */
  keepMedia(msg) {
    if (!msg?.key?.id || !msg.message || !this.mediaOf(msg)) return
    const c = (this.mcache ||= new Map()); c.set(msg.key.id, msg)
    if (c.size > 300) c.delete(c.keys().next().value)
  }
  /** Mensagem respondida (citada): tipo + como baixar. */
  quotedOf(msg, jid) {
    const m = msg.message || {}
    const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message || m
    const ci = Object.values(inner).find(v => v && typeof v === 'object' && v.contextInfo?.quotedMessage)?.contextInfo
    if (!ci) return null
    let q = ci.quotedMessage
    q = q.ephemeralMessage?.message || q.viewOnceMessage?.message || q.viewOnceMessageV2?.message || q.documentWithCaptionMessage?.message || q
    const fake = { message: q }
    const md = this.mediaOf(fake)
    const key = { remoteJid: jid, id: ci.stanzaId, fromMe: false, participant: ci.participant }
    if (md) return { ...md, download: () => { const orig = this.mcache?.get(ci.stanzaId); return orig ? this.dl(orig.message, orig.key).catch(() => this.dl(q, key)) : this.dl(q, key) } }
    const text = this.textOf(fake)
    return text ? { kind: 'text', text } : null
  }

  async onUpsert(msg) {
    const jid = msg.key?.remoteJid || ''
    if (!msg.message || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return
    if (msg.message.protocolMessage || msg.message.reactionMessage || msg.message.pollUpdateMessage) return
    try { this.keepMedia(msg) } catch {}
    this.bump(jid)
    const group = isJidGroup(jid)
    const media = this.getMedia()
    if (msg.key.fromMe) return this.onOwnMessage(msg, jid, group, media)
    const groupCmdOnly = group && this.getSettings().ignoreGroups !== false
    if (groupCmdOnly && !media.groups) return
    const chatKey = this.chatKeyOf(msg.key)
    const text = this.textOf(msg)
    // ---- comandos (/figurinha, /menu...) antes do funil
    const md = this.mediaOf(msg)
    const realJid = this.jid(chatKey)
    const phone = realJid.endsWith('@s.whatsapp.net') ? realJid.split('@')[0] : (msg.key.participantAlt || msg.key.participant || '').split('@')[0]
    const looksCmd = /^[/!.#]\s*[a-z0-9]/i.test(text.trim()) || (!text && md && ['image', 'video', 'gif'].includes(md.kind) && media.autoSticker && !group)
    if (looksCmd && msg.messageTimestamp && Date.now() / 1000 - Number(msg.messageTimestamp) > 600) { this.log.warn('comando antigo ignorado (chegou com mais de 10 min de atraso)'); return }
    const gameTry = !looksCmd && !!text && text.length <= 60 && !!globalThis.__gameOpen?.(chatKey) // resposta de jogo sem barra
    if ((looksCmd || gameTry) && media.enabled !== false) {
      const ctx = this.cmdCtx(msg, { chatKey, jid, text, md, phone, group })
      if (await this.onCommand(ctx)) { this.sock.readMessages([msg.key]).catch(() => {}); return }
    }
    if (groupCmdOnly) return
    let finalText = text
    let mediaInfo = null
    if (!finalText) {
      mediaInfo = md
      if (!mediaInfo) return
      finalText = mediaInfo.label
      if (mediaInfo.kind === 'audio' && this.transcribe) {
        try {
          const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: undefined, reuploadRequest: this.sock.updateMediaMessage })
          const t = buf?.length && buf.length < 15_000_000 ? await this.transcribe(buf, mediaInfo.mime) : null
          if (t) { finalText = t; this.log.info(`🎤 Áudio transcrito: "${t.slice(0, 80)}"`) }
        } catch (e) { this.log.warn('Áudio não baixado: ' + e.message) }
      }
    }
    // NAO marca como lida aqui: o robo roda na conta do dono (aparelho conectado); marcar tudo como lida
    // fazia o celular nao notificar as conversas normais. So marca quando o robo responder (send/sendPoll).
    this.unread.set(realJid, msg.key); if (this.unread.size > 500) this.unread.delete(this.unread.keys().next().value)
    await this.onMessage({ chatKey, jid, name: msg.pushName || '', phone: realJid.endsWith('@s.whatsapp.net') ? phone : '', text: finalText, media: mediaInfo?.kind || null, id: msg.key.id, isGroup: group, line: this.lineId })
  }

  async onPollUpdate({ key, update }) {
    const info = this.db.poll(key.id)
    if (!info?.message) return
    // O voto traz o SHA-256 de cada opcao marcada. Comparamos em hexadecimal (a funcao da
    // Baileys compara via toString() e falha quando o voto chega como Uint8Array -> "Unknown").
    const names = info.options || []
    const byHash = new Map(names.map(n => [crypto.createHash('sha256').update(Buffer.from(n)).digest('hex'), n]))
    const last = update.pollUpdates[update.pollUpdates.length - 1]
    const raw = last?.vote?.selectedOptions || []
    const selected = raw.map(h => byHash.get(Buffer.from(h).toString('hex'))).filter(Boolean)
    if (raw.length && !selected.length) this.log.warn(`Voto não reconhecido (${raw.length} opção/ões)`)
    this.log.info(`🗳️ Voto na enquete (${info.chatKey}): ${selected.join(', ') || '(retirado)'}`)
    await this.onVote(info.chatKey, info, selected)
  }

  storedMessage(id) {
    const info = this.db.poll(id)
    return info?.message ? JSON.parse(info.message, BufferJSON.reviver) : undefined
  }

  // ----------------------------------------------------------------- envio
  async typing(jid, text) {
    try {
      await this.sock.presenceSubscribe(jid)
      await this.sock.sendPresenceUpdate('composing', jid)
      await sleep(Math.min(4000, 600 + String(text).length * 25))
      await this.sock.sendPresenceUpdate('paused', jid)
    } catch { /* presenca e so enfeite */ }
  }
  remember(id) {
    this.botSent.set(id, Date.now())
    if (this.botSent.size > 2000) this.botSent.delete(this.botSent.keys().next().value)
    this.db.bumpDaily('sent'); this.db.save()
  }
  /** Mensagem que VOCE (dono do numero) mandou: comando em qualquer conversa, ou pausa do robo. */
  async onOwnMessage(msg, jid, group, media) {
    if (this.botSent.has(msg.key.id) || this.seenOwn?.has(msg.key.id)) return
    ;(this.seenOwn ||= new Set()).add(msg.key.id); if (this.seenOwn.size > 500) this.seenOwn.clear()
    const chatKey = this.chatKeyOf(msg.key)
    const text = this.textOf(msg)
    // Comando do dono: funciona em QUALQUER conversa (amigo, grupo, você mesmo) e a resposta aparece ali.
    this.bump(jid)
    const ownGame = !!text && text.length <= 60 && !/^[/!.#]/.test(text.trim()) && !!globalThis.__gameOpen?.(chatKey) // dono respondendo um jogo
    if (media.enabled !== false && (ownGame || (media.ownerCommands !== false && /^[/!.#]\s*[a-z0-9]/i.test(text.trim())))) {
      const md = this.mediaOf(msg)
      const ctx = this.cmdCtx(msg, { chatKey, jid, text, md, phone: (this.me?.id || '').split('@')[0], group })
      ctx.owner = true; ctx.isAdmin = true; ctx.inFlow = false; ctx.name = this.me?.name || ctx.name
      if (await this.onCommand(ctx)) return
    }
    // Voce respondeu pelo celular: o robo fica quieto nessa conversa por um tempo.
    const st = this.getSettings()
    if (st.ownerTakeover === true && text && !group) {
      this.db.touchContact(chatKey, '', '')
      this.db.setPaused(chatKey, Date.now() + (st.ownerPauseMinutes || 60) * 60_000)
      this.log.info(`Você respondeu ${chatKey} pelo celular - robô pausado ${st.ownerPauseMinutes || 60} min`)
    }
  }

  /** conta mensagens por conversa (para saber se uma mensagem "ao vivo" ainda esta visivel la embaixo) */
  bump(jid) { (this.seqs ||= new Map()).set(jid, (this.seqs.get(jid) || 0) + 1); if (this.seqs.size > 3000) this.seqs.delete(this.seqs.keys().next().value) }
  /**
   * Mensagem "ao vivo": envia uma vez e depois so edita (placar, tabuleiro, progresso).
   * Se a conversa andou muito (a mensagem subiu), apaga e reenvia embaixo. Edicoes sao agrupadas (minimo 700 ms).
   */
  liveMsg(jid, quoted) {
    this.seqs ||= new Map()
    let key = null, at = 0, sentAt = 0, last = '', pending = null, busy = Promise.resolve(), gone = false
    const send = async t => { const r = await this.sock.sendMessage(jid, { text: t }, quoted ? { quoted } : {}); if (r?.key?.id) this.remember(r.key.id); this.bump(jid); key = r?.key; at = this.seqs.get(jid) || 0; sentAt = Date.now() }
    const flush = async () => {
      const t = pending; pending = null; if (t == null || t === last || gone || this.state !== 'open') return; last = t
      const moved = (this.seqs.get(jid) || 0) - at > 4, old = Date.now() - sentAt > 14 * 60e3
      if (!key) return send(t)
      if (moved || old) { const k = key; await send(t); this.sock.sendMessage(jid, { delete: k }).catch(() => {}); return }
      try { await this.sock.sendMessage(jid, { text: t, edit: key }) } catch (e) { this.log.warn('editar mensagem falhou: ' + e.message); await send(t) }
    }
    const h = {
      update: t => { pending = String(t); busy = busy.then(async () => { await flush().catch(e => this.log.warn('ao vivo: ' + e.message)); await new Promise(r => setTimeout(r, 700)) }); return busy },
      remove: async () => { gone = true; await busy; if (key) await this.sock.sendMessage(jid, { delete: key }).catch(() => {}) },
      get key() { return key }
    }
    return h
  }

  /** teste real de edicao: manda numa conversa, edita 3 vezes e apaga */
  async liveTest(to) {
    const jid = to ? (to.includes('@') ? to : to.replace(/\D/g, '') + '@s.whatsapp.net') : (this.me?.id || '').replace(/:\d+@/, '@'), h = this.liveMsg(jid), steps = []
    for (const t of ['🔧 Teste de edição 1/3', '🔧 Teste de edição 2/3 ▰▰▱', '✅ Edição funcionando! 3/3']) { await h.update(t); steps.push({ t, key: h.key?.id }) }
    await new Promise(r => setTimeout(r, 4000)); await h.remove(); return { jid, steps }
  }

  /** Contexto de um comando: dados da mensagem + como responder. */
  cmdCtx(msg, { chatKey, jid, text, md, phone, group }) {
    const out = async (content, opts = {}) => {
      if (this.state !== 'open') return false
      const r = await this.sock.sendMessage(jid, content, { quoted: msg, ...opts })
      if (r?.key?.id) { this.remember(r.key.id); this.keepMedia(r) }
      this.bump(jid)
      return true
    }
    return {
      chatKey, jid, phone, group, name: msg.pushName || '', text, line: this.lineId,
      inFlow: this.db.session(chatKey)?.status === 'active',
      media: md ? { ...md, download: () => this.dl(msg.message, msg.key) } : null,
      quoted: this.quotedOf(msg, jid),
      react: emoji => this.sock.sendMessage(jid, { react: { text: emoji, key: msg.key } }).catch(() => {}),
      wa: this, msgKey: msg.key,
      deleteOriginal: () => this.sock.sendMessage(jid, { delete: msg.key }).catch(() => {}),
      sendTo: (to, t) => this.send(to, t),
      profilePic: who => this.sock.profilePictureUrl(who, 'image'),
      sender: msg.key.fromMe ? (this.me?.id || '').replace(/:\d+@/, '@') : (msg.key.participant || jid),
      targets: (() => { const ci = Object.values(msg.message || {}).find(v => v?.contextInfo)?.contextInfo; return [...(ci?.mentionedJid || []), ...(ci?.participant ? [ci.participant] : [])] })(),
      members: group ? async () => (await this.sock.groupMetadata(jid)).participants.map(p => p.id) : null,
      reply: {
        text: t => out({ text: t }),
        live: async t => { if (this.state !== 'open') return null; const h = this.liveMsg(jid, msg); await h.update(t); return h },
        mention: (t, ids) => out({ text: t, mentions: ids }),
        poll: (name, values, multi = false) => out({ poll: { name: name.slice(0, 255), values: values.slice(0, 12), selectableCount: multi ? 0 : 1 } }),
        sticker: buf => out({ sticker: buf }),
        soundSticker: async (webp, ogg, seconds) => {
          if (this.state !== 'open') return false
          try { const id = await sendSoundSticker(this.sock, jid, { webp, ogg, seconds, quoted: msg }); this.remember(id); return true }
          catch (e) { this.log.warn('figurinha com som falhou, mandando separado: ' + e.message); await out({ sticker: webp }); return out({ audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true }) }
        },
        image: (buf, caption = '') => out({ image: buf, caption }),
        video: (buf, caption = '', gif = false) => out({ video: buf, caption, gifPlayback: gif }),
        audio: buf => out({ audio: buf, mimetype: 'audio/ogg; codecs=opus', ptt: true }),
        document: (buf, fileName, mimetype) => out({ document: buf, fileName, mimetype })
      }
    }
  }

  /** marca como lida so a mensagem que o robo esta respondendo (as outras conversas continuam notificando no celular) */
  markReplied(jid) { const k = this.unread.get(jid); if (k) { this.unread.delete(jid); this.sock.readMessages([k]).catch(() => {}) } }
  async send(chatKey, text) {
    if (this.state !== 'open') { this.log.warn('WhatsApp offline - mensagem não enviada'); return false }
    const jid = this.jid(chatKey)
    this.markReplied(jid)
    await this.typing(jid, text)
    const r = await this.sock.sendMessage(jid, { text })
    if (r?.key?.id) this.remember(r.key.id)
    return true
  }
  /** Conteudo livre (texto, imagem, documento) para qualquer conversa – usado pelo Pix. */
  async sendRaw(chatKey, content) {
    if (this.state !== 'open') throw new Error('WhatsApp offline')
    const r = await this.sock.sendMessage(this.jid(chatKey), content)
    if (r?.key?.id) this.remember(r.key.id)
    return true
  }
  async sendPoll(chatKey, title, options, multi, meta) {
    if (this.state !== 'open') return false
    try {
      const jid = this.jid(chatKey)
      this.markReplied(jid)
      await this.typing(jid, title)
      const values = [...new Set(options.map(o => o.slice(0, 100)))]
      const r = await this.sock.sendMessage(jid, { poll: { name: title.slice(0, 255), values, selectableCount: multi ? 0 : 1 } })
      if (!r?.key?.id) return false
      this.remember(r.key.id)
      this.db.putPoll(r.key.id, { chatKey, flowId: meta.flowId, stepId: meta.stepId, options: values, message: JSON.stringify(r.message, BufferJSON.replacer) })
      return true
    } catch (e) { this.log.warn('enquete: ' + e.message); return false }
  }
}
