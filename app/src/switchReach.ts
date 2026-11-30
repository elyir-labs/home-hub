// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Where each wall switch sits in the picture of reach (design/switch-reach/, B): the bridge in the middle and every
   switch as far out as the number of other switches that pass its messages on. A bridge talks to the switches through
   one of them, so the inner ring holds one. The rings are not a floor plan: where a switch sits around its ring means
   nothing, and no line is drawn between switches because they repeat what they hear to everybody. The words and each
   switch's state are the brain's (brain/hub/switch_reach.py); this only places them. */

export type ReachState = 'ok' | 'slow' | 'none' | 'unset' | 'waiting' | 'unknown'
export type ReachCard = { title: string; text: string[]; rows: [string, string][]; after?: string; bad?: boolean }
export type ReachSwitch = { switch: string; room: string | null; name: string; state: ReachState; step: number | null; card: ReachCard }
export type Reach = { can: boolean; checking: boolean; tone: 'ok' | 'look' | 'busy'; say: string; checked: string | null; switches: ReachSwitch[] }

export const MAP = { w: 700, h: 560, cx: 350, cy: 270, radii: [86, 158, 230] }
export const RINGS = ['The bridge talks to it directly', 'One switch passes it on', 'Two switches pass it on']
const MORE = 'Two or more switches pass it on'
const STARTS = [-150, -95, -35]      // where each ring's first switch sits, so the labels of neighboring rings miss each other
const OUTSIDE = { x: 640, y: 520, gap: 46, most: 4 }

export type Side = 'start' | 'end' | 'above' | 'below'
export type Dot = { s: ReachSwitch; x: number; y: number; side: Side }

/** A switch three or more away still sits on the outer ring, and the ring's name says so. */
export const ringOf = (s: ReachSwitch) => (s.step === null ? null : Math.min(s.step, MAP.radii.length - 1))
const outside = (s: ReachSwitch) => ringOf(s) === null

export function ringTitles(switches: ReachSwitch[]): string[] {
  const deep = switches.some((s) => (s.step ?? 0) >= MAP.radii.length)
  return RINGS.map((t, i) => (deep && i === RINGS.length - 1 ? MORE : t))
}

export function sideAt(deg: number): Side {
  const c = Math.cos((deg * Math.PI) / 180), up = Math.sin((deg * Math.PI) / 180) < 0
  return c > 0.3 ? 'start' : c < -0.3 ? 'end' : up ? 'above' : 'below'
}

/** Every switch on its ring, spread evenly; the ones with no ring wait outside, bottom right, the first few of them. */
export function place(switches: ReachSwitch[]): Dot[] {
  const out: Dot[] = []
  MAP.radii.forEach((r, ring) => {
    const on = switches.filter((s) => ringOf(s) === ring)
    on.forEach((s, i) => {
      const deg = STARTS[ring] + (i * 360) / on.length
      const a = (deg * Math.PI) / 180
      out.push({ s, x: MAP.cx + r * Math.cos(a), y: MAP.cy + r * Math.sin(a), side: sideAt(deg) })
    })
  })
  switches.filter(outside).slice(0, OUTSIDE.most).forEach((s, i) =>
    out.push({ s, x: OUTSIDE.x, y: OUTSIDE.y - i * OUTSIDE.gap, side: 'end' }))
  return out
}

export function labelAt(d: Dot): { x: number; y: number; anchor: 'start' | 'end' | 'middle' } {
  return d.side === 'start' ? { x: d.x + 22, y: d.y - 2, anchor: 'start' } : d.side === 'end' ? { x: d.x - 22, y: d.y - 2, anchor: 'end' }
    : d.side === 'above' ? { x: d.x, y: d.y - 32, anchor: 'middle' } : { x: d.x, y: d.y + 26, anchor: 'middle' }
}

/** The rings as a list, for the key beside the picture and for a phone, where the list is the picture. */
export function groups(switches: ReachSwitch[]): { title: string; ring: number; switches: ReachSwitch[] }[] {
  const titles = ringTitles(switches)
  return titles.map((title, ring) => ({ title, ring, switches: switches.filter((s) => ringOf(s) === ring) }))
}

/** The card on show: the switch somebody tapped, or else the first one that is not reaching the hub. */
export function shown(switches: ReachSwitch[], picked: string | null): ReachSwitch | null {
  return switches.find((s) => s.switch === picked) ?? switches.find((s) => s.state === 'none') ?? null
}

/** Outside the rings for two different reasons, and never under one heading: set up and silent, or never set up. */
export function outsiders(switches: ReachSwitch[]): { title: string; switches: ReachSwitch[] }[] {
  const out = switches.filter((s) => s.step === null)
  return [{ title: 'Not reaching the hub', switches: out.filter((s) => s.state !== 'unset') },
    { title: 'Not set up yet', switches: out.filter((s) => s.state === 'unset') }].filter((g) => g.switches.length)
}

export const word = (s: ReachSwitch) =>
  ({ ok: 'Answering', slow: 'Not every time', none: 'No answer', unset: 'Not set up yet', waiting: 'Asking', unknown: 'Not heard yet' })[s.state]
