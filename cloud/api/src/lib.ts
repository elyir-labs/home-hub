// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What every part of the Worker shares: answers in the Python service's shape ({"detail": ...}, as FastAPI wrote
   them, so a hub reads a refusal here exactly as it read one from the box), hashing and comparing secrets, and the
   time, which the tests move by hand. */

export class Fail extends Error {
  constructor(readonly status: number, readonly detail: unknown, readonly headers: Record<string, string> = {}) {
    super(typeof detail === 'string' ? detail : JSON.stringify(detail))
  }
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status, headers: body === null ? headers : { 'Content-Type': 'application/json', ...headers },
  })

export const failed = (e: Fail) => json({ detail: e.detail }, e.status, e.headers)

const text = new TextEncoder()

export function hex(bytes: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  let s = ''
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function unb64url(s: string): Uint8Array {
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

export async function sha256(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', text.encode(s)))
}

export async function hmac(key: string, message: string, hash = 'SHA-256'): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', text.encode(key), { name: 'HMAC', hash }, false, ['sign'])
  return crypto.subtle.sign('HMAC', k, text.encode(message))
}

/** Equal, in time that doesn't depend on where they differ. */
export function same(a: string, b: string): boolean {
  const x = text.encode(a), y = text.encode(b)
  if (x.length !== y.length) return false
  let d = 0
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]
  return d === 0
}

/** Python's secrets.token_urlsafe(n): n random bytes as unpadded base64url. */
export function token(n = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(n)))
}

export function bearer(request: Request): string {
  return (request.headers.get('Authorization') || '').replace(/^Bearer /, '').trim()
}

export function from(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || ''
}

export async function body<T = Record<string, unknown>>(request: Request, limit = 16 * 1024): Promise<T> {
  const raw = await request.text()
  if (raw.length > limit) throw new Fail(413, 'That is too large.')
  try {
    const parsed = JSON.parse(raw || '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T
  } catch { /* answered below */ }
  throw new Fail(422, 'The body must be a JSON object.')
}

export function field(b: Record<string, unknown>, name: string): string {
  const v = b[name]
  if (typeof v !== 'string') throw new Fail(422, `${name} is needed.`)
  return v
}

export type Clock = () => number
export const clock: Clock = () => Date.now() / 1000
