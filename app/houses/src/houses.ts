// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The houses this phone has joined, and how to reach each one (design/houses/, decided 2 and 3 October).
 *
 * The list is the phone's: in this app's own storage, never on a server -- there is no account, on purpose.
 * Each house is tried on its Wi-Fi first, by the name the house gave for home, and over the internet after,
 * by its own name: the same order the printer app keeps for printers, and the panel keeps for itself.
 *
 * The rules a screen leans on are plain functions here, so tests/houses.test.ts can pin them to the boards.
 */
import { DOORS } from '../../src/channel'
import { reactive } from 'vue'
import { all, put } from './db'
import { handHouses } from './shell'
import { t } from './words'

export type HouseRecord = {
  id: string          // the house's label in the zone: `jordan` of jordan.elyir.app
  name: string        // what this phone calls it (AppName): only this phone sees it
  origin: string      // https://jordan.elyir.app
  lan: string         // the house's name at home, as it last said: 192-168-1-53.jordan.home.elyir.app
  token: string       // this phone's pass for this house
  added: number
  opened: number      // when it was last opened here: where the app opens when no house answers at home
  push?: boolean      // the house holds this phone's notification key (push.ts)
  door?: string       // the hub's own certificate, as the house said it (/phones/me), for the direct connection
}

/** Where a house was found: on its own Wi-Fi, over the internet, there but not letting this phone in from out there, or not at all. */
export type Reach = 'checking' | 'here' | 'away' | 'home-only' | 'offline'

export type Glance = { temp: string; notes: number; first: string }

export type House = HouseRecord & { reach: Reach; glance: Glance | null }

export const state = reactive({ houses: [] as House[], loaded: false })

// ---- the pure parts ----------------------------------------------------------------------------

/** The code as a person typed it: case, spaces and dashes are how it was read, not part of it. */
export const codeOf = (typed: string) => (typed || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** What the move carries in the fragment: /add#h=<house>&c=<code>. */
export function addLink(hash: string): { house: string; code: string } | null {
  const q = new URLSearchParams((hash || '').replace(/^#/, ''))
  const house = (q.get('h') || '').toLowerCase(), code = codeOf(q.get('c') || '')
  return /^[a-z0-9-]{1,30}$/.test(house) && code.length === 8 ? { house, code } : null
}

/* The mock brain on a developer's machine: 8399 unless this browser was told another (`houses:dev`), which is how a
   test suite pointed at a mock on another port keeps the app and the house it frames on the same one. */
function devHouse(): string {
  try { return localStorage.getItem('houses:dev') || 'http://localhost:8399' } catch { return 'http://localhost:8399' }
}

/** Where houses have their names, from where this app is served: houses.<zone> is under the zone itself, and the app's
    own address (design/one-app/, A) is not, so it says. */
const ZONES: Record<string, string> = { 'home.elyir.com': 'elyir.app' }
export const zoneOf = (hostname: string) => ZONES[hostname] ?? hostname.split('.').slice(1).join('.')

/** A house's own origin, from its label and the houses' zone; on a developer's machine, the mock brain. */
export function originOf(label: string, here: { hostname: string; protocol: string }, dev = devHouse()): string {
  if (here.hostname === 'localhost' || here.hostname === '127.0.0.1') return dev
  return `https://${label}.${zoneOf(here.hostname)}`
}

/** Where the pretend house is (design/pretend-in-app/, B): the hub's own site, never a name under elyir.app, which
    are houses' own. On a developer's machine, the mock brain. */
export const pretendAt = (here: { hostname: string }, dev = devHouse()) =>
  here.hostname === 'localhost' || here.hostname === '127.0.0.1' ? dev : 'https://hub.elyir.com/try'


/** B, where you are: the house whose Wi-Fi this phone is on; else the one opened last. */
export function houseToOpen(houses: Pick<House, 'id' | 'reach' | 'opened'>[]): string | null {
  const here = houses.find(h => h.reach === 'here')
  if (here) return here.id
  return [...houses].sort((a, b) => b.opened - a.opened)[0]?.id ?? null
}

/** On an iPhone in Safari, nothing is added: the Home Screen app keeps its own storage (AppSafari). */
export const iphoneSafari = (ua: string, standalone: boolean) => /iPhone|iPad|iPod/.test(ua) && !standalone

export const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true

// ---- talking to a house ------------------------------------------------------------------------

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })

/** The pass a move hands over, for the code the house showed. */
export async function claim(origin: string, code: string): Promise<{ token: string; lan: string | null; home: string }> {
  const r = await fetch(`${origin}/phones/move/claim`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: codeOf(code) }) })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.detail || t('adding.noAnswer'))
  let home = 'Home'
  try { home = (await (await fetch(`${origin}/phones/me`, { headers: bearer(body.token) })).json()).home || home } catch { /* the name is only a suggestion */ }
  return { token: body.token, lan: body.lan ?? null, home }
}

/** What this phone is, for the name a house is asked to add it under: "Jordan's iPhone", or "An iPhone" before a
    name is given -- the panel's own join screen words it the same way. */
export function deviceOf(ua: string, touch = false): string {
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) return 'iPad'
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? t('adding.deviceAndroidPhone') : t('adding.deviceAndroidTablet')
  return t('adding.devicePhone')
}
export const phoneName = (who: string, device: string) =>
  who.trim() ? t('adding.phoneOwned', { who: who.trim(), device }) : t(/^[AEIOU]/i.test(device) ? 'adding.phoneAn' : 'adding.phoneA', { device })

/** Where to ask a house from (design/houses-code/, B): its name at home, which it tells anybody, because asking to
    join is refused through the internet. A house that has no name at home yet can't be asked from the app. On a
    developer's machine the mock brain is home. */
export async function askingAt(origin: string, here: { hostname: string }): Promise<string | null> {
  if (here.hostname === 'localhost' || here.hostname === '127.0.0.1') return origin
  try {
    const r = await fetch(`${origin}/phones/here`, { cache: 'no-store', signal: AbortSignal.timeout(6000) })
    const lan = r.ok ? (await r.json()).lan : null
    return typeof lan === 'string' && lan ? `https://${lan}` : null
  } catch { return null }
}

export type Asked = { id?: string; state?: 'allowed' | 'waiting' | 'gone'; token?: string; lan?: string | null }

/** Ask the house to add this phone. A house with no passcode answers at once with the pass (state "allowed"). */
export async function askToJoin(base: string, name: string): Promise<Asked> {
  const r = await fetch(`${base}/phones/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, kind: 'phone' }) })
  const body = await r.json().catch(() => ({}))
  if (r.status === 403) throw new Error(t('adding.askFromWifi'))
  if (!r.ok) throw new Error(body.detail || t('adding.noAnswer'))
  return body
}

/** Whether the house has answered: waiting, allowed with the pass, or gone (not now, or nobody answered in time). */
export async function askState(base: string, id: string): Promise<Asked> {
  const r = await fetch(`${base}/phones/claim/${encodeURIComponent(id)}`, { cache: 'no-store' })
  if (!r.ok) return { state: 'waiting' }
  return r.json()
}

/** Stop asking: the ask comes off every screen in the house at once. */
export async function stopAsking(base: string, id: string) {
  try { await fetch(`${base}/phones/claim/${encodeURIComponent(id)}`, { method: 'DELETE' }) } catch { /* it fades on its own */ }
}

/** Which named houses are on the same Wi-Fi as this phone (AppFirst). The relay (nearby.elyir.app) knows only
    which names log in from this phone's address, and a printer has a name there too, so each name is asked
    whether it is a house: a hub answers /alive with its build, to this app, and a printer answers with its page
    or not at all. Found 3 October, when the list on the maker's own Wi-Fi was one house and three printers.
    A hub too old to answer this app is left out as well -- it could not be added from here anyway. */
export async function nearby(here: { hostname: string }): Promise<string[]> {
  /* on a developer's machine there is no relay: a test names the houses "on this Wi-Fi" itself */
  if (here.hostname === 'localhost') { try { return JSON.parse(localStorage.getItem('houses:near') || '[]') } catch { return [] } }
  const zone = zoneOf(here.hostname)
  let names: string[]
  try {
    const r = await fetch(`https://nearby.${zone}/nearby`, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    names = ((await r.json()).names ?? []).filter((n: unknown) => typeof n === 'string')
  } catch { return [] }
  const houses = await Promise.all(names.map(n => isHouse(`https://${n}.${zone}`)))
  return names.filter((_, i) => houses[i])
}

/** Whether the name answers like a hub: /alive, from this app, as JSON with the build in it. */
export async function isHouse(origin: string): Promise<boolean> {
  try {
    const r = await fetch(`${origin}/alive`, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    if (!r.ok || !(r.headers.get('content-type') || '').includes('application/json')) return false
    const body = await r.json()
    return body?.ok === true && typeof body.version === 'string'
  } catch { return false }
}

/* The direct connection (docs/away-direct.md) is tried on one phone before every house moves to it: `?channel=next`
   turns it on against the door at api-next, `?channel=on` against the real one, `?channel=off` turns it off. */
const CHANNEL = 'houses:channel'
const CHANNELS: Record<string, string> = { next: DOORS[1], on: DOORS[0] }
export function chooseChannel(asked: string | null) {
  if (asked === null) return
  try { CHANNELS[asked] ? localStorage.setItem(CHANNEL, CHANNELS[asked]) : localStorage.removeItem(CHANNEL) } catch { /* nothing kept */ }
}
export function channelAt(): string {
  try { const v = localStorage.getItem(CHANNEL) || ''; return DOORS.includes(v) ? v : '' } catch { return '' }
}
/** What the panel is told about reaching this house directly, or nothing while it isn't being tried here. */
export function channelFor(h: Pick<HouseRecord, 'id' | 'door'>): { house: string; api: string; fingerprint: string | null } | null {
  const api = channelAt()
  return api ? { house: h.id, api, fingerprint: h.door || null } : null
}

/** Where a house can be reached from here, and how it answers: its Wi-Fi name for a second and a half, then its own name. */
export async function reach(h: House): Promise<{ reach: Reach; base: string }> {
  if (h.lan) {
    try {
      const r = await fetch(`https://${h.lan}/alive`, { signal: AbortSignal.timeout(1500), cache: 'no-store' })
      if (r.ok) return { reach: 'here', base: `https://${h.lan}` }
    } catch { /* not on that Wi-Fi, or the router keeps private answers back */ }
  }
  try {
    const r = await fetch(`${h.origin}/phones/me`, { headers: bearer(h.token), signal: AbortSignal.timeout(8000), cache: 'no-store' })
    if (r.status === 403) return { reach: 'home-only', base: h.origin }
    if (r.ok) {
      const me = await r.json()
      const door = typeof me.door === 'string' ? me.door : ''
      if ((me.lan && me.lan !== h.lan) || (door && door !== h.door)) { h.lan = me.lan || h.lan; h.door = door || h.door; await save(h) }
      return { reach: 'away', base: h.origin }
    }
  } catch { /* nobody answered */ }
  return { reach: 'offline', base: h.origin }
}

/** Where to ask a house something: its Wi-Fi name when this phone is on it, else its own name. */
export const baseOf = (h: Pick<House, 'reach' | 'lan' | 'origin'>) => (h.reach === 'here' && h.lan ? `https://${h.lan}` : h.origin)

/** One line of how a house is, for Houses (HereB-sheet): its weather, and anything that needs somebody. */
export async function glance(h: House, base: string): Promise<Glance | null> {
  try {
    const [amb, health] = await Promise.all([
      fetch(`${base}/ambient`, { headers: bearer(h.token), signal: AbortSignal.timeout(6000) }).then(r => r.ok ? r.json() : null),
      fetch(`${base}/health`, { headers: bearer(h.token), signal: AbortSignal.timeout(6000) }).then(r => r.ok ? r.json() : null),
    ])
    const t = amb?.weather?.temperature
    const notes = health?.notes ?? []
    return { temp: typeof t === 'number' ? `${Math.round(t)}°` : '', notes: notes.length, first: notes[0]?.band || notes[0]?.text || '' }
  } catch { return null }
}

// ---- the list ----------------------------------------------------------------------------------

function record(h: HouseRecord): HouseRecord {
  const { id, name, origin, lan, token, added, opened, push, door } = h
  return { id, name, origin, lan, token, added, opened, push, door }
}

export async function save(h: HouseRecord) { await put(record(h)); handHouses(state.houses) }

export async function load() {
  const got = await all<HouseRecord>()
  state.houses = got.map(h => ({ ...h, reach: 'checking' as Reach, glance: null }))
  state.loaded = true
  handHouses(state.houses)
}

export async function add(h: HouseRecord) {
  await put(record(h))
  const i = state.houses.findIndex(x => x.id === h.id)
  const live: House = { ...h, reach: 'checking', glance: null }
  if (i >= 0) state.houses[i] = live
  else state.houses.push(live)
  handHouses(state.houses)
}
