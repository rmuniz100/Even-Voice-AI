# Even Voice AI

Hear Claude AI answers through your headphones **and** see them on the G2 display — all triggered hands-free from the glasses touchpad.

```
G2 Mic → Whisper STT → Claude AI → G2 Display + Phone TTS → Headphones
```

---

## Requirements

| What | Min version |
|------|-------------|
| Node.js | **20 LTS** or 22+ (Node 18 not supported) |
| Even Realities App | 2.0.0 |
| Even Hub SDK | 0.0.10 (pinned in package.json) |
| API keys | OpenAI (Whisper) + Anthropic (Claude) |

---

## Setup

### 1 — Install tools

```bash
# Install project dependencies
npm install

# Install global CLI tools
npm install -g @evenrealities/evenhub-cli
npm install -g @evenrealities/evenhub-simulator
```

### 2 — Run in the simulator (no hardware needed)

```bash
npm run dev          # start Vite dev server
npm run simulate     # open G2 simulator at http://localhost:5173
```

### 3 — Test on real glasses (QR sideload)

```bash
npm run dev
# In a second terminal, replace the IP with your machine's LAN IP:
npm run qr -- --url "http://192.168.1.XX:5173"
```

Scan the QR code with the **Even Realities App** on your phone.

### 4 — Enter your API keys

Tap **⚙ Einstellungen** on the phone companion screen.  
Keys are stored securely in the Even Hub bridge `localStorage` on the device.

### 5 — Build & pack the `.ehpk`

```bash
npm run build   # TypeScript check + Vite production build → dist/
npm run pack    # evenhub pack app.json dist -o even-voice-ai.ehpk
```

Upload `even-voice-ai.ehpk` to the [Even Hub Developer Portal](https://evenhub.evenrealities.com).

---

## Gestures

| Touchpad | State | Action |
|----------|-------|--------|
| 1× press | Idle | Start recording |
| 1× press | Recording | Stop + transcribe + ask AI |
| 2× press | Any | Cancel / stop TTS |
| Swipe ↓  | Any | Next page |
| Swipe ↑  | Any | Previous page |

---

## Architecture

```
even-voice-ai/
├── src/
│   ├── main.ts       # State machine + event loop
│   ├── display.ts    # G2 display (textContainerUpgrade, pagination)
│   ├── recorder.ts   # PCM capture from G2 mic → WAV
│   ├── stt.ts        # OpenAI Whisper transcription
│   ├── ai.ts         # Anthropic Claude (rolling history)
│   ├── tts.ts        # Web Speech API → phone audio out → headphones
│   ├── store.ts      # Settings persistence (bridge localStorage)
│   └── ui.ts         # Phone companion screen updates
├── index.html        # Phone UI + settings panel
├── app.json          # Even Hub manifest
├── package.json
├── tsconfig.json
└── vite.config.ts
```

### Why the audio plays on the phone, not the glasses

The Even G2 has **no speaker**, and the Even Hub SDK explicitly exposes **no audio output**.  
The app runs as a WebView on the paired phone, so `speechSynthesis` sends audio through
whatever the phone is connected to — speaker, wired headphones, or Bluetooth earphones.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `evenhub pack` fails – `invalid package_id` | Hyphens in ID | Already fixed: `com.voiceai.eveng2` |
| Request blocked on device | Domain not in whitelist | Both `api.openai.com` and `api.anthropic.com` are already whitelisted in `app.json` |
| No audio from Whisper | Wrong/missing OpenAI key | Enter key in ⚙ Settings |
| No AI answer | Wrong/missing Anthropic key | Enter key in ⚙ Settings |
| TTS not speaking | Browser permission | Tap the phone screen once to unlock audio context |
| Display blank after reconnect | Bridge lost state | Double-press to reset; app re-inits on next press |
