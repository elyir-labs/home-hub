// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The phone's end of the direct connection to its hub (docs/away-direct.md): a WebRTC connection the page opens itself,
 * introduced by the house's door on Cloudflare and checked against the hub's own certificate, and the house's requests
 * and websockets carried over it. door/ is the hub's end; "The channel's messages" in that doc is the contract.
 *
 * The knock proves which house's phone this is without saying which phone or carrying its pass: an HMAC of the time
 * under the hash of the pass, which is all the house keeps of it. The answer comes back through Cloudflare, so it is
 * believed only if the certificate in it is the one this phone pinned from the house itself (/phones/me `door`); a
 * phone that never pinned one takes the first it is shown and keeps it.
 */

/** Where a house's door is: the registration service, and the address it is tried at before it moves there. */
export const DOORS = ['https://api.elyir.app', 'https://api-next.elyir.app']

export type Pin = {
  house: string            // the house's id, as the API knows it
  api: string              // https://api.elyir.app
  token: string            // this phone's pass for the house
  fingerprint?: string | null
}
type Rtc = typeof RTCPeerConnection
export type ChannelDeps = { rtc?: Rtc; fetch?: typeof fetch; now?: () => number; wait?: number }

const CHUNK = 16 * 1024
const HIGH = 1 << 20
const GATHER = 3000
const CONNECT = 15000

const enc = new TextEncoder()
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')

/** What the house checks: HMAC-SHA256 of "knock:<ts>" under the hex SHA-256 of the pass (brain/hub/door.py). */
export async function knockProof(token: string, ts: number): Promise<string> {
  const passHash = hex(await crypto.subtle.digest('SHA-256', enc.encode(token)))
  const key = await crypto.subtle.importKey('raw', enc.encode(passHash), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(`knock:${ts}`)))
}

/** "sha-256 AB:CD:..." however it was written, or '' for anything that isn't one. */
export function normal(fingerprint: string | null | undefined): string {
  const m = /^\s*sha-256\s+([0-9a-f:]+)\s*$/i.exec(fingerprint || '')
  return m ? `sha-256 ${m[1].toUpperCase()}` : ''
}

/** The certificate an SDP says the other end will show, as normal() writes it. */
export function fingerprintIn(sdp: string): string {
  const m = /^a=fingerprint:(sha-256 [0-9a-f:]+)\s*$/im.exec(sdp)
  return normal(m?.[1])
}

export class Unreached extends Error {
  /** refused: the house said it doesn't know this phone's pass; anything else is not getting through to it. */
  why: 'refused' | 'impostor' | 'unanswered' | 'closed'
  constructor(message: string, why: Unreached['why']) { super(message); this.why = why }
}

const waitFor = (target: EventTarget, event: string, ms: number, done: () => boolean) => new Promise<boolean>(resolve => {
  if (done()) return resolve(true)
  const timer = setTimeout(() => { target.removeEventListener(event, check); resolve(false) }, ms)
  const check = () => { if (done()) { clearTimeout(timer); target.removeEventListener(event, check); resolve(true) } }
  target.addEventListener(event, check)
})

export class Channel {
  private pc: RTCPeerConnection | null = null
  private opening: Promise<RTCPeerConnection> | null = null
  private rtc: Rtc
  private post: typeof fetch
  private now: () => number
  private wait: number
  /** Called when a phone that had no fingerprint takes the hub's, for the app to keep. */
  onpinned?: (fingerprint: string) => void

  readonly pin: Pin

  constructor(pin: Pin, deps: ChannelDeps = {}) {
    this.pin = pin
    this.rtc = deps.rtc ?? RTCPeerConnection
    this.post = deps.fetch ?? ((...a) => fetch(...a))
    this.now = deps.now ?? (() => Date.now() / 1000)
    this.wait = deps.wait ?? CONNECT
  }

  private async call(body: Record<string, unknown>) {
    const ts = Math.floor(this.now())
    const proof = await knockProof(this.pin.token, ts)
    let r: Response
    try {
      r = await this.post(`${this.pin.api}/houses/${encodeURIComponent(this.pin.house)}/call`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, ts, proof }),
      })
    } catch { throw new Unreached('The door did not answer.', 'unanswered') }
    if (!r.ok) throw new Unreached(`The door said ${r.status}.`, 'unanswered')
    const got = await r.json() as { answer?: { ok?: boolean; door?: string; sdp?: string }; ice?: { iceServers: RTCIceServer[] } }
    if (!got.answer?.ok) {
      if (body.kind === 'knock') throw new Unreached("The house didn't know this phone.", 'refused')
      throw new Unreached('The hub could not take the connection.', 'unanswered')
    }
    return got
  }

  /** The connection, opened if it isn't: one at a time, and again after it drops. */
  ready(): Promise<RTCPeerConnection> {
    const live = this.pc && !['failed', 'closed', 'disconnected'].includes(this.pc.connectionState)
    if (live) return Promise.resolve(this.pc!)
    this.opening ??= this.open().finally(() => { this.opening = null })
    return this.opening
  }

  private async open(): Promise<RTCPeerConnection> {
    this.pc?.close()
    this.pc = null
    const knocked = await this.call({ kind: 'knock' })
    const shown = normal(knocked.answer?.door)
    const pinned = normal(this.pin.fingerprint)
    if (!shown || (pinned && shown !== pinned)) throw new Unreached('Something other than the hub answered.', 'impostor')
    if (!pinned) { this.pin.fingerprint = shown; this.onpinned?.(shown) }
    const pc = new this.rtc({ iceServers: knocked.ice?.iceServers ?? [] })
    try {
      pc.createDataChannel('keep')          // an offer needs one channel before it carries any
      await pc.setLocalDescription(await pc.createOffer())
      await waitFor(pc, 'icegatheringstatechange', GATHER, () => pc.iceGatheringState === 'complete')
      const offered = await this.call({ kind: 'offer', sdp: pc.localDescription!.sdp })
      const sdp = offered.answer?.sdp || ''
      if (fingerprintIn(sdp) !== shown) throw new Unreached('Something other than the hub answered.', 'impostor')
      await pc.setRemoteDescription({ type: 'answer', sdp })
      if (!(await waitFor(pc, 'connectionstatechange', this.wait, () => pc.connectionState === 'connected')))
        throw new Unreached('The hub could not be reached from here.', 'unanswered')
    } catch (e) { pc.close(); throw e }
    this.pc = pc
    return pc
  }

  close() { this.pc?.close(); this.pc = null }

  /** fetch(), for a path on the hub. */
  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const pc = await this.ready()
    // A Request reads any body fetch() takes, and names its type (a form's boundary with it).
    const asked = new Request(new URL(path, 'https://hub.invalid'), init)
    const body = ['GET', 'HEAD'].includes(asked.method) ? new Uint8Array() : new Uint8Array(await asked.arrayBuffer())
    const headers: Record<string, string> = {}
    asked.headers.forEach((v, k) => { headers[k] = v })
    const dc = pc.createDataChannel('http')
    dc.binaryType = 'arraybuffer'
    const signal = init.signal
    return new Promise<Response>((resolve, reject) => {
      let controller: ReadableStreamDefaultController<Uint8Array> | null = null
      let answered = false
      const fail = (e: unknown) => { if (!answered) reject(e); else controller?.error(e) }
      const abort = () => { dc.close(); fail(new DOMException('The request was stopped.', 'AbortError')) }
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort', abort, { once: true })
      dc.onopen = async () => {
        dc.send(JSON.stringify({ method: asked.method, path: path.startsWith('/') ? path : `/${path}`, headers }))
        for (let at = 0; at < body.length; at += CHUNK) {
          if (dc.bufferedAmount > HIGH) await waitFor(dc, 'bufferedamountlow', 5000, () => dc.bufferedAmount < HIGH)
          dc.send(body.subarray(at, at + CHUNK))
        }
        dc.send('end')
      }
      dc.bufferedAmountLowThreshold = HIGH / 4
      dc.onmessage = (e: MessageEvent) => {
        if (typeof e.data !== 'string') { controller?.enqueue(new Uint8Array(e.data as ArrayBuffer)); return }
        if (e.data === 'end') { controller?.close(); controller = null; dc.close(); return }
        if (answered) return
        answered = true
        const h = JSON.parse(e.data) as { status: number; headers: Record<string, string[]> | null }
        const out = new Headers()
        for (const [k, vs] of Object.entries(h.headers ?? {})) for (const v of vs) out.append(k, v)
        const empty = [101, 204, 205, 304].includes(h.status) || asked.method === 'HEAD'
        const stream = empty ? null : new ReadableStream<Uint8Array>({ start: c => { controller = c }, cancel: () => dc.close() })
        if (empty) controller = null
        resolve(new Response(stream, { status: h.status, headers: out }))
      }
      dc.onclose = () => {
        signal?.removeEventListener('abort', abort)
        if (!answered) reject(new TypeError('The hub closed the request.'))
        else controller?.error(new TypeError('The hub stopped answering.'))
        controller = null
      }
      dc.onerror = () => dc.close()
    })
  }

  /** A websocket to a path on the hub, carried on its own channel. */
  socket(path: string, protocols?: string | string[]): ChannelSocket {
    return new ChannelSocket(this, path, protocols === undefined ? [] : [protocols].flat())
  }
}

/** Enough of a WebSocket for the panel's live updates, its camera's signaling and its voice. */
export class ChannelSocket extends EventTarget {
  static readonly CONNECTING = 0; static readonly OPEN = 1; static readonly CLOSING = 2; static readonly CLOSED = 3
  readonly CONNECTING = 0; readonly OPEN = 1; readonly CLOSING = 2; readonly CLOSED = 3
  readyState = 0
  protocol = ''
  binaryType: BinaryType = 'blob'
  onopen: ((e: Event) => void) | null = null
  onmessage: ((e: MessageEvent) => void) | null = null
  onclose: ((e: CloseEvent | Event) => void) | null = null
  onerror: ((e: Event) => void) | null = null
  private dc: RTCDataChannel | null = null
  private opened = false

  readonly url: string

  constructor(channel: Channel, url: string, protocols: string[]) {
    super()
    this.url = url
    channel.ready().then(pc => {
      if (this.readyState >= 2) return this.end()
      const dc = this.dc = pc.createDataChannel('ws')
      dc.binaryType = 'arraybuffer'
      dc.onopen = () => dc.send(JSON.stringify({ path: url, protocols, headers: {} }))
      dc.onmessage = (e: MessageEvent) => {
        if (!this.opened) {
          const said = typeof e.data === 'string' ? JSON.parse(e.data) as { open: boolean; protocol?: string } : { open: false }
          if (!said.open) { this.fire('error', new Event('error')); dc.close(); return }
          this.opened = true
          this.protocol = said.protocol || ''
          this.readyState = 1
          this.fire('open', new Event('open'))
          return
        }
        const data = typeof e.data === 'string' || this.binaryType === 'arraybuffer' ? e.data : new Blob([e.data])
        this.fire('message', new MessageEvent('message', { data }))
      }
      dc.onclose = () => this.end()
      dc.onerror = () => this.fire('error', new Event('error'))
    }, () => { this.fire('error', new Event('error')); this.end() })
  }

  private fire(kind: 'open' | 'message' | 'close' | 'error', e: Event) {
    this.dispatchEvent(e)
    const handler = { open: this.onopen, message: this.onmessage, close: this.onclose, error: this.onerror }[kind] as ((e: Event) => void) | null
    handler?.call(this, e)
  }

  private end() {
    if (this.readyState === 3) return
    this.readyState = 3
    this.fire('close', new Event('close'))
  }

  send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
    if (this.readyState !== 1 || !this.dc) throw new DOMException('The socket is not open.', 'InvalidStateError')
    if (typeof data === 'string') this.dc.send(data)
    else if (data instanceof Blob) data.arrayBuffer().then(b => this.dc?.readyState === 'open' && this.dc.send(b))
    else if (ArrayBuffer.isView(data)) this.dc.send(new Uint8Array(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)))
    else this.dc.send(new Uint8Array(new Uint8Array(data as ArrayBufferLike)))
  }

  close() {
    if (this.readyState >= 2) return
    this.readyState = 2
    if (this.dc) this.dc.close()
  }
}
