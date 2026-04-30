/**
 * stt.ts – Speech-to-Text
 *
 * TWO MODES — selected automatically at runtime:
 *
 *   MODE A  Browser SpeechRecognition (free, no API key)
 *           Available in Chrome, Edge, and most Chromium WebViews.
 *           Self-terminating: resolves automatically when you stop talking.
 *           No second button-press needed.
 *
 *   MODE B  OpenAI Whisper (needs API key + billing)
 *           Used as fallback when SpeechRecognition is unavailable.
 *           Receives a WAV blob recorded by the G2 microphone.
 */

// ── detect support ────────────────────────────────────────────────────────────

const _SR: typeof SpeechRecognition | undefined =
  (window as unknown as Record<string, unknown>).SpeechRecognition as typeof SpeechRecognition
  ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition as typeof SpeechRecognition

export const hasBrowserSTT = !!_SR

// ── Mode A: Browser SpeechRecognition ────────────────────────────────────────

/**
 * Start listening via the browser's built-in speech recognition.
 * Returns a promise that resolves with the transcript once speech ends.
 * Also returns a `stop()` function so the caller can cancel early.
 */
export function startBrowserSTT(lang: string): {
  result: Promise<string>
  stop: () => void
} {
  if (!_SR) throw new Error('SpeechRecognition not available')

  const rec = new _SR()
  rec.lang            = lang + '-' + (lang === 'de' ? 'DE' : lang === 'en' ? 'US' : lang.toUpperCase())
  rec.continuous      = false
  rec.interimResults  = false
  rec.maxAlternatives = 1

  let resolve!: (t: string) => void
  let reject!:  (e: Error)  => void
  let settled = false

  const result = new Promise<string>((res, rej) => { resolve = res; reject = rej })

  const done = (t?: string, err?: Error) => {
    if (settled) return
    settled = true
    if (err) reject(err)
    else if (t) resolve(t)
    else reject(new Error('Keine Sprache erkannt – bitte erneut sprechen'))
  }

  rec.onresult = (e: SpeechRecognitionEvent) =>
    done(e.results[0]?.[0]?.transcript?.trim())

  rec.onerror = (e: SpeechRecognitionErrorEvent) => {
    if (e.error === 'aborted')        done('')           // silently ignore — happens on rapid restart
    else if (e.error === 'no-speech') done('')           // no speech = empty, caller handles it
    else if (e.error === 'not-allowed') done(undefined, new Error('Mikrofon-Zugriff verweigert'))
    else done(undefined, new Error(`STT Fehler: ${e.error}`))
  }

  rec.onend = () => done('')   // empty string if no result

  rec.start()

  return {
    result,
    stop: () => { try { rec.stop() } catch { /* ignore */ } },
  }
}

// ── Mode B: OpenAI Whisper ────────────────────────────────────────────────────

export async function whisperSTT(wav: Blob, apiKey: string, lang: string): Promise<string> {
  if (!apiKey) throw new Error('Kein OpenAI API Key – bitte in Einstellungen eintragen')

  const form = new FormData()
  form.append('file',            wav, 'audio.wav')
  form.append('model',           'whisper-1')
  form.append('language',        lang)
  form.append('response_format', 'text')

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method:  'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body:    form,
  })

  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText)
    throw new Error(`Whisper ${res.status}: ${msg}`)
  }

  const text = (await res.text()).trim()
  if (!text) throw new Error('Leere Transkription – bitte erneut sprechen')
  return text
}
