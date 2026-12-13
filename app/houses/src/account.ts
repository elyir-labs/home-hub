// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Signing in with the Elyir account (design/account-signin/, B, decided 12 December 2026).
 *
 * The same account as Elyir Bench. Sign in goes to account.elyir.com/continue with a challenge; the account sends the
 * person back with a one-time code, and the account service trades the code and this phone's verifier for a session
 * of this app's own. Signed in, the app lists every house the person belongs to or was invited to, and opens one by
 * asking the account for a pass good once for two minutes, which the house checks with the account before it lets
 * the phone in (brain/hub/elyir.py). The account remembers houses and vouches for people; each house decides.
 *
 * The list of houses a phone has opened stays on the phone, as before: signing out forgets the account, never the
 * houses already on it, and a house added with a code works with no account at all.
 */
export const ACCOUNT_URL = (import.meta.env?.VITE_ACCOUNT_URL as string | undefined) || 'https://account.elyir.com'
export const ACCOUNT_API = (import.meta.env?.VITE_ACCOUNT_API as string | undefined) || 'https://cloud.elyir.app'

const KEY = 'houses.account', VERIFIER = 'houses.account.verifier'

export type Session = { email: string; access: string; refresh: string; until: number; supabase: { supabase_url: string; anon_key: string } }
export type AccountHouse = { id: string; name: string; label: string; lan: string; role: 'owner' | 'change' | 'use'; place: 'home' | 'anywhere'; state: 'member' | 'invited'; invited_by?: string | null }
export type Way = 'apple' | 'google' | 'email'

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function store(): Storage | null { try { return localStorage } catch { return null } }

export function loadSession(s: Pick<Storage, 'getItem'> | null = store()): Session | null {
  try {
    const o = JSON.parse(s?.getItem(KEY) || 'null')
    return o && typeof o.access === 'string' && typeof o.refresh === 'string' && o.supabase ? o : null
  } catch { return null }
}
export function keepSession(o: Session | null, s: Pick<Storage, 'setItem' | 'removeItem'> | null = store()) {
  try { o ? s?.setItem(KEY, JSON.stringify(o)) : s?.removeItem(KEY) } catch { /* private browsing: signed in for this visit */ }
}

/** Where Continue goes: the account, which comes back to `back` with ?elyir_code=. `way` is the button tapped here,
    which the account goes straight on with, so nobody chooses twice. */
export async function signInUrl(back: string, way: Way, s: Pick<Storage, 'setItem'> | null = store(), account = ACCOUNT_URL): Promise<string> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  try { s?.setItem(VERIFIER, verifier) } catch { /* comes back to Sign in again */ }
  return `${account}/continue?${new URLSearchParams({ app: 'houses', return: back, challenge, with: way })}`
}

/** The code the account came back with, taken off the address so it is never kept or shared. */
export function codeFromAddress(): string | null {
  const q = new URLSearchParams(location.search)
  const code = q.get('elyir_code')
  if (!code) return null
  q.delete('elyir_code')
  history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : ''))
  return code
}

async function call(method: string, path: string, body?: unknown, token?: string, api = ACCOUNT_API, f: typeof fetch = fetch): Promise<any> {
  let r: Response
  try {
    r = await f(`${api}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
  } catch { throw new Error('Your Elyir account isn’t reachable right now. Check the internet and try again.') }
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(d.error || 'That didn’t work. Try again.'), { status: r.status })
  return d
}

/** Back from the account: this phone's verifier makes the code a session of this app's own. */
export async function finishSignIn(code: string, s: Pick<Storage, 'getItem' | 'removeItem' | 'setItem'> | null = store(),
                                   f: typeof fetch = fetch): Promise<Session> {
  const verifier = s?.getItem(VERIFIER)
  s?.removeItem(VERIFIER)
  if (!verifier) throw new Error('That sign-in started somewhere else. Sign in again here.')
  const d = await call('POST', '/v1/account/redeem', { code, verifier }, undefined, ACCOUNT_API, f)
  const cfg = await call('GET', '/v1/config', undefined, undefined, ACCOUNT_API, f)
  const o: Session = { email: String(d.user?.email ?? '').toLowerCase(), access: d.access_token, refresh: d.refresh_token,
    until: d.expires_at ?? Date.now() / 1000 + d.expires_in, supabase: { supabase_url: cfg.supabase_url, anon_key: cfg.anon_key } }
  keepSession(o, s)
  return o
}

/** The token to send, refreshed first when it is about to run out; null once the account says the sign-in is over. */
export async function tokenOf(o: Session, now = Date.now() / 1000, f: typeof fetch = fetch): Promise<string | null> {
  if (o.until - now > 60) return o.access
  try {
    const r = await f(`${o.supabase.supabase_url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST',
      headers: { apikey: o.supabase.anon_key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: o.refresh }) })
    if (!r.ok) { if (r.status === 400 || r.status === 401) keepSession(null); return null }
    const d = await r.json()
    const fresh = { ...o, access: d.access_token, refresh: d.refresh_token, until: d.expires_at ?? now + d.expires_in }
    keepSession(fresh)
    Object.assign(o, fresh)
    return fresh.access
  } catch { return o.access }
}

async function signed(o: Session, method: string, path: string, body?: unknown) {
  const t = await tokenOf(o)
  if (!t) throw Object.assign(new Error('Sign in again.'), { status: 401 })
  return call(method, path, body, t)
}

export const myHouses = async (o: Session): Promise<AccountHouse[]> => (await signed(o, 'GET', '/v1/hubs')).hubs ?? []
export const accept = (o: Session, id: string): Promise<AccountHouse> => signed(o, 'POST', `/v1/hubs/${encodeURIComponent(id)}/accept`)
export const decline = (o: Session, id: string) => signed(o, 'POST', `/v1/hubs/${encodeURIComponent(id)}/decline`)
export const passFor = async (o: Session, id: string): Promise<string> => (await signed(o, 'POST', `/v1/hubs/${encodeURIComponent(id)}/passes`)).pass
export const linkCode = async (o: Session): Promise<string> => (await signed(o, 'POST', '/v1/hubs/link-codes')).code

/** Hand the pass to the house: at its name at home first, then its own name, the order the app reaches every house
    in. The house checks it with the account and answers with this phone's key for it. */
export async function openWith(pass: string, at: string[], name: string, f: typeof fetch = fetch): Promise<{ token: string; lan: string | null; base: string }> {
  let last = 'The house didn’t answer. Try again in a moment.'
  for (const base of at) {
    try {
      const r = await f(`${base}/phones/account`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pass, name, kind: 'phone' }),
                                                    signal: AbortSignal.timeout(base.includes('.home.') ? 3000 : 10000) })
      const d = await r.json().catch(() => ({}))
      if (r.ok && d.token) return { token: d.token, lan: d.lan ?? null, base }
      if (r.status === 403 || r.status === 409) throw Object.assign(new Error(d.detail || last), { final: true })
      last = d.detail || last
    } catch (e: any) { if (e?.final) throw e }
  }
  throw new Error(last)
}

/** Which houses on the account are already in this phone's list, by the house's own name. */
export const inList = (h: Pick<AccountHouse, 'label'>, have: { id: string }[]) => have.some(x => x.id === h.label)

/** What a house on the account says under its name, before it is opened on this phone. */
export function accountLine(h: AccountHouse): string {
  if (h.state === 'invited') return `${h.invited_by ? `${h.invited_by} invited you` : 'You’re invited'} · ${h.place === 'home' ? 'to use it at home' : 'to use it anywhere'}`
  return h.place === 'home' ? 'Opens on its Wi‑Fi' : 'Opens anywhere'
}
