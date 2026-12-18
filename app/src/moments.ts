// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What the cameras saw, as the Cameras tab lays it out (design/camera-recording/, B with C's line, decided
   17 December 2026). The brain says what each moment was ("Someone at the front door"); this file decides how
   many fit, and the small words around them, so the arrangement can be pinned by app/tests/moments.test.ts. */
import type { Moment, MomentDay } from './api'
import { t } from './words'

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
  { id: 'today', label: t('cameras.dayToday') }, { id: 'yesterday', label: t('cameras.dayYesterday') }, { id: 'week', label: t('cameras.dayWeek') }]
const dayWord = (day: MomentDay) => day === 'today' ? t('cameras.dayWordToday') : day === 'yesterday' ? t('cameras.dayWordYesterday') : t('cameras.dayWordWeek')

export const heading = (day: MomentDay) => day === 'today' ? t('cameras.headingToday') : day === 'yesterday' ? t('cameras.headingYesterday') : t('cameras.headingWeek')

export const times = (n: number) => t('cameras.times', { n })

/* On a phone the heading carries the count: "Seen today · 8 times". */
export const headingCount = (day: MomentDay, n: number) => n ? t('cameras.headingCount', { heading: heading(day), times: times(n) }) : heading(day)

/* "8 times, on all 3 cameras"; "twice, on the Doorbell"; nothing at all says so. */
export function summary(found: Moment[], cameras: string[], names: (id: string) => string): string {
  if (!found.length) return t('cameras.nothingYet')
  const on = [...new Set(found.map(m => m.camera))]
  const where = cameras.length > 1 && on.length === cameras.length
    ? t('cameras.onAll', { n: on.length })
    : on.length === 1 ? t('cameras.onOne', { name: names(on[0]) }) : t('cameras.onSome', { n: on.length })
  return t('cameras.summary', { times: times(found.length), where })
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
  if (d === 1) return t('cameras.stampYesterday', { time: clock(at) })
  return t('cameras.stampDay', { day: new Date(at * 1000).toLocaleDateString('en-US', { weekday: 'long' }), time: clock(at) })
}

/* The line under a card, after New: "12:42 PM · rang the bell". */
export function whenLine(m: Moment, now: number): string {
  return [stamp(m.at, now), m.rang ? t('cameras.rang') : '', m.going ? t('cameras.going') : ''].filter(Boolean).join(' · ')
}

export function length(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function ago(at: number, now: number): string {
  const m = Math.round((now - at) / 60)
  if (m < 1) return t('cameras.agoNow')
  if (m < 60) return t('cameras.agoMinutes', { n: m })
  return t('cameras.agoHours', { n: Math.round(m / 60) })
}

/* The viewer's line under what was seen: "Doorbell · 12:42 PM, 18 minutes ago · rang the bell". */
export function viewerLine(m: Moment, camera: string, now: number): string {
  const today = daysBefore(m.at, now) <= 0
  const when = today ? t('cameras.viewerWhen', { time: clock(m.at), ago: ago(m.at, now) }) : stamp(m.at, now)
  return [camera, when, m.rang ? t('cameras.rang') : ''].filter(Boolean).join(' · ')
}

/* The last place in the row: "4 more", "today, the first at 6:48 AM", and which cameras they were on. */
export function restCard(rest: Moment[], day: MomentDay, now: number, names: (id: string) => string) {
  const first = rest.reduce((a, m) => (m.at < a.at ? m : a), rest[0])
  const cams = [...new Set(rest.map(m => m.camera))].map(names)
  return {
    count: t('cameras.restCount', { n: rest.length }),
    line: !first ? '' : day === 'week'
      ? t('cameras.restFirstOn', { day: dayWord(day), when: stamp(first.at, now) })
      : t('cameras.restFirstAt', { day: dayWord(day), time: clock(first.at) }),
    cameras: cams.join(', '),
  }
}

export const restRow = (rest: number, day: MomentDay) => ({ count: t('cameras.restCount', { n: rest }), line: t('cameras.seeAllOf', { day: dayWord(day) }) })
