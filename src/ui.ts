/**
 * ui.ts – Updates the phone's companion screen.
 *
 * The glasses are the primary interface, but the phone screen shows
 * status, transcript and response for debug / settings purposes.
 */

export type Phase = 'idle' | 'recording' | 'thinking' | 'speaking' | 'error'

interface PhaseInfo { icon: string; label: string; cls: string }

const INFO: Record<Phase, PhaseInfo> = {
  idle:      { icon: '🎤', label: 'Bereit',              cls: '' },
  recording: { icon: '🔴', label: 'Aufnahme läuft…',     cls: 'recording' },
  thinking:  { icon: '🧠', label: 'KI denkt…',           cls: 'thinking'  },
  speaking:  { icon: '🔊', label: 'Wird gesprochen…',    cls: 'speaking'  },
  error:     { icon: '⚠️', label: 'Fehler',              cls: 'error'     },
}

function el(id: string): HTMLElement | null { return document.getElementById(id) }

export function setPhase(phase: Phase, msg?: string) {
  const info = INFO[phase]
  const icon = el('status-icon')
  const text = el('status-text')
  if (icon) { icon.textContent = info.icon; icon.className = 'status-icon ' + info.cls }
  if (text) text.textContent = msg ?? info.label
}

export function setTranscript(t: string) {
  const e = el('transcript')
  if (e) e.textContent = t ? `"${t}"` : ''
}

export function setResponse(t: string) {
  const e = el('response-box')
  if (e) e.textContent = t || '–'
}

export function setError(msg: string) {
  setPhase('error', msg)
  const e = el('error-line')
  if (e) { e.textContent = msg; e.style.display = 'block' }
  setTimeout(() => { if (e) e.style.display = 'none' }, 6000)
}
