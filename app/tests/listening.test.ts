// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Talking to the house, design/listening/ C: what the wave follows, how tall it stands in each state, and how
   What the house heard words and groups the sentences. The bar itself is held by e2e/listen.spec.ts. */
import { describe, expect, it } from 'vitest'
import { endpointer } from '../src/hearing'
import { amplitude } from '../src/wave'
import { heardDays } from '../src/heard'
import type { HeardRow } from '../src/api'

const RATE = 48000, FRAME = 128
const tone = (ms: number, a: number) => Float32Array.from({ length: (RATE * ms) / 1000 }, (_, i) => a * Math.sin((i * 2 * Math.PI * 220) / RATE))
function levelAfter(...parts: Float32Array[]) {
  const end = endpointer(RATE)
  for (const p of parts) for (let i = 0; i < p.length; i += FRAME) end.feed(p.subarray(i, i + FRAME))
  return end.level()
}

describe('the voice level the wave follows', () => {
  it('is nothing in a quiet room', () => {
    expect(levelAfter(tone(500, 0.001))).toBe(0)
  })
  it('rises with somebody talking, and louder is higher, and never past one', () => {
    const soft = levelAfter(tone(300, 0.001), tone(200, 0.03)), loud = levelAfter(tone(300, 0.001), tone(200, 0.2))
    expect(soft).toBeGreaterThan(0)
    expect(loud).toBeGreaterThan(soft)
    expect(loud).toBeLessThanOrEqual(1)
  })
})

describe('how tall the wave stands', () => {
  it('follows the voice while listening, from a little to the whole bar', () => {
    expect(amplitude({ phase: 'listening', level: 0, reduced: false })).toBeCloseTo(0.1)
    expect(amplitude({ phase: 'listening', level: 1, reduced: false })).toBeCloseTo(1)
    expect(amplitude({ phase: 'listening', level: 0.5, reduced: false })).toBeGreaterThan(amplitude({ phase: 'listening', level: 0.2, reduced: false }))
  })
  it('lies low while the hub works it out, whatever the voice was', () => {
    expect(amplitude({ phase: 'thinking', level: 1, reduced: false })).toBeCloseTo(0.12)
  })
  it('does not stand at all under reduced motion: the line says it instead', () => {
    expect(amplitude({ phase: 'listening', level: 1, reduced: true })).toBe(0)
  })
})

describe('what the house heard', () => {
  const now = new Date(2026, 11, 17, 19, 45)
  const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).getTime() / 1000
  const rows: HeardRow[] = [
    { at: at(16, 18, 5), said: 'play dinner in the kitchen', understood: true, text: 'Playing Dinner in the kitchen.', who: "Jordan's phone", room: 'Kitchen' },
    { at: at(17, 19, 12), said: 'dim the den land', understood: false, text: null, who: 'Kitchen screen', room: null },
    { at: at(17, 19, 40), said: 'turn the kitchen lights off', understood: true, text: 'Kitchen lights off.', who: null, room: 'Kitchen' },
  ]
  it('is today then yesterday, newest first', () => {
    const days = heardDays(rows, now)
    expect(days.map(d => d.name)).toEqual(['Today', 'Yesterday'])
    expect(days[0].lines.map(l => l.said)).toEqual(['turn the kitchen lights off', 'dim the den land'])
  })
  it("says what came of each, and which screen heard it or else the room", () => {
    const [today] = heardDays(rows, now)
    expect(today.lines[0]).toMatchObject({ ok: true, result: 'Kitchen lights off', where: 'Kitchen' })
    expect(today.lines[1]).toMatchObject({ ok: false, result: "Didn't understand", where: 'Kitchen screen' })
  })
  it('leaves out a day with nothing said', () => {
    expect(heardDays(rows.slice(1), now).map(d => d.name)).toEqual(['Today'])
    expect(heardDays([], now)).toEqual([])
  })
})
