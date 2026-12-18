// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What a plug draws, and the most it may draw before it cuts out (design/plug-power/: C for what it draws, A
   for its limit). The card says Using only while the plug is working, so a heater left running finds somebody
   and a lamp or a sleeping charger still just says On. Whether it is working is the brain's (hub/meter.py). */
import type { Device, Held } from './api'
import { locale } from './lang'
import { t } from './words'

export const LIMITS = [0, 1200, 1800] as const

const num = (n: number, digits = 0) => n.toLocaleString(locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits })

export const metered = (d: Device) => !!d.attrs.metered
export const working = (d: Device) => d.state === 'on' && !!d.attrs.working && d.attrs.watts != null

export const watts = (w: number) => t('devices.plugWatts', { n: num(Math.round(w)) })
/* the card's short form: a heater is 1.2 kW, a fridge running is 140 W */
export const shortWatts = (w: number) => w >= 1000 ? t('devices.plugKilowatts', { n: num(w / 1000, 1) }) : watts(w)

/* A sentence with one bold amount in it, split around the amount so the template can bold it. */
export type Said = { before: string; amount: string; after: string }
function around(key: Parameters<typeof t>[0], amount: string, more: Record<string, string> = {}): Said {
  const [before, after = ''] = t(key, { ...more, amount: '\u0000' }).split('\u0000')
  return { before, amount, after }
}

export function tileUsing(d: Device): Said | null {
  return working(d) ? around('devices.plugUsing', shortWatts(d.attrs.watts)) : null
}

export function paneUsing(d: Device): Said | null {
  if (!working(d)) return null
  const since = d.attrs.working_since
  if (!since) return around('devices.plugUsingNow', watts(d.attrs.watts))
  const time = new Date(since * 1000).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  return around('devices.plugUsingSince', watts(d.attrs.watts), { time })
}

export function totals(d: Device): Said[] {
  const out: Said[] = []
  const kwh = (v: number) => t('devices.plugKwh', { n: num(v, v < 10 ? 1 : 0) })
  if (d.attrs.today_kwh != null) out.push(around('devices.plugToday', kwh(d.attrs.today_kwh)))
  if (d.attrs.month_kwh != null) out.push(around('devices.plugMonth', kwh(d.attrs.month_kwh)))
  return out
}

/* The quiet line under the name: only on a plug that can cut out at all. */
export const hasLimit = (d: Device) => typeof d.attrs.cuts_out === 'number'
export function limitSay(d: Device): string | null {
  if (!hasLimit(d)) return null
  return d.attrs.cuts_out ? t('devices.cutsOutAbove', { watts: watts(d.attrs.cuts_out) }) : t('devices.neverCutsOut')
}
export const limitWord = (w: number) => w ? watts(w) : t('devices.limitNever')
/* a limit set by hand that is not one of the three is still shown as chosen, beside them */
export const limitChoices = (d: Device): number[] =>
  hasLimit(d) && !(LIMITS as readonly number[]).includes(d.attrs.cuts_out) ? [...LIMITS, d.attrs.cuts_out].sort((a, b) => a - b) : [...LIMITS]

/* Today hour by hour: the hours so far, the one under way, and the rest as stubs. Heights are of the tallest. */
export type Bar = { hour: number; height: number; when: 'past' | 'now' | 'later' }
export function dayBars(hours: (number | null)[], nowHour: number): Bar[] {
  const top = Math.max(0, ...hours.slice(0, nowHour + 1).map(h => h ?? 0))
  return hours.map((h, hour) => ({
    hour,
    when: hour < nowHour ? 'past' : hour === nowHour ? 'now' : 'later',
    height: hour > nowHour || !top || !h ? 0 : h / top,
  }))
}

/* design/plug-cutout/, A in amber: a plug that cut out is held, as a strip the controller keeps dark is, until
   somebody presses its button. Whether it did is the brain's (hub/meter.py, Cuts). */
export const cutOut = (d?: Device | null) => !!d && d.state !== 'on' && d.attrs.cut_at != null
const together = (s: string) => s.replace(' ', '\u00a0')
export function cutHeld(d?: Device | null): Held | null {
  if (!d || !cutOut(d)) return null
  const time = new Date(d.attrs.cut_at * 1000).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  const text = d.attrs.cut_watts != null && d.attrs.cuts_out
    ? t('devices.plugCutWhat', { time, watts: together(watts(d.attrs.cut_watts)), limit: together(watts(d.attrs.cuts_out)) })
    : ''
  return { held: 'cut', state: t('devices.plugCutOut'), text, next: t('devices.plugCutStep'), after: t('devices.plugCutAgain') }
}
