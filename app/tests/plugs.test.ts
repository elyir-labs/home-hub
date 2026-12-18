// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What a plug draws and its limit, as design/plug-power/ chose them on 18 December 2026: C for what it
   draws (CardC, PaneC), A for its limit (LineA, LineOpenA). */
import { describe, expect, it } from 'vitest'
import type { Device } from '../src/api'
import { cutHeld, cutOut, dayBars, limitChoices, limitSay, limitWord, paneUsing, tileUsing, totals } from '../src/plugs'

const plug = (attrs: Record<string, any> = {}, state = 'on'): Device =>
  ({ id: 'o3', name: 'Office plug', room_id: 'office', capability: 'switch', state,
     attrs: { metered: true, watts: 1240, working: true, today_kwh: 4.6, month_kwh: 61, cuts_out: 1800, ...attrs } })
const said = (s: { before: string; amount: string; after: string } | null) => s && s.before + s.amount + s.after

describe('the card (CardC)', () => {
  it('says what it draws, in kW, only while working', () => {
    expect(said(tileUsing(plug()))).toBe('Using 1.2 kW')
    expect(tileUsing(plug())!.amount).toBe('1.2 kW')
    expect(said(tileUsing(plug({ watts: 140 })))).toBe('Using 140 W')
  })
  it('says nothing new for a lamp, a sleeping charger, or a plug that is off', () => {
    expect(tileUsing(plug({ working: false, watts: 42 }))).toBeNull()
    expect(tileUsing(plug({}, 'off'))).toBeNull()
    expect(tileUsing({ ...plug(), attrs: {} })).toBeNull()
  })
})

describe('the pane (PaneC)', () => {
  it('says now in watts and since when, then the totals', () => {
    const at = new Date(2026, 11, 18, 12, 52).getTime() / 1000
    expect(said(paneUsing(plug({ working_since: at })))).toBe('Using 1,240 W right now, since 12:52 PM.')
    expect(said(paneUsing(plug()))).toBe('Using 1,240 W right now.')
    expect(totals(plug()).map(said)).toEqual(['4.6 kWh today', '61 kWh this month'])
    expect(paneUsing(plug({ working: false }))).toBeNull()
  })
  it('draws the hours so far against the tallest, the hour under way, and stubs for the rest', () => {
    const hours = [0, 0, 0.5, 1, 0.25, null, null]
    const bars = dayBars(hours, 4)
    expect(bars.map(b => b.when)).toEqual(['past', 'past', 'past', 'past', 'now', 'later', 'later'])
    expect(bars.map(b => b.height)).toEqual([0, 0, 0.5, 1, 0.25, 0, 0])
  })
})

describe('its limit (LineA, LineOpenA)', () => {
  it('is one quiet line, only on a plug that can cut out', () => {
    expect(limitSay(plug())).toBe('Cuts out above 1,800 W')
    expect(limitSay(plug({ cuts_out: 0 }))).toBe('Never cuts out')
    expect(limitSay(plug({ cuts_out: undefined }))).toBeNull()
  })
  it('opens into Never, 1,200 W and 1,800 W, and keeps a limit set elsewhere beside them', () => {
    expect(limitChoices(plug()).map(limitWord)).toEqual(['Never', '1,200 W', '1,800 W'])
    expect(limitChoices(plug({ cuts_out: 2500 })).map(limitWord)).toEqual(['Never', '1,200 W', '1,800 W', '2,500 W'])
  })
})

/* design/plug-cutout/, A in amber, decided 18 December 2026: held, in the words copy.md asks for. */
describe('a plug that cut out', () => {
  const at = new Date(2026, 11, 18, 12, 52).getTime() / 1000
  const cut = (more: Record<string, any> = {}, state = 'off') => plug({ watts: 0, working: false, cut_at: at, cut_watts: 1950, ...more }, state)

  it('is held, with what happened and the one step', () => {
    expect(cutHeld(cut())).toEqual({
      held: 'cut', state: 'Cut out', text: 'It turned off at 12:52 PM while drawing 1,950\u00a0W. Its limit is 1,800\u00a0W.',
      next: 'Press the button on the plug', after: 'That turns it back on. If it cuts out again, unplug one of the devices on it.',
    })
  })

  it('ends the moment the plug is on again', () => {
    expect(cutOut(cut({}, 'on'))).toBe(false)
    expect(cutHeld(cut({}, 'on'))).toBeNull()
  })

  it('is never said of a plug the brain did not say it of', () => {
    expect(cutOut(plug({ working: false, watts: 0 }, 'off'))).toBe(false)
  })
})
