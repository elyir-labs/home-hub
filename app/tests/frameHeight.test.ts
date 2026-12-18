// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Inside the Houses app the panel is as tall as its frame, not as 100dvh says: in the Home Screen app on an iPhone
   100dvh inside the frame came out about 52pt short, and the dock floated over an empty band (12 December). */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fitFrame } from '../src/inapp'

const SRC = join(__dirname, '..', 'src')

describe('the panel inside the app', () => {
  it('takes the frame\'s own height, and follows it when the frame changes', () => {
    const root = document.createElement('div')
    let h = 852
    Object.defineProperty(root, 'clientHeight', { get: () => h })
    const fit = fitFrame(root)
    expect(root.style.getPropertyValue('--app-h')).toBe('852px')
    h = 400
    fit()
    expect(root.style.getPropertyValue('--app-h')).toBe('400px')
  })

  it('never sizes anything by 100dvh alone, so nothing is left at the short height', () => {
    const files = ['panel.css', ...readdirSync(SRC).filter(f => f.endsWith('.vue'))]
    const bare = files.flatMap(f => readFileSync(join(SRC, f), 'utf8').split('\n')
      .map((line, i) => ({ f, i: i + 1, line: line.replace(/var\(--app-h, 100dvh\)/g, '') }))
      .filter(l => /\d+dvh/.test(l.line) && !/^\s*(\/\*|\*)/.test(l.line)))
    expect(bare.map(l => `${l.f}:${l.i}`)).toEqual([])
  })
})
