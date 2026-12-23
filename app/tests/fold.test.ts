// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* One reminder, in one place (design/polish/, One reminder, MoreC): what needs a person keeps its line, and
   everything else is one chip, opened in place. */
import { describe, expect, it } from 'vitest'
import { foldBand } from '../src/band'

const WEEK = ['passcode', 'update', 'found']

describe('the band folds', () => {
  it('a busy week with something not answering is that line and one chip', () => {
    expect(foldBand(1, WEEK, false)).toEqual({ shown: [], more: 3 })
  })
  it('with nothing that needs anybody, the first of the rest is the one reminder', () => {
    expect(foldBand(0, WEEK, false)).toEqual({ shown: ['passcode'], more: 2 })
    expect(foldBand(0, ['found'], false)).toEqual({ shown: ['found'], more: 0 })
  })
  it('opened, everything is said in full', () => {
    expect(foldBand(1, WEEK, true)).toEqual({ shown: WEEK, more: 0 })
  })
  it('a quiet house has nothing, not an empty chip', () => {
    expect(foldBand(0, [], false)).toEqual({ shown: [], more: 0 })
    expect(foldBand(2, [], false)).toEqual({ shown: [], more: 0 })
  })
})
