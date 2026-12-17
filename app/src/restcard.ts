// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The card at the end of the wall's Home row: what is still on that did not fit (design/more-on/, A,
 * chosen 12 December 2026). It was a list of names, the one card on Home you could read and not touch.
 * Now each thing is a small switch, the big card at a third of the size: its kind lit as strongly as it
 * is on, its name, its room, and the same level bar. A tap does what the big card's tap does for the
 * simple things and opens the pane for everything else, and a place that cannot hold everyone says how
 * many more and opens Rooms.
 */
import type { Device } from './api'
import { cap, isActive, isDead, PASSIVE } from './store'
import { t } from './words'

/* As drawn: 130px is the narrowest a chip keeps a name on two lines, 58px the shortest that holds the
   name, the room and the bar. The card's own size decides how many places it has. */
export const CHIP_W = 130, CHIP_H = 58, CHIP_GAP = 8

export function chipPlaces(width: number, height: number): { across: number; rows: number } {
  const fit = (room: number, size: number) => Math.max(1, Math.floor((room + CHIP_GAP) / (size + CHIP_GAP)))
  return { across: fit(width, CHIP_W), rows: fit(height, CHIP_H) }
}

/** As many as fit in the row's own order; when they do not all fit, the last place is the rest. */
export function chipFit<T>(left: T[], places: number): { shown: T[]; more: T[] } {
  if (left.length <= places) return { shown: left, more: [] }
  const n = Math.max(0, places - 1)
  return { shown: left.slice(0, n), more: left.slice(n) }
}

/* Only the things whose tap is one plain step. A lock, a garage door, an alarm, a speaker, a robot, a
   charger: the chip is too small to carry the second tap or the controls those need, so it opens the
   thing's pane rather than guessing. */
const SIMPLE = new Set(['light', 'switch', 'fan', 'appliance'])
export function chipAct(d: Device): [action: string, state: string] | null {
  if (isDead(d) || PASSIVE.has(cap(d))) return null
  const k = cap(d)
  if (k === 'cover' && d.attrs.device_class !== 'garage') return d.state === 'open' ? ['close', 'closed'] : ['open', 'open']
  if (SIMPLE.has(k)) return d.state === 'on' ? ['off', 'off'] : ['on', 'on']
  return null
}

/** How far on, 0 to 1, for the bar; null for a thing that is only on or off. */
export function chipLevel(d: Device): number | null {
  if (!isActive(d)) return null
  const k = cap(d), a = d.attrs
  if (k === 'light' && a.brightness != null) return a.brightness / 255
  if (k === 'cover' && a.current_position != null) return a.current_position / 100
  if (k === 'fan' && a.percentage) return a.percentage / 100
  return null
}

/** A light glows in the lamp's color; anything else that is on wears the quieter green. */
export const chipLook = (d: Device): 'lit' | 'run' | '' => !isActive(d) ? '' : cap(d) === 'light' ? 'lit' : 'run'

export function restHead(left: Device[]): string {
  const on = left.filter(isActive).length
  return on ? t('home.restMoreOn', { n: on }) : t('home.restAllOff')
}
