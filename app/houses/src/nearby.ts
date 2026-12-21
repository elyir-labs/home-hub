// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Setting up a new hub from the phone beside it (design/app-setup/, A; docs/apps.md, "Setting up a hub from the app").
 *
 * The store app finds hubs over Bluetooth and on this Wi-Fi and carries bytes to and from one; everything those bytes
 * say is here. The phone proves it holds the label on the hub with SPAKE2 (RFC 9382, P-256), the hub's own
 * brain/hub/nearby.py on the other end, and every message after that is sealed, the Wi-Fi password included.
 */
import { p256 } from '@noble/curves/p256'
import { postToShell, type Native, type ShellOs } from './shell'

export const VERSION = 1
const PHONE = new TextEncoder().encode('elyir home')
const HUB = new TextEncoder().encode('elyir hub')
const ORDER = p256.CURVE.n
const P = p256.ProjectivePoint
const M = P.fromHex('02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f')
const N = P.fromHex('03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49')
type Point = InstanceType<typeof P>
/** RFC 9382's M and N for P-256: the phone masks with M, the hub with N. */
export const MASKS = { M, N }

const enc = new TextEncoder(), dec = new TextDecoder()
const subtle = () => globalThis.crypto.subtle

export const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
export const unhex = (s: string) => {
  if (!/^(?:[0-9a-f]{2})*$/i.test(s)) throw new Error('not hex')
  return Uint8Array.from(s.match(/../g) ?? [], x => parseInt(x, 16))
}
const big = (b: Uint8Array) => BigInt('0x' + (hex(b) || '0'))
const bytes32 = (n: bigint) => unhex(n.toString(16).padStart(64, '0'))
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of parts) { out.set(p, i); i += p.length }
  return out
}
const len8 = (b: Uint8Array) => {
  const l = new Uint8Array(8)
  new DataView(l.buffer).setBigUint64(0, BigInt(b.length), true)
  return cat(l, b)
}
const buf = (b: Uint8Array) => b.slice().buffer as ArrayBuffer

/* ---- what is on the label ---------------------------------------------------------------------------------------
   The code on a hub is its own Wi-Fi's: WIFI:T:WPA;S:Elyir Hub 4F2A;P:K7Q2M9XF;; and typed, the eight characters
   printed under it. */
export type Label = { name: string; code: string }

export function plain(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function readLabel(text: string): Label | null {
  const t = text.trim()
  if (/^WIFI:/i.test(t)) {
    const field = (k: string) => {
      const m = t.match(new RegExp(`[:;]${k}:((?:\\\\.|[^;])*)`))
      return m ? m[1].replace(/\\(.)/g, '$1') : ''
    }
    const name = field('S'), code = field('P')
    return name && code ? { name, code } : null
  }
  return plain(t).length === 8 ? { name: '', code: plain(t) } : null
}

/** The four on a hub's label, from its name ("Elyir Hub 4F2A") or its advertisement ("Hub 4F2A"). */
export const four = (name: string) => (name.trim().split(/\s+/).pop() ?? '').toUpperCase()

/* ---- SPAKE2, RFC 9382, SPAKE2-P256-SHA256-HKDF-HMAC ------------------------------------------------------------- */

export async function passwordScalar(code: string): Promise<bigint> {
  const h = new Uint8Array(await subtle().digest('SHA-512', cat(enc.encode('elyir hub setup v1\0'), enc.encode(plain(code)))))
  return big(h) % ORDER
}

export function firstMessage(w: bigint, x: bigint, mask: Point = M): Uint8Array {
  return P.BASE.multiply(x).add(mask.multiply(w)).toRawBytes(false)
}

export function sharedPoint(w: bigint, mine: bigint, theirs: Uint8Array, mask: Point): Uint8Array {
  if (theirs.length !== 65 || theirs[0] !== 4) throw new Error('not an uncompressed point')
  const p = P.fromHex(theirs)
  p.assertValidity()
  const k = p.subtract(mask.multiply(w)).multiply(mine)
  if (k.equals(P.ZERO)) throw new Error('the point at infinity')
  return k.toRawBytes(false)
}

export function transcript(a: Uint8Array, b: Uint8Array, pa: Uint8Array, pb: Uint8Array, k: Uint8Array, w: bigint): Uint8Array {
  return cat(len8(a), len8(b), len8(pa), len8(pb), len8(k), len8(bytes32(w)))
}

async function hkdf(key: Uint8Array, info: Uint8Array, bits: number): Promise<Uint8Array> {
  const k = await subtle().importKey('raw', buf(key), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: buf(info) }, k, bits))
}

async function mac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await subtle().importKey('raw', buf(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await subtle().sign('HMAC', k, buf(data)))
}

export async function keys(tt: Uint8Array, aad = new Uint8Array()) {
  const h = new Uint8Array(await subtle().digest('SHA-256', buf(tt)))
  const ke = h.slice(0, 16), ka = h.slice(16)
  const kc = await hkdf(ka, cat(enc.encode('ConfirmationKeys'), aad), 256)
  return { ke, ca: await mac(kc.slice(0, 16), tt), cb: await mac(kc.slice(16), tt) }
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]
  return d === 0
}

const nonce = (n: number) => { const b = new Uint8Array(12); new DataView(b.buffer).setBigUint64(4, BigInt(n)); return b }

export type Sealing = { seal(m: unknown): Promise<Uint8Array>; open(data: Uint8Array): Promise<any> }

export async function sealing(ke: Uint8Array, side: 'phone' | 'hub' = 'phone'): Promise<Sealing> {
  const key = async (info: string) => subtle().importKey('raw', buf(await hkdf(ke, enc.encode(info), 128)), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const up = await key('elyir hub setup phone to hub'), down = await key('elyir hub setup hub to phone')
  const [out, inn] = side === 'phone' ? [up, down] : [down, up]
  let sent = 0, heard = 0
  return {
    async seal(m) { return new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce(sent++) }, out, enc.encode(JSON.stringify(m)))) },
    async open(data) { return JSON.parse(dec.decode(await subtle().decrypt({ name: 'AES-GCM', iv: nonce(heard++) }, inn, buf(data)))) },
  }
}

function randomScalar(): bigint {
  return big(globalThis.crypto.getRandomValues(new Uint8Array(48))) % (ORDER - 1n) + 1n
}

/** The phone's side of one handshake: hello, then the hub's answer checked, then our confirmation and the sealing. */
export async function phoneSide(code: string, x = randomScalar()) {
  const w = await passwordScalar(code)
  const pa = firstMessage(w, x, M)
  return {
    hello: { t: 'hello', v: VERSION, pA: hex(pa) },
    async answer(m: { pB: string; cB: string }): Promise<{ confirm: { t: 'cA'; cA: string }; sealed: Sealing } | null> {
      const pb = unhex(m.pB)
      const k = await keys(transcript(PHONE, HUB, pa, pb, sharedPoint(w, x, pb, N), w))
      if (!same(k.cb, unhex(m.cB))) return null
      return { confirm: { t: 'cA', cA: hex(k.ca) }, sealed: await sealing(k.ke) }
    },
  }
}

/* ---- pieces: one message as several writes, each a byte saying whether more follow ---------------------------- */

export function pieces(message: Uint8Array, mtu: number): Uint8Array[] {
  const room = Math.max(16, mtu - 4)
  const parts: Uint8Array[] = []
  for (let i = 0; i < message.length; i += room) parts.push(message.slice(i, i + room))
  if (!parts.length) parts.push(new Uint8Array())
  return parts.map((p, i) => cat(Uint8Array.of(i < parts.length - 1 ? 1 : 0), p))
}

export class Joiner {
  private buf = new Uint8Array()
  add(piece: Uint8Array): Uint8Array | null {
    if (!piece.length) return null
    this.buf = cat(this.buf, piece.slice(1))
    if (this.buf.length > 8192) { this.buf = new Uint8Array(); throw new Error('a message too long to be one') }
    if (piece[0] & 1) return null
    const out = this.buf
    this.buf = new Uint8Array()
    return out
  }
}

/* ---- the store app's half (docs/apps.md): found hubs, one link, bytes ------------------------------------------- */

export type Found = { id: string; name: string; via: 'bluetooth'; rssi?: number }
  | { id: string; name: string; via: 'wifi'; host: string; port: number; done: boolean | null }
export type Looked = { found?: Found[]; denied?: 'bluetooth'; off?: boolean }
export type Link = { id: string; state: 'open' | 'closed'; mtu?: number; why?: string }
export type ToShellNearby = { type: 'nearby:look' } | { type: 'nearby:stop' } | { type: 'nearby:connect'; id: string }
  | { type: 'nearby:write'; id: string; data: string } | { type: 'nearby:close'; id: string }
  | { type: 'nearby:join-wifi'; ssid: string; password: string }

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

export type Bridge = {
  post(m: ToShellNearby): boolean
  on<T>(event: string, fn: (detail: T) => void): () => void
}

export function shellBridge(os: ShellOs | null, w: Native & Window = window as Native & Window): Bridge {
  return {
    post: m => postToShell(m as any, os, w),
    on(event, fn) {
      const h = (e: Event) => fn((e as CustomEvent).detail)
      w.addEventListener(event, h)
      return () => w.removeEventListener(event, h)
    },
  }
}

/** Whether this phone can look for a hub at all: only inside the store app, which carries Bluetooth for the page. */
export const canLook = (os: ShellOs | null) => os === 'ios' || os === 'android'

export type Said = { t: string; [k: string]: any }

/** One hub, from connecting to the last word it says. `said` hears every message after the handshake. */
export class HubLink {
  private joiner = new Joiner()
  private sealed: Sealing | null = null
  private mtu = 23
  private waiting: ((m: Said) => void) | null = null
  private off: (() => void)[] = []
  private chain = Promise.resolve()
  said: (m: Said) => void = () => {}
  closed: (why: string) => void = () => {}

  private bridge: Bridge
  readonly id: string
  constructor(bridge: Bridge, id: string) { this.bridge = bridge; this.id = id }

  open(timeout = 15000): Promise<void> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('unreachable')), timeout)
      this.off.push(this.bridge.on<Link>('houses:nearby-link', l => {
        if (l.id !== this.id) return
        if (l.state === 'open') { this.mtu = l.mtu || 23; clearTimeout(t); resolve() }
        else { clearTimeout(t); reject(new Error(l.why || 'closed')); this.closed(l.why || 'closed') }
      }))
      this.off.push(this.bridge.on<{ id: string; data: string }>('houses:nearby-data', d => {
        if (d.id !== this.id) return
        this.chain = this.chain.then(() => this.heard(unb64(d.data))).catch(() => {})
      }))
      if (!this.bridge.post({ type: 'nearby:connect', id: this.id })) { clearTimeout(t); reject(new Error('no shell')) }
    })
  }

  private async heard(piece: Uint8Array) {
    const whole = this.joiner.add(piece)
    if (!whole) return
    let m: Said
    try { m = this.sealed ? await this.sealed.open(whole) : JSON.parse(dec.decode(whole)) }
    catch { m = this.sealed ? { t: 'unreadable' } : { t: 'no', why: 'unreadable' } }
    const w = this.waiting
    if (w) { this.waiting = null; w(m) } else this.said(m)
  }

  private write(data: Uint8Array) {
    for (const p of pieces(data, this.mtu)) this.bridge.post({ type: 'nearby:write', id: this.id, data: b64(p) })
  }

  private next(timeout = 20000): Promise<Said> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting = null; reject(new Error('quiet')) }, timeout)
      this.waiting = m => { clearTimeout(t); resolve(m) }
    })
  }

  /** 'ready', or why not: 'code' (the label isn't this hub's), 'rest', 'home', or the hub's own word. */
  async prove(code: string): Promise<'ready' | string> {
    const phone = await phoneSide(code)
    const reply = this.next()
    this.write(enc.encode(JSON.stringify(phone.hello)))
    const pb = await reply
    if (pb.t !== 'pB') return pb.why || 'unreadable'
    const got = await phone.answer(pb as any)
    if (!got) return 'code'
    this.sealed = got.sealed
    const ready = this.next()
    this.write(enc.encode(JSON.stringify(got.confirm)))
    const r = await ready
    return r.t === 'ready' ? 'ready' : r.why || 'unreadable'
  }

  async ask(m: Said, timeout?: number): Promise<Said> {
    if (!this.sealed) throw new Error('not proved')
    const reply = this.next(timeout)
    this.write(await this.sealed.seal(m))
    return reply
  }

  close() {
    this.bridge.post({ type: 'nearby:close', id: this.id })
    this.off.forEach(f => f()); this.off = []
  }
}

/* ---- looking: what the store app finds, while somebody is on a screen that wants it ------------------------------ */

export type Looking = { found: Found[]; denied: boolean; off: boolean; since: number }

export function looker(bridge: Bridge, into: Looking) {
  let off: (() => void) | null = null
  return {
    start() {
      if (off) return
      into.since = Date.now()
      off = bridge.on<Looked>('houses:nearby', d => {
        if (d.found) into.found = d.found
        into.denied = d.denied === 'bluetooth'
        into.off = !!d.off
      })
      bridge.post({ type: 'nearby:look' })
    },
    stop() {
      if (!off) return
      off(); off = null
      bridge.post({ type: 'nearby:stop' })
    },
  }
}

/** A hub that wants setting up: one over Bluetooth (only a hub on no network offers itself), or one on this Wi-Fi
    that says it hasn't been set up. A set-up house on the Wi-Fi is Add a house's, not this. */
export const newHubs = (found: Found[]) => found.filter(f => f.via === 'bluetooth' || f.done === false)
