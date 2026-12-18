// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Words for what the house did on its own. Everything here is rendered from the event log and rules.json; no model. */
import { outcomesOf, roomsOf, type Event, type Room, type Routine } from './api'
import { store, LABELS, deviceById, routineById, cap } from './store'
import { locale } from './lang'
import { t } from './words'

const cap1 = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, ' ')
const label = (s: string | null | undefined, home = false) => home && s === 'asleep' ? t('why.bedtime') : LABELS[s ?? ''] ?? (s && s !== 'unknown' ? cap1(s) : t('why.set'))
export const placeName = (id: string) => id === 'home' ? t('why.placeHouse') : id === 'entry' ? t('why.placeEntry') : t('why.placeRoom', { room: store.rooms.find(r => r.id === id)?.name ?? id })
const devName = (id: string | undefined) => (id && deviceById(id)?.name) || t('why.something')

/* ---------- time, said plainly ---------- */
export function dur(s: number): string {
  if (s < 60) return t('why.durSecond', { n: s })
  if (s < 3600) return t('why.durMinute', { n: Math.round(s / 60) })
  const h = s / 3600
  if (Number.isInteger(h)) return t('why.durHour', { n: h })
  return t('why.durMinute', { n: Math.round(s / 60) })
}
/** How long a hold has left, or '' once it has passed. */
export function left(until: number | null | undefined, now = Date.now()): string {
  if (!until) return ''
  const s = until - now / 1000
  if (s <= 0) return ''
  if (s < 60) return t('why.leftUnderMinute')
  if (s < 3600) return t('why.leftMin', { n: Math.round(s / 60) })
  const h = Math.floor(s / 3600), m = Math.round((s - h * 3600) / 60)
  return m ? t('why.leftHoursMin', { h, m }) : t('why.leftHours', { h })
}
const at = (ts: number) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
export function clock(hhmm: string): string {
  const [h, m] = String(hhmm).split(':').map(Number)
  const d = new Date(); d.setHours(h || 0, m || 0, 0, 0)
  return d.toLocaleTimeString(locale(), m ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' })
}
export function whenText(ts: number, now = Date.now()): string {
  const d = new Date(ts * 1000), time = at(ts)
  const today = new Date(now); today.setHours(0, 0, 0, 0)
  if (d.getTime() >= today.getTime()) return time
  if (d.getTime() >= today.getTime() - 86400000) return t('why.yesterday', { time })
  return `${d.toLocaleDateString(locale(), { weekday: 'short' })}, ${time}`
}

/* ---------- the rule vocabulary, in sentences ---------- */
const DAY: Record<string, string> = { mon: t('why.mon'), tue: t('why.tue'), wed: t('why.wed'), thu: t('why.thu'), fri: t('why.fri'), sat: t('why.sat'), sun: t('why.sun') }
const list = (xs: string[]) => xs.length <= 1 ? xs.join('') : t('why.listAnd', { first: xs.slice(0, -1).join(', '), last: xs[xs.length - 1] })

/** A trigger as words: in the present for a routine ("when there's motion"), in the past for what set a room ("motion in the room"). */
export function triggerWords(w: Record<string, any> | undefined, past: boolean): string {
  if (!w) return ''
  if ('motion' in w) return past ? t('why.trigMotionPast') : t('why.trigMotion')
  if ('contact' in w) return past ? t(w.contact === 'open' ? 'why.trigOpened' : 'why.trigClosed', { device: devName(w.device) }) : w.contact === 'open' ? t('why.trigOpens') : t('why.trigCloses')
  if ('idle' in w) return t(past ? 'why.trigIdlePast' : 'why.trigIdle', { dur: dur(w.idle) })
  if ('time' in w) return t('why.trigAt', { time: clock(w.time) })
  if ('bedtime' in w) return t('why.trigBedtime')
  if ('sun' in w) { const o = Number(w.offset) || 0, sun = w.sun === 'set' ? t('why.sunset') : t('why.sunrise'); return o ? t(o < 0 ? 'why.trigSunBefore' : 'why.trigSunAfter', { dur: dur(Math.abs(o)), sun }) : t('why.trigSunAt', { sun }) }
  if ('presence' in w) {
    const what = w.presence === 'nobody' ? (past ? t('why.trigLeftPast') : t('why.trigLeft')) : (past ? t('why.trigHomePast') : t('why.trigHome'))
    return w.for ? t('why.trigFor', { what, dur: dur(w.for) }) : what
  }
  if ('intent' in w) return t(past ? 'why.trigScenePast' : 'why.trigScene', { place: cap1(w.in ? placeName(w.in) : t('why.aRoom')), state: label(w.intent, w.in === 'home') })
  if ('device' in w) return t(past ? 'why.trigDevicePast' : 'why.trigDevice', { device: devName(w.device), state: w.state })
  return ''
}
/** A condition as words. Works on a rule's [subject, op, value] and on the log's [..., actual, ok] alike. */
export function condWords(c: any[]): string {
  if (!Array.isArray(c) || c.length < 3) return ''
  const [subject] = c
  if (subject === 'device') { const [, id, op, val] = c.length >= 6 || c.length === 4 ? c : [c[0], c[1], 'is', c[2]]; return t(op === 'not' ? 'why.condUnlessDevice' : 'why.condWhileDevice', { device: devName(id), value: val }) }
  const [, op, val] = c
  if (subject === 'sun') { const deg = Number.isFinite(Number(val)) ? Number(val) : 0; return op === 'below' ? (deg <= 0 ? t('why.afterDark') : t('why.sunBelow', { deg })) : op === 'above' ? (deg >= 0 ? t('why.daylight') : t('why.sunAbove', { deg })) : '' }
  if (subject === 'time') return op === 'between' ? t('why.between', { from: clock(val[0]), to: clock(val[1]) }) : op === 'below' ? t('why.before', { time: clock(val) }) : op === 'above' ? t('why.after', { time: clock(val) }) : ''
  if (subject === 'weekday') return op === 'in' ? t('why.onDays', { days: list((val as string[]).map(d => DAY[d] ?? d)) }) : op === 'is' ? t('why.onDays', { days: DAY[val] ?? val }) : op === 'not' ? t('why.exceptDay', { day: DAY[val] ?? val }) : ''
  if (subject === 'intent') return t(op === 'not' ? 'why.condUnlessRoom' : 'why.condWhileRoom', { state: label(val) })
  if (subject === 'home') return t(op === 'not' ? 'why.condUnlessHouse' : 'why.condWhileHouse', { state: label(val, true) })
  if (subject === 'presence') return val === 'nobody' ? t('why.condNobody') : t('why.condSomebody')
  if (subject === 'light') return op === 'below' ? t('why.condDim') : t('why.condBright')
  if (subject === 'quiet') {
    const [, arg, op2, secs] = c.length >= 6 || c.length === 4 ? c : [c[0], null, c[1], c[2]]
    const ids: string[] = Array.isArray(arg) ? arg : arg ? [arg] : []
    const where = ids.length ? list(ids.map(id => store.rooms.find(r => r.id === id)?.name ?? id)) : t('why.theRoom')
    return op2 === 'below' ? t('why.condMoved', { where, dur: dur(Number(secs)) })
                           : t('why.condStill', { where, dur: dur(Number(secs)), n: ids.length })
  }
  return ''
}
function outcomeWords(r: Routine): string {
  const rooms = roomsOf(r), house = rooms.includes('home')
  const place = house ? t('why.placeHouse') : rooms.length > 1 || rooms[0] === 'entry' ? t('why.thoseRooms') : t('why.theRoom')
  return outcomesOf(r).map(th => {
    if ('intent' in th) return t('why.setsTo', { place, state: label(th.intent, house) })
    if ('device' in th) return t('why.deviceDoes', { device: cap1(devName(th.device)), action: th.action })
    if ('notify' in th) return t('why.sendsNote', { note: th.notify })
    if ('signal' in th) return signalWords(th)
    return ''
  }).filter(Boolean).join(' ')
}
/* A signal a routine shows, as a person would say it: what the lights do, not what the motion is called. */
function signalWords(th: Record<string, any>): string {
  const who = th.device ? cap1(devName(th.device)) : t('why.theLights')
  if (th.signal === 'way') return t(th.toward === 'out' ? 'why.wayOut' : 'why.wayIn', { who })
  if (th.signal === 'call') return t('why.call', { who })
  if (th.signal === 'fill') return t('why.fill', { who })
  if (th.signal === 'end') return t(th.end === 'out' ? 'why.farEnd' : 'why.nearEnd', { who })
  return ''
}
/** One line under a routine's name: "When there's motion, after dark. Sets the room to Here." */
export function routineWords(r: Routine): string {
  const head = [triggerWords(r.when, false), ...(r.if ?? []).map(condWords)].filter(Boolean).join(', ')
  return [head ? cap1(head) + '.' : '', outcomeWords(r)].filter(Boolean).join(' ')
}
function triggerIcon(w: Record<string, any> | undefined): string {
  if (!w) return 'sparkle'
  if ('motion' in w) return 'motion'
  if ('contact' in w) return 'contact'
  if ('idle' in w || 'time' in w) return 'clock'
  if ('sun' in w) return 'sun'
  if ('presence' in w) return 'home'
  if ('device' in w) { const d = deviceById(w.device); return d ? cap(d) : 'switch' }
  return 'sparkle'
}

/* ---------- the line on a room: said only when a hand kept a routine out (design/room-head/, C) ---------- */
/** The newest routine the room's hand-hold kept out, while that hold still runs; null the rest of the time, which is
    nearly always. `events` is the room's story from /rooms/{id}/why, newest first. */
export function keptOut(room: Room, events: Event[], now = Date.now()): { text: string } | null {
  const s = now / 1000, l = left(room.hold_until, now)
  if (!l) return null
  const mine = new Set(room.devices.map(d => d.id))
  for (const ev of events) {
    if (ev.kind !== 'held' || (ev.subject !== room.id && !mine.has(ev.subject))) continue
    let d: any = {}; try { d = ev.detail ? JSON.parse(ev.detail) : {} } catch {}
    if (!(Number(d.until) > s)) continue
    const dev = mine.has(ev.subject) ? room.devices.find(x => x.id === ev.subject) : undefined
    return { text: dev ? t('why.keptOutDevice', { device: dev.name, state: ev.new ?? '', time: at(ev.ts), left: l })
                       : t('why.keptOutRoom', { state: label(ev.new), time: at(ev.ts), left: l }) }
  }
  return null
}

/* ---------- one log row, as a sentence a person would say ---------- */
export function explain(ev: Event): { icon: string; text: string; sub: string } {
  let d: any = {}; try { d = ev.detail ? JSON.parse(ev.detail) : {} } catch {}
  const home = ev.subject === 'home', r = d.rule ? routineById(d.rule) : undefined
  const name = r?.name ?? (d.rule ? t('why.removedRoutine') : t('why.aRoutine'))
  const want = label(ev.new, home)
  if (ev.kind === 'intent' && ev.source === 'rule') {
    const bits = [triggerWords(d.trigger, true), ...((d.checked ?? []) as any[][]).map(condWords)].filter(Boolean)
    const failed = d.failed?.length ? ` · ${t('why.didntAnswer', { n: d.failed.length })}` : ''
    return { icon: triggerIcon(d.trigger), text: cap1(name), sub: `${t(home ? 'why.houseWentTo' : 'why.roomWentTo', { state: want })}${bits.length ? ' · ' + bits.join(' · ') : ''}${failed}` }
  }
  if (ev.kind === 'intent') {
    if (ev.source === 'user') return { icon: 'check', text: t(home ? 'why.houseByHand' : 'why.roomByHand', { state: want }), sub: t('why.byHandSub') }
    return { icon: 'sparkle', text: t(home ? 'why.houseWentTo' : 'why.roomWentTo', { state: want }), sub: t('why.byHub') }
  }
  if (ev.kind === 'held') {
    const routine = cap1(name), time = d.until ? at(d.until) : ''
    const dev = deviceById(ev.subject)      // a held device outcome names the light; a held intent names the room
    if (dev) return { icon: 'lock', text: t('why.heldDevice', { device: dev.name, state: String(ev.new) }), sub: time ? t('why.heldDeviceSubUntil', { routine, time }) : t('why.heldDeviceSub', { routine }) }
    return { icon: 'lock', text: t('why.heldRoom', { state: want }), sub: time ? t('why.heldRoomSubUntil', { routine, time }) : t('why.heldRoomSub', { routine }) }
  }
  if (ev.kind === 'shadowed') return { icon: 'sparkle', text: t('why.shadowed', { state: want }), sub: cap1(name) }
  if (ev.kind === 'failed') return { icon: 'refresh', text: t('why.failed'), sub: `${cap1(name)} · ${ev.new ?? ''}`.trim() }
  return { icon: 'sparkle', text: home ? t('why.houseChanged') : t('why.roomChanged'), sub: ev.kind }
}
