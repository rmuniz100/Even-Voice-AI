/**
 * display.ts
 *
 * Strategy:
 *   First render → createStartUpPageContainer (creates the page)
 *   All updates  → textContainerUpgrade (fast, flicker-free)
 *
 * textContainerUpgrade takes a TextContainerUpgrade OBJECT, not positional
 * args — that was the cause of "container_id is required".
 */

import {
  type EvenAppBridge,
  TextContainerProperty,
  TextContainerUpgrade,
  CreateStartUpPageContainer,
} from '@evenrealities/even_hub_sdk'

const W    = 576
const H    = 288
const WRAP = 36
const LPP  = 7   // lines per page

const CONTAINER_ID   = 1
const CONTAINER_NAME = 'main'

function wordWrap(text: string, width: number): string[] {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    if (!para.trim()) { lines.push(''); continue }
    let cur = ''
    for (const w of para.split(' ')) {
      const t = cur ? cur + ' ' + w : w
      if (t.length <= width) cur = t
      else { if (cur) lines.push(cur); cur = w }
    }
    if (cur) lines.push(cur)
  }
  return lines
}

function paginate(lines: string[], n: number): string[] {
  const out: string[] = []
  for (let i = 0; i < lines.length; i += n) out.push(lines.slice(i, i + n).join('\n'))
  return out.length ? out : ['']
}

export class DisplayManager {
  private bridge: EvenAppBridge | null
  private pages:  string[] = ['']
  private page    = 0
  private ready   = false

  constructor(b: EvenAppBridge | null) { this.bridge = b }

  async showStatus(text: string) {
    this.pages = [text]; this.page = 0; await this._render(text)
  }

  async showResponse(text: string) {
    const raw = paginate(wordWrap(text, WRAP), LPP)
    this.pages = raw.length > 1 ? raw.map((p, i) => `${p}\n\n▶ ${i+1}/${raw.length}`) : raw
    this.page = 0; await this._render(this.pages[0])
  }

  async nextPage(): Promise<boolean> {
    if (this.page >= this.pages.length - 1) return false
    this.page++; await this._render(this.pages[this.page]); return true
  }

  async prevPage(): Promise<boolean> {
    if (this.page <= 0) return false
    this.page--; await this._render(this.pages[this.page]); return true
  }

  private async _render(content: string) {
    if (!this.bridge) return  // browser-only dev mode: no G2 hardware to render to
    await new Promise(r => setTimeout(r, 60))

    if (!this.ready) {
      await this.bridge.createStartUpPageContainer(
        new CreateStartUpPageContainer({
          containerTotalNum: 1,
          textObject: [new TextContainerProperty({
            xPosition: 0, yPosition: 0, width: W, height: H,
            borderWidth: 0, borderColor: 0, paddingLength: 8,
            containerID: CONTAINER_ID, containerName: CONTAINER_NAME,
            content: content.slice(0, 950),
            isEventCapture: 1,
          })],
        })
      )
      this.ready = true
      return
    }

    const safe = content.slice(0, 1900)
    try {
      await this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: CONTAINER_ID, containerName: CONTAINER_NAME,
          content: safe, contentOffset: 0, contentLength: safe.length,
        })
      )
    } catch {
      this.ready = false; await this._render(content)
    }
  }
}
