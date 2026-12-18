// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, expect, it } from 'vitest'
import { done, forgetDone, keptBackgrounds, markDone } from '../src/store'
afterEach(() => forgetDone(true))
it('keeps the removed image only while Undo is held on screen', () => {
  keptBackgrounds.set('home', new Blob(['photo']))
  markDone('background:home', 'Photo removed')
  forgetDone()
  expect(keptBackgrounds.has('home')).toBe(true)
  forgetDone(true)
  expect(done['background:home']).toBeUndefined()
  expect(keptBackgrounds.size).toBe(0)
})
it('releases the photo at the established long backstop too', () => {
  keptBackgrounds.set('home', new Blob(['photo']))
  markDone('background:home', 'Photo removed', Date.now() - 31 * 60_000)
  forgetDone()
  expect(keptBackgrounds.size).toBe(0)
})
