// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* When a sentence is over, and what is sent to the hub. A tap has no letting go, so these numbers are
   what a person feels: cut off mid-sentence if the panel is impatient, left hanging if it is not. */
import { describe, expect, it } from 'vitest'
import { endpointer, resample, wav, OPENING, QUIET, LONGEST, RATE, type Verdict } from '../src/hearing'

const FRAME = 128
const hiss = (ms: number, rate = 48000) => Float32Array.from({ length: (rate * ms) / 1000 }, (_, i) => 0.001 * Math.sin(i * 1.7))
const voice = (ms: number, rate = 48000) => Float32Array.from({ length: (rate * ms) / 1000 }, (_, i) => 0.2 * Math.sin((i * 2 * Math.PI * 220) / rate))
const join = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
/** Feed it the way a microphone does, a small frame at a time, and say when it made up its mind. */
function run(audio: Float32Array, rate = 48000) {
  const end = endpointer(rate)
  let verdict: Verdict = 'waiting', at = 0
  for (; at < audio.length && verdict !== 'done' && verdict !== 'nobody'; at += FRAME) verdict = end.feed(audio.subarray(at, at + FRAME))
  return { verdict, ms: (at / rate) * 1000, said: end.take() }
}

describe('deciding somebody has finished', () => {
  it('ends a sentence a little under a second after the last word', () => {
    const r = run(join(hiss(500), voice(1200), hiss(3000)))
    expect(r.verdict).toBe('done')
    expect(r.ms).toBeGreaterThanOrEqual(500 + 1200 + QUIET - 40)
    expect(r.ms).toBeLessThanOrEqual(500 + 1200 + QUIET + 60)
  })

  it('does not cut off a pause to think in the middle', () => {
    const r = run(join(hiss(300), voice(600), hiss(QUIET - 200), voice(600), hiss(3000)))
    expect(r.verdict).toBe('done')
    expect(r.ms).toBeGreaterThan(300 + 600 + QUIET - 200 + 600 + QUIET - 40)
  })

  it('waits six seconds for somebody to start, then gives up without sending anything', () => {
    const r = run(hiss(OPENING + 1000))
    expect(r.verdict).toBe('nobody')
    expect(r.ms).toBeGreaterThanOrEqual(OPENING - 20)
    expect(r.ms).toBeLessThanOrEqual(OPENING + 60)
  })

  it('is still listening while somebody is still talking', () => {
    expect(run(join(hiss(200), voice(3000))).verdict).toBe('speaking')
  })

  it('does not take a door slamming for a sentence starting', () => {
    expect(run(join(hiss(500), voice(30), hiss(1500))).verdict).toBe('waiting')
  })

  it('hears a quiet voice in a room with a fan running', () => {
    const fan = (ms: number) => hiss(ms).map((v) => v * 6)
    const said = voice(1000).map((v) => v * 0.25)
    expect(run(join(fan(1500), said, fan(2000))).verdict).toBe('done')
  })

  it('stops a sentence that never ends', () => {
    const r = run(join(hiss(200), voice(LONGEST + 2000)))
    expect(r.verdict).toBe('done')
    expect(r.said.length / 48000).toBeLessThanOrEqual(LONGEST / 1000 + 0.05)
  })
})

describe('what is sent to the hub', () => {
  it('keeps a breath before the first word and cuts the silence after the last', () => {
    const r = run(join(hiss(2000), voice(1000), hiss(3000)))
    const seconds = r.said.length / 48000
    expect(seconds).toBeGreaterThan(1.2)
    expect(seconds).toBeLessThan(1.7)
  })

  it('is at the rate the speech model wants, whatever the microphone gave', () => {
    const out = resample(voice(1000, 48000), 48000)
    expect(out.length).toBe(RATE)
    expect(Math.max(...out)).toBeGreaterThan(0.15)       // the voice survived the averaging
    expect(resample(out, RATE)).toBe(out)
    expect(resample(voice(1000, 44100), 44100).length).toBe(RATE)
  })

  it('is a WAV any reader opens: 16-bit, one channel', () => {
    const v = new DataView(wav(Float32Array.from([0, 1, -1, 2]), RATE))
    const text = (at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => v.getUint8(at + i)))
    expect([text(0), text(8), text(36)]).toEqual(['RIFF', 'WAVE', 'data'])
    expect([v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([1, RATE, 16, 8])
    expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)]).toEqual([0, 32767, -32768, 32767])
  })
})
