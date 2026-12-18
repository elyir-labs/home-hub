// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Away from home, as design/one-address/ chose it on 13 December 2026 (B): nobody names the house, it is asked for the
   first time somebody picks Anywhere, paid on a phone, and The hub says whether it is on. These fail on purpose if the
   words or the rule drift from the boards (AskB.dc.html, HubB.dc.html, HubA.dc.html for the row once it is on). */
import { describe, expect, it } from 'vitest'
import type { AddressState, Offer } from '../src/api'
import { awayRow, finishBy, offersOutside, price } from '../src/address'

const paid: Offer = { open: true, price: '$3 a month', pay: 'https://pay.example/start' }
const byHand: Offer = { open: true, price: null, pay: null, by_hand: true }
const closed: Offer = { open: false, price: null, pay: null }
const state = (over: Partial<AddressState> = {}): AddressState => ({ offer: paid, house: null, ...over })
const on = (over: Partial<AddressState> = {}) => state({ house: 'h-7f3k2qmx', address: 'h-7f3k2qmx.elyir.app', want: 'on', ...over })

describe('whether it can be asked for', () => {
  it('only when the service is offering and the house is not set up for it yet', () => {
    expect(offersOutside(state())).toBe(true)
    expect(offersOutside(state({ offer: closed }))).toBe(false)
    expect(offersOutside(on())).toBe(false)
    expect(offersOutside(null)).toBe(false)
  })
})

describe('the ask, said plainly', () => {
  it('draws the amount large and the rest small, and draws nothing to pay by hand', () => {
    expect(price(paid)).toEqual({ amount: '$3', rest: 'a month' })
    expect(price(byHand)).toBeNull()
  })
  it('is paid on a phone, never on the wall', () => {
    expect(finishBy(paid)).toBe('code')
    expect(finishBy(byHand)).toBe('hand')
  })
})

describe('the row on The hub', () => {
  it('says how it turns on, with no button, before anybody wanted it', () => {
    expect(awayRow(state())).toEqual({ value: 'Off', sub: 'It turns on the first time a phone is set to Anywhere on People, and is paid for on a phone.', action: null })
    expect(awayRow(state({ offer: byHand }))!.sub).toBe('It turns on the first time a phone is set to Anywhere on People.')
  })

  it('is not there when nothing can be offered', () => {
    expect(awayRow(state({ offer: closed }))).toBeNull()
    expect(awayRow(null)).toBeNull()
  })

  it('says on or off and never the house\'s name', () => {
    const until = Date.UTC(2027, 9, 1) / 1000
    const carried = awayRow(on({ on: true, carried: true, entitled_until: until }))!
    expect(carried.value).toBe('On')
    expect(carried.sub).toBe('Paid up until October 1, 2027. If it ever stops, everything at home carries on as it is.')
    expect(carried.action).toBe('Turn off')
    expect(awayRow(on({ waiting: true }))!.sub).toBe('Getting it ready. This takes about a minute.')
    expect(awayRow(on({ carried: false }))!.sub).toBe('Waiting for the payment to go through.')
    expect(awayRow(on({ offer: byHand, carried: false }))!.sub).toBe('We are turning it on.')
    const account = { payer: 't•••i@example.com', price: '$3 a month', paid_until: Date.UTC(2026, 10, 1) / 1000, cancels: false }
    expect(awayRow(on({ on: true, carried: true, entitled_until: until, paid: account }))!.sub)
      .toBe('$3 a month from the Elyir account t•••i@example.com · next on November 1, 2026. If it ever stops, everything at home carries on as it is.')
    expect(awayRow(on({ on: true, carried: true, paid: { ...account, cancels: true } }))!.sub).toMatch(/· ends on November 1, 2026\./)
    const off = awayRow(on({ want: 'off' }))!
    expect(off).toEqual({ value: 'Off', sub: 'Phones set to Anywhere work at home only until it is on again.', action: 'Turn on' })
    for (const row of [carried, off]) expect(JSON.stringify(row)).not.toMatch(/h-7f3k2qmx|elyir\.app/)
  })
})
