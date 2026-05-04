/**
 * tts.ts – Text-to-Speech via browser speechSynthesis.
 */

export class TTSEngine {
  private _speaking = false

  lang: string
  rate: number

  constructor(lang = 'de', rate = 1.0) {
    this.lang = lang
    this.rate = rate
  }

  get isSpeaking(): boolean { return this._speaking }

  speak(text: string): Promise<void> {
    this.stop()
    return new Promise(resolve => {
      const synth = window.speechSynthesis
      setTimeout(() => {
        const utt  = new SpeechSynthesisUtterance(text)
        utt.lang   = this.lang + (this.lang === 'de' ? '-DE' : '-US')
        utt.rate   = this.rate
        utt.volume = 1.0
        const voice = synth.getVoices().find(v => v.lang.startsWith(this.lang))
        if (voice) utt.voice = voice
        this._speaking = true
        utt.onend   = () => { this._speaking = false; resolve() }
        utt.onerror = () => { this._speaking = false; resolve() }
        synth.speak(utt)
      }, 80)
    })
  }

  stop(): void {
    this._speaking = false
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel()
  }
}
