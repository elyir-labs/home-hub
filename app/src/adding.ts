// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Adding something to the house: the four beats, and the words they are allowed to use.
 *
 * ONE WAY IN. What have you got -> which one is yours -> letting it in -> it's in, which room.
 * Every route wears all four, in that order, with the same words on the buttons. Only beat two
 * changes shape, and it changes because the OBJECT differs -- some things blink, some have a button
 * to press, some have a code printed on them, some want signing in to. A person can see which of
 * those they are holding. Nobody can see which radio a thing uses, which is why the doors are things
 * and not wires. design/adding/Spine.dc.html and design/adding/Words.dc.html.
 *
 * The radios did not go anywhere: Zigbee, Z-Wave and Matter are still exactly what they were, and
 * the hub still picks between them. They stopped being the question on the way in.
 */
import type { Device } from './api'
import { knockWords } from './knock'
import { reloadHome, store } from './store'
import { unitsOf, type UnitRow } from './units'
import { names } from './printers'
import { t } from './words'

/** The doors of beat one. Four is the whole catalogue; a fifth means the taxonomy is wrong. */
export type DoorId = 'wall' | 'thing' | 'brand' | 'house'
/** Beat two, by what the object can do about proving it is the one in your hand. */
export type Proof = 'tap' | 'blink' | 'press' | 'code' | 'signin' | 'house'

export type Door = { id: DoorId; icon: string; title: string; sub: string; proof: Proof }

const DOORS: Door[] = [
  { id: 'wall', icon: 'switch', title: t('adding.wallTitle'), sub: t('adding.wallSub'), proof: 'tap' },
  { id: 'thing', icon: 'plug', title: t('adding.thingTitle'), sub: t('adding.thingSub'), proof: 'press' },
  { id: 'brand', icon: 'plus', title: t('adding.brandTitle'), sub: t('adding.brandSub'), proof: 'signin' },
  { id: 'house', icon: 'home', title: t('adding.houseTitle'), sub: t('adding.houseSub'), proof: 'house' },
]

/** Which radios of the hub's own are up. The panel asks this to know what it can honestly offer. */
export const radiosUp = () => new Set((store.status?.drivers ?? []).filter(p => p.state === 'ready').map(p => p.id))
/** The ones a thing joins by being pressed. Matter is not one of them: it joins by its printed code. */
export const pressRadios = () => ['zigbee', 'zwave'].filter(r => radiosUp().has(r))
export const matterUp = () => radiosUp().has('matter')
/*
 * SHARED FROM GOOGLE HOME (design/nest/, B with C's row). Something already set up in Google Home can be shared
 * with the house by a code from Google Home's own menu: no account, no key of the home's own. A Nest search opens
 * that first, with the Google account as the way on for what Google Home won't share; the row above the search
 * opens it for anything else. Apple Home and Alexa share the same way and join the row once each is tried.
 */
export type Shared = 'nest' | 'google'
export const sharedFirst = (domain: string): Shared | null => (domain === 'nest' && matterUp() ? 'nest' : null)
export const sharedRow = () => matterUp()

/** A bridge is set up, so the switches already in the walls can be reached at all. */
export const bridged = () => (store.bridge?.bridges ?? 0) > 0

/* A door the house cannot walk through is not offered. 'Something with its own app' has no such test:
   the catalogue is always there, and searching it needs nothing of the hub. */
export function doors(): Door[] {
  return DOORS.filter(d =>
    d.id === 'wall' ? bridged() || pressRadios().length > 0
    : d.id === 'thing' ? pressRadios().length > 0 || matterUp()
    : true)
}

/*
 * A SWITCH ON THE WALL IS ONE ROW, whatever it talks (design/other-switch/, A on both pages). The house
 * listens for three taps on each radio it has, half a minute apiece. Then, if it has the radio whose
 * switches stay tied to the hub they were set up with, it changes what it listens for: the next taps
 * free the switch, and the screen says so. Only that radio has anything to free.
 */
export const FIRST_TRY = 30_000
export type Turn = { radio: string } | { free: true }
export function tapTurns(radios: string[]): Turn[] {
  const frees = radios.includes('zwave')
  const listen: Turn[] = [...radios].sort((a, b) => Number(b === 'zwave') - Number(a === 'zwave')).map(radio => ({ radio }))
  return frees ? [...listen, { free: true }] : listen
}
export const TAP = {
  first: { head: t('adding.tapFirstHead'), desc: t('adding.tapFirstDesc'), note: t('adding.tapFirstNote') },
  again: { head: t('adding.tapAgainHead'), desc: t('adding.tapAgainDesc'), note: '' },
  freed: { head: t('adding.tapFreedHead'), desc: t('adding.tapFreedDesc'), note: '' },
} as const
export const TAP_SAID = t('adding.tapListening')

/*
 * THE CODE ON A SWITCH, WHATEVER KIND IT IS (design/other-switch/CodeOnA). A camera reads a square of
 * dots and cannot be asked what sort it is, and neither can the person holding the phone. So the
 * house looks at what was read: a bridge's switch carries 32 characters of hex, a switch that joins
 * by itself a long run of digits starting 90, and a thing that talks over the Wi-Fi starts MT:.
 * Anything else is sent where a switch's code has always gone, which says so if it cannot use it.
 */
export type CodeKind = 'bridge' | 'itself' | 'wifi'
export function codeKind(code: string): CodeKind {
  const c = code.trim()
  return /^90\d{50,}$/.test(c) ? 'itself' : /^MT:/i.test(c) ? 'wifi' : 'bridge'
}
export const BY_CODE = {
  point: t('adding.codePoint'),
  wait: t('adding.codeWait'),
  later: t('adding.codeLater'),
} as const

/*
 * What a beat-two piece hands back when somebody has proved which object is theirs and the house has
 * let it in. `device_id` is what beat four needs to put it in a room; an account that brought in six
 * things at once has none, and says so with `many`.
 */
export type Caught = {
  device_id?: string
  name?: string          // what the house is calling it, which beat four offers to change
  what?: string          // what it turned out to be, in objects: "a light that dims, and a motion sensor"
  many?: boolean         // several things at once
  unit?: boolean         // the one thing has more than one part, so a name given is the unit's
  ids?: string[]         // what arrived, when the house could see it: asked here if it fits, first in New devices if not
  from?: string          // what brought them, as it was named: "My ecobee"
  switch?: string        // a wall switch that joined and can be set up on its light (design/switch-setup/, C)
}

/** How many things beat four asks the rooms of on one screen (design/arrived/, C). Past this the room is
    asked under New devices, which opens on what was just added. */
export const FITS = 4

/** What beat three says while it works. `how_long` is honest or absent; never a guess dressed as one.
    A piece whose job has parts names them in `stages`, with `at` the one being worked on, and `watch`
    asks where the house is up to now; the shell ticks them off (design/adding-wait/, B). */
export type Working = { text: string; how_long?: string; stages?: string[]; at?: number; watch?: () => Promise<number | null> }
/** Where a job stopped, for the screen that says it did: the same stages, the one it stopped at, and
    `joined` when the thing is on the house all the same and Try again carries on with it. */
export type Stopped = { joined?: string; stages?: string[]; at?: number; later?: boolean }

/** How long one stage may run before its line says it is taking longer than usual. */
export const SLOW_AFTER = 40_000
export const SLOW_LINE = t('adding.slowLine')
export const SLOW_HOW_LONG = t('adding.slowHowLong')

export type Stage = { text: string; state: 'done' | 'live' | 'stopped' | 'waiting'; sub?: string }
/** The stages as the waiting screen draws them: everything before `at` is done and stays done, `at` is
    being worked on (or is where it stopped, with why), and the rest wait. */
export function stagesOf(stages: string[], at: number, how: { slow?: boolean; stopped?: string } = {}): Stage[] {
  return stages.map((text, i) => i < at ? { text, state: 'done' }
    : i > at ? { text, state: 'waiting' }
    : how.stopped !== undefined ? { text, state: 'stopped', sub: how.stopped }
    : { text, state: 'live', ...(how.slow ? { sub: SLOW_LINE } : {}) })
}

/** Adding a wall switch, in the parts the hub says it is on (brain/hub/wallswitch.py, `adding`). */
export const SWITCH_STAGES = [t('adding.stageFound'), t('adding.stageJoined'), t('adding.stageSetup'), t('adding.stageFinding')]
export const SWITCH_AT: Record<string, number> = { join: 1, setup: 2, find: 3 }

/*
 * What a piece wants on the button row. The piece knows WHAT it needs offering ("I can reach the
 * code", "Try the next one"); the shell decides where those sit, what they look like, and that
 * "Not now" comes last. One place says the words, which is the whole point of the exercise.
 */
export type Act = { label: string; primary?: boolean; run: () => void }

/*
 * WHAT ARRIVED, for the routes that cannot say.
 *
 * A switch let in through the bridge hands back the device it became. A thing that joined a radio
 * does not: it lands in Home Assistant, and turns up in the house a second or two later with no room.
 * Without this, beat four for those routes would be the old paragraph -- "find it under New devices"
 * -- which is the house asking a person to go and finish its job.
 *
 * So the screen takes the house's devices before it opens the door, and looks for what is new after.
 * One newcomer can be placed and named on the spot. Several came from one account and go to New
 * devices, which is the screen for exactly that. Nothing new yet, after a fair wait, is also an
 * answer: it joined, and it will turn up.
 */
export const everyDevice = () => new Set(store.rooms.flatMap(r => r.devices.map(d => d.id)))

export async function whatArrived(before: Set<string>, tries = 6, from?: string): Promise<Caught> {
  /* A pairing brings its parts over a few seconds -- a thermostat, then its humidity, then the sensor in
     the bedroom -- so the answer is taken once two looks in a row agree, not at the first newcomer. */
  let seen = -1
  for (let i = 0; i < tries; i++) {
    await new Promise(r => setTimeout(r, 2000))
    await reloadHome()
    const now = arrivals(before)
    if (now.length && now.length === seen) return caughtFrom(now, from)
    seen = now.length
  }
  const now = arrivals(before)
  return now.length ? caughtFrom(now, from) : { many: true, from }
}
/** A thing reset and paired again while the house still had it brings nothing new to see arrive, and
    was sent to look for itself under New devices. The radio says which it was, so it is asked its room
    like anything else that joins. */
export function rejoinedFrom(devices: Device[], hw: string | null | undefined, before: Set<string>, from?: string): Caught | null {
  if (!hw) return null
  const parts = devices.filter(d => d.hw === hw)
  return parts.some(d => before.has(d.id)) ? caughtFrom(parts, from) : null
}
export async function rejoined(hw: string | null | undefined, before: Set<string>): Promise<Caught | null> {
  if (!hw) return null
  await reloadHome()
  return rejoinedFrom(store.rooms.flatMap(r => r.devices), hw, before)
}
const arrivals = (before: Set<string>) => store.rooms.flatMap(r => r.devices).filter(d => !before.has(d.id))

/** What arrived, as beat four needs it: counted in things, not entities, so a thermostat with its humidity
    is one thing to place and name, and a thermostat with a sensor in the bedroom is two. */
export function caughtFrom(arrived: Device[], from?: string): Caught {
  const units = unitsOf(arrived)
  if (!units.length) return { many: true, from }
  if (units.length === 1) {
    const u = units[0]
    return { device_id: u.lead.id, name: u.name, what: unitKind(u), unit: u.parts.length > 1, from }
  }
  return { many: true, ids: arrived.map(d => d.id), from, what: units.map(unitKind).join(t('adding.kindsJoin')) }
}

/** What one thing is, said as a person would: a sensor that reads the temperature and sees people is a
    temperature sensor, not the motion sensor its lead part happens to be. */
export function unitKind(u: UnitRow): string {
  const base = (d: Device) => d.capability.split('.')[0]
  if (u.parts.some(d => base(d) === 'climate')) return kindOf('climate')
  if (u.parts.every(d => base(d) === 'sensor' || base(d) === 'motion') && u.parts.some(d => d.capability === 'sensor.temperature')) return t('adding.kindTemperature')
  return kindOf(base(u.lead))
}

/* What a thing is, in the words a person would use for it. Never a protocol, never a count of
   entities -- and when the house genuinely does not know, it says so rather than guessing. */
const KINDS: Record<string, string> = {
  light: t('adding.kindLight'), dimmer: t('adding.kindDimmer'), switch: t('adding.kindSwitch'), plug: t('adding.kindPlug'),
  lock: t('adding.kindLock'), cover: t('adding.kindCover'), climate: t('adding.kindClimate'), sensor: t('adding.kindSensor'), motion: t('adding.kindMotion'),
  contact: t('adding.kindContact'), camera: t('adding.kindCamera'), media: t('adding.kindMedia'), fan: t('adding.kindFan'), appliance: t('adding.kindAppliance'),
}
export const kindOf = (capability?: string) => KINDS[capability ?? ''] ?? t('adding.kindUnknown')

/*
 * The house's own sentence, turned back into a fragment.
 *
 * Beat four says "It turned out to be ___", and the bridge hands back a whole sentence for that
 * blank -- "A light that dims, and a motion sensor." Dropped in as it stands that reads with a
 * capital in the middle and two full stops at the end. So the full stop comes off, and the first
 * word is lowered only when it is one that has no business being capital.
 */
const OPENERS = new Set(['a', 'an', 'the', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'something', 'it'])
export function asThing(text?: string): string | undefined {
  const t = (text ?? '').trim().replace(/\.$/, '')
  if (!t) return undefined
  const [first] = t.split(/\s/)
  return OPENERS.has(first.toLowerCase()) ? first.toLowerCase() + t.slice(first.length) : t
}

/*
 * IS A LIGHT STRIP STILL ASKING?
 *
 * Only the beats where it is still ASKING. A strip that is being set up, or is set up, or has
 * failed, is not something waiting to be let in, and listing it as one would be a second place in
 * the panel claiming to know the same thing -- which is how two screens start disagreeing.
 *
 * THIS ROW USED TO HAVE NO BUTTON ON IT, and the comment here used to explain why: a strip's sheet
 * covered the whole screen the moment one knocked, so the only way to be looking at this page with
 * a strip waiting was for a bridge to have outranked it, and nothing tappable could have brought
 * the sheet forward. The sheet does not open itself any more (design/knock/), so the row is now the
 * ordinary way in and carries the ordinary button.
 */
const STILL_ASKING = ['knocking', 'press', 'rhythm']
export const stripWaiting = (state?: string) => STILL_ASKING.includes(state ?? '')
/* Things waiting to be set up: found on the network, 3D printers on the Wi-Fi, and a strip still knocking. One number,
   because to a household they are the same sentence -- something new, not set up yet. It is the dot on the Add door,
   wherever that door is. */
export const waitingToAdd = () => store.found.length + (store.printers?.found.length ?? 0) + (stripWaiting(store.strip?.state) ? 1 : 0)

/*
 * WHEN AN ARRIVAL MAY TAKE A SCREEN, AND WHAT IT SAYS WHEN IT MAY NOT.
 *
 * design/knock/, direction C with A, chosen 22 September. A knock is one line in the band and a dot
 * on the + door -- which is exactly what the panel already did for a thing noticed on the network,
 * and never did for a knock. It fills a screen only where somebody was already asking.
 *
 * Both of the rules below are here rather than in a component because they are the decision, and a
 * decision drawn on a board should be readable in one place and pinned by a test that fails if it
 * drifts. app/tests/adding.test.ts.
 */

/** An hour. After this the knock's own line folds in with anything else waiting. */
export const SHOUTS_FOR = 60 * 60 * 1000

/**
 * May the strip's sheet be on screen?
 *
 * `asked` is somebody having tapped the line in the band or the row on Add. Standing on Add IS the
 * asking, so no tap is needed there -- that is the whole of direction C. Everything else in the
 * house is direction A: nothing takes the screen, ever.
 *
 * `putDown` is closing it, and it has to be remembered or Add cannot be stood on: without it the
 * page that opens the conversation opens it again the instant it is closed, and there is no way
 * back to the list of what else is waiting. Tapping the row asks again and wins.
 */
export const stripSheetOpen = (state?: string, sheet?: string | null, asked = false, putDown = false) =>
  !!state && state !== 'none' && (asked || (sheet === 'add' && !putDown) || !stripWaiting(state))

/**
 * What the band says about things waiting to be set up.
 *
 * A knock shouts for an hour -- its own line, its own sentence -- and then folds in with whatever
 * else is waiting, because a line that will not go away is the interruption again, slower. It stops
 * entirely when the thing stops knocking. The dot on the + door is not decided here and does not
 * fold: the house goes quiet, it does not forget.
 *
 * IT RETURNS A LIST BECAUSE A FRESH KNOCK IS AN EXTRA LINE AND NOT A REPLACEMENT. The first
 * version returned one, and a house with a Hue bridge on the network lost the line about it the
 * moment a strip was plugged in -- found by opening the panel and looking at the band, which is the
 * only instrument that would ever have shown it.
 *
 * `found` is the things noticed on the network, which have always been a line of this kind.
 */
export type BandLine = {
  id: 'knock' | 'waiting'
  title: string
  sub: string
  /** 'strip' is the conversation itself; 'waiting' opens Add and lets the rows there be the choice. */
  opens: 'strip' | 'add'
}

/*
 * 3D PRINTERS FOUND ON THE WI-FI are things waiting like any other, and the line is word for word the
 * one a Hue bridge gets (design/printers/FoundLine): the same count, the same fold, the same tap that
 * opens Add. What it adds is what they are. A printer's name is whatever somebody called it -- Juno,
 * Atlas -- and explains nothing to a person who did not set it up, so the line says "3D printers" once,
 * after their names.
 */
const printerPhrase = (printers: { name: string }[]) => printers.length === 1
  ? t('adding.printerOne', { name: printers[0].name })
  : t('adding.printerMany', { names: names(printers.map(p => p.name)) })

const foundLine = (found: { title: string }[], printers: { name: string }[] = []): BandLine => {
  /* The words for one thing found nearby are the panel's own and predate all of this, so a house
     with nothing knocking sees no change at all. */
  if (found.length === 1 && !printers.length)
    return { id: 'waiting', opens: 'add', title: t('adding.foundOne', { title: found[0].title }), sub: t('adding.foundOneSub') }
  if (!found.length && printers.length === 1)
    return { id: 'waiting', opens: 'add', title: t('adding.foundPrinter', { name: printers[0].name }), sub: t('adding.foundPrinterSub') }
  const parts = [...found.slice(0, 3).map(f => f.title), ...(printers.length ? [printerPhrase(printers)] : [])]
  return { id: 'waiting', opens: 'add', title: t('adding.foundMany', { n: found.length + printers.length }),
           sub: parts.join(', ') + (found.length > 3 ? '…' : '') }
}

export function waitingBand(
  found: { title: string }[], strip: { state?: string; since?: number; kind?: string } | null,
  now = Date.now(), printers: { name: string }[] = [],
): BandLine[] {
  const knocking = stripWaiting(strip?.state)
  const any = found.length + printers.length > 0
  /* A hub too old to say when it started knocking has never said it, so the line would fold the
     instant it appeared. An unknown age is a new one: shout, and let the next hub be exact. */
  const fresh = knocking && (strip?.since == null || now - strip.since * 1000 < SHOUTS_FOR)
  if (fresh) return [
    { id: 'knock', opens: 'strip', title: knockWords(strip?.kind).row, sub: knockWords(strip?.kind).bandSub },
    ...(any ? [foundLine(found, printers)] : []),
  ]
  if (!knocking) return any ? [foundLine(found, printers)] : []
  /* Folded: the knock has stopped being about itself and is one of the things waiting. */
  const n = found.length + printers.length + 1
  const listed = [...found.slice(0, 3).map(f => f.title), ...printers.map(p => p.name), knockWords(strip?.kind).folded]
  return [{
    id: 'waiting', opens: 'add',
    title: t('adding.waitingFolded', { n }),
    sub: listed.join(', ') + (found.length > 3 ? '…' : ''),
  }]
}
