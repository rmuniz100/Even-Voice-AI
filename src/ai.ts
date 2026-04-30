/**
 * ai.ts – OpenAI GPT-4o integration
 *
 * Uses the same API key as Whisper (if needed) — one key for everything.
 * Domain https://api.openai.com is already whitelisted in app.json.
 */

interface Message { role: 'user' | 'assistant' | 'system'; content: string }

const SYSTEM = `Du bist ein präziser Assistent für Even G2 Smart Glasses.
Antworte in der Sprache der Frage.
Antworte kurz und klar – maximal 3 Sätze.
Kein Markdown, keine Listen, keine Sternchen oder Rauten.
Deine Antwort wird auf einem kleinen AR-Display und per Stimme ausgegeben.
Wenn jemand fragt ob du anrufen kannst: Sage einfach "Ja, wen soll ich anrufen?" und beende damit.`

export class AISession {
  private history: Message[] = []

  constructor(private key: string) {}

  setKey(key: string) { this.key = key }

  async ask(question: string): Promise<string> {
    if (!this.key) throw new Error('OpenAI Key fehlt – bitte in ⚙ Einstellungen eintragen')

    this.history.push({ role: 'user', content: question })

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method:  'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${this.key}`,
      },
      body: JSON.stringify({
        model:      'gpt-4o-mini',
        max_tokens: 300,
        messages:   [
          { role: 'system', content: SYSTEM },
          ...this.history,
        ],
      }),
    })

    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText)
      this.history.pop()
      throw new Error(`GPT-4o ${res.status}: ${msg}`)
    }

    const data  = await res.json()
    const reply = data.choices?.[0]?.message?.content?.trim() ?? 'Keine Antwort erhalten.'

    this.history.push({ role: 'assistant', content: reply })
    if (this.history.length > 20) this.history.splice(0, 2)

    return reply
  }

  reset() { this.history = [] }
}
