// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Where each wall switch sits in the picture of reach (design/switch-reach/, B): the bridge in the middle and every
   switch as far out as the number of other switches that pass its messages on. A bridge talks to the switches through
   one of them, so the inner ring holds one. The rings are not a floor plan: where a switch sits around its ring means
   nothing, and no line is drawn between switches because they repeat what they hear to everybody. The words and each
   switch's state are the brain's (brain/hub/switch_reach.py); this only places them. */

import { t } from './words'

export type ReachState = 'ok' | 'slow' | 'none' | 'unset' | 'waiting' | 'unknown'
/* Taking out a switch that is gone (design/switch-remove/, B with A's button): the words for removing one from its
   card, what the card says once it is, and every switch that isn't answering as one list. */
export type ReachCard = { title: string; text: string[]; rows: [string, string][]; after?: string; bad?: boolean
  remove?: { button: string; text: string }; removed?: { title: string; text: string[]; button: string } }
export type ReachGone = { title: string; text: string; rows: { switch: string; label: string; since: string }[]
  remove: string; removed: string; back: string; all: { button: string; switches: string[] } | null }
export type ReachSwitch = { switch: string; room: string | null; name: string; state: ReachState; step: number | null; card: ReachCard; hears?: string[]; way?: string[] }
/* Finding which switches hear each other (design/switch-links-ask/, B): offered once, counted while it runs, then one line. */
export type ReachLinks = { offer?: { title: string; text: string[]; button: string }; running?: { title: string; text: string; part: number }; found?: string }
export type Reach = { can: boolean; checking: boolean; tone: 'ok' | 'look' | 'busy'; say: string; checked: string | null; switches: ReachSwitch[]; links?: ReachLinks | null; gone?: ReachGone | null }

export const MAP = { w: 700, h: 560, cx: 350, cy: 270, radii: [86, 158, 230] }
export const HUB = { x: 62, y: 492 }
export const RINGS = [t('switches.ringDirect'), t('switches.ringOne'), t('switches.ringTwo')]
const MORE = t('switches.ringMore')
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

/* What each switch talks through (design/switch-links/, B). At rest only the links that are certain are drawn: the
   hub's Wi-Fi to the bridge, and the bridge's link to its one switch. A switch that is tapped shows the switches it
   hears and one way its messages get to the hub; the rest of the house steps back. Never every line at once. */
export type Line = { kind: 'wifi' | 'own' | 'hears' | 'way'; x1: number; y1: number; x2: number; y2: number }

export function lines(dots: Dot[], picked: string | null): Line[] {
  const at = (id: string) => dots.find((d) => d.s.switch === id)
  const bridge = { x: MAP.cx, y: MAP.cy }
  const join = (kind: Line['kind'], a: { x: number; y: number }, b: { x: number; y: number }): Line => ({ kind, x1: a.x, y1: a.y, x2: b.x, y2: b.y })
  const out: Line[] = [join('wifi', HUB, bridge)]
  const first = dots.find((d) => d.s.step === 0)
  const me = picked ? at(picked) : undefined
  const way = (me?.s.way ?? []).map(at).filter((d): d is Dot => !!d)
  const through = !!me && (me.s.step === 0 || way.length > 0)
  if (first) out.push(join(through ? 'way' : 'own', bridge, first))
  if (!me) return out
  for (const id of me.s.hears ?? []) {
    const d = at(id)
    if (d && d !== way[0]) out.push(join('hears', me, d))
  }
  let from: Dot = me
  for (const d of way) { out.push(join('way', from, d)); from = d }
  return out
}

/** The switches that stay lit while one is tapped: itself and the ones on its way. Nothing steps back at rest. */
export function lit(switches: ReachSwitch[], picked: string | null): Set<string> | null {
  const me = switches.find((s) => s.switch === picked)
  return me ? new Set([me.switch, ...(me.way ?? [])]) : null
}

export const anyLinks = (switches: ReachSwitch[]) => switches.some((s) => s.hears?.length)

/** Outside the rings for two different reasons, and never under one heading: set up and silent, or never set up. */
export function outsiders(switches: ReachSwitch[]): { title: string; switches: ReachSwitch[] }[] {
  const out = switches.filter((s) => s.step === null)
  return [{ title: t('switches.notReaching'), switches: out.filter((s) => s.state !== 'unset') },
    { title: t('switches.notSetUp'), switches: out.filter((s) => s.state === 'unset') }].filter((g) => g.switches.length)
}

export const word = (s: ReachSwitch) =>
  ({ ok: t('switches.answering'), slow: t('switches.notEveryTime'), none: t('switches.noAnswer'), unset: t('switches.notSetUp'), waiting: t('switches.asking'), unknown: t('switches.notHeardYet') })[s.state]
