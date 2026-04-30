/**
 * recorder.ts
 *
 * Dual-mode audio recorder:
 *
 *   MODE A – Real G2 hardware
 *     Uses bridge.audioControl() to capture PCM from the G2's 4-mic array,
 *     then encodes it as WAV for Whisper.
 *
 *   MODE B – Simulator / PC fallback  (automatic)
 *     If the G2 bridge produces no audio data within 600 ms, the recorder
 *     automatically switches to the browser MediaRecorder API and uses the
 *     PC/phone microphone instead. This lets you test the full pipeline in
 *     the Even Hub simulator without real glasses.
 *
 * G2 audio format (SDK docs): PCM s16le, 16 kHz, mono.
 */

import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'

const MAX_MS         = 30_000   // max recording duration
const BRIDGE_WAIT_MS = 600      // ms to wait before deciding bridge has no audio

// ── WAV helper (used for G2 PCM path) ────────────────────────────────────────

function buildWav(chunks: Uint8Array[]): Blob {
  const SAMPLE_RATE = 16_000
  const pcmBytes    = chunks.reduce((n, c) => n + c.byteLength, 0)
  const buf         = new ArrayBuffer(44 + pcmBytes)
  const v           = new DataView(buf)
  const str         = (o: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))

  str(0, 'RIFF'); v.setUint32(4, 36 + pcmBytes, true)
  str(8, 'WAVE'); str(12, 'fmt ')
  v.setUint32(16, 16,          true)
  v.setUint16(20, 1,           true)   // PCM
  v.setUint16(22, 1,           true)   // mono
  v.setUint32(24, SAMPLE_RATE, true)
  v.setUint32(28, SAMPLE_RATE * 2, true)
  v.setUint16(32, 2,           true)
  v.setUint16(34, 16,          true)
  str(36, 'data'); v.setUint32(40, pcmBytes, true)

  let off = 44
  for (const c of chunks) { new Uint8Array(buf).set(c, off); off += c.byteLength }
  return new Blob([buf], { type: 'audio/wav' })
}

// ── Recorder ──────────────────────────────────────────────────────────────────

export class G2Recorder {
  private bridge:      EvenAppBridge
  private chunks:      Uint8Array[]       = []
  private unsub:       (() => void) | null = null
  private maxTimer:    ReturnType<typeof setTimeout> | null = null
  private mediaRec:    MediaRecorder | null = null
  private mediaBlob:   Blob | null          = null
  private _recording = false

  constructor(bridge: EvenAppBridge) { this.bridge = bridge }

  get isRecording(): boolean { return this._recording }

  async start(onMaxDuration: () => void): Promise<void> {
    if (this._recording) return
    this._recording = true
    this.chunks     = []
    this.mediaBlob  = null

    // ── Start G2 bridge mic ───────────────────────────────────────────────
    this.unsub = this.bridge.onEvenHubEvent((evt) => {
      const audio = (evt as Record<string, unknown>).audioEvent as
        { data?: Uint8Array | ArrayBuffer } | undefined
      if (!audio?.data) return
      const bytes = audio.data instanceof Uint8Array
        ? audio.data : new Uint8Array(audio.data)
      this.chunks.push(bytes)
    })
    await this.bridge.audioControl(true).catch(() => { /* simulator may throw */ })

    // ── Fallback: start PC mic in parallel ────────────────────────────────
    // If the bridge sends no data within BRIDGE_WAIT_MS we'll use this instead.
    this._startFallbackMic().catch(() => { /* mic permission denied – ignore */ })

    // Auto-stop after MAX_MS
    this.maxTimer = setTimeout(onMaxDuration, MAX_MS)
  }

  async stop(): Promise<Blob> {
    if (!this._recording) throw new Error('Not recording')
    this._recording = false

    if (this.maxTimer) { clearTimeout(this.maxTimer); this.maxTimer = null }
    this.unsub?.(); this.unsub = null
    await this.bridge.audioControl(false).catch(() => {})

    // ── Decide which audio source to use ─────────────────────────────────
    if (this.chunks.length > 0) {
      // Real G2 hardware — stop fallback mic silently and use PCM data
      await this._stopFallbackMic(false)
      return buildWav(this.chunks)
    }

    // Simulator / no G2 mic — use the browser MediaRecorder blob
    const blob = await this._stopFallbackMic(true)
    if (!blob || blob.size < 1000) throw new Error('Keine Audiodaten aufgenommen')
    return blob
  }

  async cancel(): Promise<void> {
    if (!this._recording) return
    this._recording = false
    if (this.maxTimer) { clearTimeout(this.maxTimer); this.maxTimer = null }
    this.unsub?.(); this.unsub = null
    await this.bridge.audioControl(false).catch(() => {})
    await this._stopFallbackMic(false)
    this.chunks = []
  }

  // ── Browser MediaRecorder fallback ────────────────────────────────────────

  private async _startFallbackMic(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) return
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const rec    = new MediaRecorder(stream)
    const parts: Blob[] = []

    rec.ondataavailable = e => { if (e.data.size > 0) parts.push(e.data) }
    rec.onstop = () => {
      this.mediaBlob = new Blob(parts, { type: parts[0]?.type ?? 'audio/webm' })
      stream.getTracks().forEach(t => t.stop())
    }

    rec.start()
    this.mediaRec = rec
  }

  private _stopFallbackMic(wantBlob: true):  Promise<Blob | null>
  private _stopFallbackMic(wantBlob: false): Promise<null>
  private _stopFallbackMic(wantBlob: boolean): Promise<Blob | null> {
    return new Promise(resolve => {
      if (!this.mediaRec || this.mediaRec.state === 'inactive') {
        resolve(null); return
      }
      if (!wantBlob) {
        this.mediaRec.stop(); this.mediaRec = null; resolve(null); return
      }
      this.mediaRec.addEventListener('stop', () => {
        resolve(this.mediaBlob)
        this.mediaRec = null
      }, { once: true })
      this.mediaRec.stop()
    })
  }
}
