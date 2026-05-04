/**
 * ai.ts – Anthropic Claude integration
 *
 * Uses the Anthropic Messages API (claude-haiku-4-5-20251001).
 * Domain https://api.anthropic.com is whitelisted in app.json.
 */

interface Message { role: 'user' | 'assistant'; content: string }

const MODEL = 'claude-haiku-4-5-20251001'

const SYSTEM = `You are a voice assistant for Even G2 AR glasses. Your reply is spoken aloud and shown on a tiny screen (about 36 characters wide, 7 lines visible).

Rules:
- Maximum 3 sentences. Plain prose only.
- No markdown, lists, bullets, headings, asterisks, hashes, emoji, or quotation marks — every special character is read aloud or wastes display space.
- Reply in the language the user spoke.
- If you don't know, say so in one sentence. Don't guess.
- No filler openers ("Great question", "As an AI", "Sure thing").
- Spell out symbols (say "percent", not "%"; "dollars", not "$").`

export class AISession {
  private history: Message[] = []

  constructor(private key: string) {}

  setKey(key: string) { this.key = key }

  async ask(question: string): Promise<string> {
    if (!this.key) throw new Error('Anthropic key missing — please enter one in ⚙ Settings')

    this.history.push({ role: 'user', content: question })

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:  'POST',
      headers: {
        'Content-Type':                            'application/json',
        'x-api-key':                               this.key,
        'anthropic-version':                       '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model:      MODEL,
        max_tokens: 300,
        system:     SYSTEM,
        messages:   this.history,
      }),
    })

    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText)
      this.history.pop()
      throw new Error(`Claude ${res.status}: ${msg}`)
    }

    const data  = await res.json()
    const reply = (data.content?.[0]?.text ?? '').trim() || 'No answer received.'

    this.history.push({ role: 'assistant', content: reply })
    if (this.history.length > 20) this.history.splice(0, 2)

    return reply
  }

  reset() { this.history = [] }
}
