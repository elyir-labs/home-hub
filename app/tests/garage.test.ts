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
import { closeAllLine, howLong, isGarage, nextFor, openDoors, raised, tileWords } from '../src/garage'
import { asksTwice } from '../src/twice'
import { paneKind } from '../src/pane'
import { activity, iconFor, restingParts } from '../src/store'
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
