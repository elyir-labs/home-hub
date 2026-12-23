// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
// Inside Elyir Home the panel's own origin is not the hub, so everything the hub owns goes over the channel: requests,
// websockets and pictures (door.ts). The app names the channel in its handover, and only its own doors are believed.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { Channel } from '../src/channel'
import { carry, door, pictured, send, socket, through, viaChannel } from '../src/door'
import { channelPin } from '../src/inapp'

const fake = (answer = () => new Response('img', { headers: { 'Content-Type': 'image/png' } })) => {
  const asked: { path: string; init?: RequestInit }[] = []
  const opened: { path: string; protocols?: string[] }[] = []
  const c = {
    fetch: vi.fn(async (path: string, init?: RequestInit) => { asked.push({ path, init }); return answer() }),
    socket: vi.fn((path: string, protocols?: string[]) => { opened.push({ path, protocols }); return new EventTarget() }),
  }
  return { c: c as unknown as Channel, asked, opened }
}

afterEach(() => { through(null); carry('', null); vi.unstubAllGlobals() })

describe('with no channel', () => {
  it('asks this page’s own origin, as it always has', async () => {
    const got = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', got)
    await send('/home')
    expect((got.mock.calls[0] as unknown[])[0]).toBe('/home')
    expect(pictured('/photos/a')).toBe('/photos/a')
    expect(viaChannel()).toBe(false)
  })
})

describe('over the channel', () => {
  it('sends every path the hub owns along it, with the pass', async () => {
    const { c, asked } = fake()
    carry('pass-1', null)
    through(c)
    const page = vi.fn()
    vi.stubGlobal('fetch', page)
    await send('/home', { method: 'POST', body: '{}' })
    expect(asked[0].path).toBe('/home')
    expect(new Headers(asked[0].init!.headers).get('Authorization')).toBe('Bearer pass-1')
    expect(asked[0].init!.method).toBe('POST')
    expect(page).not.toHaveBeenCalled()
  })

  it('opens websockets along it with the pass as the subprotocol', () => {
    const { c, opened } = fake()
    carry('pass-1', null)
    through(c)
    socket('/stream')
    expect(opened).toEqual([{ path: '/stream', protocols: ['hub', 'pass-1'] }])
  })

  it('hands a picture over once it has come, and asks for it only once', async () => {
    const { c, asked } = fake()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:held', revokeObjectURL: () => {} }))
    through(c)
    expect(pictured('/photos/a')).toBe('')
    expect(pictured('/photos/a')).toBe('')
    await vi.waitFor(() => expect(pictured('/photos/a')).toBe('blob:held'))
    expect(asked.filter(a => a.path === '/photos/a')).toHaveLength(1)
    expect(pictured('https://elsewhere.test/x.png')).toBe('https://elsewhere.test/x.png')
  })

  it('tries a picture that failed again later, not on every draw', async () => {
    vi.useFakeTimers()
    const { c, asked } = fake(() => new Response('', { status: 503 }))
    through(c)
    pictured('/photos/b')
    await vi.advanceTimersByTimeAsync(10)
    pictured('/photos/b')
    expect(asked).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(30_000)
    pictured('/photos/b')
    expect(asked).toHaveLength(2)
    vi.useRealTimers()
  })

  it('stops looking for the hub at home: the channel finds its own way', async () => {
    carry('pass-1', 'h-1.maple.home.elyir.app')
    through(fake().c)
    await nextTick()
    expect(door.base).toBe('')
  })
})

describe("the app's handover", () => {
  it('names a channel at one of our own doors', () => {
    expect(channelPin('pass-1', { channel: { house: 'h-abc', api: 'https://api-next.elyir.app', fingerprint: 'sha-256 AA' } }))
      .toEqual({ house: 'h-abc', api: 'https://api-next.elyir.app', token: 'pass-1', fingerprint: 'sha-256 AA' })
    expect(channelPin('pass-1', { channel: { house: 'h-abc', api: 'https://api.elyir.app' } })?.fingerprint).toBeNull()
  })

  it('is not believed about anybody else’s door, or a house name that is not one', () => {
    expect(channelPin('pass-1', { channel: { house: 'h-abc', api: 'https://evil.test' } })).toBeNull()
    expect(channelPin('pass-1', { channel: { house: '../x', api: 'https://api.elyir.app' } })).toBeNull()
    expect(channelPin('pass-1', {})).toBeNull()
  })
})
