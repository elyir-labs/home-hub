// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The words for renaming and removing a room (design/room-edit/, A).
 *
 * Removing asks one question -- where the room's things go -- and says in a sentence each what else follows,
 * so nobody learns afterward that the hallway screen now opens on a different room or a routine has gone.
 * The button says the whole act, and the drained card left on the Rooms tab says what was done and is the
 * undo. Pinned by tests/roomEdit.test.ts.
 */
import { bringRoomBack, type Removing } from './api'
import { failed } from './code'
import { forgetRemoved, notify, removedRooms } from './store'
import { t } from './words'

/** "the Kitchen", but "Jordan's room": a possessive name already says whose. */
export const theRoom = (name: string) => /['’]s\b/.test(name) ? name : t('rooms.theRoom', { name })

const count = (n: number) => t('rooms.things', { n })
const list = (xs: string[]) => xs.length < 2 ? xs.join('') : t('rooms.listAnd', { list: xs.slice(0, -1).join(', '), last: xs[xs.length - 1] })

export function asking(things: number): string {
  return t('rooms.askingThings', { n: things })
}

export function following(f: Removing, to: string | null): string[] {
  const out = f.screens.map(s => to ? t('rooms.screenOpensOn', { screen: s, room: theRoom(to) }) : t('rooms.screenWillAsk', { screen: s }))
  const going = f.routines_going, trimmed = f.routines_trimmed
  if (going.length) out.push(t('rooms.routinesGoing', { n: going.length, names: list(going), room: theRoom(f.name) }))
  if (trimmed.length) out.push(t('rooms.routinesTrimmed', { n: trimmed.length, names: list(trimmed) }))
  return out
}

export function removeLabel(name: string, things: number, to: string | null): string {
  if (!things) return t('rooms.removeEmpty', { room: theRoom(name) })
  return to ? t('rooms.removeMove', { room: theRoom(name), things: count(things), to: theRoom(to) }) : t('rooms.removeLeave', { room: theRoom(name), things: count(things) })
}

/** What the drained card on the Rooms tab says. */
export function goneLine(things: number, to: string | null): string {
  if (!things) return t('rooms.goneNow')
  return to ? t('rooms.goneMoved', { n: things, to: theRoom(to) }) : t('rooms.goneWaiting', { n: things })
}

/** The same, as one sentence, where there is no card to say it on. */
export function goneSaid(name: string, things: number, to: string | null): string {
  const room = theRoom(name), first = room[0].toUpperCase() + room.slice(1)
  if (!things) return t('rooms.saidRemoved', { room: first })
  return to ? t('rooms.saidMoved', { n: things, room: first, to: theRoom(to) }) : t('rooms.saidWaiting', { n: things, room: first })
}

/** Bring it back, from the drained card or, where there is no Rooms tab, from the line that says it went. */
export async function bringBack(id: string): Promise<boolean> {
  const name = removedRooms[id]?.name ?? t('rooms.roomFallback')
  try { await bringRoomBack(id) } catch (e: any) { notify(failed(t('rooms.bringBackFailed', { room: theRoom(name) }), e), 'error'); return false }
  forgetRemoved(id)
  notify(t('rooms.back', { name }))
  return true
}
