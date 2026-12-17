// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What the cameras saw, as the Cameras tab lays it out (design/camera-recording/, B with C's line, decided
   17 December 2026). The brain says what each moment was ("Somebody at the front door"); this file decides how
   many fit, and the small words around them, so the arrangement can be pinned by app/tests/moments.test.ts. */
import type { Moment, MomentDay } from './api'

export const CARD = 256          // MomentsB: a moment's card, picture 256x144
export const GAP = 20
export const PHONE_ROWS = 3      // MomentsPhoneB: three rows, then the rest as one

/* How many cards a row holds, and whether the last place is the rest. A row never stops a card at its edge. */
export function fit(width: number, n: number): { shown: number; rest: number } {
  const across = Math.max(1, Math.floor((width + GAP) / (CARD + GAP)))
  if (n <= across) return { shown: n, rest: 0 }
  const shown = Math.max(0, across - 1)
  return { shown, rest: n - shown }
}

/* On a phone: three, then a row for the rest, unless one more is all there is. */
export function phoneFit(n: number, open: boolean): { shown: number; rest: number } {
  if (open || n <= PHONE_ROWS + 1) return { shown: n, rest: 0 }
  return { shown: PHONE_ROWS, rest: n - PHONE_ROWS }
}

export const DAYS: { id: MomentDay; label: string }[] = [
  { id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' }, { id: 'week', label: 'This week' }]
const DAY_WORD: Record<MomentDay, string> = { today: 'today', yesterday: 'yesterday', week: 'this week' }

export const heading = (day: MomentDay) => `Seen ${DAY_WORD[day]}`

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
export const times = (n: number) => n === 1 ? 'once' : `${n} times`

/* "8 times, on all three"; "twice, on the Doorbell"; nothing at all says so. */
export function summary(found: Moment[], cameras: string[], names: (id: string) => string): string {
  if (!found.length) return 'Nothing yet'
  const on = [...new Set(found.map(m => m.camera))]
  const where = cameras.length > 1 && on.length === cameras.length
    ? `on all ${NUMBERS[on.length] ?? on.length}`
    : on.length === 1 ? `on the ${names(on[0])}` : `on ${NUMBERS[on.length] ?? on.length}`
  return `${times(found.length)}, ${where}`
}

export function clock(at: number): string {
  return new Date(at * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function daysBefore(at: number, now: number): number {
  const a = new Date(at * 1000), n = new Date(now * 1000)
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return Math.round((midnight(n) - midnight(a)) / 86400000)
}

/* When, as a card says it: "12:42 PM" today, "Yesterday, 8:10 PM", "Monday, 3:10 PM". */
export function stamp(at: number, now: number): string {
  const d = daysBefore(at, now)
  if (d <= 0) return clock(at)
  if (d === 1) return `Yesterday, ${clock(at)}`
  return `${new Date(at * 1000).toLocaleDateString('en-US', { weekday: 'long' })}, ${clock(at)}`
}

/* The line under a card, after New: "12:42 PM · rang the bell". */
export function whenLine(m: Moment, now: number): string {
  return [stamp(m.at, now), m.rang ? 'rang the bell' : '', m.going ? 'still going' : ''].filter(Boolean).join(' · ')
}

export function length(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function ago(at: number, now: number): string {
  const m = Math.round((now - at) / 60)
  if (m < 1) return 'just now'
  if (m === 1) return 'a minute ago'
  if (m < 60) return `${m} minutes ago`
  const h = Math.round(m / 60)
  return h === 1 ? 'an hour ago' : `${h} hours ago`
}

/* The viewer's line under what was seen: "Doorbell · 12:42 PM, 18 minutes ago · rang the bell". */
export function viewerLine(m: Moment, camera: string, now: number): string {
  const today = daysBefore(m.at, now) <= 0
  const when = today ? `${clock(m.at)}, ${ago(m.at, now)}` : stamp(m.at, now)
  return [camera, when, m.rang ? 'rang the bell' : ''].filter(Boolean).join(' · ')
}

/* The last place in the row: "4 more", "today, the first at 6:48 AM", and which cameras they were on. */
export function restCard(rest: Moment[], day: MomentDay, now: number, names: (id: string) => string) {
  const first = rest.reduce((a, m) => (m.at < a.at ? m : a), rest[0])
  const cams = [...new Set(rest.map(m => m.camera))].map(names)
  return {
    count: `${rest.length} more`,
    line: first ? `${DAY_WORD[day]}, the first ${day === 'week' ? `on ${stamp(first.at, now)}` : `at ${clock(first.at)}`}` : '',
    cameras: cams.join(', '),
  }
}

export const restRow = (rest: number, day: MomentDay) => ({ count: `${rest} more`, line: `See all of ${DAY_WORD[day]}` })
