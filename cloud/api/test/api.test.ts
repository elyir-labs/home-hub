// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* app.py's tests, against the Worker's routes: a hub claims and keeps its name, and the limits hold. */
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { sha256 } from '../src/lib'
import { signTicket } from '../src/registry'
import { Rig } from './rig'

const DAY = 86400

describe('a hub and its name', () => {
  it('looks, claims and checks on its name, and is told how to reach the relay', async () => {
    const rig = new Rig()
    expect((await rig.call('GET', '/names/jordan')).body).toEqual({ name: 'jordan', free: true, address: 'jordan.elyir.app' })
    const claimed = await rig.call('POST', '/houses', { json: { name: 'Jordan' } })
    expect(claimed.status).toBe(201)
    expect(claimed.body).toMatchObject({ name: 'jordan', address: 'jordan.elyir.app', carried: false,
      relay: { addr: 'relay.elyir.app', token: 'frps-token' } })
    const key = claimed.body.secret
    expect((await rig.call('GET', '/houses/jordan', { key })).body).toMatchObject({ name: 'jordan', carried: false, held_until: rig.clock.t + DAY })
    expect((await rig.call('GET', '/names/jordan?also=Austin')).body.suggestions).toContain('jordan-austin')
  })

  it('answers a taken name with somewhere else to go, and a name that cannot be in words', async () => {
    const rig = new Rig()
    await rig.house('jordan')
    const taken = await rig.call('POST', '/houses', { json: { name: 'jordan' } })
    expect(taken.status).toBe(409)
    expect(taken.body.detail).toEqual({ why: 'taken', suggestions: ['jordans-house', 'jordan-house', 'jordan-home'] })
    const bad = await rig.call('POST', '/houses', { json: { name: 'api' } })
    expect(bad.status).toBe(422)
    expect(bad.body.detail).toMatch(/kept for the service/)
  })

  it('shows and releases a name only to the house that claimed it', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan')
    expect((await rig.call('GET', '/houses/jordan', { key: 'wrong' })).status).toBe(404)
    expect((await rig.call('DELETE', '/houses/jordan', { key: 'wrong' })).status).toBe(404)
    expect((await rig.call('DELETE', '/houses/jordan', { key })).status).toBe(204)
    expect((await rig.call('GET', '/names/jordan')).body.free).toBe(true)
  })

  it('lets one address claim five names a day', async () => {
    const rig = new Rig()
    for (let i = 0; i < 5; i++) expect((await rig.call('POST', '/houses', { json: { name: `h${i}` } })).status).toBe(201)
    expect((await rig.call('POST', '/houses', { json: { name: 'h5' } })).status).toBe(429)
    expect((await rig.call('POST', '/houses', { json: { name: 'h5' }, ip: '192.0.2.1' })).status).toBe(201)
    rig.clock.t += DAY + 1
    expect((await rig.call('POST', '/houses', { json: { name: 'h6' } })).status).toBe(201)
  })

  it('keeps the offer closed until somebody opens it', async () => {
    expect((await new Rig().call('GET', '/offer')).body).toEqual({ open: false, price: null, pay: null })
    const open = new Rig({ OFFER_OPEN: '1', PRICE: '$3 a month', PAY_URL: 'https://account.elyir.com/away' })
    expect((await open.call('GET', '/offer')).body).toEqual({ open: true, price: '$3 a month', pay: 'https://account.elyir.com/away' })
  })
})

describe('being carried', () => {
  it('brings an invite after the claim, and stops guessing after ten wrong codes', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan', false)
    for (let i = 0; i < 10; i++) {
      const r = await rig.call('POST', '/houses/jordan/invite', { key, json: { code: 'AAAA-BBBB-CCCC' } })
      expect(r.status).toBe(403)
      expect(r.body.detail.why).toBe('invite')
    }
    expect((await rig.call('POST', '/houses/jordan/invite', { key, json: { code: 'AAAA' } })).status).toBe(429)
    expect((await rig.call('POST', '/houses/jordan/invite', { key: 'wrong', json: { code: 'AAAA' } })).status).toBe(404)
  })

  it('carries a house that brings a payer ticket, and refuses a forged one', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan', false)
    const ticket = await signTicket('payer-key', 'bench', 'jordan', rig.clock.t + 30 * DAY, rig.clock.t + 3600, 'box')
    const r = await rig.call('POST', '/houses/jordan/carry', { key, json: { ticket } })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ carried: true, entitled_until: rig.clock.t + 30 * DAY })
    const forged = await signTicket('not-the-key', 'bench', 'jordan', rig.clock.t + 60 * DAY, rig.clock.t + 3600)
    expect((await rig.call('POST', '/houses/jordan/carry', { key, json: { ticket: forged } })).body.detail.why).toBe('ticket')
  })

  it('vouches on a sibling key, and only wrong keys count against the day', async () => {
    const rig = new Rig()
    const boxKey = await rig.house('box')
    const key = await rig.house('printer', false)
    for (let i = 0; i < 12; i++) expect((await rig.call('POST', '/houses/printer/vouch', { key, json: { by: 'printer', secret: key } })).status).toBe(403)
    for (let i = 0; i < 10; i++) await rig.call('POST', '/houses/printer/vouch', { key, json: { by: 'box', secret: 'guess' } })
    expect((await rig.call('POST', '/houses/printer/vouch', { key, json: { by: 'box', secret: boxKey } })).status).toBe(429)
    rig.clock.t += DAY + 1
    await env.DB.prepare('UPDATE houses SET entitled_until = ? WHERE name = ?').bind(rig.clock.t + 30 * DAY, 'box').run()
    await env.DB.prepare('UPDATE houses SET held_until = ? WHERE name = ?').bind(rig.clock.t + DAY, 'printer').run()
    const ok = await rig.call('POST', '/houses/printer/vouch', { key, json: { by: ' Box ', secret: boxKey } })
    expect(ok.status).toBe(200)
    expect(ok.body.carried).toBe(true)
  })
})

describe('the video relay', () => {
  it("mints Cloudflare's TURN logins for a carried house, and nothing for one that isn't", async () => {
    const rig = new Rig({ TURN_KEY_ID: 'kid', TURN_KEY_TOKEN: 'ktoken' })
    const servers = [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }]
    rig.answer = () => Response.json({ iceServers: servers })
    const key = await rig.house('jordan')
    const r = await rig.call('POST', '/houses/jordan/turn', { key })
    expect(r.body).toEqual({ iceServers: servers, until: rig.clock.t + 6 * 3600 })
    expect(rig.asked[0].url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/kid/credentials/generate-ice-servers')
    expect(rig.asked[0].init.headers.Authorization).toBe('Bearer ktoken')
    expect(JSON.parse(String(rig.asked[0].init.body))).toEqual({ ttl: 21600 })
    const other = await rig.house('maple', false)
    expect((await rig.call('POST', '/houses/maple/turn', { key: other })).status).toBe(403)
    expect((await new Rig().call('POST', '/houses/jordan/turn', { key })).status).toBe(503)
  })
})

describe('the watcher and nearby', () => {
  it("tells the watcher how it is doing on the key derived from the relay token, and nobody else", async () => {
    const rig = new Rig()
    await rig.house('jordan')
    expect((await rig.call('GET', '/alive')).body).toEqual({ ok: true })
    expect((await rig.call('GET', '/alive', { key: 'guess' })).body).toEqual({ ok: true })
    const watched = await rig.call('GET', '/alive', { key: await sha256('watch:frps-token') })
    expect(watched.body).toMatchObject({ ok: true, houses: { names: 1, carried: 1, invites_open: 0 }, since_start: {} })
  })

  it('shows a page the carried names behind its own address, to the apps it lets read it', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan')
    await rig.house('maple', false)
    const ws = await rig.call('GET', '/houses/jordan/door', { key, headers: { Upgrade: 'websocket' } })
    ws.ws!.accept()
    const r = await rig.call('GET', '/nearby', { headers: { Origin: 'https://home.elyir.com' } })
    expect(r.body).toEqual({ names: ['jordan'] })
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://home.elyir.com')
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect((await rig.call('GET', '/nearby', { ip: '192.0.2.99', headers: { Origin: 'https://evil.example' } })).headers.get('Access-Control-Allow-Origin')).toBeNull()
    ws.ws!.close()
  })
})
