// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { backgroundFor } from '../src/backgrounds'

describe('Glass: your rooms behind the panes (design/glass-background/, D)', () => {
  const photos = { home: '1111111111111111', 'room:living': '2222222222222222' }
  it('uses the opened room before the screen assignment or house photo', () => {
    expect(backgroundFor(photos, 'living', 'kitchen')).toBe(photos['room:living'])
    expect(backgroundFor(photos, 'kitchen', 'living')).toBeNull()
  })
  it('uses the assigned room on Home, even when that room has no photo', () => {
    expect(backgroundFor(photos, null, 'living')).toBe(photos['room:living'])
    expect(backgroundFor(photos, null, 'kitchen')).toBeNull()
  })
  it('uses the house photo only on whole-house Home', () => {
    expect(backgroundFor(photos, null, null)).toBe(photos.home)
    expect(backgroundFor(undefined, null, null)).toBeNull()
  })
  it('accepts only hub photo IDs, never external URLs or CSS', () => {
    for (const home of ['https://example.com/a.jpg', 'url(x)', '../photo', ''])
      expect(backgroundFor({ home }, null, null)).toBeNull()
  })
})
