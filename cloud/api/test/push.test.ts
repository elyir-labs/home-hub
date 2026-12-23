// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* push.py's tests: a sealed notification goes to Apple only from a carried house, with a fixed sentence. */
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { b64url, unb64url } from '../src/lib'
import { ALERT, readKey } from '../src/push'
import { Rig } from './rig'

async function appleKey() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey) as ArrayBuffer)
  const lines = btoa(String.fromCharCode(...der)).match(/.{1,64}/g)!.join('\n')
  return { pem: `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----\n`, verify: pair.publicKey }
}

const TOKEN = 'ab'.repeat(32)
const push = (over: Record<string, unknown> = {}) =>
  ({ house: 'jordan', token: TOKEN, env: 'production', sealed: 'c2VhbGVk', urgency: 'normal', collapse: 'door-1', ttl: 3600, ...over })

async function sender() {
  const key = await appleKey()
  const rig = new Rig({ APNS_KEY: key.pem, APNS_KEY_ID: 'KEYID', APNS_TEAM_ID: 'TEAM' })
  const secret = await rig.house('jordan')
  return { rig, secret, key }
}

describe('the sender', () => {
  it('takes a notification only from the house itself, carried, and never for the service', async () => {
    const { rig, secret } = await sender()
    expect((await rig.call('POST', '/push', { key: 'wrong', json: push() })).status).toBe(404)
    expect((await rig.call('POST', '/push', { key: secret, json: push({ house: 'api' }) })).status).toBe(404)
    await env.DB.prepare('UPDATE houses SET entitled_until = 1 WHERE name = ?').bind('jordan').run()
    expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(403)
  })

  it('refuses what it would not carry, and says when it has no key', async () => {
    const { rig, secret } = await sender()
    for (const bad of [{ token: 'zz' }, { env: 'staging' }, { sealed: 'has space' }, { urgency: 'urgent' }, { ttl: 90000 }, { ttl: 1.5 }, { sound: 'yes' }, { collapse: '' }])
      expect((await rig.call('POST', '/push', { key: secret, json: push(bad) })).status).toBe(422)
    const bare = new Rig()
    const k = await bare.house('maple')
    expect((await bare.call('POST', '/push', { key: k, json: push({ house: 'maple' }) })).status).toBe(503)
  })

  it('hands Apple the sealed thing and a fixed sentence, signed with ES256, the token kept', async () => {
    const { rig, secret, key } = await sender()
    rig.answer = () => new Response(null, { status: 200 })
    expect((await rig.call('POST', '/push', { key: secret, json: push({ urgency: 'high' }) })).body).toEqual({ sent: true })
    const { url, init } = rig.asked[0]
    expect(url).toBe(`https://api.push.apple.com/3/device/${TOKEN}`)
    expect(init.headers).toMatchObject({ 'apns-topic': 'com.elyir.home', 'apns-push-type': 'alert', 'apns-priority': '10',
      'apns-expiration': String(rig.clock.t + 3600), 'apns-collapse-id': 'door-1' })
    expect(JSON.parse(String(init.body))).toEqual({ aps: { alert: ALERT, 'mutable-content': 1, 'thread-id': 'jordan', sound: 'default',
      'interruption-level': 'time-sensitive' }, h: 'jordan', s: 'c2VhbGVk' })
    const jwt = init.headers.authorization.replace('bearer ', '')
    const [head, claims, sig] = jwt.split('.')
    expect(JSON.parse(new TextDecoder().decode(unb64url(head)))).toEqual({ alg: 'ES256', kid: 'KEYID' })
    expect(JSON.parse(new TextDecoder().decode(unb64url(claims)))).toEqual({ iss: 'TEAM', iat: rig.clock.t })
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key.verify, unb64url(sig), new TextEncoder().encode(`${head}.${claims}`))).toBe(true)
    rig.clock.t += 49 * 60
    await rig.call('POST', '/push', { key: secret, json: push({ sound: true }) })
    expect(rig.asked[1].init.headers.authorization).toBe(`bearer ${jwt}`)
    expect(JSON.parse(String(rig.asked[1].init.body)).aps.sound).toBe('default')
    rig.clock.t += 2 * 60
    await rig.call('POST', '/push', { key: secret, json: push({ sound: false, env: 'sandbox' }) })
    expect(rig.asked[2].init.headers.authorization).not.toBe(`bearer ${jwt}`)
    expect(rig.asked[2].url.startsWith('https://api.sandbox.push.apple.com/')).toBe(true)
    expect(JSON.parse(String(rig.asked[2].init.body)).aps['interruption-level']).toBe('passive')
  })

  it("answers the house as Apple answered, and makes the token again when Apple refuses it", async () => {
    const { rig, secret } = await sender()
    const said = (status: number, reason = '') => { rig.answer = () => Response.json({ reason }, { status }) }
    said(410); expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(410)
    said(400, 'BadDeviceToken'); expect((await rig.call('POST', '/push', { key: secret, json: push() })).body).toEqual({ gone: true })
    said(429); expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(429)
    said(403, 'ExpiredProviderToken'); expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(502)
    expect(await env.DB.prepare("SELECT 1 FROM keep WHERE name = 'apns-jwt'").first()).toBeNull()
    rig.answer = () => { throw new Error('unreachable') }
    expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(502)
  })

  it('slows a house down to ten a minute, and not another', async () => {
    const { rig, secret } = await sender()
    rig.answer = () => new Response(null, { status: 200 })
    for (let i = 0; i < 10; i++) expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(200)
    expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(429)
    const other = await rig.house('maple')
    expect((await rig.call('POST', '/push', { key: other, json: push({ house: 'maple' }) })).status).toBe(200)
    rig.clock.t += 61
    expect((await rig.call('POST', '/push', { key: secret, json: push() })).status).toBe(200)
  })

  it('reads the key as PEM or as one line of base64', async () => {
    const { pem } = await appleKey()
    expect((await readKey(pem)).algorithm).toMatchObject({ name: 'ECDSA' })
    expect((await readKey(btoa(pem))).algorithm).toMatchObject({ name: 'ECDSA' })
    expect(b64url(new Uint8Array([251, 255]))).toBe('-_8')
  })
})
