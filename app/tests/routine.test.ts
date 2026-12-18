// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* One routine, read back (design/routines/, all three together). The first test is the board: SayA's card says
   "On at 6:00 PM, off at bedtime, every day." with 6:00 PM, bedtime and every day as words to tap, and the evening
   drawn from 4 PM to midnight with the tree lit from 6 to 10:30. */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Device, Routine } from '../src/api'
import { store } from '../src/store'
import { sentence, sentenceText, line, withDays, withEnd, withStart, toggleOnly, flipDoes, withAlso, daysOf, tonight, simpleFor, fromShape, onceDay, canEnd } from '../src/routine'

const dev = (id: string, name: string, room_id: string, capability: string): Device => ({ id, name, room_id, capability, state: 'off', attrs: {} })
const tree = dev('t1', 'Christmas tree', 'living', 'switch')
const lamp = dev('l2', 'Floor lamp', 'living', 'light')
const door = dev('g2', 'Garage door', 'garage', 'garage')
const at = (h: number, m = 0) => new Date(2026, 11, 18, h, m)   // a Friday

const theTree: Routine = { id: 'christmas-tree', name: 'Christmas tree', room: 'living', when: { time: '18:00' }, if: [],
  then: [{ device: 't1', action: 'on' }], until: { bedtime: true }, after: [{ device: 't1', action: 'off' }] }

beforeEach(() => {
  store.rooms = [{ id: 'living', name: 'Living room', devices: [tree, lamp] }, { id: 'garage', name: 'Garage', devices: [door] }] as any
  store.bedtime = { at: '22:30', set: false }
  store.ambient = { ...store.ambient, location: undefined } as any
})

describe('the card, as SayA drew it', () => {
  it('reads the routine back with the words that can change', () => {
    const parts = sentence(theTree, at(14, 14))
    expect(parts.map(p => p.text).join('')).toBe('On at 6:00 PM, off at bedtime, every day.')
    expect(parts.filter(p => p.pick).map(p => [p.pick, p.text])).toEqual([['does', 'On'], ['start', 'at 6:00 PM'], ['end', 'off at bedtime'], ['days', 'every day']])
  })

  it('draws the evening from 4 PM to midnight with the tree lit from 6 to bedtime', () => {
    const l = line(theTree, at(14, 14))!
    expect([l.from, l.to]).toEqual([16 * 60, 24 * 60])
    expect(l.on).toEqual({ from: 18 * 60, to: 22 * 60 + 30 })
    expect(l.marks.find(m => m.named)?.label).toBe('Bedtime 10:30')
  })

  it('draws a morning around the morning', () => {
    const coffee: Routine = { ...theTree, when: { time: '06:30' }, until: { for: 3600 } }
    const l = line(coffee, at(14))!
    expect(l.from).toBeLessThanOrEqual(5 * 60)
    expect(l.on).toEqual({ from: 6 * 60 + 30, to: 7 * 60 + 30 })
  })
})

describe('changing a word writes the rule the brain runs', () => {
  it('days', () => {
    expect(daysOf(withDays(theTree, 'weekdays'))).toBe('weekdays')
    expect(withDays(theTree, 'weekends').if).toEqual([['weekday', 'in', ['sat', 'sun']]])
    expect(sentenceText(withDays(theTree, 'weekdays'), at(14))).toContain('on weekdays')
    const once = withDays(theTree, 'once', at(14))
    expect(once.once).toBe('2026-12-18')
    expect(sentenceText(once, at(14))).toContain('just tonight')
    expect(onceDay(theTree, at(19))).toBe('2026-12-19')
    expect(withDays(once, 'every').once).toBeUndefined()
  })

  it('the start and the end', () => {
    expect(sentenceText(withStart(theTree, { sun: 'set' }), at(14))).toBe('On at sunset, off at bedtime, every day.')
    expect(sentenceText(withStart(theTree, { sun: 'set', offset: -1800 }), at(14))).toMatch(/^On 30 minutes before sunset/)
    const noEnd = withEnd(theTree, null)
    expect(noEnd.until).toBeUndefined(); expect(noEnd.after).toBeUndefined()
    expect(withEnd(noEnd, { time: '23:00' }).after).toEqual([{ device: 't1', action: 'off' }])
    expect(sentenceText(withEnd(theTree, { for: 3600 }), at(14))).toContain('for an hour')
  })

  it('only if, and turning it the other way', () => {
    const dark = toggleOnly(theTree, 'dark')
    expect(sentenceText(dark, at(14))).toContain('only after dark')
    expect(toggleOnly(dark, 'dark').if).toEqual([])
    const both = toggleOnly(toggleOnly(theTree, 'somebody'), 'nobody')
    expect(both.if).toEqual([['presence', 'is', 'nobody']])
    const flipped = flipDoes(theTree)
    expect(flipped.then).toEqual([{ device: 't1', action: 'off' }])
    expect(flipped.after).toEqual([{ device: 't1', action: 'on' }])
  })

  it('also turns on another thing, and turns it off with the first', () => {
    const r = withAlso(theTree, 'l2')
    expect(r.then).toEqual([{ device: 't1', action: 'on' }, { device: 'l2', action: 'on' }])
    expect(r.after).toEqual([{ device: 't1', action: 'off' }, { device: 'l2', action: 'off' }])
  })

  it('offers an end only for something it knows how to undo', () => {
    expect(canEnd(theTree)).toBe(true)
    expect(canEnd({ ...theTree, then: { intent: 'movie' } })).toBe(false)
  })
})

describe('new routines from a shape', () => {
  it('a light for the evenings is on at sunset and off at bedtime', () => {
    const r = fromShape('evening', tree)
    expect([r.when, r.until, r.room]).toEqual([{ sun: 'set' }, { bedtime: true }, 'living'])
  })
  it('a door left open sends a note after ten minutes', () => {
    const r = fromShape('door', door)
    expect(r.when).toEqual({ device: 'g2', state: 'open', for: 600 })
    expect(r.then).toEqual([{ notify: 'Garage door has been open for 10 minutes.' }])
  })
})

describe('tonight, on its own', () => {
  it('lists the evening in order, ends included, and the after-dark ones apart', () => {
    const movie: Routine = { id: 'dusk', name: 'Lights at dusk', room: 'living', when: { time: '16:20' }, then: { intent: 'movie' } }
    const walk: Routine = { id: 'walk', name: 'Kitchen lights', room: 'kitchen', when: { motion: true }, if: [['sun', 'below', 0]], then: { intent: 'occupied' } }
    const weekend: Routine = { ...theTree, id: 'weekend', if: [['weekday', 'in', ['sat', 'sun']]] }
    const tn = tonight(at(14), [theTree, movie, walk, weekend])
    expect(tn.items.map(i => i.text)).toEqual(['Living room to Movie', 'Christmas tree on', 'Christmas tree off · Bedtime'])
    expect(tn.spans).toEqual([{ from: 18 * 60, to: 22 * 60 + 30, id: 'christmas-tree' }])
    expect(tn.dark).toEqual(['Kitchen lights'])
  })
  it('a routine for another day is not tonight', () => {
    expect(tonight(at(14), [{ ...theTree, once: '2026-12-19' }]).items).toEqual([])
  })
})

describe('on a thing\'s own pane', () => {
  it('finds the routine that is only this thing on a clock', () => {
    const off: Routine = { id: 'lamp-off', name: 'Floor lamp off', room: 'living', when: { bedtime: true }, then: [{ device: 'l2', action: 'off' }] }
    expect(simpleFor('t1', [theTree, off]).on?.id).toBe('christmas-tree')
    expect(simpleFor('l2', [theTree, off])).toEqual({ on: null, off })
    expect(simpleFor('t1', [toggleOnly(theTree, 'somebody')]).on).toBeNull()
    expect(simpleFor('t1', [withAlso(theTree, 'l2')]).on).toBeNull()
  })
})
