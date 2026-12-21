// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * What this phone is told (design/urgent/, A with B's list behind its Urgent row, chosen 21 December 2026).
 *
 * The phone's own choice, so it is kept here and handed to every house, as its notification key is (push.ts). Which
 * of the urgent list anything reports is each house's to say; brain/hub/urgent.py holds the list and does the telling.
 */
import { reactive } from 'vue'
import { keep, kept } from './db'
import { baseOf, state, type House } from './houses'

export const KINDS = ['door_open', 'door_unlocked', 'garage_open', 'doorbell', 'smoke', 'water'] as const
export type Kind = (typeof KINDS)[number]
export type Tells = { urgent: boolean; look: boolean; kinds: Record<Kind, boolean> }
type Said = { tells: Tells; has: Record<Kind, boolean> }

export const STARTS: Tells = { urgent: true, look: true, kinds: { door_open: true, door_unlocked: true, garage_open: true, doorbell: false, smoke: true, water: true } }

export const tells = reactive({ ...structuredClone(STARTS), missed: [] as string[], reported: {} as Partial<Record<Kind, boolean>> })

/** What was kept, over what a phone starts with, so a kind added later has its own start. */
export const over = (saved?: Partial<Tells> | null): Tells =>
  ({ urgent: saved?.urgent ?? STARTS.urgent, look: saved?.look ?? STARTS.look, kinds: { ...STARTS.kinds, ...saved?.kinds } })

export const same = (a: Tells, b: Tells) => a.urgent === b.urgent && a.look === b.look && KINDS.every(k => a.kinds[k] === b.kinds[k])

/** Whether any house reports a kind. A house that did not say leaves it open: only a no from every one is a no. */
export const reportedBy = (houses: (Partial<Record<Kind, boolean>> | null)[]): Partial<Record<Kind, boolean>> =>
  Object.fromEntries(KINDS.map(k => [k, !houses.length || houses.some(h => h?.[k] !== false)]))

export const now = (): Tells => ({ urgent: tells.urgent, look: tells.look, kinds: { ...tells.kinds } })

export async function loadTells(): Promise<Tells> {
  Object.assign(tells, over(await kept<Tells>('tells').catch(() => null)))
  return now()
}

async function ask(h: House, body?: Tells): Promise<Said | null> {
  try {
    const r = await fetch(`${baseOf(h)}/phones/me/tells`, {
      method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${h.token}` },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000), cache: 'no-store',
    })
    return r.ok ? await r.json() : null
  } catch { return null }
}

/** Every house asked what it reports, and one that has not heard the latest choice is handed it. */
export async function settleTells() {
  const mine = await loadTells()
  const houses = state.houses.filter(h => h.push)
  const said = await Promise.all(houses.map(async h => {
    const got = await ask(h)
    return got && !same(over(got.tells), mine) ? (await ask(h, mine)) ?? got : got
  }))
  tells.reported = reportedBy(said.map(s => s?.has ?? null))
  tells.missed = []
}

export async function choose(change: { urgent?: boolean; look?: boolean; kind?: [Kind, boolean] }) {
  if (change.urgent !== undefined) tells.urgent = change.urgent
  if (change.look !== undefined) tells.look = change.look
  if (change.kind) tells.kinds[change.kind[0]] = change.kind[1]
  const mine = now()
  await keep('tells', mine)
  const houses = state.houses.filter(h => h.push)
  const got = await Promise.all(houses.map(h => ask(h, mine)))
  if (same(mine, now())) tells.missed = houses.filter((_, i) => !got[i]).map(h => h.name)
}
