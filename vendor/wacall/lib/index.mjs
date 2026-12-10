// robo: logs do motor vao para um gancho silencioso (no Render 0.1 CPU, imprimir tudo travava a chamada)
const vlog = (...a) => globalThis.__callLog?.(0, a);
const verr = (...a) => globalThis.__callLog?.(1, a);

/**
 * baileys-caller — WhatsApp voice calling for Node.js.
 *
 * Wraps WhatsApp Web's official VoIP WASM stack and routes signaling through
 * Baileys. Public surface:
 *
 *   const client = new VoipClient({ authDir })
 *   await client.connect()
 *   const call = await client.call("12345678901", { audioSource: "./hi.mp3" })
 *
 * @author ShellTear
 */
import { EventEmitter } from "node:events";
import { randomBytes, createHmac } from "node:crypto";
import { resolve } from "node:path";
import { WasmEngine } from "./wasm-engine.mjs";
import { RelayRtcTransport } from "./relay-transport.mjs";
import { SignalingBridge, isGroupOffer } from "./signaling.mjs";
import { AudioFeeder } from "./audio-feeder.mjs";
import { CallState } from "./types.mjs";
export { CallState } from "./types.mjs";
const SHA256_LEN = 32;
const loadBaileys = async () => import("baileys") // robo usa o pacote "baileys" 7.x
const toBareJid = (jid) => {
    if (!jid)
        return jid;
    const at = jid.indexOf("@");
    if (at < 0)
        return jid;
    const user = jid.slice(0, at).split(":")[0];
    return `${user}@${jid.slice(at + 1)}`;
};
const computeHkdf = (key, salt, info, length) => {
    const effectiveSalt = salt && salt.length > 0 ? Buffer.from(salt) : Buffer.alloc(SHA256_LEN, 0);
    const prk = createHmac("sha256", effectiveSalt).update(key).digest();
    const blocks = Math.ceil(length / SHA256_LEN);
    const okm = Buffer.alloc(blocks * SHA256_LEN);
    let prev = Buffer.alloc(0);
    for (let i = 1; i <= blocks; i += 1) {
        prev = createHmac("sha256", prk)
            .update(prev)
            .update(info)
            .update(Buffer.from([i]))
            .digest();
        prev.copy(okm, (i - 1) * SHA256_LEN);
    }
    return new Uint8Array(okm.buffer, okm.byteOffset, length);
};
const computeHmacSha256 = (data, key) => {
    const result = createHmac("sha256", Buffer.from(key)).update(data).digest();
    return new Uint8Array(result.buffer, result.byteOffset, result.byteLength);
};
const isCallReceiptNode = (node) => {
    if (node?.tag !== "receipt")
        return false;
    const child = Array.isArray(node.content) ? node.content[0] : null;
    return !!(child?.attrs?.["call-id"] || child?.attrs?.call_id);
};
/** A live or recently-ended call. */
export 
// robo: estrategias p/ chamada em GRUPO (rotaciona ate achar uma que conecta; estado salvo em disco)
const GSTRAT = [
    { join: true, lobby: true, skipFeed: true, cam: false, after: 700, name: "lobby -> entrar SO AUDIO (video esgotava as threads e travava o servidor)" },
    { join: true, lobby: true, skipFeed: true, cam: true, injectVideo: true, after: 1500, name: "lobby -> 1.5s -> VIDEO" },
    { join: true, lobby: true, skipFeed: true, injectVideo: true, after: 700, name: "lobby -> entrar + <video> injetado" },
    { join: true, lobby: true, skipFeed: true, cam: true, waitIn: 5000, name: "lobby -> espera -> VIDEO" },
];
import { readFileSync as __rf, writeFileSync as __wf } from "node:fs";
const __gf = (process.env.DATA_DIR || "/tmp") + "/gcall8.json";
const gsave = () => { try { const g = globalThis.__gcall; __wf(__gf, JSON.stringify({ i: g.i, ok: g.ok, pending: g.pending, cur: g.cur, hist: g.hist })); } catch { } };
globalThis.__gcall = globalThis.__gcall || (() => {
    let g = { i: 0, ok: null, hist: [] };
    try { g = { ...g, ...JSON.parse(__rf(__gf, "utf8")) }; } catch { }
    if (g.pending) { g.hist = [...(g.hist || []), `#${g.cur} derrubou o servidor`].slice(-20); if (g.ok === g.cur) g.ok = null; g.i = (g.cur ?? 0) + 1; g.pending = false; }
    return g;
})();
globalThis.__gsave = gsave;
// robo: entrar direto numa chamada de GRUPO nao funciona com este motor (fica "reconectando" e enche a memoria).
// Em vez disso avisa quem ligou: ligar 1:1 pro robo e depois adicionar as pessoas (esse caminho funciona). GJOIN=1 tenta entrar.
globalThis.__gjoin = (engine) => { if (!process.env.GJOIN) { vlog("[VoipClient] GRUPO direto: nao entra, avisa quem ligou"); globalThis.__gcall.pending = false; gsave(); try { globalThis.__onGroupDirect?.(globalThis.__gcall.offer); } catch { } return; } const st = globalThis.__gstrat(); doJoin(engine, st); };
globalThis.__gstrat = () => ({ k: 0, ...GSTRAT[0] }); // robo: travado na #0 (lobby -> entrar com VIDEO), a que comprovadamente entra na chamada
gsave();
function parseGroupOffer(voipChild, selfLid) {
    const gi = (voipChild.content || []).find((c) => c?.tag === "group_info");
    const self = String(selfLid || "").split(/[:@]/)[0];
    const users = []; let cur = null;
    for (const c of (Array.isArray(gi?.content) ? gi.content : [])) {
        if (c?.tag === "user") { cur = { lid: String(c.attrs.jid || ""), pn: String(c.attrs.user_pn || ""), dev: [] }; users.push(cur); }
        else if (c?.tag === "device" && cur) cur.dev.push(String(c.attrs.jid || ""));
    }
    const others = users.filter((u) => u.lid.split(/[:@]/)[0] !== self);
    return {
        callId: String(voipChild.attrs["call-id"] || ""), creator: String(voipChild.attrs["call-creator"] || ""),
        groupJid: String(voipChild.attrs["group-jid"] || ""), tx: Number(gi?.attrs?.["transaction-id"] || 0),
        video: (voipChild.content || []).find((c) => c?.tag === "video")?.attrs || null,
        lid: others.map((u) => u.lid), pn: others.map((u) => u.pn), dev: others.map((u) => (u.dev.length ? u.dev : [u.lid]).join(",")),
    };
}
function doJoin(engine, st) {
    globalThis.__gcall.joining = globalThis.__gcall.offer?.callId; setTimeout(() => { if (globalThis.__gcall.joining === globalThis.__gcall.offer?.callId) globalThis.__gcall.joining = null; }, 25000);
    const g = globalThis.__gcall, o = { ...g.offer, video: !!(st.cam && g.offer?.video), joinAndAccept: !st.lobby && st.joinAndAccept !== false };
    if (st.lobby) {
        let done = false;
        const entrar = (why) => { if (done) return; done = true; globalThis.__onLobbyAck = null; globalThis.__onGroupIn = null; if (st.noAccept) { vlog(`[VoipClient] GRUPO so lobby, sem entrar (${why})`); return; } try { globalThis.__gcall.injectVideo = !!st.injectVideo; vlog(`[VoipClient] GRUPO vai clicar ENTRAR cam=${!!st.cam}`); engine.acceptCall(true, !!st.cam); vlog(`[VoipClient] GRUPO clicou ENTRAR cam=${!!st.cam} inject=${!!st.injectVideo} (${why})`); } catch (e) { verr("GRUPO entrar erro:", e?.message || e); } };
        globalThis.__onLobbyAck = (ack) => {
            vlog("[VoipClient] GRUPO lobby confirmado");
            if (st.waitIn) { globalThis.__onGroupIn = (tag) => { if (tag !== "terminate") setTimeout(() => entrar("chegou <" + tag + ">"), 400); }; setTimeout(() => entrar("espera " + st.waitIn + "ms"), st.waitIn); }
            else setTimeout(() => entrar("lobby ack + " + (st.after || 700) + "ms"), st.after || 700);
        };
        setTimeout(() => entrar("timeout"), 15000);
    }
    vlog(`[VoipClient] GRUPO joinOngoingCall ${JSON.stringify(o)}`);
    try { const r = engine.joinOngoingCall(o); vlog(`[VoipClient] GRUPO join retornou ${r}`); } catch (e) { verr("[VoipClient] GRUPO join erro:", e?.message || e); }
    if (st.thenAccept) setTimeout(() => { try { engine.acceptCall(true, false); vlog("[VoipClient] GRUPO accept pos-join"); } catch (e) { verr("accept pos-join:", e?.message || e); } }, 1500);
}
function doAccept(engine, callId) {
    const g = globalThis.__gcall;
    if (!g.group) { engine.acceptCall(true, false); return; }
    const st = globalThis.__gstrat();
    g.cur = st.k; g.callId = callId; g.pending = true; gsave();
    vlog(`[VoipClient] GRUPO estrategia #${st.k} ${st.name}`);
    if (globalThis.__gcallEnd) setTimeout(() => globalThis.__gcallEnd(callId), 22000); // robo: sem midia em 22s -> sai (nao trava a chamada dos outros)
    if (st.skipFeed) return; // ja entrou direto na chegada da offer (signaling chama __gjoin)
    const go = () => { if (st.join) return doJoin(engine, st); try { engine.acceptCall(true, !!st.cam); } catch (e) { verr("[ActiveCall] acceptCall grupo erro:", e?.message || e); } };
    st.delay ? setTimeout(go, st.delay) : go();
}
class ActiveCall extends EventEmitter {
    callId;
    engine;
    #state = CallState.Idle;
    #endResolver;
    #endPromise;
    #endTimer = null;
    #ended = false;
    /** @internal mirrors the source path for the audio feeder */
    _audioSource = "silence";
    peerJid = "";
    isIncoming = false;
    #accepted = false;
    /** @internal */
    _shouldAutoAccept = false;
    constructor(callId, engine, durationMs) {
        super();
        this.callId = callId;
        this.engine = engine;
        this.#endPromise = new Promise((res) => { this.#endResolver = res; });
        if (durationMs > 0) {
            this.#endTimer = setTimeout(() => this.end(), durationMs);
        }
    }
    get state() { return this.#state; }
    accept = (audioSource) => {
        if (this.#ended || this.#accepted)
            return;
        this.#accepted = true;
        if (audioSource)
            this._audioSource = audioSource;
        if (this.#state >= CallState.ReceivedCall) {
            vlog(`[ActiveCall] Accepting call ${this.callId} immediately (WASM state: ${this.#state})...`);
            try {
                doAccept(this.engine, this.callId);
            }
            catch (err) {
                verr("[ActiveCall] acceptCall error:", err?.message || err);
            }
        }
        else {
            vlog(`[ActiveCall] Call ${this.callId} accept requested, but WASM state is ${this.#state}. Queuing accept until WASM reaches ReceivedCall (3)...`);
            this._shouldAutoAccept = true;
        }
    };
    reject = () => {
        if (this.#ended)
            return;
        try {
            this.engine.rejectCall();
        }
        catch { }
        this.end();
    };
    end = () => {
        if (this.#ended)
            return;
        this.#ended = true;
        if (this.#endTimer) {
            clearTimeout(this.#endTimer);
            this.#endTimer = null;
        }
        try {
            this.engine.endCall(0, true);
        }
        catch { }
        this._forceEnd("ended");
    };
    mute = (muted) => {
        try {
            this.engine.setMute(muted);
        }
        catch { }
    };
    waitForEnd = () => this.#endPromise;
    /** @internal — called by VoipClient on WASM call-state change */
    _updateState = (state) => {
        this.#state = state;
        if (state === CallState.ReceivedCall) {
            if (this._shouldAutoAccept) {
                this._shouldAutoAccept = false;
                vlog(`[ActiveCall] WASM reached ReceivedCall (state 3) for call ${this.callId}. Executing queued accept now!`);
                try {
                    doAccept(this.engine, this.callId);
                }
                catch (err) {
                    verr("[ActiveCall] Delayed acceptCall error:", err?.message || err);
                }
            }
        }
        else if (state === CallState.PreacceptReceived) {
            this.emit("ringing");
        }
        else if (state === CallState.Active) {
            this.emit("connected");
        }
        else if (state === CallState.Idle || state === CallState.Ending) {
            this._forceEnd("ended");
        }
    };
    /** @internal */
    _emitAudio = (pcm) => { this.emit("audio", pcm); };
    /** @internal */
    _forceEnd = (reason) => {
        if (this.#ended)
            return;
        this.#ended = true;
        if (this.#endTimer) {
            clearTimeout(this.#endTimer);
            this.#endTimer = null;
        }
        this.emit("ended", reason);
        this.#endResolver(reason);
    };
}
/** Top-level client. Connects to WhatsApp and lets you place or answer calls. */
export class VoipClient extends EventEmitter {
    #config;
    #engine = null;
    #relay = null;
    #signaling = null;
    #sock = null;
    #activeCall = null;
    #baileys = null;
    // Capture state populated when WASM negotiates audio params
    #capturePtr = 0;
    #captureChunkBytes = 0;
    #captureSampleRate = 16000;
    #captureChannels = 1;
    #captureFramesPerChunk = 320;
    #feeder = null;
    constructor(config = {}) {
        super();
        this.#config = config;
    }
    get sock() { return this.#sock; }
    get activeCall() { return this.#activeCall; }
    get engine() { return this.#engine; }
    /** Connect to WhatsApp and bring up the WASM VoIP stack. */
    connect = async () => {
        this.#baileys = await loadBaileys();
        const { useMultiFileAuthState, default: makeWASocket, DisconnectReason } = this.#baileys;
        const makeSocket = makeWASocket ?? this.#baileys.makeWASocket ?? this.#baileys;
        let state;
        let saveCreds;
        if (this.#config.authState) {
            state = this.#config.authState.state;
            saveCreds = this.#config.authState.saveCreds;
        }
        else {
            const authDir = resolve(this.#config.authDir || "./auth");
            const authResult = await useMultiFileAuthState(authDir);
            state = authResult.state;
            saveCreds = authResult.saveCreds;
        }
        const silentLogger = {
            level: "silent",
            child: () => silentLogger,
            trace: () => { },
            debug: () => { },
            info: () => { },
            warn: () => { },
            error: () => { },
            fatal: () => { },
        };
        const createSocket = () => makeSocket({
            auth: state,
            emitOwnEvents: true,
            logger: silentLogger,
        });
        // Connect with auto-reconnect on the post-QR 515 stream-error path.
        await new Promise((resolveOpen, rejectOpen) => {
            let opened = false;
            let retries = 0;
            const maxRetries = 5;
            const connectSocket = () => {
                this.#sock = createSocket();
                this.#sock.ev.on("creds.update", saveCreds);
                process.removeAllListeners("uncaughtException");
                process.on("uncaughtException", (err) => {
                    const code = err?.output?.statusCode ?? err?.data?.attrs?.code;
                    if ((code === 515 || code === "515") && !opened && retries < maxRetries) {
                        retries += 1;
                        setTimeout(connectSocket, 1500);
                    }
                    else if (!opened) {
                        rejectOpen(err);
                    }
                });
                this.#sock.ev.on("connection.update", (update) => {
                    this.emit("connection.update", update);
                    if (update.qr) {
                        this.emit("qr", update.qr);
                    }
                    if (update.connection === "open") {
                        opened = true;
                        process.removeAllListeners("uncaughtException");
                        this.emit("ready");
                        resolveOpen();
                        return;
                    }
                    if (update.connection === "close" && !opened) {
                        const err = update.lastDisconnect?.error;
                        const statusCode = err?.output?.statusCode ?? err?.data?.attrs?.code;
                        const msg = err?.message || "";
                        const isLoggedOut = statusCode === DisconnectReason?.loggedOut;
                        if (!isLoggedOut) {
                            retries += 1;
                            setTimeout(connectSocket, 1500);
                        }
                        else {
                            rejectOpen(err ?? new Error("socket closed before open"));
                        }
                    }
                });
            };
            connectSocket();
        });
        await this.#initVoipOnSocket();
    };
    /** Troca o audio durante a chamada (AutoReply). */
    setAudio = (audioSource) => {
        if (this.#activeCall) this.#activeCall._audioSource = audioSource;
        this.#config.defaultAudioSource = audioSource;
        if (!this.#feeder) return false;
        this.#feeder.stop(); this.#feeder = null;
        this.#handleAudioCaptureStart();
        return true;
    };
    /** Attach to an existing Baileys socket instead of creating a new one. */
    attach = async (sock) => {
        this.#baileys ||= await loadBaileys();
        this.#sock = sock;
        if (this.#sock.authState?.creds?.me?.id && this.#sock.ws?.isOpen) {
            await this.#initVoipOnSocket();
        }
        else {
            await new Promise((resolve) => {
                const handler = async (update) => {
                    if (update.connection === "open") {
                        this.#sock.ev.off("connection.update", handler);
                        await this.#initVoipOnSocket();
                        resolve();
                    }
                };
                this.#sock.ev.on("connection.update", handler);
            });
        }
    };
    #initVoipOnSocket = async () => {
        this.#signaling = new SignalingBridge({ sock: this.#sock });
        await this.#signaling.init();
        if (this.#engine) { this.#signaling.attachEngine(this.#engine); this.#bindSocket(); return; } // reconexao: reaproveita o motor
        this.#relay = new RelayRtcTransport({
            onTransportMessage: (data, ip, port) => this.#engine?.handleOnTransportMessage(data, ip, port),
            onIceRtt: (rttMs, ip, port) => this.#engine?.updateIceRtt(rttMs, ip, port),
        });
        this.#engine = new WasmEngine({
            enableLogs: !!process.env.BIG_RAM, // robo: logs do motor so no servidor grande (vao para o diagnostico, nao imprimem)
            callbacks: {
                onLog: (level, msg) => {
                    const g = globalThis.__gcall;
                    if (g?.group) {
                        // formato em que o motor guardou os participantes (o remetente das mensagens tem que bater)
                        const m = /call_generate_ssrc_for_participant: (\d+):\d+@(lid|s\.whatsapp\.net)'s audio/.exec(msg);
                        const self4 = String(this.#sock?.authState?.creds?.me?.lid || "").split(/[:@]/)[0].slice(-4);
                        if (m && m[1] !== self4) { const f = m[2] === "lid" ? "lid" : "pn"; if (g.peerFmt !== f) { g.peerFmt = f; vlog(`[VoipClient] GRUPO: motor usa participantes em formato ${f}`); } }
                        if (process.env.GHIDE && !g.selfAudio && !g.pendingReal && /so that relay election can take this peer into account/.test(msg)) { vlog("[VoipClient] GRUPO: relay sendo eleito -> esconder os outros antes da midia ligar"); globalThis.__gRecover?.(); }
                        if (!g.selfAudio && /No local audio stream/.test(msg)) { vlog("[VoipClient] GRUPO: audio do robo nao nasceu -> recuperando"); setTimeout(() => globalThis.__gRecover?.(), 300); }
            if (!g.selfAudio) { const sd = /create_and_connect_audio_stream_for_participant (\d+):(\d+)@/.exec(msg), selfDev = String(this.#sock?.authState?.creds?.me?.lid || "").split(/[:@]/)[1] || ""; if (sd && sd[1] === self4 && (!selfDev || sd[2] === selfDev)) { g.selfAudio = true; vlog("[VoipClient] GRUPO: audio do robo criado primeiro -> liberando a lista real"); setTimeout(() => globalThis.__gFeedPending?.("audio do robo criado"), 400); } }
                        if (/ignore message from an unknown user/.test(msg)) {
                            const cur = globalThis.__feeding, lf = cur || globalThis.__lastGroupFeed;
                            if (cur?.isRetry) { g.peerFmt = cur.prevFmt; vlog(`[VoipClient] GRUPO: reenvio como ${cur.msg.peerJid} tambem ignorado`); }
                            else if (lf && !lf.retried && Date.now() - lf.at < 3000) {
                                lf.retried = true;
                                const mm = /^(\d+)(:\d+)?@(lid|s\.whatsapp\.net)$/.exec(String(lf.msg.peerJid));
                                if (mm) {
                                    const alt = `${mm[1]}${mm[2] || ":0"}@${mm[3] === "lid" ? "s.whatsapp.net" : "lid"}`, prevFmt = g.peerFmt;
                                    g.peerFmt = mm[3] === "lid" ? "pn" : "lid";
                                    setTimeout(() => { const r = { ...lf, retried: true, isRetry: true, prevFmt, msg: { ...lf.msg, peerJid: alt } }; try { vlog(`[VoipClient] GRUPO: reenviando <${lf.tag}> como ${alt}`); globalThis.__feeding = r; lf.voip.handleSignalingMessage(r.msg); } catch (e) { verr("reenvio grupo:", e?.message || e); } finally { globalThis.__feeding = null; } }, 0);
                                }
                            }
                        }
                    }
                    if (level === "debug" || /wa_tp_ping|Bind request|Sampled Ping/.test(msg)) return; (level === "error" ? verr : vlog)(`[WASM ${level}] ${msg}`)
                },
                onSignalingXmpp: (peerJid, callId, xmlPayload) => this.#signaling.sendSignaling(peerJid, callId, xmlPayload),
                onCallEvent: (eventType, eventData) => this.#handleCallEvent(eventType, eventData),
                sendDataToRelay: (data, ip, port) => this.#relay.send(data, ip, port),
                onAudioCaptureInit: (config) => this.#handleAudioCaptureInit(config),
                onAudioCaptureStart: () => this.#handleAudioCaptureStart(),
                onAudioCaptureStop: () => this.#handleAudioCaptureStop(),
                onAudioPlaybackData: (audioData) => this.#activeCall?._emitAudio(audioData),
                cryptoHkdf: computeHkdf,
                hmacSha256: computeHmacSha256,
            },
        });
        await this.#engine.initialize();
        this.#signaling.attachEngine(this.#engine);
        const selfPnJid = this.#sock.authState.creds.me?.id;
        const selfLidJid = this.#sock.authState.creds.me?.lid;
        this.#engine.initVoipStack(selfPnJid, toBareJid(selfPnJid), selfLidJid);
        await this.#engine.waitForVoipStackReady();
        try {
            this.#engine.updateNetworkMedium(2, 0);
        }
        catch { }
        this.#bindSocket();
    };
    #bound = new WeakSet();
    #onCallNode = null;
    feedCallNode = (node) => this.#onCallNode?.(node);
    #bindSocket = () => {
        const ws = this.#sock.ws; if (!ws || this.#bound.has(ws)) return; this.#bound.add(ws); // robo: nao registrar 2x (chamada repetida)
        this.#sock.ws?.on?.("CB:call", this.#onCallNode = async (node) => {
            vlog(`\n🔔 [VoipClient] Received CB:call stanza! Node tag: ${node?.tag}`);
            this.#checkIncomingCallTerminate(node);
            this.#checkIncomingCallOffer(node);
            try {
                await this.#signaling.processIncomingCall(node, this.#engine, this.#activeCall?.callId ?? "");
            }
            catch (err) {
                verr("[VoipClient] Error processing incoming call signaling:", err);
            }
        });
        this.#sock.ws?.on?.("CB:receipt", (node) => {
            if (!isCallReceiptNode(node))
                return;
            this.#signaling.processIncomingReceipt(node, this.#engine, this.#activeCall?.callId ?? "");
        });
        this.#sock.ev?.on?.("call", (calls) => {
            vlog(`\n🔔 [Baileys EV] Received call event on socket.ev:`, JSON.stringify(calls));
        });
    };
    /** Place an outbound voice call. */
    call = async (phoneNumber, opts = {}) => {
        if (!this.#engine || !this.#signaling)
            throw new Error("Not connected. Call connect() first.");
        if (this.#activeCall)
            throw new Error("A call is already active.");
        const targetNumber = phoneNumber.replace(/\D/g, "");
        const targetPnJid = `${targetNumber}@s.whatsapp.net`;
        const durationMs = opts.durationMs ?? 120_000;
        const audioSource = opts.audioSource ?? "silence";
        const peerLid = await this.#signaling.resolveLid(targetPnJid);
        if (!peerLid)
            throw new Error(`Could not resolve LID for ${targetPnJid}`);
        for (const jid of [targetPnJid, peerLid]) {
            try {
                await this.#sock.presenceSubscribe(jid);
            }
            catch { }
        }
        await new Promise((r) => setTimeout(r, 750));
        const peerDeviceJids = await this.#signaling.discoverPeerDevices(peerLid);
        const deviceList = peerDeviceJids.length ? peerDeviceJids : [toBareJid(peerLid)];
        await this.#signaling.ensureSessionsForPeers(deviceList);
        await new Promise((r) => setTimeout(r, 500));
        await this.#signaling.issueTcToken(peerLid);
        const tcToken = await this.#signaling.ensureTcToken(peerLid, targetPnJid);
        const callId = ("00" + randomBytes(16).toString("hex").slice(2)).toUpperCase();
        const call = new ActiveCall(callId, this.#engine, durationMs);
        call._audioSource = audioSource;
        this.#activeCall = call;
        if (globalThis.__gcall) globalThis.__gcall.group = false; // robo: ligacao de saida e sempre 1:1
        this.#engine.startCall({
            peerJid: peerLid,
            peerPn: targetPnJid,
            peerList: deviceList,
            callId,
            isVideo: false,
            isLidCall: true,
            isFromDialer: false,
            extraData: tcToken,
        });
        return call;
    };
    /** Accept an incoming call */
    acceptCall = (audioSource) => {
        if (!this.#engine)
            throw new Error("Not connected. Call connect() first.");
        if (this.#activeCall) {
            this.#activeCall.accept(audioSource);
            return;
        }
        this.#engine.acceptCall(true, false);
    };
    /** Reject an incoming call */
    rejectCall = () => {
        if (!this.#engine)
            throw new Error("Not connected. Call connect() first.");
        this.#engine.rejectCall();
        this.#activeCall?._forceEnd("rejected");
        this.#activeCall = null;
    };
    /** Tear down the WhatsApp socket and release resources. */
    disconnect = () => {
        this.#activeCall?._forceEnd("disconnect");
        this.#activeCall = null;
        this.#relay?.closeAll();
        this.#engine?.destroy();
        this.#sock?.end?.();
        this.#engine = null;
        this.#relay = null;
        this.#signaling = null;
        this.#sock = null;
    };
    // ─── private ──────────────────────────────────────────────────────────────
    #checkIncomingCallOffer = (node) => {
        try {
            const { getAllBinaryNodeChildren } = this.#baileys;
            const voipChild = getAllBinaryNodeChildren(node)[0];
            vlog(`📞 [VoipClient] checkIncomingCallOffer child tag: <${voipChild?.tag}>`);
            if (!voipChild || voipChild.tag !== "offer")
                return;
            if (this.#activeCall && this.#activeCall.callId === String(voipChild.attrs["call-id"] ?? voipChild.attrs.call_id ?? "")) return; // robo: oferta repetida da mesma chamada
            // robo: convite direto p/ chamada de GRUPO -> o motor recebe como 1:1 do criador (caminho que funciona: atende, cria o
            // audio do robo e, quando chega o group_update, vira grupo pelo #groupUpgrade). GJOIN=1 volta ao joinOngoingCall.
            if (isGroupOffer(voipChild) && !process.env.GJOIN && Array.isArray(voipChild.content)) {
                voipChild.content = voipChild.content.filter((c) => c?.tag !== "group_info"); delete voipChild.attrs["group-jid"];
                globalThis.__gcall.disguised = String(voipChild.attrs["call-id"] || "");
                vlog(`[VoipClient] GRUPO direto -> entregue ao motor como 1:1 do criador (filhos: ${voipChild.content.map((c) => c?.tag).join(",")})`);
            } else globalThis.__gcall.disguised = null;
            globalThis.__gcall.group = isGroupOffer(voipChild); globalThis.__gcall.peerFmt = "lid";
            { const g = globalThis.__gcall; g.selfAudio = false; g.pendingReal = null; g.recov = 0; g.lastReal = null; clearTimeout(g.pendingT); g.selfNum = String(this.#sock?.authState?.creds?.me?.lid || "").split(/[:@]/)[0]; g.engTx = Number(voipChild.content?.find?.((c) => c?.tag === "group_info")?.attrs?.["transaction-id"] || 0); }
            globalThis.__onGroupUpgrade = (vc) => this.#groupUpgrade(vc);
            globalThis.__gcallEnd = (id) => this.#gTimeout(id);
            globalThis.__onGroupRoster = (tag, n) => this.#groupRoster(tag, n);
            if (globalThis.__gcall.group) { try { const prev = globalThis.__gcall.offer; const o = parseGroupOffer(voipChild, this.#sock?.authState?.creds?.me?.lid); if (!o.lid.length && prev?.lid?.length && prev.creator === o.creator) { vlog("[VoipClient] GRUPO: offer sem lista de participantes, usando a anterior"); o.lid = prev.lid; o.pn = prev.pn; o.dev = prev.dev; o.tx = o.tx || prev.tx; } if (!o.lid.length) vlog("[VoipClient] GRUPO offer crua: " + JSON.stringify(voipChild.content?.find?.((c) => c?.tag === "group_info") || null).slice(0, 1500)); globalThis.__gcall.offer = o; } catch (e) { verr("parseGroupOffer", e?.message); } }
            vlog(globalThis.__gcall.group ? "[VoipClient] offer de GRUPO" : "[VoipClient] offer 1:1");
            const incomingCallId = String(voipChild.attrs["call-id"] ?? voipChild.attrs.call_id ?? "");
            const senderDeviceJid = String(voipChild.attrs.participant ?? "") ||
                String(node.attrs.participant ?? "") ||
                String(node.attrs.from ?? "") ||
                String(voipChild.attrs["call-creator"] ?? "");
            const callbackPeerJid = String(node.attrs.from ?? "") || senderDeviceJid;
            if (this.#activeCall && this.#activeCall.callId !== incomingCallId) {
                vlog(`[VoipClient] Cleaning up previous call ${this.#activeCall.callId} to receive new call ${incomingCallId}`);
                this.#activeCall._forceEnd("superseded");
                this.#activeCall = null;
                this.#handleAudioCaptureStop();
                try {
                    this.#engine?.endCall(0, false);
                }
                catch { }
                void this.#relay?.closeAll();
            }
            const call = new ActiveCall(incomingCallId, this.#engine, this.#config.defaultDurationMs ?? 60_000);
            call.peerJid = callbackPeerJid || senderDeviceJid;
            call.isIncoming = true;
            call._audioSource = this.#config.defaultAudioSource ?? "silence";
            this.#activeCall = call;
            call.on("ended", () => {
                if (this.#activeCall === call) {
                    this.#activeCall = null;
                }
                this.#handleAudioCaptureStop();
                try {
                    this.#engine?.endCall(0, false);
                }
                catch { }
                void this.#relay?.closeAll();
            });
            if (globalThis.__gcall.group && globalThis.__gstrat().skipFeed) { call._skipFeed = true; call._updateState(3); }
            this.emit("call", call);
            if (this.#config.autoAnswer) {
                vlog(`[VoipClient] autoAnswer is enabled. Requesting accept for call ${call.callId}...`);
                call.accept(call._audioSource);
            }
        }
        catch (err) {
            verr("[VoipClient] Error inspecting incoming call:", err);
        }
    };
    // robo: alguem entrou numa chamada 1:1 em andamento (ex.: amigo ligou pro robo e voce entrou) -> o servidor manda
    // <group_update> na mesma chamada. Passa a tratar como GRUPO (remetente real de cada msg, roster, "so o robo -> desliga").
    // O audio do robo ja existe (veio do 1:1, robo primeiro na lista), entao nada de truque da ordem aqui.
    #groupUpgrade = (vc) => {
        const c = this.#activeCall, id = String(vc?.attrs?.["call-id"] || "");
        if (!c || c.callId !== id) return false;
        const g = globalThis.__gcall;
        let o; try { o = parseGroupOffer(vc, this.#sock?.authState?.creds?.me?.lid); } catch (e) { verr("[VoipClient] 1:1->grupo:", e?.message || e); return false; }
        if (!o.creator && c.peerJid) o.creator = String(c.peerJid);
        g.offer = o; g.group = true; g.callId = id; g.peerFmt = g.peerFmt || "lid"; g.selfAudio = true; g.pendingReal = null; g.engTx = o.tx || 0; g.joining = null;
        vlog(`[VoipClient] 1:1 virou GRUPO (alguem entrou): ${o.lid.join(", ") || "?"} -> modo grupo (robo ja tem audio)`);
        return true;
    };
    // robo: acompanha quem esta conectado (group_update do servidor). Se so sobrar o robo -> desliga.
    #groupRoster = (tag, n) => {
        const c = this.#activeCall;
        if (!c || String(n?.attrs?.["call-id"] || "") !== c.callId) return;
        if (tag === "terminate" && /group_call_ended/.test(String(n.attrs.reason || ""))) { vlog("[VoipClient] GRUPO: chamada encerrada (group_call_ended)"); return c.end(); }
        if (tag !== "group_update") return;
        c._gotUpdate = true;
        const gi = (n.content || []).find((x) => x?.tag === "group_info");
        if (!Array.isArray(gi?.content)) return;
        const self = String(this.#sock?.authState?.creds?.me?.lid || "").split(/[:@]/)[0];
        const users = gi.content.filter((x) => x?.tag === "user");
        if (!users.length) return;
        const others = users.filter((u) => String(u.attrs.jid || "").split(/[:@]/)[0] !== self && String(u.attrs.state || "") === "connected");
        vlog(`[VoipClient] GRUPO roster: ${users.map((u) => String(u.attrs.jid).split("@")[0] + "=" + (u.attrs.state || "?")).join(" ")} | outros conectados: ${others.length}`);
        clearTimeout(c._aloneT);
        if (others.length === 0) c._aloneT = setTimeout(() => { if (this.#activeCall === c) { vlog("[VoipClient] GRUPO: so o robo na chamada -> desligando"); c.end(); } }, 8000);
    };
    #gTimeout = (callId) => {
        const c = this.#activeCall;
        if (!c || c.callId !== callId || c._wasActive) return;
        vlog("[VoipClient] GRUPO: 22s sem midia, saindo da chamada para nao travar a dos outros");
        this.#activeCall = null; c._forceEnd("timeout grupo"); this.#handleAudioCaptureStop();
        try { this.#engine?.endCall(0, true); } catch { }
        void this.#relay?.closeAll();
    };
    #checkIncomingCallTerminate = (node) => {
        try {
            const { getAllBinaryNodeChildren } = this.#baileys;
            const voipChild = getAllBinaryNodeChildren(node)[0];
            if (voipChild && (voipChild.tag === "terminate" || voipChild.tag === "reject")) {
                vlog(`📴 [VoipClient] Remote peer terminated/rejected call (tag: <${voipChild.tag}>)`);
                if (globalThis.__gcall.group && this.#activeCall && globalThis.__gcall.callId === this.#activeCall.callId) { vlog("[VoipClient] GRUPO: terminate ignorado (parar de tocar / alguem saiu), o motor decide"); return; }
                if (this.#activeCall) {
                    this.#activeCall._forceEnd(voipChild.tag);
                    this.#activeCall = null;
                }
                this.#handleAudioCaptureStop();
                try {
                    this.#engine?.endCall(0, false);
                }
                catch { }
                void this.#relay?.closeAll();
            }
        }
        catch { }
    };
    #handleCallEvent = (eventType, eventData) => {
        vlog(`[VoipClient] ${globalThis.__gcall?.group ? "GRUPO " : ""}WASM Event ${eventType}:`, eventData ? eventData.slice(0, globalThis.__gcall?.group && eventType !== 71 ? 2000 : 100) : "");
        // robo: alguem silenciou o robo na chamada (o motor marca is_muted no proprio robo) -> a musica fica muda
        // de verdade; sem isso o tocador seguia mandando som e o robo "se dessilenciava" sozinho para os outros
        if (eventType === 70 && eventData) {
            try {
                const me = String(this.#sock?.authState?.creds?.me?.lid || "").split(/[:@]/)[0], p = (JSON.parse(eventData).participants || []).find((x) => String(x?.jid?.identifier || "") === me);
                if (p && !!p.is_muted !== !!globalThis.__callMuted) { globalThis.__callMuted = !!p.is_muted; vlog(`[VoipClient] robo ${p.is_muted ? "SILENCIADO na chamada -> musica muda" : "voltou a ter som"}`); globalThis.__onCallMuted?.(!!p.is_muted); }
            } catch { }
        }
        if (eventType === 16 && eventData) {
            try {
                const parsed = JSON.parse(eventData);
                const info = parsed.call_info ?? parsed.callInfo ?? {};
                const callState = Number(info.call_state ?? info.callState ?? 0);
                vlog(`[VoipClient] WASM Call State transitioned to: ${callState}`);
                this.#activeCall?._updateState(callState);
                const g = globalThis.__gcall;
                if (callState === 6 && g.group && g.ok == null) { g.ok = g.cur; g.pending = false; g.hist = [...(g.hist || []), `#${g.cur} OK`].slice(-20); gsave(); vlog(`[VoipClient] GRUPO estrategia #${g.cur} FUNCIONOU, travada`); }
                if (callState === 6 && this.#activeCall) { this.#activeCall._wasActive = true; g.joining = null; }
                if (callState >= 4 && this.#activeCall) this.#activeCall._started = true;
                if (callState === 0 && g.group && this.#activeCall?._started) { vlog("[VoipClient] GRUPO: chamada encerrada pelo motor"); const c = this.#activeCall; this.#activeCall = null; c._forceEnd("ended"); this.#handleAudioCaptureStop(); void this.#relay?.closeAll(); }
                if (callState === 6) { // CallState.Active
                    vlog("[VoipClient] Call reached Active state (6). Starting audio streamer...");
                    this.#handleAudioCaptureStart();
                }
            }
            catch { }
        }
        else if (eventType === 92 && globalThis.__gcall.group) {
            const g = globalThis.__gcall;
            if (g.ok === g.cur) g.ok = null;
            g.i = (g.cur ?? g.i) + 1; g.pending = false; g.hist = [...(g.hist || []), `#${g.cur} falhou`].slice(-20); gsave();
            vlog(`[VoipClient] GRUPO estrategia #${g.cur} falhou (mantida a #0)`);
        }
        else if (eventType === 156 && eventData) {
            try {
                const update = JSON.parse(eventData);
                vlog(`[VoipClient] WASM Relay List Update (${update.relays?.length || 0} relays available)`);
                this.#relay?.updateRelayList(update);
            }
            catch { }
        }
    };
    #ensureCaptureBuffer = () => {
        if (!this.#engine)
            return;
        if (!this.#capturePtr) {
            const chunkSamples = this.#captureFramesPerChunk * this.#captureChannels;
            this.#captureChunkBytes = chunkSamples * Float32Array.BYTES_PER_ELEMENT;
            this.#capturePtr = this.#engine.malloc(this.#captureChunkBytes);
            vlog(`[VoipClient] Allocated audio capture buffer: ptr=${this.#capturePtr}, bytes=${this.#captureChunkBytes} (${this.#captureSampleRate}Hz, ${this.#captureChannels}ch)`);
        }
    };
    #handleAudioCaptureInit = (config) => {
        if (!this.#engine)
            return;
        this.#captureSampleRate = config.sampleRate || 16000;
        this.#captureChannels = config.channels || 1;
        this.#captureFramesPerChunk = config.framesPerChunk || 320;
        this.#ensureCaptureBuffer();
    };
    #handleAudioCaptureStart = () => {
        if (!this.#engine)
            return;
        this.#ensureCaptureBuffer();
        if (!this.#capturePtr) {
            verr("[VoipClient] Failed to allocate audio capture buffer!");
            return;
        }
        if (this.#feeder) {
            vlog("[VoipClient] Audio feeder is already active.");
            return;
        }
        const audioSource = this.#activeCall?._audioSource ?? this.#config.defaultAudioSource ?? "silence";
        vlog(`[VoipClient] Starting AudioFeeder with source: ${audioSource}`);
        this.#feeder = new AudioFeeder(this.#captureSampleRate, this.#captureChannels, this.#captureFramesPerChunk, (chunk) => {
            if (this.#engine && this.#capturePtr) {
                this.#engine.sendAudioData(chunk, this.#capturePtr);
            }
        }, audioSource, () => {
            vlog("[VoipClient] Audio playback completed. Auto hanging up call...");
            this.#activeCall?.end();
        }, this.#config.loop !== false);
        this.#feeder.start();
    };
    #handleAudioCaptureStop = () => {
        vlog("[VoipClient] Stopping AudioFeeder...");
        this.#feeder?.stop();
        this.#feeder = null;
        if (this.#engine && this.#capturePtr) {
            try {
                this.#engine.free(this.#capturePtr);
            }
            catch { }
            this.#capturePtr = 0;
        }
    };
    destroy = () => {
        try {
            this.#feeder?.stop();
            this.#feeder = null;
            this.#activeCall?.end();
            this.#activeCall = null;
            void this.#relay?.closeAll();
            this.#relay = null;
            this.#engine?.destroy();
            this.#engine = null;
            this.#sock?.end(undefined);
            this.#sock = null;
        }
        catch { }
    };
}
