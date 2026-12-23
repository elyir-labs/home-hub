// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The sender: a house's notification to a phone in the store app, through Apple (relay/service/push.py, unchanged in
   what it sends). The house seals it to a key only the phone holds; Apple and this Worker see that a house sent a phone
   something, and when, never what. Nothing is kept but Apple's own token for the sender, shared in D1 because Apple
   refuses one made more often than every 20 minutes. */
import { b64url, type Clock } from './lib'

export const TOPIC = 'com.elyir.home'
export const HOSTS: Record<string, string> = { sandbox: 'https://api.sandbox.push.apple.com', production: 'https://api.push.apple.com' }
const JWT_KEEP = 50 * 60
export const ALERT = { title: 'Elyir Home', body: 'One of your houses needs a look.' }
const TOKEN = /^[0-9a-fA-F]{64,200}$/
const SEALED = /^[A-Za-z0-9_-]{1,3072}$/
const COLLAPSE = /^[A-Za-z0-9_-]{1,64}$/
const MAX_TTL = 24 * 3600
const GONE = new Set(['BadDeviceToken', 'DeviceTokenNotForTopic', 'Unregistered'])

export type Push = { house: string; token: string; env: string; sealed: string; urgency: string; collapse: string; ttl: number; sound?: boolean }

export function problem(b: Record<string, unknown>): string | null {
  if (!TOKEN.test(String(b.token ?? ''))) return "token must be the phone's APNs token, in hex"
  if (!Object.hasOwn(HOSTS, String(b.env))) return 'env must be sandbox or production'
  if (!SEALED.test(String(b.sealed ?? ''))) return 'sealed must be base64url, at most 3 KB'
  if (b.urgency !== 'normal' && b.urgency !== 'high') return 'urgency must be normal or high'
  if (b.sound !== undefined && b.sound !== null && typeof b.sound !== 'boolean') return 'sound must be true or false'
  if (!COLLAPSE.test(String(b.collapse ?? ''))) return 'collapse must be at most 64 base64url characters'
  const ttl = b.ttl
  if (typeof ttl !== 'number' || !Number.isInteger(ttl) || ttl < 0 || ttl > MAX_TTL) return 'ttl must be seconds, at most a day'
  return null
}

/** Apple's .p8, as PEM or as base64 of the PEM (which fits on one line of an env file). */
export async function readKey(text: string): Promise<CryptoKey> {
  let pem = text.trim()
  if (!pem.includes('BEGIN')) pem = atob(pem)
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0))
  return crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
}

export class Apns {
  constructor(private key: CryptoKey, private keyId: string, private teamId: string, private db: D1Database,
              private now: Clock, private send_: typeof fetch) {}

  static async from(env: { APNS_KEY?: string; APNS_KEY_ID?: string; APNS_TEAM_ID?: string }, db: D1Database, now: Clock, f: typeof fetch) {
    const key = env.APNS_KEY?.trim(), keyId = env.APNS_KEY_ID?.trim(), teamId = env.APNS_TEAM_ID?.trim()
    if (!key || !keyId || !teamId) return null
    return new Apns(await readKey(key), keyId, teamId, db, now, f)
  }

  async jwt(): Promise<string> {
    const kept = await this.db.prepare("SELECT value, at FROM keep WHERE name = 'apns-jwt'").first<{ value: string; at: number }>()
    if (kept && this.now() - kept.at < JWT_KEEP) return kept.value
    const iat = Math.floor(this.now())
    const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)))
    const signed = `${enc({ alg: 'ES256', kid: this.keyId })}.${enc({ iss: this.teamId, iat })}`
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.key, new TextEncoder().encode(signed))
    const jwt = `${signed}.${b64url(sig)}`
    await this.db.prepare("INSERT OR REPLACE INTO keep (name, value, at) VALUES ('apns-jwt', ?, ?)").bind(jwt, iat).run()
    return jwt
  }

  async forgetJwt() {
    await this.db.prepare("DELETE FROM keep WHERE name = 'apns-jwt'").run()
  }

  /** Hand one sealed notification to Apple. What the house is answered: 200, 410 gone, 429, or 502. */
  async send(house: string, b: Push): Promise<number> {
    const headers = {
      authorization: `bearer ${await this.jwt()}`, 'apns-topic': TOPIC, 'apns-push-type': 'alert',
      'apns-priority': '10',   // at 5 Apple may hold it back to save the phone's battery
      'apns-expiration': String(Math.floor(this.now()) + b.ttl), 'apns-collapse-id': b.collapse,
    }
    const aps: Record<string, unknown> = { alert: ALERT, 'mutable-content': 1, 'thread-id': house }
    if (b.urgency === 'high') Object.assign(aps, { sound: 'default', 'interruption-level': 'time-sensitive' })
    else if (b.sound) aps.sound = 'default'
    else if (b.sound === false) aps['interruption-level'] = 'passive'   // a thing put right, said without lighting the screen
    let r: Response
    try {
      r = await this.send_(`${HOSTS[b.env]}/3/device/${b.token}`, {
        method: 'POST', headers, body: JSON.stringify({ aps, h: house, s: b.sealed }),
      })
    } catch {
      return 502
    }
    let reason = ''
    try { reason = ((await r.json()) as { reason?: string })?.reason || '' } catch { /* no body */ }
    if (r.status === 200) return 200
    if (r.status === 410 || (r.status === 400 && GONE.has(reason))) return 410
    if (r.status === 429) return 429
    if (r.status === 403 && (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken')) await this.forgetJwt()
    return 502
  }
}
