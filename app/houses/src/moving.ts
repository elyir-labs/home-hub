// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Elyir Home at its own address, home.elyir.com (design/home-move/, A, decided 22 December 2026).
 *
 * The same app is still served at houses.elyir.app, because an iPhone keeps a Home Screen app's houses with the address
 * it was added from and nothing can move them: there, and inside the store app, nothing changes. A browser tab at the
 * old address goes to the new one instead. A browser keeps its houses per address too, so the tab asks each house for a
 * one-time code for this phone and carries the codes, never the passes, in the new address's fragment; home.elyir.com
 * trades each code for a pass of the same phone and the old pass keeps working. If any house can't give a code (not
 * answering, or a hub too old to know how), the tab stays where it is and tries again next time it is opened.
 */
import { add, originOf, reach, type House, type HouseRecord } from './houses'

export const HOME = 'https://home.elyir.com'
export const OLD_HOST = 'houses.elyir.app'

/** Only a browser tab at the old address moves. A Home Screen app or the store app is left where it is. */
export const moves = (hostname: string, standalone: boolean, inShell: boolean) => hostname === OLD_HOST && !standalone && !inShell

export type Carried = { id: string; name: string; code: string }

const b64url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))

export const carryHash = (houses: Carried[]) => `#carry=${b64url(JSON.stringify(houses))}`

/** What a tab carried here, or null: each house's label, what this phone calls it, and its code. */
export function carriedFrom(hash: string): Carried[] | null {
  const raw = new URLSearchParams((hash || '').replace(/^#/, '')).get('carry')
  if (!raw) return null
  try {
    const got = JSON.parse(unb64url(raw))
    if (!Array.isArray(got)) return null
    const ok = got.filter((c: any) => typeof c?.id === 'string' && /^[a-z0-9-]{1,30}$/.test(c.id) && typeof c?.code === 'string' &&
      /^[A-Z0-9]{8}$/.test(c.code) && typeof c?.name === 'string').map((c: any) => ({ id: c.id, name: c.name.slice(0, 40), code: c.code }))
    return ok.length ? ok : null
  } catch { return null }
}

/** A code from every house, or null when any of them can't give one. */
export async function carryAll(houses: HouseRecord[]): Promise<Carried[] | null> {
  const got = await Promise.all(houses.map(async h => {
    try {
      const { base } = await reach({ ...h, reach: 'checking', glance: null } as House)
      const r = await fetch(`${base}/phones/me/carry`, { method: 'POST', headers: { Authorization: `Bearer ${h.token}` }, signal: AbortSignal.timeout(8000) })
      const code = r.ok ? (await r.json()).code : null
      return typeof code === 'string' && code ? { id: h.id, name: h.name, code } : null
    } catch { return null }
  }))
  return got.every(Boolean) ? (got as Carried[]) : null
}

/** At the old address in a browser tab: where to go, or null to stay. A tab with no houses goes as it is, so a link
    a hub gave out before it knew the new address still lands where it meant to. */
export async function leaving(houses: HouseRecord[], at: { pathname: string; search: string; hash: string }): Promise<string | null> {
  if (!houses.length) return HOME + at.pathname + at.search + at.hash
  const carried = await carryAll(houses)
  return carried ? `${HOME}/${carryHash(carried)}` : null
}

/** At the new address: take in the houses a tab carried here. Returns how many came. */
export async function arriving(carried: Carried[], here: { hostname: string; protocol: string },
                               claim: (origin: string, code: string) => Promise<{ token: string; lan: string | null }>): Promise<number> {
  let came = 0
  for (const c of carried) {
    const origin = originOf(c.id, here)
    try {
      const got = await claim(origin, c.code)
      await add({ id: c.id, name: c.name, origin, lan: got.lan ?? '', token: got.token, added: Date.now(), opened: 0 })
      came++
    } catch { /* that house can be added again with Add a house */ }
  }
  return came
}
