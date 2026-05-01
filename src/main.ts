/**
 * main.ts – Even Voice AI  (Entry point)
 *
 * ╔══════════════════════════════════════════════════════╗
 * ║  Gesture → Action                                    ║
 * ║  ─────────────────────────────────────────────────── ║
 * ║  Single press  (idle)      → start recording         ║
 * ║  Single press  (recording) → stop + process          ║
 * ║  Double press  (any)       → cancel / stop TTS       ║
 * ║  Swipe down                → next page               ║
 * ║  Swipe up                  → prev page               ║
 * ╚══════════════════════════════════════════════════════╝
 *
 * Pipeline:
 *   G2 mic  →  WAV blob  →  Whisper STT  →  Claude AI
 *           →  G2 Display  +  phone TTS  →  Bluetooth headphones
 */

import {
  waitForEvenAppBridge,
  OsEventTypeList,
} from '@evenrealities/even_hub_sdk'

import { DisplayManager }                     from './display'
import { G2Recorder }                         from './recorder'
import { AISession }                          from './ai'
import { TTSEngine }                          from './tts'
import { loadSettings, saveSettings }         from './store'
import type { Settings }                      from './store'
import { hasBrowserSTT, startBrowserSTT, whisperSTT } from './stt'
import { setPhase, setTranscript, setResponse, setError } from './ui'

// ── Types ─────────────────────────────────────────────────────────────────────

type Phase = 'idle' | 'recording' | 'processing'

// ── Bootstrap ─────────────────────────────────────────────────────────────────

async function boot() {
  setPhase('idle', 'Verbinde mit G2…')

  const bridge  = await waitForEvenAppBridge()
  const display = new DisplayManager(bridge)
  await display.showStatus('Voice AI\n●  Bereit\n\nEinmal drücken zum Sprechen')

  let cfg:      Settings   = await loadSettings(bridge)
  const ai      = new AISession(cfg.openaiKey)
  const tts     = new TTSEngine(cfg.lang, cfg.ttsRate, cfg.openaiKey)
  const recorder = new G2Recorder(bridge)

  let phase: Phase = 'idle'

  // ── Settings panel (phone UI) ─────────────────────────────────────────────
  ;(window as unknown as Record<string, unknown>).__saveSettings = async (s: Settings) => {
    cfg = s
    ai.setKey(s.openaiKey)
    tts.lang   = s.lang
    tts.rate   = s.ttsRate
    tts.apiKey = s.openaiKey
    tts.voice  = s.voice ?? 'nova'
    await saveSettings(bridge, s)
  }

  // Expose current settings so the form can pre-fill itself
  ;(window as unknown as Record<string, unknown>).__getSettings = () => cfg

  // ── Helpers ──────────────────────────────────────────────────────────────

  async function goIdle(msg?: string) {
    msg = msg ?? `Voice AI\n●  Bereit\n\nEinmal drücken zum Sprechen\noder "${cfg.wakeWord}" sagen`
    phase = 'idle'
    setPhase('idle')
    await display.showStatus(msg)
    setTimeout(startWakeWord, 500)
  }

  // Holds the stop() handle for browser STT so double-press can cancel it
  let stopBrowserSTT: (() => void) | null = null

  async function handleSinglePress() {

    // ── BROWSER MODE (SpeechRecognition available) ────────────────────────
    if (hasBrowserSTT) {

      if (phase === 'idle') {
        phase = 'recording'
        setPhase('recording')
        setTranscript('')
        setResponse('')
        tts.stop()
        await display.showStatus('🎤 Spreche jetzt…\n\nIch höre zu.\nDoppelt drücken = abbrechen')

        let transcript: string
        try {
          const session = startBrowserSTT(cfg.lang)
          stopBrowserSTT = session.stop
          transcript = await session.result
          stopBrowserSTT = null
        } catch (err) {
          await handleError(err, 'Spracherkennung Fehler')
          return
        }

        if (phase !== 'recording') return  // cancelled by double-press

        // Empty = nothing heard, just go back to idle quietly
        if (!transcript) {
          await goIdle()
          return
        }

        phase = 'processing'
        setPhase('thinking')
        setTranscript(transcript)
        await display.showStatus(`Du:\n${transcript}`)
        await askAndSpeak(transcript)
        return
      }

      // Extra click while processing = ignore
      return
    }

    // ── G2 HARDWARE MODE (two-click: start / stop) ────────────────────────

    if (phase === 'idle') {
      phase = 'recording'
      setPhase('recording')
      setTranscript('')
      setResponse('')
      tts.stop()

      try {
        await recorder.start(() => handleSinglePress().catch(e => handleError(e)))
        await display.showStatus('🔴 Aufnahme\n\nNochmal drücken zum Stoppen\nDoppelt drücken = abbrechen')
      } catch (err) {
        await handleError(err, 'Mikrofon Fehler')
      }
      return
    }

    if (phase === 'recording') {
      phase = 'processing'
      setPhase('thinking')

      let wav: Blob
      try { wav = await recorder.stop() }
      catch { wav = new Blob([], { type: 'audio/wav' }) }

      cfg = await loadSettings(bridge)
      ai.setKey(cfg.openaiKey)

      await display.showStatus('🧠 Transkription…')
      let transcript: string
      try {
        transcript = await whisperSTT(wav, cfg.openaiKey, cfg.lang)
      } catch (err) {
        await handleError(err, 'STT Fehler')
        return
      }
      setTranscript(transcript)
      await display.showStatus(`Du:\n${transcript}`)
      await askAndSpeak(transcript)
    }
  }

  // ── Shared: ask Claude + display + speak ──────────────────────────────────
  async function askAndSpeak(transcript: string) {
    cfg = await loadSettings(bridge)
    ai.setKey(cfg.openaiKey)
    tts.lang   = cfg.lang
    tts.rate   = cfg.ttsRate
    tts.apiKey = cfg.openaiKey
    tts.voice  = cfg.voice ?? 'nova'

    await display.showStatus('🧠 KI denkt…')
    let answer: string
    try {
      answer = await ai.ask(transcript)
    } catch (err) {
      await handleError(err, 'KI Fehler')
      return
    }

    const hasQuestion = answer.includes('?')

    setResponse(answer)
    await display.showResponse(answer)
    setPhase('speaking')
    await tts.speak(answer)

    if (!hasQuestion) {
      await goIdle()
      return
    }

    // ── TTS fertig + Frage erkannt ────────────────────────────────────────────
    // Mikrofon SOFORT starten bevor UI-Updates — kein Anfang abschneiden.
    // Phase bleibt 'recording' damit der Wake-Word-Listener NICHT startet
    // (zwei gleichzeitige SpeechRecognition-Instanzen crashen sich gegenseitig).
    phase = 'recording'
    let listenSession: { result: Promise<string>; stop: () => void } | null = null
    if (hasBrowserSTT) {
      try { listenSession = startBrowserSTT(cfg.lang) } catch { /* ignore */ }
    }

    await display.showStatus('💬 Ich höre…\n\n(Antworte direkt)')
    setPhase('recording')

    if (!listenSession) {
      handleSinglePress().catch(console.error)
      return
    }

    try {
      const reply = await listenSession.result
      if (!reply.trim()) { await goIdle(); return }
      phase = 'processing'
      setPhase('thinking')
      setTranscript(reply)
      await display.showStatus(`Du:\n${reply}`)
      await askAndSpeak(reply)
    } catch { await goIdle() }
  }

  async function handleDoublePress() {
    stopBrowserSTT?.()
    stopBrowserSTT = null
    tts.stop()
    await recorder.cancel()
    await goIdle('Voice AI\n○  Abgebrochen\n\nEinmal drücken zum Sprechen')
  }

  async function handleError(err: unknown, label = 'Fehler') {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[VoiceAI] ${label}:`, msg)
    setError(msg)
    stopBrowserSTT = null
    await recorder.cancel().catch(() => {})
    await goIdle(`⚠ ${label}\n${msg.slice(0, 80)}`)
  }

  // ── Wake word listener ────────────────────────────────────────────────────
  // Listens continuously. On final result:
  //   "Computer"           → start fresh listening session
  //   "Computer [frage]"   → process directly, no extra step needed

  let wakeWordActive = false

  function startWakeWord() {
    if (!hasBrowserSTT || wakeWordActive) return
    wakeWordActive = true

    const SR = (window as unknown as Record<string, unknown>).SpeechRecognition as
      typeof SpeechRecognition
      ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition as
      typeof SpeechRecognition
    if (!SR) return

    const rec = new SR()
    rec.lang           = cfg.lang + (cfg.lang === 'de' ? '-DE' : '-US')
    rec.continuous     = true
    rec.interimResults = true   // detect wake word early, but only process on final

    rec.onresult = (e: SpeechRecognitionEvent) => {
      if (phase !== 'idle') return

      const keyword = (cfg.wakeWord ?? 'Computer').toLowerCase()

      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t   = e.results[i][0].transcript.toLowerCase().trim()
        const idx = t.indexOf(keyword)
        if (idx === -1) continue

        // Only process when the browser marks it as final (user stopped speaking)
        if (!e.results[i].isFinal) continue

        const after = t
          .slice(idx + keyword.length)
          .replace(/^[\s,.:!?]+/, '')
          .trim()

        rec.stop()
        wakeWordActive = false

        if (after.length > 1) {
          // "Computer wie geht es dir heute" → inline
          processInlineQuestion(after).catch(err => handleError(err))
        } else {
          // Just "Computer" alone → start fresh listening
          handleSinglePress().catch(err => handleError(err))
        }
        return
      }
    }

    rec.onend = () => {
      wakeWordActive = false
      if (phase === 'idle') setTimeout(startWakeWord, 800)
    }

    rec.onerror = () => {
      wakeWordActive = false
      if (phase === 'idle') setTimeout(startWakeWord, 3000)
    }

    try { rec.start() } catch { wakeWordActive = false }
  }

  /** Process a question that was spoken inline after the wake word. */
  async function processInlineQuestion(transcript: string) {
    if (phase !== 'idle') return
    phase = 'processing'
    setPhase('thinking')
    setTranscript(transcript)
    await display.showStatus(`Du:\n${transcript}`)
    await askAndSpeak(transcript)
  }

  // Start wake word detection after a short delay
  setTimeout(startWakeWord, 2000)

  bridge.onEvenHubEvent(evt => {
    // Extract event type from whichever sub-event is present
    const sub  = (evt as Record<string, unknown>)
    const type = (sub.textEvent as { eventType?: number } | undefined)?.eventType
               ?? (sub.listEvent as { eventType?: number } | undefined)?.eventType
               ?? (sub.sysEvent  as { eventType?: number } | undefined)?.eventType

    switch (type) {
      case OsEventTypeList.CLICK_EVENT:
      case undefined:   // SDK normalises 0 → undefined in some builds
        if (phase !== 'processing') {
          handleSinglePress().catch(err => handleError(err))
        }
        break

      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        handleDoublePress().catch(err => handleError(err))
        break

      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        display.nextPage().catch(console.error)
        break

      case OsEventTypeList.SCROLL_TOP_EVENT:
        display.prevPage().catch(console.error)
        break

      case OsEventTypeList.FOREGROUND_EXIT_EVENT:
        tts.stop()
        recorder.cancel().catch(() => {})
        phase = 'idle'
        break

      case OsEventTypeList.FOREGROUND_ENTER_EVENT:
        loadSettings(bridge).then(s => {
          cfg = s
          ai.setKey(s.anthropicKey)
          tts.lang = s.lang
          tts.rate = s.ttsRate
        }).catch(console.error)
        break
    }
  })

  setPhase('idle')
  console.log('[VoiceAI] Ready.')
}

boot().catch(err => {
  console.error('[VoiceAI] Boot failed:', err)
  setPhase('error', 'Start fehlgeschlagen – Brille verbunden?')
})
