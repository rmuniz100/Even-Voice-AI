/**
 * store.ts - Runtime configuration
 */

import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'

export interface Settings {
  anthropicKey:  string
  lang:          string
  ttsRate:       number
  wakeWord:      string
  debugMode:     boolean
  voiceResponse: boolean
}

const DEFAULTS: Settings = {
  anthropicKey:  '',
  lang:          'en',
  ttsRate:       1.0,
  wakeWord:      'Computer',
  debugMode:     false,
  voiceResponse: true,
}

const KEY = 'voiceai_settings'

export async function loadSettings(bridge: EvenAppBridge | null): Promise<Settings> {
  if (bridge) {
    try {
      const raw = await bridge.getLocalStorage(KEY)
      if (raw) return { ...DEFAULTS, ...JSON.parse(raw) }
    } catch { /* fall through to window.localStorage */ }
  }
  const raw = window.localStorage.getItem(KEY)
  if (raw) return { ...DEFAULTS, ...JSON.parse(raw) }
  return { ...DEFAULTS }
}

export async function saveSettings(bridge: EvenAppBridge | null, s: Settings): Promise<void> {
  const raw = JSON.stringify(s)
  if (bridge) {
    try { await bridge.setLocalStorage(KEY, raw) } catch { /* simulator */ }
  }
  window.localStorage.setItem(KEY, raw)
}
