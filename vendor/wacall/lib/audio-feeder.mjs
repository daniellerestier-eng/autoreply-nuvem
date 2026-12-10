// robo: logs do motor vao para um gancho silencioso (no Render 0.1 CPU, imprimir tudo travava a chamada)
const vlog = (...a) => globalThis.__callLog?.(0, a);
const verr = (...a) => globalThis.__callLog?.(1, a);

/**
 * Audio feeder.
 *
 * Decodes `source` into an in-memory Float32Array PCM buffer at the requested rate,
 * then meters frames out with microsecond-accurate cadence to the WASM VoIP uplink.
 * Supports continuous, seamless looping without underflow or silence dropouts.
 *
 * @author ShellTear & Chama
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
export class AudioFeeder {
    sampleRate;
    channels;
    framesPerChunk;
    onChunk;
    source;
    onFinished;
    loop;
    #proc = null;
    #emitTimer = null;
    #nextEmitAtMs = 0;
    #active = false;
    #samples = null;
    #playhead = 0;
    droppedChunks = 0;
    underflowChunks = 0;
    bytesProduced = 0;
    chunksEmitted = 0;
    #finishedEmitted = false;
    constructor(sampleRate, channels, framesPerChunk, onChunk, source = "silence", onFinished, loop = false) {
        this.sampleRate = sampleRate;
        this.channels = channels;
        this.framesPerChunk = framesPerChunk;
        this.onChunk = onChunk;
        this.source = source;
        this.onFinished = onFinished;
        this.loop = loop;
    }
    start = () => {
        if (this.#active)
            return;
        this.#active = true;
        const chunkSamples = this.framesPerChunk * this.channels;
        const chunkIntervalMs = (this.framesPerChunk / this.sampleRate) * 1000;
        if (!this.source || this.source === "silence") {
            this.#samples = new Float32Array(chunkSamples);
            this.#playhead = 0;
            this.#startClock(chunkSamples, chunkIntervalMs);
            return;
        }
        // robo: converte UMA vez para um arquivo PCM no disco e toca lendo 20 ms por vez (quase 0 de memoria)
        const pcm = `${this.source}.${this.sampleRate}x${this.channels}.f32`;
        const open = () => {
            if (!this.#active) return;
            try { this.#fd = fs.openSync(pcm, "r"); this.#size = fs.fstatSync(this.#fd).size; this.#pos = 0; }
            catch { this.#fd = null; this.#samples = new Float32Array(chunkSamples); }
            this.#startClock(chunkSamples, chunkIntervalMs);
        };
        if (fs.existsSync(pcm) && fs.statSync(pcm).size > 0) return open();
        const inputArgs = this.source.startsWith("lavfi:") ? ["-f", "lavfi", "-i", this.source.slice("lavfi:".length)] : ["-i", this.source];
        const proc = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...inputArgs, "-f", "f32le", "-ac", String(this.channels), "-ar", String(this.sampleRate), pcm + ".tmp"]);
        this.#proc = proc;
        proc.on("close", code => { this.#proc = null; if (code === 0) try { fs.renameSync(pcm + ".tmp", pcm) } catch { } open(); });
        proc.on("error", err => { verr("[AudioFeeder] ffmpeg spawn error:", err); this.#proc = null; open(); });
    };
    #fd = null;
    #size = 0;
    #pos = 0;
    #gain = null;
    // robo: volume da musica da ligacao (/volumeligacao), ao vivo a cada quadro de 20 ms. Rampa dentro do quadro (sem
    // estalo ao mudar) e limitador suave acima de 0.8 (volume > 100% satura macio em vez de rachar).
    #applyGain = (frame) => {
        const want = Number.isFinite(globalThis.__callVolume) ? Math.max(0, Math.min(2.25, globalThis.__callVolume)) : 1, g0 = this.#gain ?? want;
        this.#gain = want;
        if (want === 1 && g0 === 1) return;
        const n = frame.length, dg = (want - g0) / n;
        for (let i = 0; i < n; i++) {
            const v = frame[i] * (g0 + dg * i), av = v < 0 ? -v : v;
            frame[i] = av <= 0.8 ? v : (v < 0 ? -1 : 1) * (0.8 + 0.2 * Math.tanh((av - 0.8) / 0.2));
        }
    };
    #startClock = (chunkSamples, chunkIntervalMs) => {
        if (this.#emitTimer || !this.#active)
            return;
        this.#nextEmitAtMs = Date.now();
        this.#scheduleNext(chunkSamples, chunkIntervalMs);
    };
    #scheduleNext = (chunkSamples, chunkIntervalMs) => {
        if (!this.#active)
            return;
        const now = Date.now();
        if (this.#nextEmitAtMs === 0)
            this.#nextEmitAtMs = now;
        // robo: se o processo engasgou, NAO despeja dezenas de quadros de uma vez no motor (estoura o buffer dele); pula o atraso
        if (now - this.#nextEmitAtMs > 200) { this.droppedCatchup = (this.droppedCatchup || 0) + Math.round((now - this.#nextEmitAtMs) / chunkIntervalMs); this.#nextEmitAtMs = now; }
        const delayMs = Math.max(0, this.#nextEmitAtMs - now);
        this.#emitTimer = setTimeout(() => {
            this.#emitTimer = null;
            this.#flushOne(chunkSamples);
            this.#nextEmitAtMs += chunkIntervalMs;
            this.#scheduleNext(chunkSamples, chunkIntervalMs);
        }, delayMs);
    };
    #flushOne = (chunkSamples) => {
        if (!this.#active)
            return;
        const frame = new Float32Array(chunkSamples);
        const audio = this.#samples;
        let finished = false;
        if (globalThis.__callMuted) { } // robo silenciado na chamada: manda silencio e a musica fica pausada
        else if (this.#fd !== null && this.#size >= 4) {
            const buf = Buffer.from(frame.buffer); let got = 0;
            while (got < buf.length) {
                const n = fs.readSync(this.#fd, buf, got, buf.length - got, this.#pos);
                got += n; this.#pos += n;
                if (this.#pos >= this.#size - 3 || n === 0) { if (this.loop) this.#pos = 0; else { finished = true; break; } }
            }
        }
        else if (audio && audio.length > 0) {
            for (let i = 0; i < chunkSamples; i++) {
                if (this.#playhead < audio.length) {
                    frame[i] = audio[this.#playhead];
                    this.#playhead += 1;
                }
                else {
                    if (this.loop) {
                        this.#playhead = 0;
                        frame[i] = audio[this.#playhead];
                        this.#playhead += 1;
                    }
                    else {
                        frame[i] = 0;
                        finished = true;
                    }
                }
            }
        }
        else {
            this.underflowChunks += 1;
        }
        this.chunksEmitted += 1;
        this.bytesProduced += frame.byteLength;
        this.#applyGain(frame);
        this.onChunk(frame);
        if (finished && !this.#finishedEmitted) {
            this.#finishedEmitted = true;
            vlog(`[AudioFeeder] Audio playback completed (${this.chunksEmitted} chunks emitted). Triggering onFinished to cut call...`);
            this.stop();
            this.onFinished?.();
        }
    };
    stop = () => {
        this.#active = false;
        vlog(`[AudioFeeder] Stopped. Total emitted chunks: ${this.chunksEmitted}, bytes: ${this.bytesProduced}`);
        if (this.#emitTimer) {
            clearTimeout(this.#emitTimer);
            this.#emitTimer = null;
        }
        if (this.#proc) {
            try {
                this.#proc.kill("SIGTERM");
            }
            catch { }
            this.#proc = null;
        }
        if (this.#fd !== null) { try { fs.closeSync(this.#fd) } catch { } this.#fd = null; }
        this.#samples = null;
        this.#playhead = 0;
        this.#nextEmitAtMs = 0;
    };
}
