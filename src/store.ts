/**
 * store.ts - Runtime configuration
 */

import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'

export interface Settings {
  openaiKey:    string
  anthropicKey: string
  lang:         string
  ttsRate:      number
  voice:        string
  wakeWord:     string
}

const DEFAULTS: Settings = {
  openaiKey:    '',
  anthropicKey: '',
  lang:         'de',
  ttsRate:      1.0,
  voice:        'nova',
  wakeWord:     'Computer',
}

const KEY = 'voiceai_settings'

export async function loadSettings(bridge: EvenAppBridge): Promise<Settings> {
  try {
    const raw = await bridge.getLocalStorage(KEY)
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) }
  } catch {
    const raw = window.localStorage.getItem(KEY)
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) }
  }
  return { ...DEFAULTS }
}

export async function saveSettings(bridge: EvenAppBridge, s: Settings): Promise<void> {
  const raw = JSON.stringify(s)
  try { await bridge.setLocalStorage(KEY, raw) } catch { /* simulator */ }
  window.localStorage.setItem(KEY, raw)
}
