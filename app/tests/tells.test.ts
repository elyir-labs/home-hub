// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What this phone is told (design/urgent/, A with B's list): kept on the phone, handed to every house. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const kv = new Map<string, unknown>()
vi.mock('../houses/src/db', () => ({
  all: async () => [], put: async () => 'ok', del: async () => undefined,
  kept: async (k: string) => kv.get(k), keep: async (k: string, v: unknown) => { kv.set(k, structuredClone(v)); return k },
}))

let m: typeof import('../houses/src/tells'), houses: typeof import('../houses/src/houses')
let asked: { url: string; method: string; body: any }[] = []
let answers: Record<string, any> = {}

beforeAll(async () => { m = await import('../houses/src/tells'); houses = await import('../houses/src/houses') })
beforeEach(() => {
  kv.clear(); asked = []
  answers = { maple: { tells: m.STARTS, has: { door_open: true, door_unlocked: false, garage_open: false, doorbell: false, smoke: false, water: false } },
              lake: { tells: m.STARTS, has: { door_open: false, door_unlocked: true, garage_open: false, doorbell: false, smoke: false, water: false } } }
  houses.state.houses = ['maple', 'lake'].map(id => ({ id, name: id, origin: `https://${id}.elyir.app`, lan: '', token: `pass-${id}`, added: 0, opened: 0, push: true, reach: 'away' })) as any
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const id = new URL(url).hostname.split('.')[0]
    asked.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body as string) : null })
    if (!answers[id]) throw new TypeError('no route')
    return new Response(JSON.stringify(answers[id]), { status: answers[id].status ?? 200 })
  })
})

describe('what this phone is told', () => {
  it('starts with doors, smoke and water, and not the doorbell', () => {
    expect(m.over(null)).toEqual({ urgent: true, look: true, kinds: { door_open: true, door_unlocked: true, garage_open: true, doorbell: false, smoke: true, water: true } })
    expect(m.over({ urgent: false, kinds: { door_open: false } as any }).kinds.door_unlocked, 'a kind it never kept has its own start').toBe(true)
  })
  it('a change is kept, and every house hears it', async () => {
    await m.loadTells()
    await m.choose({ kind: ['door_open', false] })
    expect(asked.map(a => [a.method, a.body.kinds.door_open])).toEqual([['POST', false], ['POST', false]])
    expect((await m.loadTells()).kinds.door_open).toBe(false)
    expect(m.tells.missed).toEqual([])
  })
  it('a house that missed it is named, and handed it the next time', async () => {
    await m.loadTells()
    const lake = answers.lake; delete answers.lake
    await m.choose({ urgent: false })
    expect(m.tells.missed).toEqual(['lake'])
    answers.lake = lake; answers.maple = { ...answers.maple, tells: m.now() }; asked = []
    await m.settleTells()
    expect(asked.filter(a => a.method === 'POST').map(a => [a.url, a.body.urgent])).toEqual([['https://lake.elyir.app/phones/me/tells', false]])
    expect(m.tells.missed).toEqual([])
  })
  it('says nothing reports a thing only when every house said so', async () => {
    await m.settleTells()
    expect(m.tells.reported).toEqual({ door_open: true, door_unlocked: true, garage_open: false, doorbell: false, smoke: false, water: false })
    delete answers.lake
    await m.settleTells()
    expect(m.tells.reported.smoke, 'a house that did not answer might').toBe(true)
  })
})
