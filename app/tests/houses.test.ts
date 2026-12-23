// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addLink, channelFor, chooseChannel, codeOf, houseToOpen, iphoneSafari, nearby, originOf, pretendAt, deviceOf, phoneName } from '../houses/src/houses'

/* The Houses app's rules, pinned to design/houses/ (B, and The app). */

describe('the code', () => {
  it('is what a person typed, without how they read it aloud', () => {
    expect(codeOf('k7q4 - mpwr')).toBe('K7Q4MPWR')
  })
  it('arrives with the house in the fragment, and only a whole one counts', () => {
    expect(addLink('#h=maple-court&c=K7Q4MPWR')).toEqual({ house: 'maple-court', code: 'K7Q4MPWR' })
    expect(addLink('#h=maple-court&c=K7Q4')).toBeNull()
    expect(addLink('#h=Main%20Palace!&c=K7Q4MPWR')).toBeNull()
    expect(addLink('')).toBeNull()
  })
})

describe('where a house is', () => {
  it('is its own name in the app\'s zone, and the mock on a developer\'s machine', () => {
    expect(originOf('jordan', { hostname: 'houses.elyir.app', protocol: 'https:' })).toBe('https://jordan.elyir.app')
    expect(originOf('jordan', { hostname: 'home.elyir.com', protocol: 'https:' })).toBe('https://jordan.elyir.app')
    expect(originOf('jordan', { hostname: 'localhost', protocol: 'http:' })).toBe('http://localhost:8399')
  })
})

describe('which house opens (B, where you are)', () => {
  it('is the one whose Wi-Fi this phone is on', () => {
    expect(houseToOpen([{ id: 'a', reach: 'away', opened: 9 }, { id: 'b', reach: 'here', opened: 1 }])).toBe('b')
  })
  it('else the one opened last', () => {
    expect(houseToOpen([{ id: 'a', reach: 'away', opened: 9 }, { id: 'b', reach: 'offline', opened: 1 }])).toBe('a')
    expect(houseToOpen([])).toBeNull()
  })
})

describe('Safari on an iPhone', () => {
  it('adds nothing, because the Home Screen app keeps its own storage', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)'
    expect(iphoneSafari(ua, false)).toBe(true)
    expect(iphoneSafari(ua, true)).toBe(false)
    expect(iphoneSafari('Mozilla/5.0 (Linux; Android 15)', false)).toBe(false)
  })
})

describe('the houses on this Wi-Fi', () => {
  afterEach(() => vi.unstubAllGlobals())

  /* What the maker's own Wi-Fi said on 3 October: one house, three printers, all with names on the relay. */
  const answers: Record<string, () => Response> = {
    'https://nearby.elyir.app/nearby': () => Response.json({ names: ['vega', 'maple-court', 'atlas', 'juno'] }),
    'https://maple-court.elyir.app/alive': () => Response.json({ ok: true, version: 'main-1a2b3c4', commit: '1a2b3c4' }),
    'https://atlas.elyir.app/alive': () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
    'https://juno.elyir.app/alive': () => new Response('{"detail":"Not Found"}', { status: 404, headers: { 'content-type': 'application/json' } }),
  }

  it('are the names that answer like a hub, and never a printer', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const a = answers[url]
      if (!a) throw new TypeError('Failed to fetch')          // vega: refused across origins, as a printer is
      return a()
    })
    expect(await nearby({ hostname: 'houses.elyir.app' })).toEqual(['maple-court'])
    expect(await nearby({ hostname: 'home.elyir.com' })).toEqual(['maple-court'])
  })
})

describe('the pretend house (design/pretend-in-app/, B)', () => {
  it("is the hub's own site, never a name under elyir.app", () => {
    expect(pretendAt({ hostname: 'houses.elyir.app' })).toBe('https://hub.elyir.com/try')
  })
  it('is the mock brain on a developer\'s machine', () => {
    expect(pretendAt({ hostname: 'localhost' })).toBe('http://localhost:8399')
  })
})

/* design/houses-code/, B: the name a house is asked to add this phone under, worded as the panel's own join screen. */
describe('the name the house is shown', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)'
  it('is whose phone it is, once a name is given, and the kind of phone before', () => {
    expect(phoneName('Jordan', deviceOf(IPHONE))).toBe('Jordan’s iPhone')
    expect(phoneName('  ', deviceOf(IPHONE))).toBe('An iPhone')
    expect(phoneName('', deviceOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile'))).toBe('An Android phone')
    expect(phoneName('', deviceOf('Mozilla/5.0 (X11; Linux x86_64)'))).toBe('A phone')
  })
  it('tells an iPad that says it is a Mac by its touch', () => {
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', true)).toBe('iPad')
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', false)).toBe('phone')
  })
})

describe('the direct connection, tried on one phone first (docs/away-direct.md)', () => {
  afterEach(() => chooseChannel('off'))
  it('is off until this phone is told, and then names our own door only', () => {
    expect(channelFor({ id: 'h-abc', door: 'sha-256 AA' })).toBeNull()
    chooseChannel('next')
    expect(channelFor({ id: 'h-abc', door: 'sha-256 AA' })).toEqual({ house: 'h-abc', api: 'https://api-next.elyir.app', fingerprint: 'sha-256 AA' })
    chooseChannel('on')
    expect(channelFor({ id: 'h-abc' })).toEqual({ house: 'h-abc', api: 'https://api.elyir.app', fingerprint: null })
    chooseChannel('https://evil.test')
    expect(channelFor({ id: 'h-abc' })).toBeNull()
  })
  it('is left as it was by a page that says nothing about it', () => {
    chooseChannel('next')
    chooseChannel(null)
    expect(channelFor({ id: 'h-abc' })?.api).toBe('https://api-next.elyir.app')
  })
})
