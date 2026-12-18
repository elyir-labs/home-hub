// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The rest of what is on, as small switches (design/more-on/, A). */
import { describe, expect, it } from 'vitest'
import type { Device } from '../src/api'
import { chipAct, chipFit, chipLevel, chipLook, chipPlaces, restHead } from '../src/restcard'

const dev = (id: string, capability: string, state: string, attrs: Record<string, any> = {}): Device =>
  ({ id, name: id, room_id: '', capability, state, attrs })

describe('the card, as SwitchesA.dc.html drew it', () => {
  it('has two across and three down under the last card', () => {
    expect(chipPlaces(284, 196)).toEqual({ across: 2, rows: 3 })
  })
  it('keeps one across rather than squeezing names, and at least one place', () => {
    expect(chipPlaces(246, 400).across).toBe(1)
    expect(chipPlaces(10, 10)).toEqual({ across: 1, rows: 1 })
  })
  it('shows them all when they fit, and gives the last place to the rest when they do not', () => {
    const nine = [...'abcdefghi']
    expect(chipFit(nine.slice(0, 6), 6)).toEqual({ shown: nine.slice(0, 6), more: [] })
    expect(chipFit(nine, 6)).toEqual({ shown: nine.slice(0, 5), more: nine.slice(5) })
  })
  it('counts only what is still on', () => {
    expect(restHead([dev('a', 'light', 'on'), dev('b', 'light', 'off'), dev('c', 'cover', 'open')])).toBe('2 more on')
    expect(restHead([dev('a', 'light', 'off')])).toBe('All turned off')
  })
})

describe('a chip is the big card at a third of the size', () => {
  it('turns the simple things off and back on with one tap', () => {
    expect(chipAct(dev('l', 'light', 'on'))).toEqual(['off', 'off'])
    expect(chipAct(dev('l', 'light', 'off'))).toEqual(['on', 'on'])
    expect(chipAct(dev('s', 'switch', 'on'))).toEqual(['off', 'off'])
    expect(chipAct(dev('b', 'cover', 'open'))).toEqual(['close', 'closed'])
  })
  it('opens the pane for anything that needs a second tap or its own controls', () => {
    for (const d of [dev('g', 'cover', 'open', { device_class: 'garage' }), dev('k', 'lock', 'unlocked'), dev('m', 'media', 'playing'),
      dev('c', 'charger', 'charging'), dev('v', 'vacuum', 'cleaning'), dev('x', 'light', 'unavailable')])
      expect(chipAct(d), d.capability).toBeNull()
  })
  it('carries the same level as the big card, and none once it is off', () => {
    expect(chipLevel(dev('l', 'light', 'on', { brightness: 255 }))).toBe(1)
    expect(chipLevel(dev('b', 'cover', 'open', { current_position: 70 }))).toBe(0.7)
    expect(chipLevel(dev('f', 'fan', 'on', { percentage: 40 }))).toBe(0.4)
    expect(chipLevel(dev('p', 'switch', 'on'))).toBeNull()
    expect(chipLevel(dev('l', 'light', 'off', { brightness: 255 }))).toBeNull()
  })
  it('lights a light in the lamp color and everything else in green, and nothing once off', () => {
    expect(chipLook(dev('l', 'light', 'on'))).toBe('lit')
    expect(chipLook(dev('f', 'fan', 'on'))).toBe('run')
    expect(chipLook(dev('l', 'light', 'off'))).toBe('')
  })
})
