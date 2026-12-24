// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
// The parts of the channel that need no hub: the knock's proof, reading certificates, and every way a knock is
// turned away before a connection is tried. channel.door.test.ts carries real requests through the real door.
import { describe, expect, it } from 'vitest'
import { Channel, fingerprintIn, knockProof, normal, Unreached } from '../src/channel'

const FP = 'sha-256 ' + Array(32).fill('0A').join(':')

const answering = (...replies: (Response | Error)[]) => {
  const asked: { url: string; body: Record<string, unknown> }[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    asked.push({ url, body: JSON.parse(init.body as string) })
    const r = replies.shift()!
    if (r instanceof Error) throw r
    return r
  }) as unknown as typeof globalThis.fetch
  return { fetch, asked }
}
const said = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const noRtc = (() => { throw new Error('no connection should be tried') }) as unknown as typeof RTCPeerConnection

describe('the knock', () => {
  it('is the proof brain/hub/door.py checks', async () => {
    // hmac.new(sha256(b"pass-1").hexdigest().encode(), b"knock:1766500000", sha256).hexdigest()
    expect(await knockProof('pass-1', 1766500000)).toBe('14b2abfe74e6eb24c25aa760c2b434fbabf0c21e4ec47625a907b9d90f4f76a2')
  })

  it('carries the time and the proof, never the pass', async () => {
    const { fetch, asked } = answering(said({ answer: { ok: false } }))
    const c = new Channel({ house: 'h-x', api: 'https://api.test', token: 'pass-1' }, { fetch, rtc: noRtc, now: () => 1766500000.7 })
    await expect(c.ready()).rejects.toMatchObject({ why: 'refused' })
    expect(asked[0].url).toBe('https://api.test/houses/h-x/call')
    expect(asked[0].body).toEqual({ kind: 'knock', ts: 1766500000, proof: await knockProof('pass-1', 1766500000) })
    expect(JSON.stringify(asked[0].body)).not.toContain('pass-1')
  })
})

describe('certificates', () => {
  it('are written one way', () => {
    expect(normal('SHA-256 0a:ff')).toBe('sha-256 0A:FF')
    expect(normal('  sha-256 0A:FF ')).toBe('sha-256 0A:FF')
    expect(normal('sha-1 0A')).toBe('')
    expect(normal(null)).toBe('')
  })

  it('are read from an answer', () => {
    expect(fingerprintIn(`v=0\r\na=fingerprint:sha-256 0a:bb\r\na=setup:active\r\n`)).toBe('sha-256 0A:BB')
    expect(fingerprintIn('v=0\r\n')).toBe('')
  })
})

describe('a knock turned away', () => {
  const pin = { house: 'h-x', api: 'https://api.test', token: 'pass-1', fingerprint: FP }

  it('by a door that carries no such house, which is not getting through rather than a stranger', async () => {
    const { fetch } = answering(said({ detail: 'no' }, 404))
    await expect(new Channel(pin, { fetch, rtc: noRtc }).ready()).rejects.toMatchObject({ why: 'unanswered' })
  })

  it('by a door that is busy or out', async () => {
    const { fetch } = answering(said({ detail: 'late' }, 504), new TypeError('offline'))
    const c = new Channel(pin, { fetch, rtc: noRtc })
    await expect(c.ready()).rejects.toMatchObject({ why: 'unanswered' })
    await expect(c.ready()).rejects.toMatchObject({ why: 'unanswered' })
  })

  it('by something showing another certificate', async () => {
    const { fetch } = answering(said({ answer: { ok: true, door: 'sha-256 ' + Array(32).fill('BB').join(':') } }))
    const e = await new Channel(pin, { fetch, rtc: noRtc }).ready().catch(e => e)
    expect(e).toBeInstanceOf(Unreached)
    expect(e.why).toBe('impostor')
  })

  it('by an answer with no certificate at all, even with nothing pinned', async () => {
    const { fetch } = answering(said({ answer: { ok: true } }))
    await expect(new Channel({ ...pin, fingerprint: null }, { fetch, rtc: noRtc }).ready()).rejects.toMatchObject({ why: 'impostor' })
  })
})
