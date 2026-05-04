/**
 * stt.ts – Speech-to-Text via browser SpeechRecognition.
 *
 * Self-terminating: resolves automatically when the user stops talking.
 */

const _SR: typeof SpeechRecognition | undefined =
  (window as unknown as Record<string, unknown>).SpeechRecognition as typeof SpeechRecognition
  ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition as typeof SpeechRecognition

export const hasBrowserSTT = !!_SR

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
    else reject(new Error('No speech detected — please try again'))
  }

  rec.onresult = (e: SpeechRecognitionEvent) =>
    done(e.results[0]?.[0]?.transcript?.trim())

  rec.onerror = (e: SpeechRecognitionErrorEvent) => {
    if (e.error === 'aborted')        done('')
    else if (e.error === 'no-speech') done('')
    else if (e.error === 'not-allowed') done(undefined, new Error('Microphone access denied'))
    else done(undefined, new Error(`STT error: ${e.error}`))
  }

  rec.onend = () => done('')

  rec.start()

  return {
    result,
    stop: () => { try { rec.stop() } catch { /* ignore */ } },
  }
}
