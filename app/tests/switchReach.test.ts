// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The picture of which switches reach the hub, as design/switch-reach/ chose it on 30 November 2026: B, with A's check
   as its button. These fail on purpose if the arrangement drifts from ReachB.dc.html: the bridge in the middle, a ring
   per switch that passes a message on, the silent ones outside, and no card until there is something to say. */
import { describe, expect, it } from 'vitest'
import { HUB, MAP, anyLinks, groups, labelAt, lines, lit, outsiders, place, ringOf, ringTitles, shown, sideAt, word, type ReachState, type ReachSwitch } from '../src/switchReach'

const sw = (id: string, step: number | null, state: ReachState = 'ok'): ReachSwitch =>
  ({ switch: id, room: 'Kitchen', name: id, state, step, card: { title: id, text: [], rows: [] } })
const HOUSE = [sw('a', 0), sw('b', 1), sw('c', 1), sw('d', 1), sw('e', 1), sw('f', 2), sw('g', 2), sw('h', 2, 'slow'), sw('z', null, 'none')]
const from = (d: { x: number; y: number }) => Math.hypot(d.x - MAP.cx, d.y - MAP.cy)

describe('each switch sits as far out as the switches that pass it on', () => {
  it('puts every switch on the ring of its step', () => {
    for (const d of place(HOUSE).filter((d) => d.s.step !== null)) expect(from(d)).toBeCloseTo(MAP.radii[d.s.step!], 5)
  })
  it('keeps a switch three or more away on the outer ring, and the ring says so', () => {
    const far = [...HOUSE, sw('y', 4)]
    expect(ringOf(far.at(-1)!)).toBe(2)
    expect(ringTitles(far)[2]).toBe('Two or more switches pass it on')
    expect(ringTitles(HOUSE)).toEqual(['The bridge talks to it directly', 'One switch passes it on', 'Two switches pass it on'])
  })
  it('puts a switch that is not reaching the hub outside every ring', () => {
    const z = place(HOUSE).find((d) => d.s.switch === 'z')!
    expect(from(z)).toBeGreaterThan(MAP.radii[2] + 40)
    expect(z.x).toBeLessThan(MAP.w)
    expect(z.y).toBeLessThan(MAP.h)
  })
  it('draws no more silent switches than fit, and keeps them apart', () => {
    const many = Array.from({ length: 7 }, (_, i) => sw(`n${i}`, null, 'none'))
    const dots = place(many)
    expect(dots).toHaveLength(4)
    expect(new Set(dots.map((d) => d.y)).size).toBe(4)
    for (const d of dots) expect(from(d)).toBeGreaterThan(MAP.radii[2] + 20)
  })
  it('spreads a ring evenly, so no two switches share a place', () => {
    const ring = place(HOUSE).filter((d) => d.s.step === 1)
    const gaps = ring.map((d, i) => Math.hypot(d.x - ring[(i + 1) % ring.length].x, d.y - ring[(i + 1) % ring.length].y))
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 5)
  })
})

describe('a name is written on the side away from the middle', () => {
  it('reads outward on each side', () => {
    expect([sideAt(0), sideAt(180), sideAt(-90), sideAt(90)]).toEqual(['start', 'end', 'above', 'below'])
  })
  it('keeps every name inside the picture', () => {
    for (const d of place(HOUSE)) {
      const l = labelAt(d)
      expect(l.x).toBeGreaterThan(l.anchor === 'end' ? 90 : 0)
      expect(l.x).toBeLessThan(l.anchor === 'start' ? MAP.w - 90 : MAP.w)
      expect(l.y).toBeGreaterThan(14)
      expect(l.y + 16).toBeLessThan(MAP.h)
    }
  })
})

describe('the rings as a list', () => {
  it('counts each ring, and leaves the silent out of all of them', () => {
    expect(groups(HOUSE).map((g) => g.switches.length)).toEqual([1, 4, 3])
  })
})

describe('outside the rings', () => {
  it('keeps a switch that was never set up apart from one that went silent', () => {
    const got = outsiders([...HOUSE, sw('u', null, 'unset')])
    expect(got.map((g) => [g.title, g.switches.map((s) => s.switch)])).toEqual([['Not reaching the hub', ['z']], ['Not set up yet', ['u']]])
    expect(shown([...HOUSE.slice(0, 8), sw('u', null, 'unset')], null)).toBeNull()
  })
})

describe('the card on show', () => {
  it('is the first switch not reaching the hub until somebody taps another', () => {
    expect(shown(HOUSE, null)?.switch).toBe('z')
    expect(shown(HOUSE, 'h')?.switch).toBe('h')
  })
  it('is nothing when every switch is getting through', () => {
    expect(shown(HOUSE.slice(0, 8), null)).toBeNull()
  })
  it('says each state in a word', () => {
    expect(HOUSE.slice(-2).map(word)).toEqual(['Not every time', 'No answer'])
  })
})

/* design/switch-links/, B, picked 30 November 2026: only the certain links at rest, one switch's lines when tapped. */
describe('what each switch talks through', () => {
  const linked = HOUSE.map((s) => ({ ...s, hears: [] as string[], way: [] as string[] }))
  const by = (id: string) => linked.find((s) => s.switch === id)!
  Object.assign(by('h'), { hears: ['e'], way: ['e', 'a'] })
  Object.assign(by('e'), { hears: ['a', 'h'], way: ['a'] })
  Object.assign(by('b'), { hears: ['a', 'c', 'f'], way: ['a'] })
  const dots = place(linked)
  const dot = (id: string) => dots.find((d) => d.s.switch === id)!
  const ends = (l: { x1: number; y1: number; x2: number; y2: number }) => [[l.x1, l.y1], [l.x2, l.y2]]

  it('draws only the hub, its Wi‑Fi and the bridge’s one switch when nothing is tapped', () => {
    const got = lines(dots, null)
    expect(got.map((l) => l.kind)).toEqual(['wifi', 'own'])
    expect(ends(got[0])).toEqual([[HUB.x, HUB.y], [MAP.cx, MAP.cy]])
    expect(ends(got[1])).toEqual([[MAP.cx, MAP.cy], [dot('a').x, dot('a').y]])
    expect(lit(linked, null)).toBeNull()
  })
  it('draws a tapped switch’s way home end to end, and lights only the switches on it', () => {
    const way = lines(dots, 'h').filter((l) => l.kind === 'way')
    expect(way.map(ends)).toEqual([
      [[MAP.cx, MAP.cy], [dot('a').x, dot('a').y]], [[dot('h').x, dot('h').y], [dot('e').x, dot('e').y]], [[dot('e').x, dot('e').y], [dot('a').x, dot('a').y]]])
    expect(lines(dots, 'h').some((l) => l.kind === 'own')).toBe(false)
    expect([...lit(linked, 'h')!].sort()).toEqual(['a', 'e', 'h'])
  })
  it('draws the other switches it hears thinner, and never anybody else’s lines', () => {
    const got = lines(dots, 'b')
    expect(got.filter((l) => l.kind === 'hears').map((l) => [l.x2, l.y2])).toEqual([[dot('c').x, dot('c').y], [dot('f').x, dot('f').y]])
    expect(got).toHaveLength(1 + 1 + 2 + 1)
  })
  it('promises a tap nothing when no switch has said who it hears', () => {
    expect(anyLinks(HOUSE)).toBe(false)
    expect(anyLinks(linked)).toBe(true)
    expect(lines(place(HOUSE), 'h').map((l) => l.kind)).toEqual(['wifi', 'own'])
  })
})
