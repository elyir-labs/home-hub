// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A house's door: the hub dials in with its key, a phone's call reaches it and its reply comes back. */
import { describe, expect, it } from 'vitest'
import { Rig } from './rig'

type Socket = WebSocket & { got: unknown[] }

async function dial(rig: Rig, name: string, key: string): Promise<Socket> {
  const r = await rig.call('GET', `/houses/${name}/door`, { key, headers: { Upgrade: 'websocket' } })
  expect(r.status).toBe(101)
  const ws = r.ws! as Socket
  ws.got = []
  ws.accept()
  ws.addEventListener('message', e => { ws.got.push(JSON.parse(String(e.data))) })
  return ws
}

/** A hub that answers every call with what `reply` makes of it. */
function answers(ws: Socket, reply: (call: { call: string; from: string; body: any }) => Record<string, unknown>) {
  ws.addEventListener('message', e => {
    const m = JSON.parse(String(e.data))
    if (m.call) ws.send(JSON.stringify({ answer: m.call, ...reply(m) }))
  })
}

describe('the door', () => {
  it('lets in only the hub that holds the key of a carried house', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan')
    expect((await rig.call('GET', '/houses/jordan/door', { key: 'wrong', headers: { Upgrade: 'websocket' } })).status).toBe(404)
    expect((await rig.call('GET', '/houses/jordan/door', { key })).status).toBe(426)
    const unpaid = await rig.house('maple', false)
    expect((await rig.call('GET', '/houses/maple/door', { key: unpaid, headers: { Upgrade: 'websocket' } })).status).toBe(403)
  })

  it("hands a phone's call to the hub and the hub's reply back, with TURN only when the hub asks", async () => {
    const rig = new Rig({ TURN_KEY_ID: 'kid', TURN_KEY_TOKEN: 'kt' })
    rig.answer = () => Response.json({ iceServers: [{ urls: 'turn:x', username: 'u', credential: 'c' }] })
    const key = await rig.house('jordan')
    const hub = await dial(rig, 'jordan', key)
    answers(hub, m => ({ body: { said: m.body.knock, from: m.from }, turn: m.body.knock === 'phone-1' }))
    const first = await rig.call('POST', '/houses/jordan/call', { json: { knock: 'phone-1' }, ip: '192.0.2.5' })
    expect(first.body).toEqual({ answer: { said: 'phone-1', from: '192.0.2.5' },
      ice: { iceServers: [{ urls: 'turn:x', username: 'u', credential: 'c' }], until: rig.clock.t + 6 * 3600 } })
    const second = await rig.call('POST', '/houses/jordan/call', { json: { knock: 'offer' } })
    expect(second.body).toEqual({ answer: { said: 'offer', from: '203.0.113.7' } })
    hub.close()
  })

  it('lets a page on a house\'s own name knock from a browser, and no other site', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan')
    const hub = await dial(rig, 'jordan', key)
    answers(hub, () => ({ body: { ok: false } }))
    for (const origin of ['https://jordan.elyir.app', 'https://192-168-1-53.jordan.home.elyir.app', 'https://home.elyir.com']) {
      const pre = await rig.call('OPTIONS', '/houses/jordan/call', { headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } })
      expect(pre.status).toBe(204)
      expect(pre.headers.get('Access-Control-Allow-Origin')).toBe(origin)
      expect(pre.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type')
      const r = await rig.call('POST', '/houses/jordan/call', { json: {}, headers: { Origin: origin } })
      expect(r.body).toEqual({ answer: { ok: false } })
      expect(r.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    }
    const gone = await rig.call('POST', '/houses/nobody/call', { json: {}, headers: { Origin: 'https://jordan.elyir.app' } })
    expect(gone.status).toBe(404)
    expect(gone.headers.get('Access-Control-Allow-Origin')).toBe('https://jordan.elyir.app')
    for (const origin of ['https://evil.test', 'https://elyir.app.evil.test', 'http://jordan.elyir.app']) {
      expect((await rig.call('OPTIONS', '/houses/jordan/call', { headers: { Origin: origin } })).status).toBe(403)
      expect((await rig.call('POST', '/houses/jordan/call', { json: {}, headers: { Origin: origin } })).headers.get('Access-Control-Allow-Origin')).toBeNull()
    }
    hub.close()
  })

  it("says when nobody is home, when the hub doesn't answer, and that a house nobody carries has no door", async () => {
    const rig = new Rig()
    const key = await rig.house('jordan')
    expect((await rig.call('POST', '/houses/jordan/call', { json: {} })).status).toBe(503)
    const hub = await dial(rig, 'jordan', key)
    expect((await rig.call('POST', '/houses/jordan/call', { json: { knock: 1 } })).status).toBe(504)
    expect(hub.got).toHaveLength(1)
    expect((await rig.call('POST', '/houses/nobody/call', { json: {} })).status).toBe(404)
    expect((await rig.call('POST', '/houses/houses/call', { json: {} })).status).toBe(404)
    hub.close()
  })

  it('lets the hub that dialed last answer', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan')
    const old = await dial(rig, 'jordan', key)
    const closed = new Promise<number>(done => old.addEventListener('close', e => done(e.code)))
    const fresh = await dial(rig, 'jordan', key)
    answers(fresh, () => ({ body: 'new' }))
    expect(await closed).toBe(4000)
    expect((await rig.call('POST', '/houses/jordan/call', { json: {} })).body).toEqual({ answer: 'new' })
    fresh.close()
  })

  it('limits how often a house can be called', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan')
    const hub = await dial(rig, 'jordan', key)
    answers(hub, () => ({ body: 'ok' }))
    for (let i = 0; i < 30; i++) expect((await rig.call('POST', '/houses/jordan/call', { json: {} })).status).toBe(200)
    expect((await rig.call('POST', '/houses/jordan/call', { json: {} })).status).toBe(429)
    hub.close()
  })
})
