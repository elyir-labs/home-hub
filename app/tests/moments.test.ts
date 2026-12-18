// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What the cameras saw, laid out as design/camera-recording/MomentsB and MomentsPhoneB drew it (B with C's line,
   decided 17 December 2026). The first test is the one that matters: on the wall, the mock house's eight moments
   land as four cards and a fifth for the rest, the way the board has them. */
import { describe, expect, it } from 'vitest'
import type { Moment } from '../src/api'
import { fit, heading, length, phoneFit, restCard, restRow, stamp, summary, viewerLine, whenLine } from '../src/moments'

const at = (h: number, m = 0, d = 17) => new Date(2026, 11, d, h, m).getTime() / 1000
const NOW = at(13)
const mo = (camera: string, h: number, m = 0, more: Partial<Moment> = {}): Moment => ({
  id: `${at(h, m)}.0-x`, events: [], camera, labels: ['person'], what: 'Someone at the front door',
  at: at(h, m), seconds: 24, when: '', kept: false, new: false, rang: false, going: false, ...more })
const NAMES: Record<string, string> = { f2: 'Doorbell', g1: 'Garage View', y1: 'Backyard cam' }
const names = (id: string) => NAMES[id]

const DAY = [mo('f2', 12, 42, { rang: true, new: true }), mo('g1', 11, 15), mo('y1', 10, 3), mo('f2', 9, 4),
  mo('g1', 8, 20), mo('f2', 7, 42), mo('g1', 7, 15), mo('f2', 6, 48)]

describe('the wall row', () => {
  it('holds four moments and the rest in 1360px, as the board does', () => {
    expect(fit(1360, DAY.length)).toEqual({ shown: 4, rest: 4 })
  })
  it('shows every card whole when they all fit, with no card for the rest', () => {
    expect(fit(1360, 5)).toEqual({ shown: 5, rest: 0 })
    expect(fit(1360, 2)).toEqual({ shown: 2, rest: 0 })
  })
  it('never cuts a card at the edge', () => {
    expect(fit(1100, 8)).toEqual({ shown: 3, rest: 5 })    // four fit in 1100 (4x256 + 3x20 = 1084): three and the rest
    expect(fit(255, 3)).toEqual({ shown: 0, rest: 3 })
  })
  it('the rest card says how many, since when and on which cameras', () => {
    expect(restCard(DAY.slice(4), 'today', NOW, names)).toEqual({
      count: '4 more', line: 'today, the first at 6:48 AM', cameras: 'Garage View, Doorbell' })
  })
})

describe('the phone list', () => {
  it('is three rows and one for the rest', () => {
    expect(phoneFit(8, false)).toEqual({ shown: 3, rest: 5 })
    expect(restRow(5, 'today')).toEqual({ count: '5 more', line: 'See all of today' })
  })
  it('shows one more rather than a row saying one more, and everything once opened', () => {
    expect(phoneFit(4, false)).toEqual({ shown: 4, rest: 0 })
    expect(phoneFit(8, true)).toEqual({ shown: 8, rest: 0 })
  })
})

describe('the words', () => {
  it('the section says how often and where', () => {
    expect(heading('today')).toBe('Seen today')
    expect(summary(DAY, ['f2', 'g1', 'y1'], names)).toBe('8 times, on all 3 cameras')
    expect(summary([DAY[0]], ['f2', 'g1', 'y1'], names)).toBe('once, on the Doorbell')
    expect(summary(DAY.filter(m => m.camera !== 'y1'), ['f2', 'g1', 'y1'], names)).toBe('7 times, on 2 cameras')
    expect(summary([], ['f2'], names)).toBe('Nothing yet')
  })
  it('a card says when, and that the bell was rung', () => {
    expect(whenLine(DAY[0], NOW)).toBe('12:42 PM · rang the bell')
    expect(stamp(at(20, 10, 16), NOW)).toBe('Yesterday, 8:10 PM')
    expect(stamp(at(15, 10, 14), NOW)).toBe('Monday, 3:10 PM')
    expect(length(24)).toBe('0:24')
    expect(length(72)).toBe('1:12')
  })
  it('the viewer says which camera, when and how long ago', () => {
    expect(viewerLine(DAY[0], 'Doorbell', NOW)).toBe('Doorbell · 12:42 PM, 18 minutes ago · rang the bell')
  })
})
