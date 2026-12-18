// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Where the wall's code sends the phone that will read a switch's code.

   A phone sent to plain http has no live camera to offer, whatever it is allowed: that was a wall
   saying "with the camera ready" and a phone with no camera at all. */
import { describe, expect, it } from 'vitest'
import { phoneOpens } from '../src/scan'

const wall = { protocol: 'http:', host: 'localhost', hostname: 'localhost' }

describe('the address the wall hands a phone', () => {
  it('is the house’s own web address when it has one, where a phone has a live camera', () => {
    expect(phoneOpens('https://maple-court.elyir.app', wall)).toBe('https://maple-court.elyir.app/?add=switch')
  })
  it('is the hub’s name on the Wi‑Fi when the house has no address', () => {
    expect(phoneOpens(null, wall)).toBe('http://hub.local/?add=switch')
    expect(phoneOpens(undefined, { protocol: 'http:', host: '192.168.1.53', hostname: '192.168.1.53' })).toBe('http://192.168.1.53/?add=switch')
    expect(phoneOpens('', { protocol: 'http:', host: 'den.local:8080', hostname: 'den.local' })).toBe('http://den.local:8080/?add=switch')
  })
  it('never hands over something that is not an https address of the house', () => {
    for (const odd of ['http://maple-court.elyir.app', 'https://maple-court.elyir.app/elsewhere?x=1', 'javascript:alert(1)'])
      expect(phoneOpens(odd, wall)).toBe('http://hub.local/?add=switch')
  })
})
