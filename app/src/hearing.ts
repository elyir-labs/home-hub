// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Deciding when somebody has finished a sentence, and packing what they said for the hub.
 *
 * A tap has no letting go (docs/voice.md, *The orb already is the microphone*), so the panel decides
 * when the sentence is over, from loudness alone. No model: what was said is the hub's to work out.
 * Time is counted in samples fed, never read from a clock, so the same audio always ends the same way.
 */

/** What the hub's speech model wants. */
export const RATE = 16000
/** Quiet this long after speech, and the sentence is over. The hub then needs about a second more. */
export const QUIET = 900
/** A tap is not a promise to speak at once: somebody crosses the room, or thinks. */
export const OPENING = 6000
export const LONGEST = 15000
const LEAD = 300, TAIL = 200, BLOCK = 20
const LOUDER = 3.5, FLOOR = 0.008, ONSET = 3
/* About as loud as somebody speaking up at a wall from across a kitchen, after the browser's own gain control. */
const LEVEL_TOP = 0.1

export type Verdict = 'waiting' | 'speaking' | 'nobody' | 'done'

export function endpointer(rate: number) {
  const per = Math.round((rate * BLOCK) / 1000)
  const blocks: Float32Array[] = []
  let block = new Float32Array(per), filled = 0
  let floor = 0, loud = 0, started = false, elapsed = 0, quiet = 0, verdict: Verdict = 'waiting', last = 0

  const close = () => {
    const rms = Math.sqrt(block.reduce((s, v) => s + v * v, 0) / per)
    last = rms
    const isLoud = rms > Math.max(FLOOR, floor * LOUDER)
    blocks.push(block); block = new Float32Array(per); filled = 0
    elapsed += BLOCK
    if (!started) {
      floor = floor ? floor + (rms - floor) * (rms < floor ? 0.3 : 0.02) : rms
      loud = isLoud ? loud + 1 : 0
      if (loud >= ONSET) { started = true; quiet = 0; verdict = 'speaking' }
      else {
        while (blocks.length * BLOCK > LEAD) blocks.shift()
        if (elapsed >= OPENING) verdict = 'nobody'
      }
      return
    }
    quiet = isLoud ? 0 : quiet + BLOCK
    if (quiet >= QUIET || blocks.length * BLOCK >= LONGEST) verdict = 'done'
  }

  return {
    feed(frame: Float32Array): Verdict {
      for (let i = 0; i < frame.length && verdict !== 'done' && verdict !== 'nobody'; i++) {
        block[filled++] = frame[i]
        if (filled === per) close()
      }
      return verdict
    },
    /** How loud the voice is now, 0 to 1 above the room's own hum: what the bar's wave rises and falls with. */
    level(): number {
      const over = last - Math.max(FLOOR, floor * 1.2)
      return over <= 0 ? 0 : Math.min(1, Math.sqrt(over / LEVEL_TOP))
    },
    /** What was said, with the silence that ended it cut back to a breath. */
    take(): Float32Array {
      const keep = blocks.slice(0, Math.max(0, blocks.length - Math.max(0, quiet - TAIL) / BLOCK))
      const out = new Float32Array(keep.length * per)
      keep.forEach((b, i) => out.set(b, i * per))
      return out
    },
  }
}

/** Down to the hub's rate. Averaging each run of samples is filter enough for speech. */
export function resample(samples: Float32Array, from: number, to = RATE): Float32Array {
  if (from === to) return samples
  const step = from / to, out = new Float32Array(Math.floor(samples.length / step))
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.min(samples.length, Math.floor((i + 1) * step)))
    let sum = 0
    for (let k = a; k < b; k++) sum += samples[k]
    out[i] = sum / (b - a)
  }
  return out
}

/** 16-bit little-endian PCM, the sound alone: what goes to the hub a tenth of a second at a time for the live words. */
export function pcm16(samples: Float32Array): ArrayBuffer {
  const buf = new ArrayBuffer(samples.length * 2), v = new DataView(buf)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return buf
}

export function wav(samples: Float32Array, rate = RATE): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf)
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  text(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return buf
}
