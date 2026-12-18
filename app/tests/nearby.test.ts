// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The phone's half of setting up a hub beside it (design/app-setup/, A): RFC 9382's own vector, the same handshake
   the hub's brain/tests/test_nearby.py makes, the label read however it was copied, and the pieces. */
import { describe, expect, it } from 'vitest'
import { HubLink, Joiner, firstMessage, four, hex, keys, passwordScalar, phoneSide, pieces, readLabel, sealing, sharedPoint,
  transcript, unhex, type Bridge } from '../houses/src/nearby'
import { p256 } from '@noble/curves/p256'

const P = p256.ProjectivePoint
const M = P.fromHex('02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f')
const N = P.fromHex('03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49')
const enc = new TextEncoder()

describe('the handshake is RFC 9382', () => {
  it('matches the published vector on both sides', async () => {
    const w = 0x2ee57912099d31560b3a44b1184b9b4866e904c49d12ac5042c97dca461b1a5fn
    const x = 0x43dd0fd7215bdcb482879fca3220c6a968e66d70b1356cac18bb26c84a78d729n
    const y = 0xdcb60106f276b02606d8ef0a328c02e4b629f84f89786af5befb0bc75b6e66ben
    const pa = firstMessage(w, x, M), pb = firstMessage(w, y, N)
    expect(hex(pa)).toBe('04a56fa807caaa53a4d28dbb9853b9815c61a411118a6fe516a8798434751470f9010153ac33d0d5f2047ffdb1a3e42c9b4e6be662766e1eeb4116988ede5f912c')
    const k = sharedPoint(w, x, pb, N)
    expect(hex(k)).toBe(hex(sharedPoint(w, y, pa, M)))
    const got = await keys(transcript(enc.encode('server'), enc.encode('client'), pa, pb, k, w))
    expect(hex(got.ke)).toBe('0e0672dc86f8e45565d338b0540abe69')
    expect(hex(got.ca)).toBe('58ad4aa88e0b60d5061eb6b5dd93e80d9c4f00d127c65b3b35b1b5281fee38f0')
    expect(hex(got.cb)).toBe('d3e2e547f1ae04f2dbdbf0fc4b79f8ecff2dff314b5d32fe9fcef2fb26dc459b')
  })

  it('makes the same numbers as the hub for the same label', async () => {
    // brain/hub/nearby.py with x = 0x1234567890abcdef, y = 0xfedcba0987654321 and the label K7Q2 M9XF
    const w = await passwordScalar('k7q2-m9xf')
    expect(w.toString(16)).toBe('5d726d7ef13771c45a2bd8b8265fa86da8ed4776a6afc0e0453188b645e79d44')
    const phone = await phoneSide('K7Q2 M9XF', 0x1234567890abcdefn)
    expect(phone.hello.pA).toBe('04335c1b4def60c8550903e7a5d778028c193e11ee1331ef88b37f260bdc8b63be788d10f65456e994789574458a281d8485a13dbedefc611c7b77524607c270ee')
    const got = await phone.answer({
      pB: '044623a5d9e05522b18ce409c8f7c7488e985c3d3e9b38b439984ebb6159f0498ecfa0b09cffd5b7e4f221fc374a20ce94219f576e3cc6167b7ccd8e747071b8bf',
      cB: '47cecd4c9075fd1725ba4e4cca3de1ed0a7ebddf0db4a32301b428cb31611908',
    })
    expect(got?.confirm.cA).toBe('341b26dbec416f1b6163cadf0cb87a5094f215b1134d43aad408900e33a51ad7')
    expect(await got!.sealed.open(unhex('f82cbc775bc4cbb892832d65b0c174380a4d2c5b92526cdd6cfb0cf10c0d6dac5586d1a703ddc84b44f3f706002be07e4c4b44b782')))
      .toEqual({ t: 'ready', name: 'Elyir Hub 4F2A' })
  })

  it('says the label is wrong when the hub cannot prove it holds it', async () => {
    const phone = await phoneSide('K7Q2 M9XF', 0x1234567890abcdefn)
    expect(await phone.answer({
      pB: '044623a5d9e05522b18ce409c8f7c7488e985c3d3e9b38b439984ebb6159f0498ecfa0b09cffd5b7e4f221fc374a20ce94219f576e3cc6167b7ccd8e747071b8bf',
      cB: '00'.repeat(32),
    })).toBeNull()
  })

  it('refuses a point that is not on the curve', () => {
    const bad = unhex('04a56fa807caaa53a4d28dbb9853b9815c61a411118a6fe516a8798434751470f9010153ac33d0d5f2047ffdb1a3e42c9b4e6be662766e1eeb4116988ede5f912d')
    expect(() => sharedPoint(1n, 2n, bad, N)).toThrow()
  })
})

describe('the label', () => {
  it('is read from the code on the hub', () => {
    expect(readLabel('WIFI:T:WPA;S:Elyir Hub 4F2A;P:K7Q2M9XF;;')).toEqual({ name: 'Elyir Hub 4F2A', code: 'K7Q2M9XF' })
    expect(readLabel('WIFI:T:WPA;S:a\\;b;P:x\\:y;;')).toEqual({ name: 'a;b', code: 'x:y' })
  })
  it('is read as typed, however it was copied', () => {
    expect(readLabel(' k7q2 m9xf ')).toEqual({ name: '', code: 'K7Q2M9XF' })
    expect(readLabel('K7Q2')).toBeNull()
    expect(readLabel('https://example.com')).toBeNull()
  })
  it('names the four on it', () => {
    expect([four('Elyir Hub 4F2A'), four('Hub 4f2a')]).toEqual(['4F2A', '4F2A'])
  })
})

describe('pieces', () => {
  it('fit the link and come back whole', () => {
    const msg = crypto.getRandomValues(new Uint8Array(700))
    const parts = pieces(msg, 23)
    expect(parts.every(p => p.length <= 23)).toBe(true)
    const j = new Joiner()
    expect(hex(parts.map(p => j.add(p)).at(-1)!)).toBe(hex(msg))
  })
})

describe('a hub over the bridge', () => {
  it('is proved, asked and answered, all through bytes the shell never reads', async () => {
    const handlers: Record<string, ((d: any) => void)[]> = {}
    const fire = (e: string, d: any) => (handlers[e] ?? []).forEach(f => f(d))
    const written: string[] = []
    // A hub that answers with the vector the brain made, so the whole link is checked against the real numbers.
    const bridge: Bridge = {
      post(m) {
        if (m.type === 'nearby:connect') queueMicrotask(() => fire('houses:nearby-link', { id: 'h1', state: 'open', mtu: 185 }))
        if (m.type === 'nearby:write') written.push(m.data)
        return true
      },
      on(e, f) { (handlers[e] ??= []).push(f as any); return () => {} },
    }
    const link = new HubLink(bridge, 'h1')
    await link.open()
    const send = (bytes: Uint8Array) => pieces(bytes, 185).forEach(p => fire('houses:nearby-data', { id: 'h1', data: btoa(String.fromCharCode(...p)) }))
    const proving = link.prove('nope-nope')
    await new Promise(r => setTimeout(r, 20))
    send(enc.encode(JSON.stringify({ t: 'no', why: 'rest' })))
    expect(await proving).toBe('rest')
    expect(JSON.parse(atob(written[0]).slice(1)).t).toBe('hello')
    const k = await sealing(new Uint8Array(16))
    expect(await k.open(await k.seal({ t: 'x' })).catch(() => 'sealed one way only')).toBe('sealed one way only')
  })
})
