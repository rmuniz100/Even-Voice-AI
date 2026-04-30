/**
 * tts.ts – Text-to-Speech
 *
 * PRIMARY:  OpenAI TTS mit Streaming — startet sofort wenn die ersten
 *           Audio-Bytes ankommen, kein Warten auf die ganze Datei.
 *           Verwendet MediaSource API für progressive Wiedergabe.
 *
 * FALLBACK: Browser speechSynthesis — wenn kein API Key gesetzt.
 */

export class TTSEngine {
  private audio:      HTMLAudioElement | null = null
  private _speaking = false

  lang:   string
  rate:   number
  apiKey: string
  voice:  string

  constructor(lang = 'de', rate = 1.0, apiKey = '') {
    this.lang   = lang
    this.rate   = rate
    this.apiKey = apiKey
    this.voice  = 'nova'
  }

  get isSpeaking(): boolean { return this._speaking }

  async speak(text: string): Promise<void> {
    this.stop()
    if (this.apiKey) {
      await this._streamTTS(text)
    } else {
      await this._browserTTS(text)
    }
  }

  stop(): void {
    if (this.audio) {
      this.audio.pause()
      this.audio.src = ''
      this.audio = null
    }
    this._speaking = false
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel()
  }

  // ── OpenAI Streaming TTS ──────────────────────────────────────────────────

  private async _streamTTS(text: string): Promise<void> {
    this._speaking = true

    try {
      const res = await fetch('https://api.openai.com/v1/audio/speech', {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'tts-1',            // tts-1 = schneller, tts-1-hd = besser
          input: text,
          voice: this.voice,
          speed: 1.0,               // immer 1.0
        }),
      })

      if (!res.ok || !res.body) throw new Error(`TTS ${res.status}`)

      // MediaSource Streaming — spielt los sobald erste Bytes da sind
      const mime = 'audio/mpeg'
      if (!MediaSource.isTypeSupported(mime)) {
        // Fallback: ganzes blob laden
        const blob = await res.blob()
        await this._playBlob(blob)
        return
      }

      const ms  = new MediaSource()
      const el  = new Audio()
      this.audio = el
      el.src     = URL.createObjectURL(ms)

      await new Promise<void>((resolve, reject) => {
        ms.addEventListener('sourceopen', async () => {
          const sb = ms.addSourceBuffer(mime)
          const reader = res.body!.getReader()

          // Start playback immediately
          el.play().catch(() => {})

          const appendChunk = (chunk: Uint8Array) =>
            new Promise<void>(r => {
              sb.addEventListener('updateend', r, { once: true })
              sb.appendBuffer(chunk)
            })

          try {
            while (true) {
              const { done, value } = await reader.read()
              if (done) break
              if (!sb.updating) await appendChunk(value)
              else {
                await new Promise<void>(r =>
                  sb.addEventListener('updateend', r, { once: true }))
                await appendChunk(value)
              }
            }
            if (!sb.updating) ms.endOfStream()
            else sb.addEventListener('updateend', () => ms.endOfStream(), { once: true })
          } catch (e) {
            reject(e)
          }
        }, { once: true })

        el.onended  = () => resolve()
        el.onerror  = () => reject(new Error('Audio playback error'))
      })

    } catch (err) {
      console.warn('[TTS] Streaming failed, using browser fallback:', err)
      await this._browserTTS(text)
    } finally {
      this._speaking = false
      this.audio = null
    }
  }

  private _playBlob(blob: Blob): Promise<void> {
    return new Promise((resolve, reject) => {
      const el  = new Audio()
      this.audio = el
      el.src     = URL.createObjectURL(blob)
      el.onended = () => { this._speaking = false; this.audio = null; resolve() }
      el.onerror = reject
      el.play().catch(reject)
    })
  }

  // ── Browser TTS fallback ──────────────────────────────────────────────────

  private _browserTTS(text: string): Promise<void> {
    return new Promise(resolve => {
      const synth = window.speechSynthesis
      if (synth.speaking) synth.cancel()
      setTimeout(() => {
        const utt  = new SpeechSynthesisUtterance(text)
        utt.lang   = this.lang + (this.lang === 'de' ? '-DE' : '-US')
        utt.rate   = 1.0
        utt.volume = 1.0
        const voice = synth.getVoices().find(v => v.lang.startsWith(this.lang))
        if (voice) utt.voice = voice
        this._speaking  = true
        utt.onend   = () => { this._speaking = false; resolve() }
        utt.onerror = () => { this._speaking = false; resolve() }
        synth.speak(utt)
      }, 80)
    })
  }
}
