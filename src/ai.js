// IA (Gemini / ChatGPT / DeepSeek) com o mesmo treinamento do app.
const ENDPOINTS = {
  openai: ['https://api.openai.com/v1/chat/completions', 'gpt-5-mini'],
  deepseek: ['https://api.deepseek.com/chat/completions', 'deepseek-v4-flash']
}

async function post(url, body, headers = {}) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.json()
}

export class Ai {
  constructor(getCfg, db, log) { this.getCfg = getCfg; this.db = db; this.log = log }
  get c() { return this.getCfg() }
  isConfigured() { const a = this.c.ai; return !!(a.enabled && a.apiKey) }
  /** Tem chave (mesmo com a IA das conversas desligada): os comandos usam. */
  hasKey() { return !!this.c.ai?.apiKey }

  async raw(system, user) {
    const a = this.c.ai
    if (a.provider === 'gemini' || !ENDPOINTS[a.provider]) {
      const model = a.model || 'gemini-2.5-flash'
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        system_instruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }]
      }, { 'x-goog-api-key': a.apiKey })
      return j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || null
    }
    const [url, def] = ENDPOINTS[a.provider]
    const j = await post(url, { model: a.model || def, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, { Authorization: `Bearer ${a.apiKey}` })
    return j.choices?.[0]?.message?.content || null
  }

  /** Transcreve audio (Gemini ou OpenAI). Retorna texto ou null. */
  async transcribe(buf, mime = 'audio/ogg') {
    const a = this.c.ai
    if (!a.apiKey) return null
    try {
      if (a.provider === 'openai') {
        const fd = new FormData()
        fd.append('file', new Blob([buf], { type: mime }), 'audio.ogg')
        fd.append('model', 'gpt-4o-mini-transcribe'); fd.append('language', 'pt')
        const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${a.apiKey}` }, body: fd, signal: AbortSignal.timeout(45000) })
        if (!r.ok) throw new Error('HTTP ' + r.status)
        return (await r.json()).text?.trim() || null
      }
      if (a.provider !== 'gemini' && ENDPOINTS[a.provider]) return null // DeepSeek nao ouve audio
      const model = a.model || 'gemini-2.5-flash'
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        contents: [{ role: 'user', parts: [
          { text: 'Transcreva este áudio de WhatsApp em português do Brasil. Responda SOMENTE com o texto falado, sem comentários.' },
          { inline_data: { mime_type: mime.split(';')[0], data: Buffer.from(buf).toString('base64') } }
        ] }]
      }, { 'x-goog-api-key': a.apiKey })
      return j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim() || null
    } catch (e) { this.log.warn('Transcrição falhou: ' + e.message); return null }
  }

  async ask(system, user, retries = 1) {
    if (!this.c.ai.apiKey) return null
    for (let i = 0; i <= retries; i++) {
      try { const r = await this.raw(system, user); if (r && r.trim()) return r.trim() } catch (e) { this.log.warn('IA falhou: ' + e.message) }
    }
    return null
  }

  cleanup(s) {
    const max = this.c.ai.maxChars || 700
    let t = String(s).trim().replaceAll('**', '*').replace(/^#+\s*/gm, '')
    if (t.length > max + 200) t = t.slice(0, max).replace(/\s\S*$/, '') + '…'
    return t
  }

  /** Texto a mandar para a IA, ou null = ficar em silencio (modo "so comandos"). */
  gate(message) {
    const a = this.c.ai
    if (a.answerMode !== 'commands') return message
    const lower = message.trim().toLowerCase()
    for (const cmd of String(a.commands || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean))
      if (lower.startsWith(cmd)) return message.trim().slice(cmd.length).trim() || 'Olá'
    return null
  }

  systemPrompt(chatKey) {
    const a = this.c.ai
    let s = String(a.systemPrompt || 'Você é um atendente virtual de WhatsApp.').trim()
    if (a.personaName) s += `\n\nSeu nome é ${a.personaName}.`
    if (a.tone) s += `\nTom de voz: ${a.tone}.`
    s += `\nResponda sempre em português do Brasil, com no máximo ${a.maxChars || 700} caracteres.`
    s += a.useEmojis === false ? ' Não use emojis.' : ' Pode usar emojis com moderação.'
    s += ' Formatação do WhatsApp: *negrito*, _itálico_. Nunca use Markdown com # ou **.'
    if (a.knowledge) s += '\n\nInformações do negócio (use para responder):\n' + String(a.knowledge).trim()
    if (a.rules) s += '\n\nRegras obrigatórias:\n' + String(a.rules).trim()
    const ex = (a.examples || []).filter(e => e.q && e.a).slice(0, 40)
    if (ex.length) s += '\n\nExemplos de como você deve responder (siga o estilo e as informações):' + ex.map(e => `\nCliente: ${e.q.trim()}\nVocê: ${e.a.trim()}`).join('')
    if (chatKey && a.useLeadContext !== false) {
      const c = this.db.contact(chatKey); const lead = this.db.lastLeadAnswers(chatKey)
      if (c?.name || c?.tags?.length || lead) {
        s += '\n\nDados conhecidos deste cliente (use para personalizar, não repita tudo):'
        if (c?.name) s += `\n- Nome: ${c.name}`
        if (c?.tags?.length) s += `\n- Etiquetas: ${c.tags.join(', ')}`
        if (lead) for (const [k, v] of Object.entries(lead)) s += `\n- ${k}: ${v}`
      }
    }
    return s
  }

  async chat(chatKey, message) {
    const turns = this.c.ai.memoryTurns ?? 6
    const hist = turns > 0 ? this.db.memory(chatKey, turns) : []
    const user = hist.length ? 'Histórico recente da conversa (mais antigo primeiro):\n' + hist.map(([r, t]) => (r === 'user' ? 'Cliente: ' : 'Você: ') + t).join('\n') + '\n\nNova mensagem do cliente:\n' + message : message
    const r = await this.ask(this.systemPrompt(chatKey), user, 1)
    const clean = r && this.cleanup(r)
    if (clean && turns > 0) { this.db.remember(chatKey, 'user', message, turns); this.db.remember(chatKey, 'bot', clean, turns) }
    return clean || this.c.ai.fallbackText || null
  }

  async classifyOption(question, options, answer, multi) {
    const sys = 'Você classifica respostas de enquetes. Responda SOMENTE com os números das opções escolhidas separados por vírgula (ex: 2 ou 1,3), ou 0 se a resposta não corresponde a nenhuma opção.'
    const user = `Pergunta: ${question}\n` + options.map((o, i) => `${i + 1}) ${o}`).join('\n') + `\n${multi ? 'Pode haver mais de uma opção.' : 'Apenas UMA opção.'}\nResposta do cliente: ${answer}`
    const r = await this.ask(sys, user, 0)
    const nums = [...new Set((r || '').match(/\d+/g)?.map(Number).filter(n => n >= 1 && n <= options.length).map(n => n - 1) || [])]
    return multi ? nums : nums.slice(0, 1)
  }

  async writeFinal(flow, name, answers) {
    const user = `O cliente "${name}" acabou de responder o questionário "${flow.name}".\nRespostas:\n` +
      Object.entries(answers).map(([k, v]) => `- ${k}: ${v}`).join('\n') +
      `\n\nTarefa: ${flow.aiFinalPrompt || 'Agradeça e resuma as respostas.'}\nEscreva apenas a mensagem que será enviada ao cliente no WhatsApp.`
    const r = await this.ask(this.systemPrompt(null), user, 1)
    return r && this.cleanup(r)
  }
}
