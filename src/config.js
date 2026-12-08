// Configuracao enviada pelo app (aba Conversa + IA + ajustes). Mesmos nomes do app.
import path from 'node:path'
import { JsonStore } from './store.js'

export const DEFAULTS = {
  botEnabled: true,
  flowsEnabled: true,
  flows: [],
  settings: {
    reminderMinutes: 15,
    reminderText: '⏰ {primeiro_nome}, ainda está por aí? É só responder a pergunta acima. 😊',
    timeoutMinutes: 120,
    invalidText: 'Não entendi 🤔 Responda com o *número* da opção (ex: 1).',
    aiUnderstandAnswers: true,
    humanKeywords: 'atendente, humano, falar com alguem, pessoa real',
    humanMessage: '👤 Tudo bem! Um atendente vai continuar a conversa com você em breve.',
    humanPauseMinutes: 120,
    cancelKeywords: 'cancelar, sair, parar',
    backKeywords: 'voltar, anterior',
    restartKeywords: 'reiniciar, recomecar, começar de novo',
    typingDelayMs: 1500,
    respectWorkHours: false,
    workHoursEnabled: false, workStartHour: 8, workEndHour: 18,
    outsideHoursMessage: '',
    ignoreGroups: true,
    ownerTakeover: false, // pausar o robo quando o dono digita pelo celular (desligado por padrao)
    ownerPauseMinutes: 60,
    blocked: '',
    timezone: 'America/Sao_Paulo'
  },
  ai: {
    enabled: false, provider: 'gemini', model: '', apiKey: '', systemPrompt: '',
    answerMode: 'all', commands: '/ia, !ia, bot', personaName: '', tone: 'simpático e direto',
    rules: '', knowledge: '', examples: [], memoryTurns: 6, maxChars: 700, useEmojis: true,
    useLeadContext: true, fallbackText: ''
  },
  // Comandos / figurinhas / IA de imagem e voz
  media: {
    enabled: true, who: 'all', allowList: '', admins: '', groups: true, autoSticker: false,
    pack: 'AutoReply', author: '', menuTitle: 'Menu de comandos', dailyLimit: 15,
    imageProvider: 'gemini', imageKey: '', imageModel: '', removeBgKey: '', voice: '', bgPng: false,
    ownerCommands: true, ownerDelete: false, freeTranscribe: true, hfToken: '', deepseekKey: '', deepseekModel: '', cfAccount: '', cfToken: '', vercelToken: '', siteForAll: false
  },
  // Pix: chave pronta (BR Code gerado aqui) ou gateway (cobranca com confirmacao automatica)
  pix: {
    enabled: true, forAll: true, mode: 'key', key: '', name: '', city: '', gateway: 'mercadopago', token: '', email: '',
    expiresMin: 60, minValue: 1, maxValue: 10000, notifyOwner: true,
    msgCreated: '💠 *Pix de {valor}*\n{descricao}\n\nCopie o código abaixo e cole no app do seu banco (Pix Copia e Cola). Pedido *#{id}*',
    msgPaid: '✅ *Pagamento aprovado!* Obrigado, {nome}! 🎉\nPedido *#{id}* – {valor}\n{descricao}',
    msgRejected: '❌ Não conseguimos confirmar o pagamento do pedido *#{id}*. {motivo}\nSe já pagou, mande o comprovante aqui.',
    msgWaiting: '🕐 Recebemos! Vamos conferir o pagamento do pedido *#{id}* e já te avisamos.'
  },
  lines: []
}

export class Config {
  constructor(dir, kv = null) {
    this.s = new JsonStore(path.join(dir, 'config.json'), DEFAULTS, kv)
    const d = this.s.data
    d.settings = { ...DEFAULTS.settings, ...(d.settings || {}) }
    d.ai = { ...DEFAULTS.ai, ...(d.ai || {}) }
    d.media = { ...DEFAULTS.media, ...(d.media || {}) }
    d.pix = { ...DEFAULTS.pix, ...(d.pix || {}) }
    d.lines ||= []
  }
  get data() { return this.s.data }
  /** Mescla o que veio do app. Chave da IA vazia = mantem a atual (o app pode nao reenviar). */
  update(patch) {
    const d = this.s.data
    if (Array.isArray(patch.flows)) d.flows = patch.flows
    for (const k of ['botEnabled', 'flowsEnabled']) if (typeof patch[k] === 'boolean') d[k] = patch[k]
    // quem editou por ultimo (web ou app) - o app usa para saber se deve baixar as mudancas
    if (patch.flows || patch.settings || patch.ai) d.configSource = patch.source === 'web' ? 'web' : 'app'
    if (patch.settings) d.settings = { ...d.settings, ...patch.settings }
    if (patch.ai) {
      const old = d.ai.apiKey || ''
      d.ai = { ...d.ai, ...patch.ai }
      if (!patch.ai.apiKey || patch.ai.apiKey === '•••') d.ai.apiKey = old
    }
    if (patch.media) {
      const old = { imageKey: d.media.imageKey, removeBgKey: d.media.removeBgKey, hfToken: d.media.hfToken, deepseekKey: d.media.deepseekKey, cfToken: d.media.cfToken, vercelToken: d.media.vercelToken }
      d.media = { ...d.media, ...patch.media }
      for (const k of ['imageKey', 'removeBgKey', 'hfToken', 'deepseekKey', 'cfToken', 'vercelToken']) {
        if (!patch.media[k] || String(patch.media[k]).startsWith('•')) d.media[k] = old[k] || ''
        if (patch.media[k + 'Clear']) { d.media[k] = ''; delete d.media[k + 'Clear'] }
      }
    }
    if (patch.pix) {
      const old = d.pix.token, oldGw = d.pix.gateway
      d.pix = { ...d.pix, ...patch.pix }
      if (!patch.pix.token || String(patch.pix.token).startsWith('•')) d.pix.token = patch.pix.gateway && patch.pix.gateway !== oldGw ? '' : old || '' // trocou de gateway: o token antigo nao serve
    }
    d.updatedAt = Date.now()
    this.s.flush()
  }
  /** Versao sem segredos para mostrar no painel. */
  publicView() {
    const d = structuredClone(this.s.data)
    d.ai.apiKey = d.ai.apiKey ? '•••' : ''
    for (const k of ['imageKey', 'removeBgKey', 'hfToken', 'deepseekKey', 'cfToken', 'vercelToken']) d.media[k] = d.media[k] ? '•••' : ''
    if (d.pix) d.pix.token = d.pix.token ? '•••' : ''
    return d
  }
}
