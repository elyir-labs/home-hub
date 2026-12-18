// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* One routine, read back as a sentence somebody can change by tapping its words (design/routines/, all three
   together). However a routine is made -- said in the command box, built under New routine, or set on a lamp's
   own pane -- it ends on the same card, and everything the card needs to read or change one lives here. No
   model: the sentence is built from the rule, and every choice writes the rule the brain already runs. */
import { reactive } from 'vue'
import { outcomesOf, roomsOf, type Device, type Outcome, type Routine } from './api'
import { store, deviceById, cap, LABELS, visibleRooms } from './store'
import { dur } from './why'
import { nextSun } from './upcoming'
import { locale } from './lang'
import { t } from './words'

export const CLOCKS = ['time', 'sun', 'bedtime'] as const
export const isClock = (w: Record<string, any> | undefined) => !!w && CLOCKS.some(k => k in w)
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri']
const WEEKEND = ['sat', 'sun']
export const UNDO: Record<string, string> = { on: 'off', off: 'on', open: 'close', close: 'open', lock: 'unlock', unlock: 'lock' }

/* ---------- moments ---------- */
const hhmm = (s: string) => { const [h, m] = String(s).split(':').map(Number); return (h || 0) * 60 + (m || 0) }
export const asHHMM = (min: number) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
/** "6:00 PM", always with its minutes, so a time on the card never changes shape when it is stepped. */
export function timeWord(at: string | number): string {
  const m = typeof at === 'number' ? at : hhmm(at)
  const d = new Date(2026, 0, 1, Math.floor(m / 60) % 24, m % 60)
  return d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
}
/** When a clock moment falls on `day`, in minutes from that day's midnight; null for the sun without a location. */
export function minuteOf(w: Record<string, any> | undefined, day: Date): number | null {
  if (!w) return null
  const off = (Number(w.offset) || 0) / 60
  if ('time' in w) return hhmm(w.time) + off
  if ('bedtime' in w) return hhmm(store.bedtime.at) + off
  if ('sun' in w) {
    const midnight = new Date(day); midnight.setHours(0, 0, 0, 0)
    const s = nextSun(midnight, w.sun === 'rise'); if (!s) return null
    return (s.getTime() - midnight.getTime()) / 60000 + off
  }
  return null
}
/** A moment as words: "6:00 PM", "sunset", "30 minutes before sunset", "bedtime". */
export function momentWord(w: Record<string, any>): string {
  if ('time' in w) return timeWord(w.time)
  if ('bedtime' in w) return t('routines.momentBedtime')
  if ('sun' in w) {
    const sun = w.sun === 'rise' ? t('routines.momentSunrise') : t('routines.momentSunset')
    const o = Number(w.offset) || 0
    return o ? t(o < 0 ? 'routines.momentBefore' : 'routines.momentAfter', { dur: dur(Math.abs(o)), sun }) : sun
  }
  return ''
}
/** How a routine starts, as the words after its outcome: "at 6:00 PM", "when someone comes home". */
export function startWords(w: Record<string, any>): string {
  if ('time' in w || 'bedtime' in w) return t('routines.startAt', { moment: momentWord(w) })
  if ('sun' in w) return Number(w.offset) ? momentWord(w) : t('routines.startAt', { moment: momentWord(w) })
  if ('presence' in w) return w.presence === 'nobody' ? t('routines.startNobody') : t('routines.startSomebody')
  if ('motion' in w) return t('routines.startMotion')
  if ('device' in w) {
    const name = deviceById(w.device)?.name ?? t('routines.aDoor')
    return w.for ? t('routines.startLeftOpen', { door: name, dur: dur(w.for) }) : t('routines.startOpens', { door: name })
  }
  if ('idle' in w) return t('routines.startIdle', { dur: dur(w.idle) })
  return ''
}
/** What the routine does, as the sentence's first word: "On", "Movie", "Locked", "Tells you". */
export function doesWord(o: Outcome | undefined): string {
  if (!o) return ''
  if ('notify' in o) return t('routines.doesNote')
  if ('intent' in o) return LABELS[o.intent] ?? o.intent
  const a = o.action ?? o.light
  if (a === 'on' || a === 'set') return t('routines.doesOn')
  if (a === 'off') return t('routines.doesOff')
  if (a === 'lock') return t('routines.doesLocked')
  if (a === 'unlock') return t('routines.doesUnlocked')
  if (a === 'open') return t('routines.doesOpen')
  if (a === 'close') return t('routines.doesClosed')
  return t('routines.doesOn')
}
/** The end: "off at bedtime", "for 1 hour", or '' for a routine that has none. */
export function endWords(r: Routine): string {
  const u = r.until; if (!u) return ''
  if ('for' in u) return t('routines.endFor', { dur: dur(u.for) })
  const after = (Array.isArray(r.after) ? r.after : r.after ? [r.after] : [])[0]
  return t('routines.endAt', { does: doesWord(after).toLowerCase(), moment: momentWord(u) })
}

/* ---------- days ---------- */
export type Days = 'every' | 'weekdays' | 'weekends' | 'once' | 'some'
export function daysOf(r: Routine): Days {
  if (r.once) return 'once'
  const c = (r.if ?? []).find(x => Array.isArray(x) && x[0] === 'weekday')
  if (!c) return 'every'
  const v = [...(c[2] as string[])].sort().join()
  if (v === [...WEEKDAYS].sort().join()) return 'weekdays'
  if (v === [...WEEKEND].sort().join()) return 'weekends'
  return 'some'
}
/** The day a routine said just once happens: today if its start is still to come, otherwise tomorrow. */
export function onceDay(r: Routine, now = new Date()): string {
  const m = minuteOf(r.when, now)
  const day = new Date(now)
  if (m != null && m <= now.getHours() * 60 + now.getMinutes()) day.setDate(day.getDate() + 1)
  return isoDay(day)
}
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export function daysWord(r: Routine, now = new Date()): string {
  const d = daysOf(r)
  if (d === 'once') {
    const today = isoDay(now), tom = new Date(now); tom.setDate(tom.getDate() + 1)
    const m = minuteOf(r.when, now) ?? 0
    if (r.once === today) return m >= 17 * 60 ? t('routines.daysTonight') : t('routines.daysToday')
    if (r.once === isoDay(tom)) return t('routines.daysTomorrow')
    return t('routines.daysOn', { day: new Date(`${r.once}T12:00`).toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' }) })
  }
  if (d === 'weekdays') return t('routines.daysWeekdays')
  if (d === 'weekends') return t('routines.daysWeekends')
  if (d === 'some') return t('routines.daysSome')
  return t('routines.daysEvery')
}
export function withDays(r: Routine, d: Exclude<Days, 'some'>, now = new Date()): Routine {
  const rest = (r.if ?? []).filter(x => !(Array.isArray(x) && x[0] === 'weekday'))
  const out: Routine = { ...r, if: rest }
  delete out.once
  if (d === 'weekdays') out.if = [...rest, ['weekday', 'in', WEEKDAYS]]
  if (d === 'weekends') out.if = [...rest, ['weekday', 'in', WEEKEND]]
  if (d === 'once') out.once = onceDay(out, now)
  return out
}

/* ---------- only if ---------- */
export const ONLY = {
  dark: ['sun', 'below', 0],
  somebody: ['presence', 'is', 'somebody'],
  nobody: ['presence', 'is', 'nobody'],
} as const
export type Only = keyof typeof ONLY
const same = (a: any[], b: readonly any[]) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
export const hasOnly = (r: Routine, k: Only) => (r.if ?? []).some(c => Array.isArray(c) && same(c, ONLY[k]))
export function toggleOnly(r: Routine, k: Only): Routine {
  let rest = (r.if ?? []).filter(c => !(Array.isArray(c) && same(c, ONLY[k])))
  if (!hasOnly(r, k)) {
    if (k !== 'dark') rest = rest.filter(c => !(Array.isArray(c) && c[0] === 'presence'))
    rest = [...rest, [...ONLY[k]]]
  }
  return { ...r, if: rest }
}
export function onlyWords(r: Routine): string {
  const bits: string[] = []
  if (hasOnly(r, 'dark')) bits.push(t('routines.onlyDarkWord'))
  if (hasOnly(r, 'somebody')) bits.push(t('routines.onlySomebodyWord'))
  if (hasOnly(r, 'nobody')) bits.push(t('routines.onlyNobodyWord'))
  return bits.length ? t('routines.onlyLine', { what: bits.join(t('routines.onlyJoin')) }) : ''
}

/* ---------- the sentence ---------- */
/** The card's sentence in parts, so the parts that can change are drawn as words to tap. */
export type Part = { text: string; pick?: 'does' | 'start' | 'end' | 'days' | 'only' }
export function sentence(r: Routine, now = new Date()): Part[] {
  const first = outcomesOf(r)[0]
  const parts: Part[] = [{ text: doesWord(first), pick: first && 'device' in first && UNDO[first.action] ? 'does' : undefined }, { text: ' ' }, { text: startWords(r.when), pick: 'start' }]
  const end = endWords(r)
  if (end) parts.push({ text: ', ' }, { text: end, pick: 'end' })
  if (isClock(r.when) || r.once || daysOf(r) !== 'every') parts.push({ text: ', ' }, { text: daysWord(r, now), pick: 'days' })
  const only = onlyWords(r)
  if (only) parts.push({ text: ', ' }, { text: only, pick: 'only' })
  parts.push({ text: '.' })
  return parts
}
export const sentenceText = (r: Routine, now = new Date()) => sentence(r, now).map(p => p.text).join('')
/** Whether the card can offer an end: only an outcome it knows how to undo. */
export const canEnd = (r: Routine) => outcomesOf(r).every(o => 'device' in o && !!UNDO[o.action])
export const undone = (os: Outcome[]): Outcome[] => os.map(o => ({ device: o.device, action: UNDO[o.action] }))

export function withStart(r: Routine, when: Record<string, any>): Routine {
  const out = { ...r, when }
  if (out.once) out.once = onceDay(out)
  return out
}
export function withEnd(r: Routine, until: Record<string, any> | null): Routine {
  const out: Routine = { ...r }
  if (!until) { delete out.until; delete out.after; return out }
  return { ...out, until, after: r.after ?? undone(outcomesOf(r)) }
}
export function flipDoes(r: Routine): Routine {
  const then = outcomesOf(r).map(o => 'device' in o && UNDO[o.action] ? { ...o, action: UNDO[o.action] } : o)
  return { ...r, then, ...(r.until ? { after: undone(then) } : {}) }
}

/* ---------- also ---------- */
const switchable = (d: Device) => ['light', 'switch'].includes(cap(d)) && !d.attrs?.hidden
/** Other lamps and plugs in the routine's room, for "Also turn on…". */
export function alsoChoices(r: Routine): Device[] {
  const room = store.rooms.find(x => x.id === roomsOf(r)[0])
  const have = new Set(outcomesOf(r).map(o => o.device))
  return (room?.devices ?? []).filter(d => switchable(d) && !have.has(d.id))
}
export function withAlso(r: Routine, id: string): Routine {
  const first = outcomesOf(r)[0]
  const then = [...outcomesOf(r), { device: id, action: first?.action ?? 'on' }]
  return { ...r, then, ...(r.until ? { after: undone(then) } : {}) }
}
export function withoutAlso(r: Routine, id: string): Routine {
  const then = outcomesOf(r).filter(o => o.device !== id)
  return { ...r, then, ...(r.until ? { after: undone(then) } : {}) }
}

/* ---------- new routines, from nothing ---------- */
export type Shape = 'evening' | 'bedtime' | 'home' | 'door' | 'blank'
/** What a shape needs chosen first: a thing to switch, or a door to watch. */
export const needs = (s: Shape): 'thing' | 'door' => s === 'door' ? 'door' : 'thing'
export function thingChoices(kind: 'thing' | 'door'): { room: string; things: Device[] }[] {
  const ok = kind === 'door' ? (d: Device) => ['contact', 'cover', 'garage'].includes(cap(d)) : switchable
  return visibleRooms().filter(r => r.id !== 'unassigned')
    .map(r => ({ room: r.name, things: r.devices.filter(ok) })).filter(g => g.things.length)
}
export function fromShape(s: Shape, d: Device): Routine {
  const base = { id: '', name: d.name, room: d.room_id, if: [] as any[][], enabled: true, by: 'panel' }
  const on = [{ device: d.id, action: 'on' }]
  if (s === 'evening') return { ...base, when: { sun: 'set' }, then: on, until: { bedtime: true }, after: undone(on) }
  if (s === 'bedtime') return { ...base, when: { bedtime: true }, then: [{ device: d.id, action: 'off' }] }
  if (s === 'home') return { ...base, when: { presence: 'somebody' }, if: [[...ONLY.dark]], then: on }
  if (s === 'door') return { ...base, name: t('routines.doorName', { door: d.name }), when: { device: d.id, state: cap(d) === 'contact' ? 'on' : 'open', for: 600 },
    then: [{ notify: t('routines.doorNote', { door: d.name, dur: dur(600) }) }] }
  return { ...base, when: { time: '18:00' }, then: on }
}

/* ---------- the evening, drawn ---------- */
export type Mark = { at: number; label: string; named?: boolean; edge?: 'first' | 'last' }
export type Line = { from: number; to: number; marks: Mark[]; on: { from: number; to: number } | null; start: number }
/** The stretch of a day the card draws: the routine's start and end with an hour or two around them. Minutes from
    midnight; past 1440 is after midnight. Null when the start is not on a clock or the sun has no location. */
export function line(r: Routine, now = new Date()): Line | null {
  const s = isClock(r.when) ? minuteOf(r.when, now) : null
  if (s == null) return null
  let e: number | null = null
  if (r.until) e = 'for' in r.until ? s + r.until.for / 60 : minuteOf(r.until, now)
  if (e != null && e <= s) e += 1440
  let from = Math.min(s >= 12 * 60 ? 16 * 60 : 4 * 60, Math.floor(s / 60) * 60 - 60)
  let to = Math.max(from + 8 * 60, e != null ? Math.ceil((e + 30) / 60) * 60 : 0)
  from = Math.max(0, from); to = Math.min(to, from + 24 * 60)
  return { from, to, marks: marksBetween(from, to, now), on: { from: s, to: e ?? s }, start: s }
}
/** The hours along a drawn stretch of the day, with sunset and bedtime named where they fall. */
export function marksBetween(from: number, to: number, now = new Date()): Mark[] {
  const named: Mark[] = []
  const sunset = minuteOf({ sun: 'set' }, now), bed = minuteOf({ bedtime: true }, now)
  for (const [at, label] of [[sunset, t('routines.markSunset')], [bed, t('routines.markBedtime')]] as [number | null, string][]) {
    if (at == null) continue
    const a = at < from ? at + 1440 : at
    if (a > from && a < to) named.push({ at: a, label: `${label} ${timeWord(a).replace(/\s?[AP]M$/i, '')}`, named: true })
  }
  const marks: Mark[] = [...named]
  for (let h = Math.ceil(from / 120) * 120; h <= to; h += 120) {
    if (named.some(n => Math.abs(n.at - h) < 110)) continue
    const edge = h === from || h === Math.floor(to / 120) * 120
    marks.push({ at: h, label: edge ? timeWord(h).replace(':00', '') : String(((Math.floor(h / 60) + 11) % 12) + 1) })
  }
  marks.sort((a, b) => a.at - b.at)
  if (marks.length) { marks[0].edge = marks[0].at - from < 40 ? 'first' : undefined; const z = marks[marks.length - 1]; z.edge = to - z.at < 40 ? 'last' : undefined }
  return marks
}
export const place = (l: { from: number; to: number }, at: number) => Math.max(0, Math.min(100, ((at - l.from) / (l.to - l.from)) * 100))

/* ---------- tonight, on its own ---------- */
export type Tonight = { at: number; text: string; id: string; end?: boolean }
function did(r: Routine, os: Outcome[], end = false): string {
  const o = os[0]
  if (!o) return r.name
  if ('device' in o) {
    const name = deviceById(o.device)?.name ?? r.name
    return end && r.until && 'bedtime' in r.until ? t('routines.tonightThingBed', { thing: name, does: doesWord(o).toLowerCase() }) : t('routines.tonightThing', { thing: name, does: doesWord(o).toLowerCase() })
  }
  if ('intent' in o) {
    const room = roomsOf(r)[0]
    return room === 'home' ? t('routines.tonightHouse', { scene: LABELS[o.intent] ?? o.intent }) : t('routines.tonightRoom', { room: store.rooms.find(x => x.id === room)?.name ?? room, scene: LABELS[o.intent] ?? o.intent })
  }
  return r.name
}
const runsOn = (r: Routine, now: Date) => {
  if (r.enabled === false) return false
  if (r.once) return r.once === isoDay(now)
  const c = (r.if ?? []).find(x => Array.isArray(x) && x[0] === 'weekday')
  return !c || (c[2] as string[]).includes(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][now.getDay()])
}
/** What the house does this evening by the clock, 4 PM to midnight, in order; and the after-dark routines that wait on somebody. */
export function tonight(now = new Date(), routines = store.routines): { items: Tonight[]; spans: { from: number; to: number; id: string }[]; dark: string[] } {
  const items: Tonight[] = [], spans: { from: number; to: number; id: string }[] = [], dark: string[] = []
  const FROM = 16 * 60, TO = 24 * 60
  for (const r of routines) {
    if (!runsOn(r, now)) continue
    if (!isClock(r.when)) {
      if (r.enabled !== false && hasOnly(r, 'dark')) dark.push(r.name)
      continue
    }
    const s = minuteOf(r.when, now); if (s == null) continue
    let e = r.until ? ('for' in r.until ? s + r.until.for / 60 : minuteOf(r.until, now)) : null
    if (e != null && e <= s) e += 1440
    if (s >= FROM && s < TO) items.push({ at: s, text: did(r, outcomesOf(r)), id: r.id })
    if (e != null && e >= FROM && e <= TO && r.after) items.push({ at: e, text: did(r, Array.isArray(r.after) ? r.after : [r.after], true), id: r.id, end: true })
    if (e != null && e > FROM && s < TO) spans.push({ from: Math.max(s, FROM), to: Math.min(e, TO), id: r.id })
  }
  items.sort((a, b) => a.at - b.at)
  return { items, spans, dark }
}

/* ---------- on a thing's own pane ---------- */
/** A routine that is only this one thing on a clock: what the pane's "On its own" rows read and write. */
export function simpleFor(id: string, routines = store.routines): { on: Routine | null; off: Routine | null } {
  const only = (os: Outcome[] | undefined, action: string) => !!os && os.length === 1 && os[0].device === id && os[0].action === action
  const plain = (r: Routine) => isClock(r.when) && !r.once && (r.if ?? []).every(c => Array.isArray(c) && c[0] === 'weekday')
  const after = (r: Routine) => Array.isArray(r.after) ? r.after : r.after ? [r.after] : undefined
  const on = routines.find(r => plain(r) && only(outcomesOf(r), 'on') && (!r.until || (isClock(r.until) && only(after(r), 'off')))) ?? null
  const off = routines.find(r => plain(r) && only(outcomesOf(r), 'off') && !r.until) ?? null
  return { on, off }
}
/** "On its own: on at sunset, off at bedtime", the one line that says what the pane's rows hold. */
export function ownLine(id: string, routines = store.routines): string {
  const { on, off } = simpleFor(id, routines)
  const moment = (w: Record<string, any>) => 'time' in w ? timeWord(w.time) : 'bedtime' in w ? t('routines.momentBedtime') : w.sun === 'rise' ? t('routines.momentSunrise') : t('routines.momentSunset')
  const ends = on?.until ?? off?.when
  const bits = [on ? t('routines.ownSaysOn', { moment: moment(on.when) }) : '', ends ? t('routines.ownSaysOff', { moment: moment(ends) }) : ''].filter(Boolean)
  return bits.length ? t('routines.ownSays', { what: bits.join(', ') }) : t('routines.ownNever')
}

/* A routine taken away keeps its row, drained, as the way to bring it back, until the screen rests (`done`). */
export const removedRoutines = reactive<Record<string, { routine: Routine; at: number }>>({})
