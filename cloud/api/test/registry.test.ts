// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* registry.py's own tests, on D1: names, claiming, invites, tickets and vouching. */
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { sha256 } from '../src/lib'
import { Bad, Refused, Registry, Taken, VOUCH_CAP, WrongKey, clean, problem, readTicket, signTicket } from '../src/registry'
import { Clock } from './rig'

const DAY = 86400
const make = () => {
  const clock = new Clock()
  return { clock, r: new Registry(env.DB, 'elyir.app', clock.now) }
}

describe('names', () => {
  it('says what a house may be called, and keeps the service its own', () => {
    expect(problem('jordan')).toBeNull()
    expect(problem('-jordan')).toMatch(/dashes/)
    expect(problem('a'.repeat(31))).toMatch(/30/)
    for (const n of ['api', 'houses', 'printers', 'nearby', 'cloud', 'bench']) expect(problem(n)).toMatch(/kept/)
  })

  it('turns what somebody typed into a name', () => {
    expect(clean("Jordan's House")).toBe('jordans-house')
    expect(clean('  Maple   Court! ')).toBe('maple-court')
  })

  it('offers three free names beside a taken one', async () => {
    const { r } = make()
    await r.claim('jordan')
    const got = await r.look('jordan', ['Austin'])
    expect(got).toMatchObject({ free: false, why: 'taken' })
    expect(got.suggestions).toEqual(['jordans-house', 'jordan-house', 'jordan-austin'])
    expect(await r.look('maple')).toEqual({ name: 'maple', free: true, address: 'maple.elyir.app' })
  })
})

describe('claiming', () => {
  it('hands over a secret once and keeps only its hash', async () => {
    const { r } = make()
    const got = await r.claim('jordan')
    expect(got.secret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const row = await r.row('jordan')
    expect(row!.secret_hash).toBe(await sha256(got.secret))
    expect(await r.holder('jordan', got.secret)).toBe(true)
    expect(await r.holder('jordan', 'nope')).toBe(false)
    await expect(r.claim('jordan')).rejects.toBeInstanceOf(Taken)
    await expect(r.claim('api')).rejects.toBeInstanceOf(Bad)
  })

  it('lets go of a name nobody is carried for after a day, and keeps a granted one', async () => {
    const { r, clock } = make()
    await r.claim('jordan')
    await r.claim('maple')
    await r.grant('maple', clock.t + 30 * DAY)
    clock.t += DAY + 1
    expect(await r.taken('jordan')).toBe(false)
    expect((await r.status('maple')).carried).toBe(true)
    clock.t += 30 * DAY
    expect(await r.status('maple')).toMatchObject({ carried: false })
    expect(await r.taken('maple')).toBe(true)
  })

  it('retires an old secret when a new one is made', async () => {
    const { r } = make()
    const old = (await r.claim('jordan')).secret
    const fresh = await r.rotate('jordan')
    expect(await r.holder('jordan', old)).toBe(false)
    expect(await r.holder('jordan', fresh)).toBe(true)
  })
})

describe('invites', () => {
  it('carries a claim that brings one at once, and one brought later', async () => {
    const { r, clock } = make()
    const code = await r.invite(clock.t + 90 * DAY, 'a tester')
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    const got = await r.claim('jordan', code.toLowerCase().replace(/-/g, ' '))
    expect(got.carried).toBe(true)
    expect((await r.row('jordan'))!.note).toBe(`invite ${code.slice(-4)}: a tester`)
    await r.claim('maple')
    await expect(r.redeem('maple', code)).rejects.toThrow('used already')
    const second = await r.invite(clock.t + 90 * DAY)
    await r.redeem('maple', second)
    expect((await r.status('maple')).entitled_until).toBe(clock.t + 90 * DAY)
    expect((await r.row('maple'))!.note).toBe(`invite ${second.replace(/-/g, '').slice(-4)}`)
  })

  it('refuses the whole claim for a code that is no good, and keeps a code a taken name brought', async () => {
    const { r, clock } = make()
    await expect(r.claim('jordan', 'AAAA-BBBB-CCCC')).rejects.toBeInstanceOf(Refused)
    expect(await r.taken('jordan')).toBe(false)
    await r.claim('maple')
    const code = await r.invite(clock.t + 90 * DAY)
    await expect(r.claim('maple', code)).rejects.toBeInstanceOf(Taken)
    expect(await r.inviteProblem(code)).toBeNull()
  })

  it('runs out after thirty days, and a house carried longer leaves it unused', async () => {
    const { r, clock } = make()
    const old = await r.invite(clock.t + 90 * DAY)
    clock.t += 31 * DAY
    expect(await r.inviteProblem(old)).toMatch(/ran out/)
    await r.claim('jordan')
    await r.grant('jordan', clock.t + 365 * DAY)
    const code = await r.invite(clock.t + 90 * DAY)
    await expect(r.redeem('jordan', code)).rejects.toThrow('kept for somebody else')
    expect(await r.inviteProblem(code)).toBeNull()
    await r.uninvite(code.slice(-4))
    expect(await r.inviteProblem(code)).toMatch(/isn't one of ours/)
  })
})

describe('tickets', () => {
  it('reads one the Python payer signed, and refuses what is not right', async () => {
    const python = 'eyJwIjoiYmVuY2giLCJuIjoiam9yZGFuIiwidSI6MTgwMjU5MjAwMC4wLCJlIjoxODAwMDAzNjAwLjAsImgiOiJib3gtMSJ9.eLVjfamoNoi8sTnxzCaBH3VUlDD398m3hNVO-OmNdbE'
    const keys = { bench: 'payer-key' }
    expect(await readTicket(python, 'jordan', keys, 1_800_000_000)).toEqual([1_800_000_000 + 30 * DAY, 'bench box-1'])
    await expect(readTicket(python, 'maple', keys, 1_800_000_000)).rejects.toThrow('another name')
    await expect(readTicket(python, 'jordan', { bench: 'other' }, 1_800_000_000)).rejects.toThrow("isn't signed")
    await expect(readTicket(python, 'jordan', keys, 1_800_000_000 + 7200)).rejects.toThrow('ran out')
    await expect(readTicket('nonsense', 'jordan', keys, 1_800_000_000)).rejects.toThrow("isn't a ticket")
    const far = await signTicket('payer-key', 'bench', 'jordan', 1_800_000_000 + 400 * DAY, 1_800_003_600)
    expect((await readTicket(far, 'jordan', keys, 1_800_000_000))[0]).toBe(1_800_000_000 + 45 * DAY)
  })
})

describe('vouching', () => {
  async function box() {
    const { r, clock } = make()
    const key = (await r.claim('box')).secret
    await r.grant('box', clock.t + 30 * DAY, 'by hand')
    await r.claim('printer')
    return { r, clock, key }
  }

  it('brings a sibling along until the day it was given', async () => {
    const { r, clock, key } = await box()
    await r.vouch('printer', 'box', key)
    expect(await r.row('printer')).toMatchObject({ entitled_until: clock.t + 30 * DAY, note: 'vouched by box', vouched_by: 'box' })
    await r.grant('box', clock.t + 60 * DAY)
    expect((await r.status('printer')).entitled_until).toBe(clock.t + 30 * DAY)
  })

  it('refuses a wrong key as a wrong key, and the rules as rules', async () => {
    const { r, clock, key } = await box()
    await expect(r.vouch('printer', 'box', 'guess')).rejects.toBeInstanceOf(WrongKey)
    await expect(r.vouch('box', 'box', key)).rejects.toThrow('itself')
    await r.vouch('printer', 'box', key)
    const pkey = await r.rotate('printer')
    await r.claim('third')
    await expect(r.vouch('third', 'printer', pkey)).rejects.toThrow('Only a name carried on its own')
    await r.grant('box', clock.t - 1)
    await expect(r.vouch('third', 'box', key)).rejects.toThrow("isn't carried")
  })

  it('vouches for ten at most', async () => {
    const { r, key } = await box()
    for (let i = 0; i < VOUCH_CAP; i++) {
      await r.claim(`p${i}`)
      await r.vouch(`p${i}`, 'box', key)
    }
    await r.claim('one-more')
    await expect(r.vouch('one-more', 'box', key)).rejects.toThrow(`${VOUCH_CAP} already`)
  })
})
