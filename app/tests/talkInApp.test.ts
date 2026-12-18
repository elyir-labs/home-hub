// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* design/orb-at-home/, C: the orb on a page with no microphone points to the Houses app, and only where the move is
   offered and the hub can hear. */
import { describe, expect, it } from 'vitest'
import { talkInApp } from '../src/move'
import type { Me } from '../src/api'

const me = (kind = 'phone', address: string | null = 'https://maple-court.elyir.app', in_app = false) =>
  ({ address, phone: { kind, in_app } }) as unknown as Me

describe('the orb pointing to the Houses app', () => {
  it('does, for a phone of a house with an address, on hub.local, when the hub can hear', () => {
    expect(talkInApp(me(), false, true, false)).toBe(true)
  })
  it('does not where the page can open a microphone itself: the orb just listens', () => {
    expect(talkInApp(me(), false, true, true)).toBe(false)
  })
  it('does not when the hub cannot hear: the tap types, as it always has', () => {
    expect(talkInApp(me(), false, false, false)).toBe(false)
  })
  it('does not on a wall, which never moves', () => {
    expect(talkInApp(me('wall'), false, true, false)).toBe(false)
  })
  it('does not in a house with no address, where there is no app to go to', () => {
    expect(talkInApp(me('phone', null), false, true, false)).toBe(false)
  })
  it('does not inside the app, or for a phone already in it', () => {
    expect(talkInApp(me(), true, true, false)).toBe(false)
    expect(talkInApp(me('phone', 'https://maple-court.elyir.app', true), false, true, false)).toBe(false)
  })
})
