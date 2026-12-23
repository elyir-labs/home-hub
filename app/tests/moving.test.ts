// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Elyir Home at home.elyir.com (design/home-move/, A): only a browser tab at the old address moves, it carries codes
   and never passes, and it stays put unless every house can give one. */
import { afterEach, describe, expect, it, vi } from 'vitest'

const saved: any[] = []
vi.mock('../houses/src/db', () => ({ all: async () => [], put: async (v: any) => { saved.push(v) }, del: async () => undefined, kept: async () => undefined, keep: async () => undefined }))

import { arriving, carriedFrom, carryHash, leaving, moves } from '../houses/src/moving'

const house = (id: string, extra = {}) => ({ id, name: id === 'maple-court' ? 'Home' : 'Lake', origin: `https://${id}.elyir.app`, lan: '', token: `t-${id}`, added: 1, opened: 1, ...extra })
afterEach(() => { vi.unstubAllGlobals(); saved.length = 0 })

describe('what moves', () => {
  it('is a browser tab at the old address, and never a Home Screen app or the store app', () => {
    expect(moves('houses.elyir.app', false, false)).toBe(true)
    expect(moves('houses.elyir.app', true, false)).toBe(false)
    expect(moves('houses.elyir.app', false, true)).toBe(false)
    expect(moves('home.elyir.com', false, false)).toBe(false)
    expect(moves('localhost', false, false)).toBe(false)
  })
})

describe('what is carried', () => {
  it('is each house, its name here and a code, and reads back the same', () => {
    const c = [{ id: 'maple-court', name: 'Home · Ünd', code: 'K7Q4MPWR' }]
    expect(carriedFrom(carryHash(c))).toEqual(c)
  })

  it('is never a pass, and anything malformed is nothing', () => {
    expect(carryHash([{ id: 'maple-court', name: 'Home', code: 'K7Q4MPWR' }])).not.toContain('t-maple-court')
    expect(carriedFrom('#carry=not-json')).toBeNull()
    expect(carriedFrom(carryHash([{ id: 'Evil House!', name: 'x', code: 'K7Q4MPWR' } as any]))).toBeNull()
    expect(carriedFrom('#h=maple-court&c=K7Q4MPWR')).toBeNull()
  })
})

describe('leaving the old address', () => {
  it('with no houses, goes as it is, so an old link still lands where it meant to', async () => {
    expect(await leaving([], { pathname: '/add', search: '', hash: '#h=maple-court&c=K7Q4MPWR' })).toBe('https://home.elyir.com/add#h=maple-court&c=K7Q4MPWR')
  })

  it('with houses, carries a code from each', async () => {
    vi.stubGlobal('fetch', async (url: string) => url.endsWith('/phones/me/carry')
      ? new Response(JSON.stringify({ code: url.includes('lake') ? 'LAKE2345' : 'K7Q4MPWR' }))
      : new Response('{}'))
    const to = await leaving([house('maple-court'), house('lake')], { pathname: '/', search: '', hash: '' })
    expect(to?.startsWith('https://home.elyir.com/#carry=')).toBe(true)
    expect(carriedFrom(new URL(to!).hash)).toEqual([{ id: 'maple-court', name: 'Home', code: 'K7Q4MPWR' }, { id: 'lake', name: 'Lake', code: 'LAKE2345' }])
  })

  it('stays when any house cannot give a code: an old hub, or one not answering', async () => {
    vi.stubGlobal('fetch', async (url: string) => url.includes('lake') && url.endsWith('/phones/me/carry')
      ? new Response('{"detail":"Not Found"}', { status: 404 })
      : new Response(JSON.stringify({ code: 'K7Q4MPWR' })))
    expect(await leaving([house('maple-court'), house('lake')], { pathname: '/', search: '', hash: '' })).toBeNull()
  })
})

describe('arriving at home.elyir.com', () => {
  it('trades each code for a pass at the house and keeps it under the same name', async () => {
    const claim = vi.fn(async (origin: string) => ({ token: `new-${origin}`, lan: '192-168-1-53.maple-court.home.elyir.app' }))
    const came = await arriving([{ id: 'maple-court', name: 'Home', code: 'K7Q4MPWR' }], { hostname: 'home.elyir.com', protocol: 'https:' }, claim)
    expect(came).toBe(1)
    expect(claim).toHaveBeenCalledWith('https://maple-court.elyir.app', 'K7Q4MPWR')
    expect(saved[0]).toMatchObject({ id: 'maple-court', name: 'Home', origin: 'https://maple-court.elyir.app', token: 'new-https://maple-court.elyir.app' })
  })

  it('leaves out a house whose code did not work, and keeps the rest', async () => {
    const claim = vi.fn(async (origin: string) => { if (origin.includes('lake')) throw new Error('gone'); return { token: 'x', lan: null } })
    expect(await arriving([{ id: 'lake', name: 'Lake', code: 'LAKE2345' }, { id: 'maple-court', name: 'Home', code: 'K7Q4MPWR' }],
      { hostname: 'home.elyir.com', protocol: 'https:' }, claim)).toBe(1)
  })
})
