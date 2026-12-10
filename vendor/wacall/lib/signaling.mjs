import { randomBytes } from "node:crypto";
// robo: logs do motor vao para um gancho silencioso (no Render 0.1 CPU, imprimir tudo travava a chamada)
const vlog = (...a) => globalThis.__callLog?.(0, a);
const verr = (...a) => globalThis.__callLog?.(1, a);
// robo: chamada em GRUPO = tem <group_info> (roster) ou group-jid. "joinable" NAO serve: o WhatsApp manda joinable=1 em ligacao 1:1 tambem.
export const isGroupOffer = (n) => !!(n?.attrs?.["group-jid"] || (Array.isArray(n?.content) && n.content.some((c) => c?.tag === "group_info")));
// robo: o motor so entende LID no formato de aparelho ("X:0@lid"). "X@lid" puro ele le como "X@s.whatsapp.net" -> participante errado.
export const lidNormalize = (nd) => { let n = 0; const fix = (x) => { if (!x || typeof x !== "object") return; for (const k of Object.keys(x.attrs || {})) { const v = String(x.attrs[k]); if (/^\d+@lid$/.test(v)) { x.attrs[k] = v.replace("@lid", ":0@lid"); n++; } } if (Array.isArray(x.content)) x.content.forEach(fix); }; fix(nd); return n; };

/**
 * Signaling bridge.
 *
 * Glues the WASM VoIP stack to Baileys: encrypts outbound `offer` / `enc_rekey`
 * stanzas, decrypts inbound ones, manages TC tokens, multi-device JID routing,
 * and signal-session refresh.
 *
 * @author ShellTear
 */
const S_WHATSAPP_NET = "@s.whatsapp.net";
const TC_TOKEN_REQUEST_TIMEOUT_MS = 3500;
const SESSION_CACHE_TTL_MS = 5 * 60_000;
const ACK_TIMEOUT_MS = 15_000;
let _baileysModule = null;
const loadBaileys = async () => {
    if (_baileysModule)
        return _baileysModule;
    _baileysModule = await import("baileys");
    return _baileysModule;
};
const getNodeChildren = (node) => Array.isArray(node.content) ? node.content : [];
const setNodeChildren = (node, children) => {
    node.content = children.length ? children : undefined;
};
const replaceNodeChild = (node, tag, nextChild) => {
    const children = getNodeChildren(node);
    const index = children.findIndex((c) => c.tag === tag);
    if (index >= 0)
        children[index] = nextChild;
    else
        children.push(nextChild);
    setNodeChildren(node, children);
};
const removeNodeChildrenByTag = (node, tag) => {
    setNodeChildren(node, getNodeChildren(node).filter((c) => c.tag !== tag));
};
const parseCountAttr = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};
export class SignalingBridge {
    #sock;
    #baileys = null;
    #voip = null;
    #observedTcTokens = new Map();
    #pendingTcTokenWaiters = new Map();
    #ensuredSignalSessions = new Map();
    #remoteDevicePeerByCallId = new Map();
    #remoteObfuscatedPeerByCallId = new Map();
    #remoteXmppRoutePeerByCallId = new Map();
    #incomingCallPeerById = new Map();
    #outgoingSignalingQueue = Promise.resolve(undefined);
    #incomingSignalingQueue = Promise.resolve(undefined);
    constructor(config) {
        this.#sock = config.sock;
    }
    /** Hand the WASM engine in so we can dispatch ack callbacks back to it. */
    attachEngine = (voip) => {
        this.#voip = voip;
    };
    init = async () => {
        this.#baileys = await loadBaileys();
        // Hook auth-state writes so we observe TC tokens as they land.
        const originalKeysSet = this.#sock.authState.keys.set.bind(this.#sock.authState.keys);
        this.#sock.authState.keys.set = async (data) => {
            const result = await originalKeysSet(data);
            for (const [jid, entry] of Object.entries(data?.tctoken ?? {})) {
                if (entry?.token instanceof Uint8Array && entry.token.length > 0) {
                    this.#rememberTcToken(jid, entry.token, entry.timestamp);
                }
            }
            return result;
        };
    };
    sendSignaling = (peerJid, callId, xmlPayload) => {
        this.#outgoingSignalingQueue = this.#outgoingSignalingQueue
            .then(() => this.#doSendSignaling(peerJid, callId, xmlPayload))
            .catch((err) => {
            verr("[Signaling] Error in sendSignaling:", err);
        });
    };
    processIncomingCall = (node, voip, activeCallId) => {
        this.#incomingSignalingQueue = this.#incomingSignalingQueue
            .then(() => this.#doProcessIncomingCall(node, voip, activeCallId))
            .catch((err) => {
            verr("[Signaling] Error in processIncomingCall:", err);
        });
        return this.#incomingSignalingQueue;
    };
    processIncomingReceipt = (node, voip, activeCallId) => {
        this.#incomingSignalingQueue = this.#incomingSignalingQueue
            .then(() => this.#doProcessIncomingReceipt(node, voip, activeCallId))
            .catch((err) => {
            verr("[Signaling] Error in processIncomingReceipt:", err);
        });
        return this.#incomingSignalingQueue;
    };
    requestTcToken = async (jid) => {
        const userJid = this.#toBareJid(jid);
        const cached = await this.#getTcToken(userJid);
        if (cached?.length)
            return cached;
        try {
            const response = await this.#sock.getPrivacyTokens([userJid]);
            const { getBinaryNodeChild, getAllBinaryNodeChildren } = this.#baileys;
            const tokensNode = getBinaryNodeChild(response, "tokens") ??
                getBinaryNodeChild(getBinaryNodeChild(response, "iq"), "tokens");
            const tokenNodes = tokensNode
                ? getAllBinaryNodeChildren(tokensNode).filter((c) => c.tag === "token")
                : [];
            for (const tokenNode of tokenNodes) {
                const tokenJid = String(tokenNode.attrs.jid ?? "");
                if (this.#baileys.jidNormalizedUser(tokenJid) !== this.#baileys.jidNormalizedUser(userJid))
                    continue;
                const content = tokenNode.content;
                if (content instanceof Uint8Array && content.length > 0) {
                    const token = Buffer.from(content);
                    await this.#sock.authState.keys.set({
                        tctoken: { [userJid]: { token, timestamp: String(tokenNode.attrs.t ?? "") } },
                    });
                    return token;
                }
            }
        }
        catch { }
        return this.#getTcToken(userJid);
    };
    ensureTcToken = async (...jids) => {
        const uniqueJids = [
            ...new Set(jids.map((j) => this.#toBareJid(String(j ?? "").trim())).filter(Boolean)),
        ];
        for (const jid of uniqueJids) {
            const cached = await this.#getTcToken(jid);
            if (cached?.length)
                return cached;
        }
        for (const jid of uniqueJids) {
            const fetched = await Promise.race([
                this.requestTcToken(jid),
                new Promise((r) => setTimeout(() => r(undefined), TC_TOKEN_REQUEST_TIMEOUT_MS)),
            ]);
            if (fetched?.length)
                return fetched;
        }
        return undefined;
    };
    discoverPeerDevices = async (peerLidJid) => {
        const devices = await this.#sock.getUSyncDevices([peerLidJid], true, false);
        return this.#normalizeStartCallPeerList(devices.map((d) => d.jid).filter(Boolean));
    };
    ensureSessionsForPeers = async (jids) => {
        const targets = this.#expandSignalSessionTargets(jids);
        if (targets.length)
            await this.#ensureSignalSessions(targets, true);
    };
    resolveLid = async (pnJid) => this.#sock.signalRepository.lidMapping?.getLIDForPN(pnJid);
    issueTcToken = async (jid) => {
        const userJid = this.#toBareJid(jid);
        const issuedAt = Math.floor(Date.now() / 1000);
        try {
            await this.#sock.query({
                tag: "iq",
                attrs: {
                    to: S_WHATSAPP_NET, type: "set", xmlns: "privacy",
                    id: this.#sock.generateMessageTag(),
                },
                content: [{
                        tag: "tokens", attrs: {},
                        content: [{
                                tag: "token",
                                attrs: { jid: userJid, t: String(issuedAt), type: "trusted_contact" },
                            }],
                    }],
            });
            return true;
        }
        catch {
            return false;
        }
    };
    getRemoteDeviceJid = (callId) => this.#remoteDevicePeerByCallId.get(callId);
    // ─── private — outbound signaling ─────────────────────────────────────────
    #doSendSignaling = async (peerJid, callId, xmlPayload) => {
        const { decodeBinaryNode, getBinaryNodeChild } = this.#baileys;
        const rawPayload = Buffer.from(xmlPayload);
        let voipNode;
        try {
            voipNode = await decodeBinaryNode(Buffer.concat([Buffer.from([0]), rawPayload]));
        }
        catch {
            voipNode = await decodeBinaryNode(rawPayload);
        }
        const signalingTag = String(voipNode.tag);
        const g0 = globalThis.__gcall;
        const lidFix = (j) => { const m = String(j).match(/^(\d+)(:\d+)?@s\.whatsapp\.net$/); if (g0?.group && m && (g0.offer?.lid || []).concat(g0.offer?.creator || []).some((x) => String(x).startsWith(m[1] + "@") || String(x).startsWith(m[1] + ":"))) return `${m[1]}${m[2] || ""}@lid`; return j; };
        if (g0?.group) { const pj = lidFix(peerJid); if (pj !== peerJid) { vlog(`[Signaling] GRUPO: destino ${peerJid} corrigido para ${pj}`); peerJid = pj; } const walk = (nd) => { if (!nd || typeof nd !== "object") return; for (const k of Object.keys(nd.attrs || {})) { const f = lidFix(nd.attrs[k]); if (f !== nd.attrs[k]) nd.attrs[k] = f; } if (Array.isArray(nd.content)) nd.content.forEach(walk); }; walk(voipNode); }
        const effectivePeerJid = this.#resolveOutboundPeerJid(callId, peerJid);
        vlog(`[Signaling] Preparing outbound stanza <${signalingTag}> to ${effectivePeerJid} (callId: ${callId})`);
        if (signalingTag === "offer" && !voipNode.attrs["call-creator"]) {
            const selfLid = this.#sock.authState.creds.me?.lid;
            if (selfLid)
                voipNode.attrs["call-creator"] = selfLid;
        }
        // Multi-destination encryption (offer/enc_rekey with <destination>).
        const destination = getBinaryNodeChild(voipNode, "destination");
        if (destination) {
            const destinations = getNodeChildren(destination);
            const destinationJids = destinations
                .map((n) => String(n.attrs.jid ?? "").trim())
                .filter(Boolean);
            const sessionTargets = this.#expandSignalSessionTargets(destinationJids);
            if (sessionTargets.length)
                await this.#ensureSignalSessions(sessionTargets, signalingTag === "offer");
            const rootEnc = getBinaryNodeChild(voipNode, "enc");
            const encCount = parseCountAttr(rootEnc?.attrs.count);
            let includeDeviceIdentity = false;
            for (const destNode of destinations) {
                const targetJid = String(destNode.attrs.jid ?? "").trim();
                const destEnc = getBinaryNodeChild(destNode, "enc");
                if (!targetJid || !destEnc || !(destEnc.content instanceof Uint8Array))
                    continue;
                try {
                    const encrypted = await this.#encryptCallKey(targetJid, destEnc.content, encCount);
                    includeDeviceIdentity = includeDeviceIdentity || encrypted.shouldIncludeDeviceIdentity;
                    setNodeChildren(destNode, [encrypted.encNode]);
                }
                catch {
                    for (const d of destinations)
                        removeNodeChildrenByTag(d, "enc");
                    break;
                }
            }
            if (includeDeviceIdentity)
                this.#appendDeviceIdentity(voipNode);
            await this.#sendCallStanza(this.#toBareJid(peerJid), voipNode, signalingTag, effectivePeerJid, peerJid);
            return;
        }
        // Single-target encryption.
        if (signalingTag === "offer" || signalingTag === "enc_rekey") {
            const enc = getBinaryNodeChild(voipNode, "enc");
            if (enc && enc.content instanceof Uint8Array) {
                const targetJid = this.#toCallDeviceJid(effectivePeerJid);
                const encrypted = await this.#encryptCallKey(targetJid, enc.content, parseCountAttr(enc.attrs.count));
                replaceNodeChild(voipNode, "enc", encrypted.encNode);
                if (encrypted.shouldIncludeDeviceIdentity)
                    this.#appendDeviceIdentity(voipNode);
                await this.#sendCallStanza(targetJid, voipNode, signalingTag, effectivePeerJid, peerJid);
                return;
            }
        }
        // Non-encrypted signaling (accept, transport, terminate, etc.).
        const dz = globalThis.__gcall?.disguised, dzId = String(voipNode?.attrs?.["call-id"] || "");
        const routeTo = (dz && dzId === dz && !process.env.GDZPEER) ? dz + "@call" : String(effectivePeerJid).endsWith("@call") ? String(effectivePeerJid) : signalingTag !== "offer" && signalingTag !== "enc_rekey"
            ? this.#toBareJid(effectivePeerJid)
            : this.#toCallDeviceJid(effectivePeerJid);
        await this.#sendCallStanza(routeTo, voipNode, signalingTag, effectivePeerJid, peerJid);
    };
    /**
     * Send a call stanza and feed the resulting server ack back to the WASM —
     * without this, the WASM stalls and never receives the relay-list update.
     */
    #sendCallStanza = async (routeTo, voipNode, signalingTag, effectivePeerJid, callbackPeerJid) => {
        const stanzaId = this.#sock.generateMessageTag();
        vlog(`[Signaling] Sending call stanza <${signalingTag}> to: ${routeTo} (tag id: ${stanzaId})...`);
        if (globalThis.__gcall?.group && signalingTag === "accept" && String(routeTo).endsWith("@call") && globalThis.__gcall.injectVideo && Array.isArray(voipNode.content) && !voipNode.content.some((c) => c?.tag === "video")) {
            const ov = globalThis.__gcall.offer?.video || {};
            const v = { tag: "video", attrs: { screen_width: "720", screen_height: "1280", device_orientation: "0", enc: "vp8", dec: ov.dec ? "vp8," + ov.dec : "vp8,H264" } };
            const ai = voipNode.content.map((c) => c?.tag).lastIndexOf("audio");
            voipNode.content.splice(ai >= 0 ? ai + 1 : 0, 0, v);
            vlog("[Signaling] GRUPO: <video> injetado no accept");
        }
        if (globalThis.__gcall?.group) { const dump = (n, d) => Array.isArray(n?.content) ? n.content.map((c) => `${" ".repeat(d)}<${c.tag} ${JSON.stringify(c.attrs || {})}${c.content instanceof Uint8Array ? " " + c.content.length + "b" : ""}>\n` + dump(c, d + 1)).join("") : ""; vlog(`[Signaling] GRUPO saida <${signalingTag}> ${JSON.stringify(voipNode.attrs)}\n${dump(voipNode, 1)}`); }
        await this.#sock.sendNode({
            tag: "call",
            attrs: { to: routeTo, id: stanzaId },
            content: [voipNode],
        });
        void (async () => {
            try {
                const ackNode = await this.#sock.waitForMessage(stanzaId, ACK_TIMEOUT_MS);
                if (!ackNode || !this.#voip)
                    return;
                vlog(`✅ [Signaling] Received server ACK for stanza <${signalingTag}> (type: ${ackNode.attrs?.type || "ok"}) ${JSON.stringify(ackNode.attrs || {})}`);
                if (globalThis.__gcall?.group) { const dump = (n, d) => Array.isArray(n?.content) ? n.content.map((c) => `${" ".repeat(d)}<${c.tag} ${JSON.stringify(c.attrs || {})}${c.content instanceof Uint8Array ? " " + c.content.length + "b" : ""}>\n` + dump(c, d + 1)).join("") : ""; vlog(`[Signaling] GRUPO ack <${signalingTag}> conteudo:\n${dump(ackNode, 1)}`); }
                if (signalingTag === "lobby") setTimeout(() => globalThis.__onLobbyAck?.(ackNode), 0);
                const { encodeBinaryNode } = this.#baileys;
                if (globalThis.__gcall?.group) { const n = lidNormalize(ackNode); if (n) vlog(`[Signaling] GRUPO: ${n} jid(s) @lid -> formato do motor no ack <${signalingTag}>`); }
                // robo: resposta do lobby com versao (transaction-id) maior que a da entrada faz o motor recriar o
                // proprio robo no FIM da lista de participantes; ai ele liga o audio dos outros antes do nosso e aborta
                // ("No local audio stream" -> robo mudo, todos veem "reconectando"). Mesma versao = lista intacta.
                if (globalThis.__gcall?.group && signalingTag === "lobby") {
                    const gi = Array.isArray(ackNode.content) ? ackNode.content.find((c) => c?.tag === "group_info") : null, jtx = globalThis.__gcall.offer?.tx;
                    if (gi?.attrs && jtx != null && String(gi.attrs["transaction-id"]) !== String(jtx)) { vlog(`[Signaling] GRUPO: versao do lobby ${gi.attrs["transaction-id"]} -> ${jtx} (mantem o robo primeiro na lista)`); gi.attrs["transaction-id"] = String(jtx); }
                }
                const ackPayload = Buffer.from(encodeBinaryNode(ackNode)).toString("base64");
                const tcToken = String(effectivePeerJid).endsWith("@call") ? undefined : await this.ensureTcToken(effectivePeerJid, callbackPeerJid);
                try {
                    this.#voip.handleSignalingAck({
                        payload: ackPayload,
                        ackError: ackNode.attrs?.error ?? "0",
                        msgType: ackNode.attrs?.type ?? signalingTag,
                        peerJid: effectivePeerJid,
                        extraData: tcToken,
                    });
                }
                catch { }
            }
            catch (err) {
                vlog(`⚠️ [Signaling] Timeout waiting for ACK of <${signalingTag}>:`, err?.message || err);
            }
        })();
    };
    // ─── private — inbound signaling ──────────────────────────────────────────
    #doProcessIncomingCall = async (node, voip, activeCallId) => {
        const { getAllBinaryNodeChildren, getBinaryNodeChild, encodeBinaryNode } = this.#baileys;
        const voipChild = getAllBinaryNodeChildren(node)[0];
        if (!voipChild)
            return;
        const incomingCallId = String(voipChild.attrs["call-id"] ?? voipChild.attrs.call_id ?? "");
        if (!globalThis.__gcall?.group && voipChild.tag === "group_update") { try { globalThis.__onGroupUpgrade?.(voipChild); } catch (e) { verr("[Signaling] 1:1->grupo:", e?.message || e); } }
        if (globalThis.__gcall?.group && voipChild.tag !== "offer") { const dump = (n, d) => Array.isArray(n?.content) ? n.content.map((c) => `${" ".repeat(d)}<${c.tag} ${JSON.stringify(c.attrs || {})}${c.content instanceof Uint8Array ? " " + c.content.length + "b" : ""}>\n` + dump(c, d + 1)).join("") : ""; vlog(`[Signaling] GRUPO entrada <${voipChild.tag}> node=${JSON.stringify(node.attrs)} attrs=${JSON.stringify(voipChild.attrs)}\n${dump(voipChild, 1)}`); try { globalThis.__onGroupIn?.(voipChild.tag, voipChild); } catch { } try { globalThis.__onGroupRoster?.(voipChild.tag, voipChild, node); } catch (e) { verr("roster", e?.message); } if (voipChild.tag === "terminate" && globalThis.__gcall.joining === incomingCallId) { vlog("[Signaling] GRUPO: terminate NAO repassado ao motor durante a entrada"); return; } }
        if (voipChild.tag === "offer") {
            vlog(`[Signaling] Inbound <offer> attrs:`, JSON.stringify(voipChild.attrs));
            if (Array.isArray(voipChild.content)) {
                vlog(`[Signaling] Inbound <offer> children:`, voipChild.content.map((c) => c?.tag || typeof c));
                for (const child of voipChild.content) {
                    if (child && typeof child === "object") {
                        vlog(`[Signaling]   <${child.tag}>: attrs=${JSON.stringify(child.attrs || {})}`, child.content instanceof Uint8Array ? `(${child.content.length} bytes)` : "");
                        if (child.tag === "relay" || child.tag === "group_info") { const dump = (n, d) => Array.isArray(n?.content) ? n.content.map((c) => `${" ".repeat(d)}<${c.tag} ${JSON.stringify(c.attrs || {})}${c.content instanceof Uint8Array ? " " + c.content.length + "b" : ""}>\n` + dump(c, d + 1)).join("") : ""; vlog(`[Signaling] dump <${child.tag}>:\n` + dump(child, 1)); }
                    }
                }
            }
        }
        const callIdForRouting = incomingCallId || activeCallId;
        if (voipChild.tag !== "offer" && activeCallId && incomingCallId && incomingCallId !== activeCallId)
            return;
        const senderDeviceJid = String(voipChild.attrs.participant ?? "") ||
            String(node.attrs.participant ?? "") ||
            String(node.attrs.from ?? "") ||
            String(voipChild.attrs["call-creator"] ?? "");
        const callbackPeerJid = String(node.attrs.from ?? "") || senderDeviceJid;
        const platform = voipChild.attrs.platform ?? node.attrs.platform ?? "";
        const appVersion = voipChild.attrs.version ?? node.attrs.version ?? "";
        const epochId = voipChild.attrs.e ?? node.attrs.e ?? "0";
        const timestamp = voipChild.attrs.t ?? node.attrs.t ?? "0";
        const offline = !!(voipChild.attrs.offline ?? node.attrs.offline);
        let usableNode = voipChild;
        if (getBinaryNodeChild(voipChild, "enc")) {
            usableNode = await this.#maybeDecryptEnc(voipChild, senderDeviceJid);
        }
        if (globalThis.__gcall?.group && usableNode.tag !== "offer") {
            const n = lidNormalize(usableNode);
            if (n) vlog(`[Signaling] GRUPO: ${n} jid(s) @lid -> formato do motor em <${usableNode.tag}>`);
        }
        if (usableNode.tag === "offer" && globalThis.__gcall?.disguised && String(usableNode.attrs?.["call-id"] || "") === globalThis.__gcall.disguised && Array.isArray(usableNode.content) && !usableNode.content.some((c) => c?.tag === "enc")) {
            // robo: offer de grupo nao traz chave 1:1 -> chave propria (o grupo troca as chaves depois via enc_rekey)
            usableNode.content.push({ tag: "enc", attrs: { v: "2", type: "msg" }, content: new Uint8Array(randomBytes(32)) });
            vlog("[Signaling] GRUPO disfarcado: chave de chamada propria adicionada ao offer");
        }
        if (usableNode.tag === "offer") {
            const creator = String(usableNode.attrs["call-creator"] ?? "");
            if (creator) {
                const normalizedCreator = this.#toCallDeviceJid(creator);
                if (normalizedCreator !== creator) {
                    vlog(`[Signaling] Normalizing offer call-creator from "${creator}" to "${normalizedCreator}" (ensuring TAGS.AD_JID with LID domainType for WASM)`);
                    usableNode.attrs["call-creator"] = normalizedCreator;
                }
            }
            const participant = String(usableNode.attrs.participant ?? "");
            if (participant) {
                const normalizedParticipant = this.#toCallDeviceJid(participant);
                if (normalizedParticipant !== participant) {
                    usableNode.attrs.participant = normalizedParticipant;
                }
            }
        }
        const b64 = Buffer.from(encodeBinaryNode(usableNode)).toString("base64");
        const storedPeerJid = callIdForRouting ? this.#incomingCallPeerById.get(callIdForRouting) : undefined;
        let mappedRemoteDeviceJid = callIdForRouting ? this.#remoteDevicePeerByCallId.get(callIdForRouting) : undefined;
        if (callIdForRouting && (callbackPeerJid || senderDeviceJid)) {
            this.#remoteXmppRoutePeerByCallId.set(callIdForRouting, callbackPeerJid || senderDeviceJid);
            const hinted = this.#pickConcreteRouteHint(senderDeviceJid, callbackPeerJid);
            if (hinted && hinted !== mappedRemoteDeviceJid) {
                mappedRemoteDeviceJid = hinted;
                this.#remoteDevicePeerByCallId.set(callIdForRouting, hinted);
            }
        }
        let routedPeerJid = usableNode.tag === "offer"
            ? this.#preferDeviceRouteJid(senderDeviceJid, callbackPeerJid, storedPeerJid)
            : this.#preferOrderedRouteJid(mappedRemoteDeviceJid, storedPeerJid, senderDeviceJid, callbackPeerJid);
        { // robo: cada mensagem vai ao motor com o remetente REAL. Antes, em grupo, tudo ia com o "par guardado" da chamada:
          // as msgs da mae entravam como se fossem do criador (chaves/transport trocados) e, se o servidor falasse antes da
          // offer (re-ring), o par guardado virava o proprio servidor (...@call -> "77A4:0@s.whatsapp.net") e o motor
          // descartava TUDO como "unknown user" (inclusive o group_update com os relays) -> robo travado reconectando.
          // Msg do servidor da chamada (@call) vai como o criador (o motor so aceita participantes que conhece).
            const g = globalThis.__gcall, raw = String(voipChild.attrs.participant || node.attrs.participant || node.attrs.from || "");
            // so na chamada de grupo cuja offer ja chegou (msg de outra chamada / antes da offer fica como estava: o motor ignora)
            const fromCall = raw.endsWith("@call"), inGroup = !!g?.group && usableNode.tag !== "offer" && (!callIdForRouting || !g.offer?.callId || g.offer.callId === callIdForRouting);
            if (inGroup) {
                const J = /^(\d+)(:\d+)?@(lid|s\.whatsapp\.net)$/, o = g.offer || {}, num = (j) => String(j || "").split(/[:@]/)[0];
                const m = fromCall ? String(voipChild.attrs["call-creator"] || usableNode.attrs?.["call-creator"] || o.creator || "").match(J) : raw.match(J);
                if (m) {
                    const want = g?.peerFmt === "pn" ? "s.whatsapp.net" : "lid", li = (o.lid || []).map(num), pi = (o.pn || []).map(num);
                    let n = m[1];
                    if (want === "lid" && m[3] !== "lid") { const i = pi.indexOf(n); if (i >= 0 && li[i]) n = li[i]; }
                    else if (want !== "lid" && m[3] === "lid") { const i = li.indexOf(n); if (i >= 0 && pi[i]) n = pi[i]; }
                    const t = `${n}${fromCall ? ":0" : (m[2] || ":0")}@${want}`;
                    if (t !== routedPeerJid) { vlog(`[Signaling] GRUPO: remetente ${raw} -> ${t} (<${usableNode.tag}>, antes ${routedPeerJid})`); routedPeerJid = t; }
                }
            }
        }
        if (callIdForRouting && routedPeerJid) {
            this.#incomingCallPeerById.set(callIdForRouting, routedPeerJid);
        }
        const tcToken = usableNode.tag === "offer"
            ? ((await this.#getTcToken(routedPeerJid)) || (await this.#getTcToken(callbackPeerJid)))
            : await this.ensureTcToken(routedPeerJid, callbackPeerJid);
        switch (usableNode.tag) {
            case "offer":
                if (globalThis.__gcall?.group && isGroupOffer(voipChild) && globalThis.__gstrat?.().skipFeed) { vlog("[Signaling] GRUPO: offer NAO enviada ao motor (estrategia direto)"); setTimeout(() => { try { const g = globalThis.__gcall; g.cur = globalThis.__gstrat().k; g.callId = incomingCallId; g.pending = true; globalThis.__gsave?.(); globalThis.__gjoin(this.#voip); } catch (e) { verr("join direto erro:", e?.message || e); } }, 300); break; }
                vlog(`[Signaling] Feeding decrypted offer to WASM voip.handleSignalingOffer: peerJid="${routedPeerJid}", platform="${platform}", appVersion="${appVersion}"`);
                voip.handleSignalingOffer({
                    payload: b64,
                    peerPlatform: String(platform || ""),
                    peerAppVersion: String(appVersion || ""),
                    epochId, timestamp,
                    isOffline: offline,
                    isOfferNotContact: false,
                    peerJid: routedPeerJid,
                    tcToken,
                });
                break;
            case "ack":
                voip.handleSignalingAck({
                    payload: b64,
                    ackError: usableNode.attrs.error ?? "0",
                    msgType: usableNode.attrs.type ?? "",
                    peerJid: routedPeerJid,
                    extraData: tcToken,
                });
                break;
            default: {
                const msg = { payload: b64, peerPlatform: platform, peerAppVersion: appVersion, epochId, timestamp, isOffline: offline, peerJid: routedPeerJid, tcToken };
                const ent = globalThis.__gcall?.group ? { msg, tag: usableNode.tag, at: Date.now(), retried: false, voip } : null;
                if (ent) { globalThis.__lastGroupFeed = ent; globalThis.__feeding = ent; }
                try { if (!(ent && usableNode.tag === "group_update" && this.#groupOrderTrick(usableNode, msg, voip, encodeBinaryNode))) voip.handleSignalingMessage(msg); } finally { if (ent) globalThis.__feeding = null; }
                if (callIdForRouting && (usableNode.tag === "terminate" || usableNode.tag === "reject")) {
                    this.#incomingCallPeerById.delete(callIdForRouting);
                    this.#remoteDevicePeerByCallId.delete(callIdForRouting);
                    this.#remoteObfuscatedPeerByCallId.delete(callIdForRouting);
                    this.#remoteXmppRoutePeerByCallId.delete(callIdForRouting);
                }
                break;
            }
        }
    };
    // robo: o motor deixa o proprio robo no FIM da lista de participantes da chamada em grupo e, quando a midia sobe,
    // liga o audio dos outros ANTES do nosso -> "No local audio stream" -> aborta (robo mudo, todos veem "reconectando").
    // Truque: enquanto o audio do robo nao existe, o motor recebe a lista com os outros como "chamando" (outgoing) e
    // transaction-id 1 a menos; ele pula os outros, cria o audio do robo e, logo depois, recebe a lista real (tx real).
    // robo: chamada em grupo. O motor so cria o audio do robo se ele for o 1o da lista quando a midia liga; senao
    // falha com "No local audio stream" (robo mudo, todos veem "reconectando"). Agora a lista real passa direto
    // (a eleicao do relay precisa dos outros conectados) e, SE der essa falha, recupera: esconde os outros por um
    // instante (o motor fica "sozinho" e cria o audio do robo sobre a midia que ja subiu) e devolve a lista real.
    // Depois disso o motor fica alguns numeros de versao na frente do servidor: as proximas listas sao renumeradas.
    #groupOrderTrick = (node, msg, voip, encodeBinaryNode) => {
        const g = globalThis.__gcall;
        const gi = Array.isArray(node.content) ? node.content.find((c) => c?.tag === "group_info") : null, tx = Number(gi?.attrs?.["transaction-id"]);
        if (!gi || !Number.isFinite(tx)) return false;
        // robo: poe o proprio robo (e seus devices) no INICIO da lista: o motor cria o audio na ordem da lista
        let moved = false;
        if (g.selfNum && Array.isArray(gi.content) && !process.env.GNOORDER) {
            const blocks = []; for (const c of gi.content) { if (c?.tag === "user" || !blocks.length) blocks.push([c]); else blocks[blocks.length - 1].push(c); }
            const si = blocks.findIndex((b) => b[0]?.tag === "user" && String(b[0].attrs?.jid || "").split(/[:@]/)[0] === g.selfNum);
            const fi = blocks.findIndex((b) => b[0]?.tag === "user");
            if (si > fi && fi >= 0) { const [sb] = blocks.splice(si, 1); blocks.splice(fi, 0, sb); gi.content = blocks.flat(); moved = true; vlog(`[Signaling] GRUPO: robo movido p/ o inicio da lista (tx ${tx})`); }
        }
        const cl = (n) => (n && typeof n === "object" && !(n instanceof Uint8Array)) ? { tag: n.tag, attrs: { ...(n.attrs || {}) }, content: Array.isArray(n.content) ? n.content.map(cl) : n.content } : n;
        const giOf = (n) => n.content.find((c) => c?.tag === "group_info");
        const feed = (n) => voip.handleSignalingMessage({ ...msg, payload: Buffer.from(encodeBinaryNode(n)).toString("base64") });
        g.lastReal = cl(node);
        globalThis.__gRecover = () => {
            if (g.selfAudio || g.pendingReal || !g.lastReal || !g.selfNum || (g.recov || 0) >= 4) return;
            const hid = cl(g.lastReal), hgi = giOf(hid); let n = 0;
            for (const u of (Array.isArray(hgi.content) ? hgi.content : [])) if (u?.tag === "user" && String(u.attrs.jid || "").split(/[:@]/)[0] !== g.selfNum && u.attrs.state === "connected") { u.attrs.state = "outgoing"; n++; }
            if (!n) return;
            g.recov = (g.recov || 0) + 1; g.engTx = (g.engTx || 0) + 1; hgi.attrs["transaction-id"] = String(g.engTx);
            vlog(`[Signaling] GRUPO: recuperando (${g.recov}/3): ${n} participante(s) escondidos (tx ${g.engTx}) p/ o motor criar o audio do robo`);
            try { feed(hid); } catch (e) { verr("[Signaling] recuperar:", e?.message || e); return; }
            g.pendingReal = true; clearTimeout(g.pendingT);
            globalThis.__gFeedPending = (why) => {
                if (!g.pendingReal) return; g.pendingReal = null; clearTimeout(g.pendingT);
                const r = cl(g.lastReal); g.engTx += 1; giOf(r).attrs["transaction-id"] = String(g.engTx);
                vlog(`[Signaling] GRUPO: devolvendo a lista real (tx ${g.engTx}) ao motor (${why})`);
                try { feed(r); } catch (e) { verr("[Signaling] lista real:", e?.message || e); }
            };
            g.pendingT = setTimeout(() => globalThis.__gFeedPending?.("4s sem o audio do robo"), 4000);
        };
        if (g.pendingReal) { vlog(`[Signaling] GRUPO: lista tx ${tx} guardada (recuperacao em andamento)`); return true; }
        if (tx <= (g.engTx || 0)) {
            const c = cl(node); g.engTx += 1; giOf(c).attrs["transaction-id"] = String(g.engTx);
            vlog(`[Signaling] GRUPO: lista tx ${tx} renumerada -> ${g.engTx}`);
            feed(c); return true;
        }
        g.engTx = tx; if (moved) { feed(node); return true; } return false;
    };
    #doProcessIncomingReceipt = async (node, voip, activeCallId) => {
        const { getAllBinaryNodeChildren, encodeBinaryNode } = this.#baileys;
        const receiptChild = getAllBinaryNodeChildren(node)[0];
        if (!receiptChild)
            return;
        const incomingCallId = String(receiptChild.attrs["call-id"] ?? receiptChild.attrs.call_id ?? "");
        const callIdForRouting = incomingCallId || activeCallId;
        if (activeCallId && incomingCallId && incomingCallId !== activeCallId)
            return;
        const callbackPeerJid = String(node.attrs.from ?? receiptChild.attrs["call-creator"] ?? "");
        const storedPeerJid = callIdForRouting ? this.#incomingCallPeerById.get(callIdForRouting) : undefined;
        const routedPeerJid = this.#preferOrderedRouteJid(storedPeerJid, callbackPeerJid);
        if (callIdForRouting && routedPeerJid)
            this.#incomingCallPeerById.set(callIdForRouting, routedPeerJid);
        const tcToken = await this.ensureTcToken(routedPeerJid, callbackPeerJid);
        voip.handleSignalingReceipt({
            payload: Buffer.from(encodeBinaryNode(node)).toString("base64"),
            peerJid: routedPeerJid,
            tcToken,
        });
    };
    #maybeDecryptEnc = async (voipNode, peerJid) => {
        const { getBinaryNodeChild, unpadRandomMax16, proto } = this.#baileys;
        const enc = getBinaryNodeChild(voipNode, "enc");
        if (!enc || !(enc.content instanceof Uint8Array))
            return voipNode;
        const type = enc.attrs.type;
        if (type !== "pkmsg" && type !== "msg")
            return voipNode;
        const bareJid = this.#toBareJid(peerJid);
        const callDeviceJid = this.#toCallDeviceJid(peerJid);
        const primaryDeviceJid = `${this.#baileys.jidDecode(peerJid)?.user}:0@${peerJid.endsWith("@lid") ? "lid" : "s.whatsapp.net"}`;
        const candidates = [...new Set([peerJid, callDeviceJid, primaryDeviceJid, bareJid])].filter(Boolean);
        vlog(`[Signaling] Decrypting incoming <enc type="${type}"> for call peer ${peerJid}...`);
        let lastErr;
        for (const jid of candidates) {
            try {
                const decrypted = await this.#sock.signalRepository.decryptMessage({
                    jid, type, ciphertext: enc.content,
                });
                const parsed = proto.Message.decode(unpadRandomMax16(decrypted));
                const callKey = parsed.call?.callKey;
                if (!callKey || callKey.length === 0) {
                    throw new Error("decrypted signaling has no call.callKey");
                }
                vlog(`✅ [Signaling] Successfully decrypted callKey (${callKey.length} bytes) using JID ${jid}`);
                enc.content = callKey;
                enc.attrs.type = "msg"; // Offer is now decrypted, WASM expects regular session msg
                // Remove <encopt> if present: encopt contains the HMAC signature over the original wire ciphertext.
                // Leaving it with plaintext callKey causes WASM offer verification failure (CallOfferAckCorrupt).
                if (Array.isArray(voipNode.content)) {
                    const prevLen = voipNode.content.length;
                    voipNode.content = voipNode.content.filter((c) => c?.tag !== "encopt");
                    if (voipNode.content.length < prevLen) {
                        vlog(`[Signaling] Stripped <encopt> node from decrypted offer (preventing verification failure)`);
                    }
                }
                return voipNode;
            }
            catch (err) {
                lastErr = err;
            }
        }
        verr(`❌ [Signaling] Failed to decrypt incoming call enc from ${peerJid}:`, lastErr?.message || lastErr);
        throw lastErr;
    };
    #encryptCallKey = async (targetJid, rawCallKey, count) => {
        const { encodeWAMessage } = this.#baileys;
        const primaryDeviceJid = this.#toPrimaryDeviceJid(targetJid);
        const sessionTargets = primaryDeviceJid && primaryDeviceJid !== targetJid
            ? [primaryDeviceJid, targetJid]
            : [targetJid];
        await this.#ensureSignalSessions(sessionTargets, false);
        const { type, ciphertext } = await this.#sock.signalRepository.encryptMessage({
            jid: targetJid,
            data: encodeWAMessage({ call: { callKey: Buffer.from(rawCallKey) } }),
        });
        return {
            encNode: {
                tag: "enc",
                attrs: { v: "2", type, count: String(count) },
                content: Buffer.from(ciphertext),
            },
            shouldIncludeDeviceIdentity: type === "pkmsg",
        };
    };
    #ensureSignalSessions = async (jids, refresh) => {
        const { parseAndInjectE2ESessions } = this.#baileys;
        const missing = [];
        for (const jid of [...new Set(jids.filter(Boolean))]) {
            const signalId = this.#sock.signalRepository.jidToSignalProtocolAddress(jid);
            const cachedAt = this.#ensuredSignalSessions.get(signalId);
            if (!refresh && cachedAt && Date.now() - cachedAt < SESSION_CACHE_TTL_MS)
                continue;
            if (!refresh) {
                const validation = await this.#sock.signalRepository.validateSession(jid);
                if (validation.exists) {
                    this.#ensuredSignalSessions.set(signalId, Date.now());
                    continue;
                }
            }
            missing.push(jid);
        }
        if (!missing.length)
            return;
        const sessionNode = await this.#sock.query({
            tag: "iq",
            attrs: { xmlns: "encrypt", type: "get", to: S_WHATSAPP_NET },
            content: [{
                    tag: "key", attrs: {},
                    content: missing.map((jid) => ({ tag: "user", attrs: { jid } })),
                }],
        });
        await parseAndInjectE2ESessions(sessionNode, this.#sock.signalRepository);
        for (const jid of missing) {
            this.#ensuredSignalSessions.set(this.#sock.signalRepository.jidToSignalProtocolAddress(jid), Date.now());
        }
    };
    #appendDeviceIdentity = (voipNode) => {
        const { getBinaryNodeChild, encodeSignedDeviceIdentity } = this.#baileys;
        if (getBinaryNodeChild(voipNode, "device-identity"))
            return;
        const account = this.#sock.authState.creds.account;
        if (!account)
            return;
        const children = getNodeChildren(voipNode);
        children.push({
            tag: "device-identity",
            attrs: {},
            content: encodeSignedDeviceIdentity(account, true),
        });
        setNodeChildren(voipNode, children);
    };
    // ─── private — JID utilities ──────────────────────────────────────────────
    #toBareJid = (jid) => {
        const { jidDecode, jidEncode } = this.#baileys;
        const decoded = jidDecode(jid);
        if (!decoded?.user)
            return jid;
        const server = jid.endsWith("@lid") ? "lid" : "s.whatsapp.net";
        return jidEncode(decoded.user, server);
    };
    #toCallDeviceJid = (jid) => {
        const { jidDecode } = this.#baileys;
        const decoded = jidDecode(jid);
        if (!decoded?.user)
            return jid;
        const server = jid.endsWith("@lid") ? "lid" : "s.whatsapp.net";
        const device = decoded.device ?? 0;
        return `${decoded.user}:${device}@${server}`;
    };
    #toPrimaryDeviceJid = (jid) => {
        const { jidDecode, jidEncode } = this.#baileys;
        const decoded = jidDecode(jid);
        if (!decoded?.user)
            return undefined;
        const device = decoded.device;
        if (device == null || device === 0)
            return undefined;
        const server = jid.endsWith("@lid") ? "lid" : "s.whatsapp.net";
        return jidEncode(decoded.user, server);
    };
    #hasConcreteDevice = (jid) => {
        const decoded = this.#baileys.jidDecode(jid);
        return !!decoded?.user && decoded.device != null;
    };
    #preferDeviceRouteJid = (...candidates) => {
        for (const c of candidates) {
            const jid = String(c ?? "").trim();
            if (jid && this.#hasConcreteDevice(jid))
                return jid;
        }
        for (const c of candidates) {
            const jid = String(c ?? "").trim();
            if (jid)
                return this.#toCallDeviceJid(jid);
        }
        return "";
    };
    #preferOrderedRouteJid = (...candidates) => {
        for (const c of candidates) {
            const jid = String(c ?? "").trim();
            if (jid)
                return this.#toCallDeviceJid(jid);
        }
        return "";
    };
    #pickConcreteRouteHint = (...candidates) => {
        for (const c of candidates) {
            const jid = String(c ?? "").trim();
            if (jid && this.#hasConcreteDevice(jid))
                return jid;
        }
        return "";
    };
    #resolveOutboundPeerJid = (callId, wasmPeerJid) => {
        const peerJid = String(wasmPeerJid ?? "").trim();
        if (!peerJid || !callId)
            return peerJid;
        if (peerJid.endsWith("@call")) return peerJid; // robo: chamada em grupo fala com o servidor da chamada
        return this.#remoteDevicePeerByCallId.get(callId) ?? peerJid;
    };
    #expandSignalSessionTargets = (jids) => [...new Set(jids.flatMap((jid) => {
            const primary = this.#toPrimaryDeviceJid(jid);
            return primary && primary !== jid ? [primary, jid] : [jid];
        }))];
    #normalizeStartCallPeerList = (jids) => {
        const { jidDecode, jidEncode } = this.#baileys;
        const result = new Set();
        for (const jid of jids) {
            const decoded = jidDecode(jid);
            if (!decoded?.user) {
                result.add(jid);
                continue;
            }
            const server = jid.endsWith("@lid") ? "lid" : "s.whatsapp.net";
            result.add(jidEncode(decoded.user, server));
            if (decoded.device != null) {
                result.add(`${decoded.user}:${decoded.device}@${server}`);
            }
        }
        return [...result].slice(0, 5);
    };
    // ─── private — TC token ───────────────────────────────────────────────────
    #rememberTcToken = (jid, token, timestamp = "") => {
        const bareJid = this.#toBareJid(jid);
        if (!token.length)
            return;
        this.#observedTcTokens.set(bareJid, { token: Buffer.from(token), timestamp });
        const waiters = this.#pendingTcTokenWaiters.get(bareJid);
        if (waiters?.length) {
            this.#pendingTcTokenWaiters.delete(bareJid);
            for (const w of waiters)
                w(Buffer.from(token));
        }
    };
    #getTcToken = async (jid) => {
        const userJid = this.#toBareJid(jid);
        const observed = this.#observedTcTokens.get(userJid)?.token;
        if (observed?.length)
            return Buffer.from(observed);
        try {
            const data = await this.#sock.authState.keys.get("tctoken", [userJid]);
            const token = data[userJid]?.token;
            if (token && token.length > 0) {
                this.#rememberTcToken(userJid, token, data[userJid]?.timestamp);
                return token;
            }
        }
        catch { }
        return undefined;
    };
}
