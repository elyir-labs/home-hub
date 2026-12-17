// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The Houses app reaches the bottom of the glass on an iPhone's Home Screen, where iOS lays it out one status bar
   short and the house's dock floated over the app's dark background (17 December). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { shortBy } from '../houses/src/screen'

describe('the Houses app on the Home Screen', () => {
  it('reaches down by however far short of the screen it was laid out', () => {
    expect(shortBy(true, 390, 785, 390, 844)).toBe(59)
    expect(shortBy(true, 430, 870, 430, 932)).toBe(62)
  })

  it('leaves a page that already fills the screen alone', () => {
    expect(shortBy(true, 390, 844, 390, 844)).toBe(0)
    expect(shortBy(true, 844, 390, 390, 844)).toBe(0)
  })

  it('leaves Safari, and a window beside another app, alone', () => {
    expect(shortBy(false, 390, 785, 390, 844)).toBe(0)
    expect(shortBy(true, 507, 1000, 834, 1194)).toBe(0)
  })

  it('reaches no further than a status bar, whatever the screen claims', () => {
    expect(shortBy(true, 390, 600, 390, 844)).toBe(0)
  })

  it('carries it to every layer that is the whole screen', () => {
    const css = readFileSync(join(__dirname, '..', 'houses', 'houses.css'), 'utf8')
    for (const layer of ['.hs-field', '.hs-house', '.hs-sheet']) {
      const block = css.slice(css.indexOf(`${layer} {`)).split('}')[0]
      expect(block, layer).toContain('calc(-1 * var(--short-by, 0px))')
    }
  })
})
