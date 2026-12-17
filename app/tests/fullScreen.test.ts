// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A Home Screen app reaches the bottom of the glass on an iPhone, where iOS lays it out one status bar short and the
   dock floated over an empty band (17 December): the Houses app around its frame, and the panel on its own. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fillScreen, shortBy } from '../src/fullScreen'

describe('a Home Screen app on an iPhone', () => {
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

describe('the panel added to the Home Screen by itself', () => {
  afterEach(() => vi.unstubAllGlobals())
  const page = (w: number, h: number) => {
    const root = document.createElement('div')
    Object.defineProperty(root, 'clientWidth', { get: () => w })
    Object.defineProperty(root, 'clientHeight', { get: () => h })
    return root
  }

  it('is as tall as the screen, pinned to its top', () => {
    vi.stubGlobal('navigator', { standalone: true })
    vi.stubGlobal('screen', { width: 390, height: 844 })
    const root = page(390, 785)
    fillScreen(root)
    expect(root.style.getPropertyValue('--app-h')).toBe('844px')
    expect(root.hasAttribute('data-short')).toBe(true)
    const css = readFileSync(join(__dirname, '..', 'src', 'panel.css'), 'utf8')
    expect(css).toMatch(/html\[data-short\] \.shell \{\s*position: fixed;\s*inset: 0 0 auto;/)
  })

  it('keeps 100dvh in a browser tab', () => {
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('screen', { width: 390, height: 844 })
    const root = page(390, 664)
    fillScreen(root)
    expect(root.style.getPropertyValue('--app-h')).toBe('')
    expect(root.hasAttribute('data-short')).toBe(false)
  })
})
