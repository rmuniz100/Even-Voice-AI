/**
 * main.ts – Even Voice AI  (Entry point)
 *
 * ╔══════════════════════════════════════════════════════╗
 * ║  Gesture → Action                                    ║
 * ║  ─────────────────────────────────────────────────── ║
 * ║  Single press  (idle)      → start recording         ║
 * ║  Single press  (recording) → cancel                  ║
 * ║  Double press  (any)       → cancel / stop TTS       ║
 * ║  Swipe down                → next page               ║
 * ║  Swipe up                  → prev page               ║
 * ╚══════════════════════════════════════════════════════╝
 *
 * Pipeline:
 *   Browser STT  →  Claude Haiku 4.5  →  G2 Display + browser TTS
 */

import {
  waitForEvenAppBridge,
  OsEventTypeList,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'

const BRIDGE_TIMEOUT_MS = 2500

async function waitForBridgeOrTimeout(): Promise<EvenAppBridge | null> {
  return Promise.race<EvenAppBridge | null>([
    waitForEvenAppBridge(),
    new Promise(r => setTimeout(() => r(null), BRIDGE_TIMEOUT_MS)),
  ])
}

import { DisplayManager }                     from './display'
import { AISession }                          from './ai'
import { TTSEngine }                          from './tts'
import { loadSettings, saveSettings }         from './store'
import type { Settings }                      from './store'
import { hasBrowserSTT, startBrowserSTT }     from './stt'
import { setPhase, setTranscript, setResponse, setError } from './ui'

type Phase = 'idle' | 'recording' | 'processing'

async function boot() {
  setPhase('idle', 'Connecting to G2…')

  const bridge  = await waitForBridgeOrTimeout()
  const display = new DisplayManager(bridge)
  if (!bridge) {
    console.warn('[VoiceAI] No EvenHub bridge — running in browser-only dev mode (no G2 display, wake word + on-page UI only).')
    setPhase('idle', 'Browser dev mode — say "Computer" to ask')
  } else {
    await display.showStatus('Voice AI\n●  Ready\n\nPress once to speak')
  }

  if (!hasBrowserSTT) {
    setPhase('error', 'SpeechRecognition unavailable')
    await display.showStatus('⚠ Speech recognition\nnot available in this browser.')
    return
  }

  let cfg:  Settings   = await loadSettings(bridge)
  const ai  = new AISession(cfg.anthropicKey)
  const tts = new TTSEngine(cfg.lang, cfg.ttsRate)

  let phase: Phase = 'idle'

  ;(window as unknown as Record<string, unknown>).__saveSettings = async (s: Settings) => {
    cfg = s
    ai.setKey(s.anthropicKey)
    tts.lang = s.lang
    tts.rate = s.ttsRate
    await saveSettings(bridge, s)
  }

  ;(window as unknown as Record<string, unknown>).__getSettings = () => cfg

  async function goIdle(msg?: string) {
    if (cfg.debugMode) {
      msg = msg ?? 'Voice AI\n●  Ready (debug)\n\nClick to send typed prompt'
    } else {
      msg = msg ?? `Voice AI\n●  Ready\n\nPress once to speak\nor say "${cfg.wakeWord}"`
    }
    phase = 'idle'
    setPhase('idle')
    await display.showStatus(msg)
    if (!cfg.debugMode) setTimeout(startWakeWord, 500)
  }

  let stopBrowserSTT: (() => void) | null = null

  async function handleSinglePress() {
    if (phase !== 'idle') return

    // ── Debug mode: read prompt from on-page textarea, skip STT ──────────
    if (cfg.debugMode) {
      const ta = document.getElementById('debug-prompt') as HTMLTextAreaElement | null
      const text = ta?.value.trim() ?? ''
      if (!text) {
        setError('Debug prompt is empty — type something first.')
        return
      }
      tts.stop()
      phase = 'processing'
      setPhase('thinking')
      setTranscript(text)
      setResponse('')
      await display.showStatus(`You:\n${text}`)
      await askAndSpeak(text)
      return
    }

    phase = 'recording'
    setPhase('recording')
    setTranscript('')
    setResponse('')
    tts.stop()
    await display.showStatus('🎤 Speak now…\n\nI\'m listening.\nDouble-press to cancel')

    let transcript: string
    try {
      const session = startBrowserSTT(cfg.lang)
      stopBrowserSTT = session.stop
      transcript = await session.result
      stopBrowserSTT = null
    } catch (err) {
      await handleError(err, 'Speech recognition error')
      return
    }

    if (phase !== 'recording') return  // cancelled by double-press

    if (!transcript) {
      await goIdle()
      return
    }

    phase = 'processing'
    setPhase('thinking')
    setTranscript(transcript)
    await display.showStatus(`You:\n${transcript}`)
    await askAndSpeak(transcript)
  }

  async function askAndSpeak(transcript: string) {
    cfg = await loadSettings(bridge)
    ai.setKey(cfg.anthropicKey)
    tts.lang = cfg.lang
    tts.rate = cfg.ttsRate

    await display.showStatus('🧠 AI thinking…')
    let answer: string
    try {
      answer = await ai.ask(transcript)
    } catch (err) {
      await handleError(err, 'AI error')
      return
    }

    const hasQuestion = answer.includes('?')

    setResponse(answer)
    await display.showResponse(answer)

    if (cfg.voiceResponse) {
      setPhase('speaking')
      await tts.speak(answer)
    } else {
      // Text-only mode: leave the answer on screen so the user can read it.
      // Don't call goIdle (which would overwrite the display with "Ready"),
      // just re-arm input — wake word, click, or debug send.
      phase = 'idle'
      setPhase('idle', cfg.debugMode
        ? 'Click to ask another question'
        : `Click or say "${cfg.wakeWord}" to ask another question`)
      if (!cfg.debugMode) setTimeout(startWakeWord, 500)
      return
    }

    if (!hasQuestion || cfg.debugMode) {
      await goIdle()
      return
    }

    // TTS done + question detected → reopen mic immediately so we don't
    // clip the start of the user's reply. Phase stays 'recording' to
    // keep the wake-word listener from racing this session.
    phase = 'recording'
    let listenSession: { result: Promise<string>; stop: () => void } | null = null
    try { listenSession = startBrowserSTT(cfg.lang) } catch { /* ignore */ }

    await display.showStatus('💬 Listening…\n\n(reply directly)')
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
    await goIdle('Voice AI\n○  Cancelled\n\nPress once to speak')
  }

  async function handleError(err: unknown, label = 'Error') {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[VoiceAI] ${label}:`, msg)
    setError(msg)
    stopBrowserSTT = null
    await goIdle(`⚠ ${label}\n${msg.slice(0, 80)}`)
  }

  // ── Wake word listener ────────────────────────────────────────────────────
  // "Computer"           → start fresh listening session
  // "Computer [frage]"   → process directly

  let wakeWordActive = false

  function startWakeWord() {
    if (wakeWordActive || cfg.debugMode) return
    wakeWordActive = true

    const SR = (window as unknown as Record<string, unknown>).SpeechRecognition as
      typeof SpeechRecognition
      ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition as
      typeof SpeechRecognition
    if (!SR) return

    const rec = new SR()
    rec.lang           = cfg.lang + (cfg.lang === 'de' ? '-DE' : '-US')
    rec.continuous     = true
    rec.interimResults = true

    rec.onresult = (e: SpeechRecognitionEvent) => {
      if (phase !== 'idle') return

      const keyword = (cfg.wakeWord ?? 'Computer').toLowerCase()

      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t   = e.results[i][0].transcript.toLowerCase().trim()
        const idx = t.indexOf(keyword)
        if (idx === -1) continue
        if (!e.results[i].isFinal) continue

        const after = t
          .slice(idx + keyword.length)
          .replace(/^[\s,.:!?]+/, '')
          .trim()

        rec.stop()
        wakeWordActive = false

        if (after.length > 1) {
          processInlineQuestion(after).catch(err => handleError(err))
        } else {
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

  async function processInlineQuestion(transcript: string) {
    if (phase !== 'idle') return
    phase = 'processing'
    setPhase('thinking')
    setTranscript(transcript)
    await display.showStatus(`You:\n${transcript}`)
    await askAndSpeak(transcript)
  }

  setTimeout(startWakeWord, 2000)

  if (!bridge) {
    // Browser dev mode: no touchpad events, but allow clicking the on-page
    // status card to simulate a single press.
    document.querySelector('.status-card')?.addEventListener('click', () => {
      if (phase !== 'processing') handleSinglePress().catch(err => handleError(err))
    })
    setPhase('idle')
    console.log('[VoiceAI] Ready (browser dev mode).')
    return
  }

  bridge.onEvenHubEvent(evt => {
    const sub  = (evt as Record<string, unknown>)
    const type = (sub.textEvent as { eventType?: number } | undefined)?.eventType
               ?? (sub.listEvent as { eventType?: number } | undefined)?.eventType
               ?? (sub.sysEvent  as { eventType?: number } | undefined)?.eventType

    switch (type) {
      case OsEventTypeList.CLICK_EVENT:
      case undefined:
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
  setPhase('error', 'Startup failed — are the glasses connected?')
})
