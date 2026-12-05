// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * A garage door, which the house hears about as a thing that opens and closes and so used to draw
 * as a window blind called Door (design/garage-door/, A with C's Close every door, 29 November 2026).
 *
 * It is a blind's opposite in the one way that matters: it is a way into the house. So the rules
 * here are a lock's and not a shade's. Opening asks twice (twice.ts). Closing never asks. A tap on
 * a door that is moving stops it, because the tile somebody just touched is the undo. And there is
 * no "every door open": several are closed together, and opened one at a time.
 *
 * What a door is drawn from is only what the brain already sends: its state, and when it entered
 * it. The countdown before a close, "something is in the way", the opener's light and locking out
 * the remotes are on the board and not here, because nothing reports them yet.
 *
 * A DOOR THE HOUSE CAN SEE AND CAN'T MOVE (design/garage-door-watched/, A, 2 December 2026) is the
 * same door without the button. Its tile never promises that a tap moves it, a tap opens its pane,
 * and the pane says what to use instead. It still counts as open wherever open doors are counted,
 * and never among the doors Close every door would close. Such a door is only heard from when it
 * moves, so one nobody has used since the house last started is not known: said so, never drawn
 * open, and not treated as a thing that has stopped answering (store.ts, isDead).
 */
import type { Device, Room } from './api'
import { cap, isDead } from './store'

export const isGarage = (d: Device) => cap(d) === 'cover' && d.attrs.device_class === 'garage'
export const moving = (d: Device) => d.state === 'opening' || d.state === 'closing'
export const watched = (d: Device) => isGarage(d) && d.attrs.watches === true
export const notKnown = (d: Device) => watched(d) && d.state === 'unknown'

/** What stands where the button would, on a door the house only watches. */
export const WATCHED = {
  use: 'Opens and closes from its remote, or the button by the door',
  useShort: 'Use its remote or wall button',
  why: "The house can see this door and can't move it.",
  notKnown: "The house finds out where this door is each time it moves, and it hasn't moved since the house last started.",
  find: 'Light on its box',
  findWhy: 'So it can be found in the dark',
}
/* A DOOR THAT CAN'T DO WHAT WAS ASKED SAYS SO WHERE YOU REACH FOR IT (design/garage-door-says/, A,
   2 December 2026). Three cases, each from what a board of ours says beside the door's state:
     stopped   stopped part way by the house; it can only go the other way next, so that is all it offers
     lost      found part way, stopped by its own remote; the house won't guess which way it goes
     no beam   a door without safety sensors, or not yet seen to turn back; it opens and never closes from here
   Never a button that cannot work: where the button was, what to use instead. A door from anybody
   else's driver says none of this and is as it was. */
export const SAYS = {
  stopped: 'Stopped part way',
  lost: 'Part way open',
  useRemote: 'Use its remote',
  lostUse: 'Use its remote, or the button by the door',
  lostThen: 'Once it is fully open or shut, the house takes it from there.',
  lostWhy: "It was stopped with its own remote or wall button, so the house can't tell which way it will go next and won't move it.",
  upOnly: 'From here it can only go back up.',
  downOnly: 'From here it can only go back down.',
  noClose: 'Closes from its own remote or button',
  noCloseWhy: "This door has no safety sensors across its opening, so the house won't close it with nobody there to watch.",
}
const word = (d: Device) => typeof d.attrs.door === 'string' ? String(d.attrs.door) : null
export const partWay = (d: Device) => isGarage(d) && (word(d) === 'stopped' || word(d) === 'lost')
export const lost = (d: Device) => isGarage(d) && word(d) === 'lost'
/** Whether the house may close it: not a door it only watches, and not one of ours that says it may not. */
export const closes = (d: Device) => isGarage(d) && !watched(d) && d.attrs.beam !== false

/** Whether its box has a light the house can switch (design/garage-board-light/): only a board that says so. */
export const hasFind = (d: Device) => isGarage(d) && typeof d.attrs.find === 'boolean'

export type Next = { action: 'open' | 'close' | 'stop'; state: string; word: string }

const OPEN: Next = { action: 'open', state: 'opening', word: 'Open' }
const CLOSE: Next = { action: 'close', state: 'closing', word: 'Close' }

/** What the one button does now, and the state the panel shows until the house answers. Null when the
    house can do nothing with it from here: then there is no button, only what to use instead. */
export function nextFor(d: Device): Next | null {
  if (moving(d)) return { action: 'stop', state: 'open', word: 'Stop' }
  if (lost(d)) return null
  if (word(d) === 'stopped') return d.attrs.next === 'open' ? OPEN : d.attrs.next === 'close' && closes(d) ? CLOSE : null
  if (d.state === 'closed') return OPEN
  return closes(d) ? CLOSE : null
}

/** What stands in the button's place when there is no button, as a line and the reason under it. */
export function insteadOf(d: Device): { use: string; why: string } | null {
  if (nextFor(d) || watched(d)) return null
  if (lost(d)) return { use: SAYS.lostUse, why: SAYS.lostThen }
  return { use: SAYS.noClose, why: SAYS.noCloseWhy }
}

/** How long, in the fewest words: "25 min", "2 hr", "3 days". Nothing under a minute. */
export function howLong(since: number | null | undefined, now = Date.now()): string {
  if (!since) return ''
  const min = Math.floor((now / 1000 - since) / 60)
  if (min < 1) return ''
  if (min < 60) return `${min} min`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} hr`
  const days = Math.floor(hr / 24)
  return days === 1 ? '1 day' : `${days} days`
}

/** The tile's one line. */
export function tileWords(d: Device, now = Date.now()): string {
  if (notKnown(d)) return 'Not known yet'
  if (watched(d) && moving(d)) return d.state === 'opening' ? 'Opening' : 'Closing'
  if (d.state === 'opening') return 'Opening · Tap to stop'
  if (d.state === 'closing') return 'Closing · Tap to stop'
  if (d.state === 'closed') return 'Closed'
  const long = howLong(d.since, now)
  if (lost(d)) return `${SAYS.lost} · ${SAYS.useRemote}`
  if (word(d) === 'stopped') return long ? `${SAYS.stopped} · ${long}` : SAYS.stopped
  return long ? `Open · ${long}` : 'Open'
}

/** How far up the door is drawn, 0 shut to 1 right up. A door that does not say is drawn part way while it moves. */
export function raised(d: Device): number {
  const p = d.attrs.current_position
  if (p != null) return Math.max(0, Math.min(1, Number(p) / 100))
  if (notKnown(d)) return 0
  if (partWay(d)) return 0.5
  return d.state === 'closed' ? 0 : moving(d) ? 0.45 : 1
}

/** The doors in a room that Close every door would close: answering, and neither shut nor already closing. */
export const openDoors = (room: Room) => room.devices.filter(d => isGarage(d) && !isDead(d) && d.state !== 'closed' && d.state !== 'closing'
  && closes(d) && !lost(d) && !(word(d) === 'stopped' && d.attrs.next !== 'close'))

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six']
/** The room's line, only when there is more than one to close: one open door is its own tile's job. */
export function closeAllLine(room: Room): string | null {
  const n = openDoors(room).length
  return n > 1 ? `${COUNT[n] ?? n} doors open` : null
}
