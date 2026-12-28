// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * What an opened device says about itself.
 *
 * The pane is one shape for every kind — where and what, what you can do, one
 * reading, why it is like that, the instrument, and what it did today — and
 * only the instrument changes from a lamp to a mower. Everything in this file
 * is the part of that shape which is words rather than pixels, kept out of the
 * components so it can be read and tested in one place.
 *
 * The rule the whole file obeys: say only what the house actually knows. A
 * thermostat has a humidity because the brain keeps one; a lamp has no watts
 * and no protocol, so its pane does not have a row for them. Empty rows are
 * how a detail screen starts looking like a form.
 */
import { howLong, lost, nextFor, notKnown, partWay, SAYS, WATCHED } from './garage'
import type { Device, Event, Room } from './api'
import { cap, isDead, shortName, deviceById, LABELS } from './store'
import { partsOfMachine } from './machines'
import { readingLabel } from './readings'
import { chargerWords } from './chargers'
import { makerWord } from './telling'
import { whenText } from './why'
import { t } from './words'

export type Fact = { k: string; v: string }
/* `own` is On its own's clock, added by the pane for a lamp or a plug in a room (Opened.vue) */
export type Verb = { id: 'power' | 'own' | 'watch' | 'lamp' | 'fan' | 'why' | 'edit' | 'remote'; icon: string; label: string; primary?: boolean; on?: boolean }
export type Moment = { when: string; text: string }

const cap1 = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, ' ')   // a device's own state word, never with its underscore
/** What a reading is measured in, for the rows that quote it back. */
const sensorUnit = (d: Device, unit = '°') => {
  const cls = d.capability.split('.')[1]
  return cls === 'temperature' ? (unit || '°').replace(/[^°CF]/g, '') || '°' : cls === 'humidity' ? '%' : cls === 'illuminance' ? ' lx' : ''
}
const pct = (v: number) => `${Math.round(v)}%`
const bright = (d: Device) => d.attrs.brightness != null ? Math.round((d.attrs.brightness / 255) * 100) : null

/** Which instrument a device gets. Motion, a thermometer and a door contact share one: they have no
    verb, so what they are owed is the day they have had. */
export function paneKind(d: Device): string {
  const k = cap(d)
  if (k === 'cover' && d.attrs.device_class === 'garage') return 'garage'   // garage.ts: a way into the house, not a shade
  return k === 'sensor' || k === 'motion' || k === 'contact' || k === 'charger' ? 'sense' : k
}

/* ---------- the one reading, large ---------- */
/** The single thing worth saying about this device in large type. For a player that is what is
    playing rather than the fact that it is playing: "The Bear", not "Playing". */
export function reading(d: Device, unit = '°'): string {
  if (isDead(d)) return t('devices.notAnswering')
  const k = cap(d), a = d.attrs, s = d.state
  const u = (unit || '°').replace(/[^°CF]/g, '') || '°'
  switch (k) {
    case 'light': {
      const b = bright(d)
      return s !== 'on' ? t('devices.readingOff') : b != null ? pct(b) : t('devices.readingOn')
    }
    case 'switch': case 'appliance': return s === 'on' ? t('devices.readingOn') : t('devices.readingOff')
    case 'charger': return chargerWords(d)
    case 'machine': {   // a fridge says how many of its features are running, which is the one thing worth saying about it in large type
      const parts = partsOfMachine(d), on = parts.filter(p => p.state === 'on').length
      return !parts.length ? t('devices.nothingHere') : !on ? t('devices.nothingOn') : on === parts.length ? t('devices.allOn') : t('devices.someOn', { on, n: parts.length })
    }
    case 'alarm': return s === 'on' ? t('devices.sounding') : t('devices.silent')
    case 'media': return a.media_title || (s === 'playing' ? t('devices.playing') : s === 'paused' ? t('devices.paused') : s === 'off' || s === 'standby' ? (a.box ? t('devices.asleep') : t('devices.readingOff')) : t('devices.nothingPlaying'))
    case 'climate': return a.current_temperature != null ? `${Math.round(a.current_temperature)}${u}` : s === 'off' ? t('devices.readingOff') : cap1(s)
    case 'cover': if (notKnown(d)) return t('devices.coverNotKnown')
      if (partWay(d)) return lost(d) ? SAYS.lost : SAYS.stopped
      return a.current_position != null && a.current_position > 0 && a.current_position < 100
      ? t('devices.pctOpen', { pct: a.current_position }) : s === 'open' || a.current_position === 100 ? t('devices.open')
      : s === 'opening' ? t('devices.opening') : s === 'closing' ? t('devices.closing') : t('devices.closed')
    case 'lock': return s === 'locked' ? t('devices.locked') : s === 'unlocked' ? t('devices.unlocked') : cap1(s)
    case 'camera': return s === 'recording' ? t('devices.recording') : s === 'streaming' ? t('devices.live') : t('devices.notRecording')
    case 'fan': return s === 'on' ? (a.percentage != null ? pct(a.percentage) : t('devices.readingOn')) : t('devices.readingOff')
    case 'vacuum': return s === 'cleaning' ? t('devices.outWorking') : s === 'returning' ? t('devices.headingBack') : s === 'docked' ? t('devices.atDock') : cap1(s)
    default: return readingLabel(d)          // a sensor says what the room strip says it says
  }
}

/* ---------- the verbs along the top ----------
   Never a blanket power button: the pane used to offer one to a lock, a blind, a camera and a
   mower, and the brain has no such action for any of the four -- pressing it answered 400. What a
   kind cannot do is not drawn. */
export function verbs(d: Device): Verb[] {
  const k = cap(d), out: Verb[] = []
  const on = d.state === 'on' || d.state === 'playing' || d.state === 'cleaning'
  if (k === 'light' || k === 'switch' || k === 'media' || k === 'fan' || k === 'appliance')   // never a machine: it has no one switch, its features are the instrument
    out.push({ id: 'power', icon: 'power', label: on ? t('devices.turnOff') : t('devices.turnOn'), primary: true, on })
  /* Its own words, not "Turn it on". What this button does is make a noise the whole house hears,
     and a verb that says so is half of why the second tap is not a surprise. */
  if (k === 'alarm')
    out.push({ id: 'power', icon: 'alarm', label: on ? t('devices.silence') : t('devices.sound'), primary: true, on })
  if (k === 'climate')
    out.push({ id: 'power', icon: 'power', label: d.state === 'off' ? t('devices.turnOn') : t('devices.turnOff'), primary: true, on: d.state !== 'off' })
  if (k === 'camera') {
    out.push({ id: 'watch', icon: 'camera', label: t('devices.watchIt'), primary: true, on: true })
    if (d.attrs.light && deviceById(String(d.attrs.light))) out.push({ id: 'lamp', icon: 'light', label: t('devices.itsFloodlight'), on: deviceById(String(d.attrs.light))?.state === 'on' })
  }
  /* a fan with a light in it: each part offers the other, whichever of them is the tile (units.ts) */
  if (k === 'fan' && d.attrs.light && deviceById(String(d.attrs.light))) out.push({ id: 'lamp', icon: 'light', label: t('devices.itsLight'), on: deviceById(String(d.attrs.light))?.state === 'on' })
  if (k === 'light' && d.attrs.fan && deviceById(String(d.attrs.fan))) out.push({ id: 'fan', icon: 'fan', label: t('devices.itsFan'), on: deviceById(String(d.attrs.fan))?.state === 'on' })
  out.push({ id: 'why', icon: 'sparkle', label: t('devices.whyVerb') })
  out.push({ id: 'edit', icon: 'edit', label: t('devices.editVerb') })
  return out
}

/* ---------- the three or four facts this thing actually knows ---------- */
export function facts(d: Device, room?: Room | null, unit = '°', events: Event[] = []): Fact[] {
  const k = cap(d), a = d.attrs, out: Fact[] = []
  const u = (unit || '°').replace(/[^°CF]/g, '') || '°'
  const add = (kk: string, v: string | number | null | undefined) => { if (v != null && v !== '') out.push({ k: kk, v: String(v) }) }
  if (k === 'light') add(t('devices.factWarmth'), a.color_temp_kelvin ? (a.color_temp_kelvin < 3300 ? t('devices.warmWhite') : a.color_temp_kelvin < 4800 ? t('devices.neutralWhite') : t('devices.coolWhite')) : null)   // never kelvin
  if (k === 'media') {
    const pos = Number(a.media_position), dur = Number(a.media_duration)
    if (Number.isFinite(pos) && Number.isFinite(dur) && dur > pos) add(t('devices.factLeft'), t('devices.minLeft', { n: Math.max(1, Math.round((dur - pos) / 60)) }))
    add(t('devices.factVolume'), a.volume_level != null ? pct(a.volume_level * 100) : null)
    add(t('devices.factPlayingOn'), a.app_name || a.source)
  }
  if (k === 'climate') {
    add(t('devices.factHumidity'), a.current_humidity != null ? pct(a.current_humidity) : null)
    add(t('devices.factSetTo'), a.temperature != null ? `${Math.round(a.temperature)}${u}` : null)
    add(t('devices.factSensing'), a.sense_from ? (a.sense_name || t('devices.anotherRoom')) : a.own_sensors ? t('devices.ownSensors') : t('devices.ownSensor'))
    add(t('devices.factAir'), a.air)
  }
  if (k === 'fan') add(t('devices.factSpeed'), a.percentage != null ? pct(a.percentage) : null)
  if (k === 'cover') add(t('devices.factOpen'), a.current_position != null ? pct(a.current_position) : null)
  if (k === 'cover' && a.device_class === 'garage' && d.state === 'open') add(t('devices.factOpenFor'), howLong(d.since) || null)
  if (k === 'camera' && a.light) add(t('devices.factFloodlight'), deviceById(String(a.light))?.state === 'on' ? t('common.on') : t('common.off'))
  if (a.motion) add(t('devices.factMotionSensor'), deviceById(String(a.motion))?.state === 'on' ? t('devices.seeingMotion') : t('devices.noMotionFact'))   // built into the unit (units.ts)
  /* a machine's features are its instrument, and the rows there already say On and Off: not again here */
  if (k === 'fan' && a.light) add(t('devices.factItsLight'), deviceById(String(a.light))?.state === 'on' ? t('common.on') : t('common.off'))
  if (k === 'light' && a.fan) { const f = deviceById(String(a.fan)); add(t('devices.factItsFan'), f ? (f.state === 'on' ? (f.attrs.percentage ? `${f.attrs.percentage}%` : t('common.on')) : t('common.off')) : null) }

  /* A plug, a door and a mower carry almost nothing in their attributes -- which is why their panes
     used to be empty. What they do have is a day, and the log already keeps it. */
  if (events.length) {
    const on = spans(events)
    const last = (match: (e: Event) => boolean) => { const e = events.find(match); return e ? whenText(e.ts) : null }
    if (k === 'switch' || k === 'fan' || k === 'appliance') {
      add(t('devices.factOnToday'), on.length ? forLong(on) : null)
      add(t('devices.factLastOn'), last(e => e.kind === 'state' && e.new === 'on'))
    }
    if (k === 'lock') {
      const opened = events.filter(e => e.new === 'unlocked' || e.new === 'unlock').length
      add(t('devices.factOpenedToday'), opened ? t('devices.times', { n: opened }) : t('devices.notOnce'))
      add(t('devices.factLastOpened'), last(e => e.new === 'unlocked' || e.new === 'unlock'))
    }
    if (k === 'vacuum') add(t('devices.factLastRun'), last(e => e.new === 'cleaning' || e.new === 'start'))
    /* the three that only watch: the reading is already the large line, so the facts are the shape
       of the day behind it */
    if (k === 'motion' || k === 'contact') {
      const times = events.filter(e => e.kind === 'state' && e.new === 'on').length
      add(k === 'motion' ? t('devices.factSeen') : t('devices.factOpened'), times ? t('devices.times', { n: times }) : t('devices.notToday'))
      add(k === 'motion' ? t('devices.factMovingFor') : t('devices.factOpenFor'), on.length ? forLong(on) : null)
    }
    if (k === 'sensor') {
      const tr = trace(events)
      if (tr.pts.length > 1) { add(t('devices.factHigh'), `${Math.round(tr.high)}${sensorUnit(d, unit)}`); add(t('devices.factLow'), `${Math.round(tr.low)}${sensorUnit(d, unit)}`) }
    }
    if (k === 'camera') {
      const seen = events.filter(e => e.new === 'recording').length
      add(t('devices.factSeenToday'), seen ? t('devices.times', { n: seen }) : t('devices.nothingSeen'))
    }
  }
  add(t('devices.factMadeBy'), makerWord(d.maker) || null)
  /* What the room as a whole is doing: the one piece of context a device cannot carry itself, and
     the reason a lamp went off when nobody touched it. */
  if (room && room.intent && room.intent !== 'occupied' && room.intent !== 'unknown') add(t('devices.factRoomSetTo'), LABELS[room.intent] ?? cap1(room.intent))
  return out.slice(0, 4)
}

/** How much of today a set of spans adds up to, said the way a person would. */
function forLong(on: { from: number; to: number }[], now = Date.now()): string {
  const day = now - new Date(now).setHours(0, 0, 0, 0)
  const mins = on.reduce((sum, b) => sum + (b.to - b.from), 0) * (day / 60000)
  return mins < 1 ? t('devices.underMinute') : mins < 60 ? t('devices.totalMin', { n: Math.round(mins) }) : t('devices.totalHours', { n: Math.round(mins / 60) })
}

/* ---------- what it did today ----------
   Every row here is one line of the brain's event log, narrowed to this one device. A state change
   carries no author -- Home Assistant does not say who moved a lamp -- so nothing is claimed where
   nothing is known; an action the hub itself took does know, and says so. */
const BY: Record<string, string> = { user: t('devices.byHand'), timer: t('devices.byTimer'), assistant: t('devices.byAssistant') }
const ACTION_WORDS: Record<string, string> = {
  on: t('devices.daySwitchedOn'), off: t('devices.daySwitchedOff'), lock: t('devices.dayLocked'), unlock: t('devices.dayUnlocked'), open: t('devices.dayOpened'), close: t('devices.dayClosed'),
  play: t('devices.dayPlayed'), pause: t('devices.dayPaused'), next: t('devices.daySkippedOn'), previous: t('devices.daySkippedBack'), volume: t('devices.dayVolume'),
  stop: t('devices.dayStopped'), start: t('devices.daySentOut'), return: t('devices.daySentBack'), sound: t('devices.daySoundStarted'), sound_off: t('devices.daySoundStopped'),
  mode: t('devices.dayMode'), preset: t('devices.dayPreset'),
}
function actionText(ev: Event, unit: string): string {
  const word = String(ev.new ?? '')
  let detail: any
  try { detail = ev.detail ? JSON.parse(ev.detail) : {} } catch { detail = {} }
  if (word === 'fan off') return t('devices.dayFanOff')
  if (word.startsWith('fan ')) return t('devices.dayFanFor', { time: word.slice(4) })
  if (word.startsWith('on for ')) return t('devices.dayOnFor', { time: word.slice(7) })
  if (word === 'set') {
    if (detail.temperature != null) return t('devices.daySetTemp', { temp: `${Math.round(detail.temperature)}${unit}` })
    if (detail.position != null) return t('devices.daySentTo', { pct: detail.position })
    if (detail.percentage != null) return t('devices.daySetPct', { pct: detail.percentage })
    if (detail.brightness_pct != null) return t('devices.dayDimmed', { pct: Math.round(detail.brightness_pct) })
  }
  if (word === 'on' && detail.brightness_pct != null) return t('devices.dayOnAt', { pct: Math.round(detail.brightness_pct) })
  return ACTION_WORDS[word] ?? cap1(word)
}
function stateText(d: Device, to: string | null): string {
  const k = cap(d), s = String(to ?? '')
  if (k === 'motion') return s === 'on' ? t('devices.dayMovement') : t('devices.dayQuiet')
  if (k === 'contact') return s === 'on' ? t('devices.dayOpened') : t('devices.dayClosed')
  if (k === 'sensor') return readingLabel({ ...d, state: s })
  if (k === 'lock') return s === 'locked' ? t('devices.dayLocked') : s === 'unlocked' ? t('devices.dayUnlocked') : cap1(s)
  if (k === 'cover') return s === 'open' ? t('devices.dayOpened') : s === 'closed' ? t('devices.dayClosed') : cap1(s)
  if (k === 'media') return s === 'playing' ? t('devices.dayStartedPlaying') : s === 'paused' ? t('devices.dayPaused') : s === 'off' ? t('devices.dayOff') : cap1(s)
  if (k === 'camera') return s === 'recording' ? t('devices.dayStartedRecording') : s === 'streaming' ? t('devices.dayWentLive') : cap1(s)
  if (k === 'vacuum') return s === 'cleaning' ? t('devices.dayWentOut') : s === 'docked' ? t('devices.dayCameBack') : cap1(s)
  if (k === 'climate') return s === 'off' ? t('devices.daySwitchedOff') : s === 'cool' ? t('devices.daySetCool') : s === 'heat' ? t('devices.daySetHeat')
    : s === 'heat_cool' || s === 'auto' ? t('devices.daySetAuto') : cap1(s)
  return s === 'on' ? t('devices.dayOn') : s === 'off' ? t('devices.dayOff') : s === 'unavailable' ? t('devices.dayStoppedAnswering') : cap1(s)
}
/** One log row as a line of the pane's foot, or null for the rows that say nothing to a person. */
export function moment(ev: Event, d: Device, now = Date.now(), unit = '°'): Moment | null {
  const u = (unit || '°').replace(/[^°CF]/g, '') || '°'
  if (ev.kind === 'action') {
    const by = BY[ev.source] ?? ''
    return { when: whenText(ev.ts, now), text: `${actionText(ev, u)}${by ? `, ${by}` : ''}` }
  }
  if (ev.kind === 'state') {
    if (!ev.new || ev.new === ev.old) return null
    return { when: whenText(ev.ts, now), text: stateText(d, ev.new) }
  }
  return null
}
/** The foot of the pane: the last few things this one device did, newest first. */
export function moments(events: Event[], d: Device, limit = 4, now = Date.now(), unit = '°'): Moment[] {
  const out: Moment[] = []
  for (const ev of events) {
    const m = moment(ev, d, now, unit)
    if (m) out.push(m)
    if (out.length >= limit) break
  }
  return out
}

/* ---------- why it is like that ----------
   One line under the reading. The first half is this device's own last move, the second is the
   room it is in -- which is how a lamp that went off on its own gets explained. */
export function whyLine(d: Device, events: Event[], room?: Room | null, now = Date.now(), unit = '°'): string {
  if (isDead(d)) return t('devices.notAnsweredSince', { name: shortName(d, room), when: events.length ? whenText(events[0].ts, now) : t('devices.someTimeAgo') })
  if (notKnown(d)) return WATCHED.notKnown
  /* a door part way says how long and why, in the board's words (design/garage-door-says/SaysPaneA) */
  if (partWay(d)) {
    const said = howLong(d.since, now), n = /^(\d+) (min|hr)$/.exec(said)
    const long = n ? t(n[2] === 'min' ? 'devices.forMinutes' : 'devices.forHours', { n: Number(n[1]) }) : said
    const forHow = long ? `${t('devices.partWayFor', { long })} ` : ''
    if (lost(d)) return forHow + SAYS.lostWhy
    return forHow + (nextFor(d)?.action === 'open' ? SAYS.upOnly : SAYS.downOnly)
  }
  const m = moments(events, d, 1, now, unit)[0]
  const mine = m ? t('devices.lastMove', { what: m.text, when: atWhen(m.when) }) : ''
  const held = room?.hold_until && room.hold_until * 1000 > now ? ` ${t('devices.routinesStayOut')}` : ''
  return (mine + held + wentAway(d, now)).trim()
}
/* An Ecobee switches itself to Away or Sleep, and this is the one place that says so: nothing on the wall
   picks it, so a warm house at four in the afternoon would otherwise have no explanation. Why it went is
   not said -- a schedule and an empty house look the same from here (design/thermostat/, B). */
function wentAway(d: Device, now: number): string {
  const c = d.attrs.comfort, at = d.attrs.comfort_since
  if (cap(d) !== 'climate' || (c !== 'away' && c !== 'sleep') || !at) return ''
  return ` ${t('devices.wentAway', { mode: c === 'away' ? t('devices.away') : t('devices.sleep'), when: atWhen(whenText(at, now)) })}`
}
/* whenText's own words, put in the middle of a sentence: "at 3:04 PM", "yesterday at 3:04 PM" */
function atWhen(when: string): string {
  const yesterday = t('why.yesterday', { time: '' })
  return when.startsWith(yesterday) ? t('devices.yesterdayAt', { time: when.slice(yesterday.length) }) : t('devices.atTime', { time: when })
}

/* ---------- which room a thermostat keeps right ----------
   Its own sensor first -- or its own sensors, for one that brings some to other rooms -- and then every
   room with a believable thermometer, with its reading and whether somebody is in it now. Picking a room
   is the house's comfort (brain/hub/comfort.py); the first row is the thermostat doing it by itself. */
export type KeepRow = { id: string | null; label: string; temp: number | null; here: boolean }
export function keepRows(d: Device, rooms: Room[], unit = '°'): KeepRow[] {
  const u = (unit || '°').replace(/[^°CF]/g, '') || '°', f = u.includes('F')
  const toHouse = (v: number, from?: string) => !from || from.includes('F') === f ? v : f ? v * 9 / 5 + 32 : (v - 32) * 5 / 9
  const own = Number(d.attrs.current_temperature)
  const out: KeepRow[] = [{ id: null, label: d.attrs.own_sensors ? t('devices.keepOwnSensors') : t('devices.keepOwn'), temp: Number.isFinite(own) ? Math.round(own) : null, here: false }]
  for (const r of rooms) {
    if (r.id === 'unassigned') continue
    const here = r.devices.some(x => cap(x) === 'motion' && x.state === 'on')
    const warm = r.devices.filter(x => x.capability === 'sensor.temperature')
    for (const x of warm) {
      const v = toHouse(Number(x.state), x.attrs.unit_of_measurement)
      if ((d.hw && x.hw === d.hw) || isDead(x) || !Number.isFinite(v) || (f ? v < 45 || v > 95 : v < 7 || v > 35)) continue
      out.push({ id: x.id, label: warm.length > 1 ? `${r.name} · ${shortName(x, r)}` : r.name, temp: Math.round(v), here })
    }
  }
  return out
}

/** The sensors a thermostat chooses between itself (a Nest on our software), in its own order: its own reading
 *  as At the thermostat, and a second sensor with the same name as another numbered, so two of them can be told
 *  apart. `key` is the thermostat's own word for the choice, sent back as it is. */
export interface OwnRow { key: string; label: string; temp: number | null; here: boolean; on: boolean; mine: boolean }
export function ownRows(d: Device, unit = '°'): OwnRow[] {
  const list = (d.attrs.own_pick ?? []) as { choice: string; name: string | null; temp: number | null; unit: string | null }[]
  const f = ((unit || '°').replace(/[^°CF]/g, '') || '°').includes('F')
  const seen: Record<string, number> = {}
  return list.map(c => {
    const n = c.name ? (seen[c.name] = (seen[c.name] ?? 0) + 1) : 0
    const v = c.temp == null ? null : !c.unit || c.unit.includes('F') === f ? c.temp : f ? c.temp * 9 / 5 + 32 : (c.temp - 32) * 5 / 9
    return { key: c.choice, label: !c.name ? t('devices.atTheThermostat') : n > 1 ? t('devices.sensorNth', { name: c.name, n }) : c.name,
             temp: v == null ? null : Math.round(v), here: false, on: c.choice === d.attrs.own_picked, mine: !c.name }
  })
}

/* ---------- the day a watcher has had ----------
   A motion sensor, a door contact and a thermometer have no verb, so the only instrument they can
   be given is what they have seen. Both shapes below are built from the same state rows the foot
   of every other pane uses, laid across the day so far: midnight at the left, now at the right. */
const midnight = (now: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime() }

/** When a watcher was ON through the day, as fractions (0-1) of midnight-to-now. */
export function spans(events: Event[], now = Date.now(), from = midnight(now)): { from: number; to: number }[] {
  const width = Math.max(1, now - from)
  const rows = events.filter(e => e.kind === 'state' && e.ts * 1000 >= from).sort((a, b) => a.ts - b.ts)
  const out: { from: number; to: number }[] = []
  /* Whether it was already on at midnight is knowable from the first row's `old`, and only from
     there: the log keeps changes, not a reading every minute. */
  let open: number | null = rows.length && rows[0].old === 'on' ? 0 : null
  for (const e of rows) {
    const at = Math.min(1, Math.max(0, (e.ts * 1000 - from) / width))
    if (e.new === 'on' && open == null) open = at
    else if (e.new !== 'on' && open != null) { out.push({ from: open, to: Math.max(at, open + 0.004) }); open = null }
  }
  if (open != null) out.push({ from: open, to: 1 })
  return out
}

/** A numeric sensor's day: points across midnight-to-now, with the range they span. */
export function trace(events: Event[], now = Date.now(), from = midnight(now)): { pts: { x: number; y: number }[]; low: number; high: number } {
  const width = Math.max(1, now - from)
  const pts: { x: number; y: number }[] = []
  for (const e of events.filter(e => e.kind === 'state' && e.ts * 1000 >= from).sort((a, b) => a.ts - b.ts)) {
    const v = Number(e.new)
    if (Number.isFinite(v)) pts.push({ x: Math.min(1, Math.max(0, (e.ts * 1000 - from) / width)), y: v })
  }
  const ys = pts.map(p => p.y)
  return { pts, low: ys.length ? Math.min(...ys) : 0, high: ys.length ? Math.max(...ys) : 0 }
}
