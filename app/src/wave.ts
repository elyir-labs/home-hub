// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The wave inside the command bar while the house listens (design/listening/, C).
 *
 * It is the orb's own four colors laid along a line. While somebody talks it rises and falls with how loud
 * they are; once they stop it lies down into the line and one light runs along it while the hub works the
 * words out, the only time anything moves without a voice behind it. Under reduced motion nothing moves:
 * the line brightens with the voice and steps between two brightnesses while the hub works.
 *
 * Drawn on a canvas because four blurred shapes moving every frame as DOM would have to be blurred by the
 * compositor, which is what the wall's frosted glass already spends it on.
 */

export type WavePhase = 'listening' | 'thinking'
export type WaveFrame = { phase: WavePhase; level: number; t: number; reduced: boolean; light: boolean }

const COLORS = ['#8b7bff', '#57e0d0', '#ff8fc4', '#ffc98a']
const FREQ = [1.6, 2.3, 1.15, 2.9], SPEED = [0.0021, -0.0017, 0.0013, -0.0025], SIZE = [1, 0.78, 0.9, 0.62]

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
}

/** How tall the wave stands for a frame, as a share of the bar's half height. Exported for the tests. */
export function amplitude(f: Pick<WaveFrame, 'phase' | 'level' | 'reduced'>): number {
  if (f.reduced) return 0
  return f.phase === 'listening' ? 0.1 + Math.max(0, Math.min(1, f.level)) * 0.9 : 0.12
}

export function drawWave(c: CanvasRenderingContext2D, w: number, h: number, f: WaveFrame) {
  const mid = h / 2, tall = 0.5 * h, amp = amplitude(f)
  c.clearRect(0, 0, w, h)
  c.globalCompositeOperation = f.light ? 'source-over' : 'lighter'
  if (amp > 0) COLORS.forEach((color, i) => {
    const k = (0.7 * FREQ[i] * Math.PI * 2) / w, sp = SPEED[i] * (f.phase === 'thinking' ? 2.2 : 1), a = tall * amp * SIZE[i]
    const env = (x: number) => Math.pow(Math.sin((Math.PI * x) / w), 1.4)
    c.beginPath()
    for (let x = 0; x <= w; x += 4) c.lineTo(x, mid + a * env(x) * Math.sin(x * k + f.t * sp + i * 1.7))
    for (let x = w; x >= 0; x -= 4) c.lineTo(x, mid - a * env(x) * 0.35 * Math.sin(x * k * 0.8 + f.t * sp * 1.3 + i))
    c.closePath()
    const g = c.createLinearGradient(0, mid - tall, 0, mid + tall)
    const alpha = f.light ? 0.42 : 0.55
    g.addColorStop(0, rgba(color, 0)); g.addColorStop(0.5, rgba(color, alpha)); g.addColorStop(1, rgba(color, 0))
    c.fillStyle = g
    c.fill()
  })
  /* the line the wave rests on */
  const bright = f.reduced
    ? f.phase === 'thinking' ? (Math.floor(f.t / 600) % 2 ? 0.45 : 0.85) : 0.35 + 0.65 * f.level
    : 0.85
  const line = c.createLinearGradient(0, 0, w, 0)
  COLORS.forEach((color, i) => line.addColorStop(i / 3, rgba(color, bright)))
  c.globalCompositeOperation = 'source-over'
  c.fillStyle = line
  const th = Math.max(2, h / 48)
  c.fillRect(w * 0.04, mid - th / 2, w * 0.92, th)
  /* working it out: one light along the line */
  if (f.phase === 'thinking' && !f.reduced) {
    const x = ((f.t % 1100) / 1100) * 1.3 - 0.15, r = w * 0.12
    const g = c.createRadialGradient(x * w, mid, 0, x * w, mid, r)
    g.addColorStop(0, f.light ? 'rgba(90,70,200,.55)' : 'rgba(255,255,255,.9)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    c.globalCompositeOperation = f.light ? 'source-over' : 'lighter'
    c.fillStyle = g
    c.fillRect(x * w - r, mid - h / 4, r * 2, h / 2)
    c.globalCompositeOperation = 'source-over'
  }
}
