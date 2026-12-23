// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* cli.py's tests: the operator grants, stops, rotates, releases and invites, against D1. */
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { inline, run } from '../tools/cli-lib.mjs'
import { Rig } from './rig'

function operator(now: () => number) {
  const said: string[] = []
  const io = {
    all: async (sql: string, args: unknown[]) => (await env.DB.prepare(sql).bind(...args).all()).results,
    run: async (sql: string, args: unknown[]) => (await env.DB.prepare(sql).bind(...args).run()).meta.changes,
    now, out: (line: string) => { said.push(line) },
  }
  return { said, cli: (...argv: string[]) => run(argv, io) }
}

describe('the operator', () => {
  it('grants, stops and releases a house', async () => {
    const rig = new Rig()
    const key = await rig.house('jordan', false)
    const { said, cli } = operator(rig.clock.now)
    expect(await cli('grant', 'jordan', '2027-10-01', 'Jordan,', 'by', 'hand')).toBe(0)
    expect((await rig.call('GET', '/houses/jordan', { key })).body).toMatchObject({ carried: true, entitled_until: Date.parse('2027-10-01T00:00:00Z') / 1000 })
    await cli('list')
    expect(said.at(-1)).toMatch(/^jordan\s+carried until 2027-10-01\s+Jordan, by hand$/)
    expect(await cli('stop', 'jordan')).toBe(0)
    expect((await rig.call('GET', '/houses/jordan', { key })).body.carried).toBe(false)
    expect(await cli('release', 'jordan')).toBe(0)
    expect((await rig.call('GET', '/names/jordan')).body.free).toBe(true)
    expect(await cli('grant', 'nobody', '2027-10-01')).toBe(1)
    expect(said.at(-1)).toBe('No house called nobody.')
    expect(await cli('grant', 'jordan', 'soon')).toBe(2)
    expect(await cli('nonsense')).toBe(2)
  })

  it('rotates a secret, printing only the new one', async () => {
    const rig = new Rig()
    const old = await rig.house('jordan')
    const { said, cli } = operator(rig.clock.now)
    expect(await cli('rotate', 'jordan')).toBe(0)
    expect(said).toHaveLength(1)
    expect((await rig.call('GET', '/houses/jordan', { key: old })).status).toBe(404)
    expect((await rig.call('GET', '/houses/jordan', { key: said[0] })).status).toBe(200)
  })

  it('makes an invite a house can bring, lists it and takes one back', async () => {
    const rig = new Rig()
    const { said, cli } = operator(rig.clock.now)
    await cli('invite', '2027-10-05', 'a tester')
    const code = said[0]
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    await cli('invite', '2027-10-05')
    const other = said[2]
    const claimed = await rig.call('POST', '/houses', { json: { name: 'jordan', invite: code } })
    expect(claimed.body.carried).toBe(true)
    await cli('invites')
    expect(said.at(-2)).toContain('used by jordan')
    expect(await cli('uninvite', other.slice(-4).toLowerCase())).toBe(0)
    expect(await cli('uninvite', other.slice(-4))).toBe(1)
    expect(inline("x = ? AND y = ?", ["it's", null])).toBe("x = 'it''s' AND y = NULL")
  })
})
