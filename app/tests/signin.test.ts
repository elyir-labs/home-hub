// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest'
import { accountLine, finishSignIn, inList, loadSession, openWith, signInUrl, tokenOf, type AccountHouse, type Session } from '../houses/src/account'
import { arrivalLine, arrivals, belongsTo, EMAIL, initialOf, memberLine, type Member } from '../src/elyir'
import type { Phone } from '../src/api'

/* Signing in instead of codes: design/account-signin/, B (decided 12 December 2026). */

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const session = (until: number): Session => ({ email: 'alex@example.com', access: 'a1', refresh: 'r1', until,
  supabase: { supabase_url: 'https://sb.test', anon_key: 'anon' } })
const house = (o: Partial<AccountHouse> = {}): AccountHouse => ({ id: 'h1', name: 'Maple Court', label: 'maple-court',
  lan: 'x.maple-court.home.elyir.app', role: 'use', place: 'home', state: 'member', ...o })

describe('signing in', () => {
  it('goes to the account with a challenge and the way tapped, and keeps the verifier on this phone', async () => {
    const s = memory()
    const url = new URL(await signInUrl('https://houses.elyir.app/', 'apple', s, 'https://account.test'))
    expect(url.origin + url.pathname).toBe('https://account.test/continue')
    expect(url.searchParams.get('app')).toBe('houses')
    expect(url.searchParams.get('with')).toBe('apple')
    expect(url.searchParams.get('return')).toBe('https://houses.elyir.app/')
    const verifier = s.getItem('houses.account.verifier')!
    const want = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(url.searchParams.get('challenge')).toBe(want)
  })

  it('trades the code and the verifier for a session, once', async () => {
    const s = memory()
    s.setItem('houses.account.verifier', 'v')
    const f = vi.fn(async (u: string, init?: RequestInit) => u.endsWith('/v1/account/redeem')
      ? (expect(JSON.parse(String(init!.body))).toEqual({ code: 'c', verifier: 'v' }),
         json(200, { user: { email: 'Alex@Example.com' }, access_token: 'a', refresh_token: 'r', expires_at: 99 }))
      : json(200, { supabase_url: 'https://sb.test', anon_key: 'anon' })) as unknown as typeof fetch
    const o = await finishSignIn('c', s, f)
    expect(o).toMatchObject({ email: 'alex@example.com', access: 'a', refresh: 'r', until: 99 })
    expect(loadSession(s)).toEqual(o)
    expect(s.getItem('houses.account.verifier')).toBeNull()
    await expect(finishSignIn('c', s, f)).rejects.toThrow(/started in a different browser/)
  })

  it('uses the token while it lasts and refreshes it near the end', async () => {
    const f = vi.fn(async () => json(200, { access_token: 'a2', refresh_token: 'r2', expires_in: 3600 })) as unknown as typeof fetch
    expect(await tokenOf(session(1000), 0, f)).toBe('a1')
    expect(f).not.toHaveBeenCalled()
    const o = session(1030)
    expect(await tokenOf(o, 1000, f)).toBe('a2')
    expect(o).toMatchObject({ access: 'a2', refresh: 'r2', until: 4600 })
  })

  it('ends the sign-in when the account refuses the refresh', async () => {
    const f = vi.fn(async () => json(400, {})) as unknown as typeof fetch
    expect(await tokenOf(session(0), 1000, f)).toBeNull()
  })
})

describe('opening a house with a pass', () => {
  it('tries the name at home first, then the house’s own name', async () => {
    const tried: string[] = []
    const f = vi.fn(async (u: string) => {
      tried.push(u)
      if (u.includes('.home.')) throw new TypeError('offline')
      return json(200, { token: 't', lan: 'x.maple-court.home.elyir.app' })
    }) as unknown as typeof fetch
    const r = await openWith('hp_1', ['https://x.maple-court.home.elyir.app', 'https://maple-court.elyir.app'], 'Alex’s iPhone', f)
    expect(tried).toEqual(['https://x.maple-court.home.elyir.app/phones/account', 'https://maple-court.elyir.app/phones/account'])
    expect(r).toEqual({ token: 't', lan: 'x.maple-court.home.elyir.app', base: 'https://maple-court.elyir.app' })
  })

  it('stops at a refusal and says the house’s words', async () => {
    const f = vi.fn(async () => json(403, { detail: 'This house is for use at home. Open it on its Wi‑Fi.' })) as unknown as typeof fetch
    await expect(openWith('hp_1', ['https://a', 'https://b'], 'p', f)).rejects.toThrow(/at home/)
    expect(f).toHaveBeenCalledTimes(1)
  })
})

describe('the account’s houses in the app', () => {
  it('leaves out a house already on this phone', () => {
    expect(inList(house(), [{ id: 'maple-court' }])).toBe(true)
    expect(inList(house(), [{ id: 'elm' }])).toBe(false)
  })
  it('says who invited you and where you can use it', () => {
    expect(accountLine(house({ state: 'invited', invited_by: 'Jordan', place: 'anywhere' }))).toBe('Jordan invited you · to use it anywhere')
    expect(accountLine(house({ state: 'invited', place: 'home' }))).toBe('You’re invited · to use it at home')
    expect(accountLine(house())).toBe('Opens on its Wi‑Fi')
    expect(accountLine(house({ place: 'anywhere' }))).toBe('Opens anywhere')
  })
})

describe('People: who the house belongs to', () => {
  const m = (email: string, role: Member['role'], state: Member['state'] = 'member'): Member => ({ email, role, place: 'home', state })
  it('puts owners first and invites last', () => {
    expect(belongsTo([m('c@x.io', 'use', 'invited'), m('b@x.io', 'change'), m('a@x.io', 'owner')]).map(x => x.email))
      .toEqual(['a@x.io', 'b@x.io', 'c@x.io'])
  })
  it('says what each can do in plain words', () => {
    expect(memberLine(m('a@x.io', 'owner'))).toBe('Set up the house · at home only')
    expect(memberLine({ ...m('c@x.io', 'change', 'invited'), place: 'anywhere' })).toBe('Invited · to use it and change things, anywhere')
    expect(initialOf(' alex@x.io')).toBe('A')
  })
  it('takes an email that looks like one', () => {
    expect(EMAIL.test('alex@example.com')).toBe(true)
    expect(EMAIL.test('alex@example')).toBe(false)
    expect(EMAIL.test('alex example.com')).toBe(false)
  })
})

describe('a phone that came in with an account', () => {
  const phone = (o: Partial<Phone>) => ({ id: 'p', name: 'Alex’s iPhone', how: 'account', joined: 1000, me: false,
    account: { email: 'alex@example.com', role: 'use' }, ...o }) as Phone
  it('is said for an hour, never to itself', () => {
    expect(arrivals([phone({})], 1000 + 3599)).toHaveLength(1)
    expect(arrivals([phone({})], 1000 + 3600)).toHaveLength(0)
    expect(arrivals([phone({ me: true })], 1001)).toHaveLength(0)
    expect(arrivals([phone({ how: 'code' as Phone['how'] })], 1001)).toHaveLength(0)
  })
  it('names whose account let it in', () => {
    expect(arrivalLine(phone({}))).toBe('Alex’s iPhone joined with alex@example.com’s Elyir account')
  })
})
