// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The remote for a streaming box on a phone (design/phone-remote/, A): who gets it, what its head says, and how the
   swipe pad reads a finger. */
import { describe, expect, it } from 'vitest'
import type { Device } from '../src/api'
import { EDGE, STEP, TAP, axis, remoteOffered, stateLine, steps, tapKey } from '../src/remote'

const KEYS = ['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'play_pause', 'louder', 'quieter']
const dev = (attrs: Record<string, any>, state = 'idle'): Device => ({ id: 'b', name: 'Living room TV', room_id: 'living', capability: 'media', state, attrs })

describe('the remote for a streaming box', () => {
  it('is offered on a phone for a box the brain can send keys to, whatever it is doing, and not yet on the wall', () => {
    for (const state of ['off', 'standby', 'idle', 'playing']) expect(remoteOffered(dev({ keys: KEYS }, state), true)).toBe(true)
    expect(remoteOffered(dev({ keys: KEYS }), false)).toBe(false)
    expect(remoteOffered(dev({}), true)).toBe(false)
    expect(remoteOffered(dev({ keys: true }), true)).toBe(false)      // an older brain said only that it took keys, not which
  })

  it('says off, on its home screen, or what is open and whether it plays', () => {
    expect(stateLine(dev({}, 'standby'))).toBe('Off')
    expect(stateLine(dev({}, 'idle'))).toBe('On · its home screen')
    expect(stateLine(dev({ app_name: 'Netflix' }, 'idle'))).toBe('On · Netflix')
    expect(stateLine(dev({ app_name: 'Disney+' }, 'playing'))).toBe('Playing · Disney+')
    expect(stateLine(dev({ app_name: 'Disney+' }, 'paused'))).toBe('Paused · Disney+')
    expect(stateLine(dev({}, 'unavailable'))).toBe('Not answering')
  })

  it('reads a short touch as a tap, and a swipe along its longer side', () => {
    expect(axis(TAP - 2, 0)).toBeNull()
    expect(axis(40, 10)).toBe('right')
    expect(axis(-40, 10)).toBe('left')
    expect(axis(10, 40)).toBe('down')
    expect(axis(5, -40)).toBe('up')
  })

  it('sends one step as soon as a swipe starts, and another for every STEP it travels', () => {
    expect(steps(TAP - 1, 0)).toBe(0)
    expect(steps(TAP, 0)).toBe(1)
    expect(steps(TAP + STEP - 1, 0)).toBe(1)
    expect(steps(TAP + STEP, 0)).toBe(2)
    expect(steps(0, -(TAP + 3 * STEP))).toBe(4)
  })

  it('takes a tap in the middle as OK and a tap near an edge as one step that way', () => {
    const w = 346, h = 360
    expect(tapKey(w / 2, h / 2, w, h)).toBe('ok')
    expect(tapKey(EDGE - 10, h / 2, w, h)).toBe('left')
    expect(tapKey(w - 10, h / 2, w, h)).toBe('right')
    expect(tapKey(w / 2, 8, w, h)).toBe('up')
    expect(tapKey(w / 2, h - 8, w, h)).toBe('down')
  })
})
