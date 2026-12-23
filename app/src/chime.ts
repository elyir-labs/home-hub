// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The three short sounds of talking to the house, and the loudspeaker the spoken answer comes out of
 * (design/listening/, behind every direction).
 *
 * Two notes rising when it starts listening, one soft tick when it has heard you, two falling when it did
 * not catch you. Each is under a quarter of a second and made here from sine waves, so there is no file to
 * fetch and nothing that needs the internet or the hub's voice. Typing makes no sound.
 *
 * Why the answer goes through here too: Safari plays sound from a page only when a tap started it, and the
 * spoken answer arrives seconds after the tap, so `new Audio(url).play()` was refused on an iPhone without a
 * word. An AudioContext resumed inside the tap stays allowed for the rest of the page's life, so `wake()` is
 * called from the tap itself and the answer is played through the same context.
 */
import { send } from './door'

let ctx: AudioContext | null = null
let playing: AudioBufferSourceNode | null = null
let asked = 0   // a clip still on its way when it is hushed must not start once it lands

/** Called from inside the tap that starts listening. Everything that sounds later depends on it. */
export function wake() {
  if (typeof AudioContext === 'undefined') return
  try {
    ctx = ctx ?? new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch { ctx = null }
}

export type Tone = 'listening' | 'heard' | 'missed'
/* [frequency, start, length, gain]: E5 then B5 rising, one D6, G5 down to C5 */
const TONES: Record<Tone, [number, number, number, number][]> = {
  listening: [[659.25, 0, 0.16, 0.11], [987.77, 0.075, 0.22, 0.09]],
  heard: [[1174.66, 0, 0.18, 0.07]],
  missed: [[783.99, 0, 0.16, 0.09], [523.25, 0.09, 0.24, 0.08]],
}

/** Play one of the three. `soft` halves it, for a room that has gone to bed. */
export function tone(kind: Tone, soft = false) {
  if (!ctx) return
  /* the first tone is asked for in the same tap that woke the context, which may still be starting */
  if (ctx.state === 'suspended') { void ctx.resume().then(() => ctx?.state === 'running' && tone(kind, soft)); return }
  if (ctx.state !== 'running') return
  const now = ctx.currentTime, out = ctx.destination
  for (const [f, at, len, g] of TONES[kind]) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), v = ctx.createGain(), v2 = ctx.createGain()
    o.frequency.value = f
    o2.frequency.value = f * 2
    v2.gain.value = 0.18
    const peak = soft ? g / 2 : g
    v.gain.setValueAtTime(0, now + at)
    v.gain.linearRampToValueAtTime(peak, now + at + 0.012)
    v.gain.exponentialRampToValueAtTime(0.0001, now + at + len)
    o.connect(v); o2.connect(v2); v2.connect(v); v.connect(out)
    for (const n of [o, o2]) { n.start(now + at); n.stop(now + at + len + 0.05) }
  }
}

/** Play a clip from the hub through the context the tap woke. False where there is none, so the caller can
 *  fall back to a plain audio element (a typed sentence never gets here: only a spoken one is answered aloud). */
export function playClip(url: string, done?: () => void): boolean {
  if (!ctx || ctx.state !== 'running') return false
  const c = ctx
  hushClip()
  const mine = asked
  void (async () => {
    try {
      const bytes = await (await send(url)).arrayBuffer()
      const buf = await c.decodeAudioData(bytes)
      if (mine !== asked) return
      const src = c.createBufferSource()
      src.buffer = buf
      src.connect(c.destination)
      src.onended = () => { if (playing === src) { playing = null; done?.() } }
      playing = src
      src.start()
    } catch (e) { console.warn('[chime] could not play the answer', e); if (mine === asked) done?.() }
  })()
  return true
}

export function hushClip() {
  asked++
  if (playing) { try { playing.stop() } catch {} playing = null }
}
