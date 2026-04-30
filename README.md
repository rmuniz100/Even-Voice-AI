# Even Voice AI

A voice assistant addon for the **Even Realities G2** smart glasses. Say *"Computer"* and ask anything — the answer appears on the G2 display and plays through your connected headphones.

```
"Computer, was ist die Hauptstadt von Österreich?"
        ↓
Browser STT → GPT-4o-mini → G2 Display + OpenAI TTS → AirPods / Headphones
```

---

## Features

- 🎤 **Hands-free wake word** — just say *"Computer"* to trigger
- 💬 **Inline questions** — *"Computer, wie geht es dir?"* works in one breath, no waiting
- 🔁 **Natural conversation** — if the AI asks a question, the mic opens automatically so you can reply without saying "Computer" again
- ⚡ **Zero-latency reply** — mic starts the moment TTS ends, no beginning of your sentence gets cut off
- 🖥️ **G2 Display** — answers rendered via `textContainerUpgrade`, paginated for long responses
- 🔊 **Audio via phone** — plays through whatever your phone is connected to (AirPods, headphones, speaker)
- 🌍 **Multilingual** — German, English, French, Spanish, Italian
- ⚙️ **Settings panel** — API key, voice, language, speed — all configurable from the phone companion screen

---

## Requirements

| What | Version |
|------|---------|
| Node.js | **20 LTS** or 22+ |
| Even Realities App | 2.0.0+ |
| Even Hub SDK | 0.0.10 (pinned) |
| OpenAI API key | For GPT-4o-mini + TTS |

---

## Setup

### 1 — Install dependencies

```bash
npm install

# Global CLI tools
npm install -g @evenrealities/evenhub-cli
npm install -g @evenrealities/evenhub-simulator
```

### 2 — Run in the simulator

```bash
npm run dev        # Vite dev server on http://localhost:5173
npm run simulate   # Opens the G2 simulator
```

### 3 — Test on real glasses (QR sideload)

```bash
npm run dev
# In a second terminal (replace IP with your machine's LAN IP):
npm run qr -- --url "http://192.168.1.XX:5173"
```

Scan the QR code with the **Even Realities App** on your phone.

### 4 — Add your API key

Tap **⚙ Einstellungen** in the phone companion screen and enter your OpenAI key.  
Keys are stored in the Even Hub bridge `localStorage` on the device.

### 5 — Build & pack

```bash
npm run build   # TypeScript + Vite production build → dist/
npm run pack    # → even-voice-ai.ehpk
```

Upload `even-voice-ai.ehpk` to the [Even Hub Developer Portal](https://evenhub.evenrealities.com).

---

## How to use

### Wake word

| You say | What happens |
|---------|-------------|
| `"Computer"` | Mic opens, waiting for your question |
| `"Computer, wie spät ist es?"` | Processed immediately in one utterance |

### Conversation flow

```
You:  "Computer, erkläre mir Quantencomputing."
AI:   "Quantencomputing nutzt Qubits statt Bits..."
      "Möchtest du mehr über Qubits wissen?"
                   ↓ mic opens automatically
You:  "Ja, wie funktionieren sie?"     ← no "Computer" needed
AI:   "Qubits können in Superposition sein..."
```

### Touchpad gestures

| Gesture | State | Action |
|---------|-------|--------|
| 1× press | Idle | Start recording |
| 1× press | Recording | Stop + send to AI |
| 2× press | Any | Cancel / stop TTS |
| Swipe ↓ | Response | Next page |
| Swipe ↑ | Response | Previous page |

---

## Architecture

```
even-voice-ai/
├── src/
│   ├── main.ts       # State machine, wake word, conversation loop
│   ├── display.ts    # G2 display management (createStartUpPageContainer + textContainerUpgrade)
│   ├── recorder.ts   # PCM capture from G2 mic (hardware mode fallback)
│   ├── stt.ts        # Browser SpeechRecognition (primary) + Whisper (fallback)
│   ├── ai.ts         # GPT-4o-mini with rolling conversation history
│   ├── tts.ts        # OpenAI TTS streaming → phone audio → headphones
│   ├── store.ts      # Settings persistence via Even Hub bridge localStorage
│   └── ui.ts         # Phone companion screen state updates
├── index.html        # Phone companion UI + settings panel
├── app.json          # Even Hub manifest (edition: 202601)
├── package.json
├── tsconfig.json
└── vite.config.ts
```

### Why audio plays on the phone, not the glasses

The Even G2 has **no speaker** and the Even Hub SDK has no audio output API.  
The app runs as a WebView on the paired phone, so `speechSynthesis` and the OpenAI TTS stream play through the phone — which sends audio to whatever is connected (AirPods, Bluetooth headphones, wired, or speaker).

### Display update strategy

- **First render** → `createStartUpPageContainer` (creates the page)
- **All updates** → `textContainerUpgrade` with a `TextContainerUpgrade` object (fast, flicker-free)

The SDK requires passing a `TextContainerUpgrade` **instance**, not positional arguments — passing a plain object causes a silent `container_id is required` error.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| Display never updates | Wrong `textContainerUpgrade` call signature | Fixed — uses `new TextContainerUpgrade({...})` |
| `STT Fehler: aborted` | Two SpeechRecognition instances conflict | Fixed — phase management prevents concurrent sessions |
| Wake word not triggering | STT doesn't recognize "Computer" | Speak clearly; works best in quiet environments |
| Beginning of reply gets cut off | Mic started too late after TTS | Fixed — mic starts the instant TTS finishes |
| No audio output | Browser audio context locked | Tap the phone screen once to unlock |
| `evenhub pack` fails | Invalid package ID | Use `com.voiceai.eveng2` (no hyphens) |
| AI says it can't make calls | Old system prompt | Fixed — system prompt no longer restricts this |
