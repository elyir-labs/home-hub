// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A garage door on the panel, held to the board it was drawn on (design/garage-door/, A with C's
   Close every door, chosen 29 November 2026).

   It used to be a window blind called Door that opened on one tap. What is pinned here is the part
   of that which was dangerous and the part which was merely wrong: which way round the second tap
   goes, what one tap does to a door that is moving, and that doors are closed together and never
   opened together. */
import { describe, expect, it } from 'vitest'
import type { Device, Room } from '../src/api'
import { closeAllLine, closes, hasFind, howLong, insteadOf, isGarage, nextFor, notKnown, openDoors, partWay, raised, SAYS, tileWords, watched, WATCHED } from '../src/garage'
import { asksTwice } from '../src/twice'
import { paneKind, reading, whyLine } from '../src/pane'
import { activity, iconFor, isDead, restingParts } from '../src/store'
import { kindFor } from '../src/art'

const NOW = 1_800_000_000_000
const door = (id: string, state: string, more: Partial<Device> = {}, attrs: Record<string, unknown> = {}): Device =>
  ({ id, name: `${id} door`, room_id: 'garage', capability: 'cover', state, attrs: { device_class: 'garage', ...attrs }, ...more })
const blind = (state = 'open'): Device => ({ id: 'b', name: 'Blinds', room_id: 'garage', capability: 'cover', state, attrs: { current_position: 70, device_class: 'blind' } })
const room = (...devices: Device[]): Room => ({ id: 'garage', name: 'Garage', intent: 'occupied', devices })

describe('which covers are garage doors', () => {
  it('is the driver saying so, never the name', () => {
    expect(isGarage(door('left', 'closed'))).toBe(true)
    expect(isGarage(blind())).toBe(false)
    expect(isGarage({ ...door('x', 'closed'), name: 'Garage door', attrs: {} })).toBe(false)   // an older hub: still a blind, and still works
  })
  it('gets its own mark, picture and pane, and a blind keeps its own', () => {
    const d = door('left', 'closed')
    expect([iconFor(d), paneKind(d), kindFor('garage', d.name)]).toEqual(['garage', 'garage', 'garage'])
    expect([iconFor(blind()), paneKind(blind()), kindFor('cover', 'Blinds')]).toEqual(['cover', 'cover', 'blind'])
  })
})

describe('the one button', () => {
  it('opens a shut door, closes an open one, and stops one that is moving', () => {
    expect(nextFor(door('a', 'closed'))).toEqual({ action: 'open', state: 'opening', word: 'Open' })
    expect(nextFor(door('a', 'open'))).toEqual({ action: 'close', state: 'closing', word: 'Close' })
    for (const s of ['opening', 'closing']) expect(nextFor(door('a', s)).action).toBe('stop')
  })
  it('asks twice before it opens a way into the house, and never before it closes one', () => {
    expect(asksTwice('garage', 'open')).toBe('Tap again to open')
    expect(asksTwice('garage', 'close')).toBeNull()
    expect(asksTwice('garage', 'stop')).toBeNull()      // stopping a door is the undo, and an undo that asks is not one
    expect(asksTwice('cover', 'open')).toBeNull()       // a blind is still a blind
  })
})

describe('what the tile says', () => {
  it('says how long a door has been open, and nothing about how long it has been shut', () => {
    expect(tileWords(door('a', 'open', { since: NOW / 1000 - 25 * 60 }), NOW)).toBe('Open · 25 min')
    expect(tileWords(door('a', 'open', { since: NOW / 1000 - 20 }), NOW)).toBe('Open')
    expect(tileWords(door('a', 'open'), NOW)).toBe('Open')                       // a hub that does not say when
    expect(tileWords(door('a', 'closed', { since: NOW / 1000 - 9 * 3600 }), NOW)).toBe('Closed')
  })
  it('says a moving door can be stopped from where it was touched', () => {
    expect(tileWords(door('a', 'closing'), NOW)).toBe('Closing · Tap to stop')
    expect(tileWords(door('a', 'opening'), NOW)).toBe('Opening · Tap to stop')
  })
  it('counts in the fewest words', () => {
    const ago = (s: number) => howLong(NOW / 1000 - s, NOW)
    expect([ago(59), ago(60), ago(59 * 60), ago(3600), ago(23 * 3600), ago(86400), ago(3 * 86400)])
      .toEqual(['', '1 min', '59 min', '1 hr', '23 hr', '1 day', '3 days'])
  })
  it('draws the door where it is, and part way while it moves', () => {
    expect([raised(door('a', 'closed')), raised(door('a', 'open')), raised(door('a', 'closing'))]).toEqual([0, 1, 0.45])
    expect(raised(door('a', 'open', {}, { current_position: 30 }))).toBe(0.3)    // a door that does say
  })
})

describe('the room, in a line', () => {
  it('calls them doors, and keeps blinds for blinds', () => {
    expect(activity(room(door('l', 'open'), door('m', 'open'), blind('open')))).toBe('2 doors open · Blind open')
    expect(activity(room(door('l', 'open')))).toBe('Door open')
    expect(restingParts(room(door('l', 'closed'), door('m', 'closed')))).toEqual(['2 doors closed'])
  })
})

describe('Close every door', () => {
  it('is offered only when there is more than one to close', () => {
    expect(closeAllLine(room(door('l', 'closed'), door('m', 'open'), door('r', 'open')))).toBe('Two doors open')
    expect(closeAllLine(room(door('l', 'open'), door('m', 'open'), door('r', 'opening')))).toBe('Three doors open')
    expect(closeAllLine(room(door('l', 'closed'), door('m', 'open')))).toBeNull()   // one open door is its own tile's job
    expect(closeAllLine(room(door('l', 'closed'), door('m', 'closed')))).toBeNull()
  })
  it('leaves alone a door already closing, one that is not answering, and anything that is not a door', () => {
    const r = room(door('l', 'open'), door('m', 'closing'), door('r', 'unavailable'), blind('open'), door('s', 'open'))
    expect(openDoors(r).map(d => d.id)).toEqual(['l', 's'])
  })
})

/* A door the house can see and can't move (design/garage-door-watched/, A, chosen 2 December 2026). What is
   pinned is that nothing on it promises a tap will move it, that it still counts as open, that Close every
   door never counts it, and that a door not seen to move yet is not guessed at and not called broken. */
describe('a door the house only watches', () => {
  const seen = (id: string, state: string, more: Partial<Device> = {}) => door(id, state, more, { watches: true })
  it('is the house saying so, and only of a garage door', () => {
    expect(watched(seen('a', 'open'))).toBe(true)
    expect(watched(door('a', 'open'))).toBe(false)
    expect(watched({ ...blind(), attrs: { device_class: 'blind', watches: true } })).toBe(false)
  })
  it('says where it is and never that a tap would stop it', () => {
    expect(tileWords(seen('a', 'open', { since: NOW / 1000 - 40 * 60 }), NOW)).toBe('Open · 40 min')
    expect(tileWords(seen('a', 'closed'), NOW)).toBe('Closed')
    expect([tileWords(seen('a', 'closing'), NOW), tileWords(seen('a', 'opening'), NOW)]).toEqual(['Closing', 'Opening'])
  })
  it('is not known until it moves: said so, drawn shut, and not a thing that stopped answering', () => {
    const d = seen('a', 'unknown')
    expect([notKnown(d), isDead(d), tileWords(d, NOW), raised(d), reading(d)]).toEqual([true, false, 'Not known yet', 0, 'Not known yet'])
    expect(whyLine(d, [], room(d), NOW)).toBe(WATCHED.notKnown)
    expect(isDead(seen('a', 'unavailable'))).toBe(true)                        // the board itself gone quiet is still that
    expect([notKnown(door('a', 'unknown')), isDead(door('a', 'unknown'))]).toEqual([false, true])   // an ordinary door is as before
  })
  it('counts as open in the room, and is never one Close every door would close', () => {
    const r = room(seen('l', 'open'), seen('m', 'closing'), seen('r', 'unknown'))
    expect(activity(r)).toBe('Door open')
    expect([openDoors(r), closeAllLine(r)]).toEqual([[], null])
    const mixed = room(seen('l', 'open'), door('m', 'open'), door('r', 'open'))
    expect([openDoors(mixed).map(d => d.id), closeAllLine(mixed)]).toEqual([['m', 'r'], 'Two doors open'])
  })
  it('says what to use instead, in a household\'s words', () => {
    expect(WATCHED.use).toBe('Opens and closes from its remote, or the button by the door')
    expect(WATCHED.why).toBe("The house can see this door and can't move it.")
    for (const w of Object.values(WATCHED)) expect(w).not.toMatch(/listen|wire|state|sensor|beam|contact/i)
  })
})

describe('the light its box is found by', () => {
  it('is offered only for a board that says it has one', () => {
    expect(hasFind(door('a', 'closed', {}, { watches: true, find: true }))).toBe(true)
    expect(hasFind(door('a', 'closed', {}, { watches: true, find: false }))).toBe(true)   // off is still a switch
    expect(hasFind(door('a', 'closed', {}, { watches: true }))).toBe(false)
    expect(hasFind({ ...blind(), attrs: { device_class: 'blind', find: true } })).toBe(false)
    expect([WATCHED.find, WATCHED.findWhy]).toEqual(['Light on its box', 'So it can be found in the dark'])
  })
})

/* A door that can't do what was asked says so where you reach for it (design/garage-door-says/, A, chosen
   2 December 2026). Pinned: never a button that cannot work, a stopped door offers only the way it can
   go, a door found part way offers nothing and says what to use, and Close every door counts only doors
   the house can close. */
describe('a door that can\'t do what was asked', () => {
  const ours = (id: string, state: string, attrs: Record<string, unknown>, more: Partial<Device> = {}) => door(id, state, more, { beam: true, ...attrs })
  it('stopped part way offers only the way it can go next, and says so', () => {
    const up = ours('l', 'open', { door: 'stopped', next: 'open' }, { since: NOW / 1000 - 3 * 60 })
    expect([nextFor(up), tileWords(up, NOW), raised(up), partWay(up)]).toEqual([{ action: 'open', state: 'opening', word: 'Open' }, 'Stopped part way · 3 min', 0.5, true])
    expect(reading(up)).toBe('Stopped part way')
    expect(whyLine(up, [], room(up), NOW)).toBe('For 3 minutes. From here it can only go back up.')
    const down = ours('l', 'open', { door: 'stopped', next: 'close' })
    expect(nextFor(down)?.action).toBe('close')
    expect(nextFor({ ...down, attrs: { ...down.attrs, beam: false } })).toBeNull()     // down, but it may not close: no button
  })
  it('found part way offers nothing, and says what to use instead', () => {
    const d = ours('m', 'open', { door: 'lost' })
    expect([nextFor(d), tileWords(d, NOW), reading(d)]).toEqual([null, 'Part way open · Use its remote', 'Part way open'])
    expect(insteadOf(d)).toEqual({ use: SAYS.lostUse, why: SAYS.lostThen })
    expect(whyLine(d, [], room(d), NOW)).toBe(SAYS.lostWhy)
  })
  it('without safety sensors opens and stops and is never offered Close', () => {
    const open = ours('r', 'open', { door: 'open', beam: false }), shut = ours('r', 'closed', { door: 'closed', beam: false })
    expect([closes(open), nextFor(open), tileWords(open, NOW)]).toEqual([false, null, 'Open'])
    expect(insteadOf(open)).toEqual({ use: SAYS.noClose, why: SAYS.noCloseWhy })
    expect(nextFor(shut)?.action).toBe('open')
    expect(nextFor(ours('r', 'closing', { door: 'closing', beam: false }))?.action).toBe('stop')
  })
  it('Close every door counts only doors the house can close', () => {
    const r = room(ours('l', 'open', { door: 'stopped', next: 'open' }), ours('m', 'open', { door: 'lost' }), ours('r', 'open', { door: 'open', beam: false }))
    expect([openDoors(r), closeAllLine(r)]).toEqual([[], null])
    expect(activity(r)).toBe('3 doors open')                                          // part way is open everywhere it is counted
    const mixed = room(ours('a', 'open', { door: 'open' }), ours('b', 'open', { door: 'stopped', next: 'close' }), ours('c', 'open', { door: 'lost' }))
    expect(openDoors(mixed).map(d => d.id)).toEqual(['a', 'b'])
  })
  it('a door from anybody else\'s driver is as it was', () => {
    expect([nextFor(door('x', 'open'))?.action, insteadOf(door('x', 'open')), closes(door('x', 'open'))]).toEqual(['close', null, true])
  })
  it('says it in a household\'s words', () => {
    for (const w of Object.values(SAYS)) expect(w).not.toMatch(/beam|contact|lost|broker|state/i)
  })
})
