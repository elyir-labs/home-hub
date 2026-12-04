// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The styles a household chooses between (design/polish/, Styles to choose from and Styles with
   depth, both decided 3 December 2026). Pins what
   each one settles, that a house that never chose is on Sky, and that a style being tried goes back
   on its own. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STYLES, TRY_FOR, isStyle, stopTrying, styleFrom, trying, tryStyle } from '../src/style'

describe('the styles', () => {
  it('are the ones that were picked, in the order the Look page shows them', () => {
    expect(STYLES.map(s => s.label)).toEqual(['Sky', 'Glass', 'Clay', 'Midnight', 'Neon', 'Ember'])
  })
  it('a house that never chose one is on Sky, and so is one that stored a style this panel does not know', () => {
    expect(styleFrom(undefined).id).toBe('sky')
    expect(styleFrom({}).id).toBe('sky')
    expect(styleFrom({ style: 'porcelain' }).id).toBe('sky')
    expect(styleFrom({ style: 'lime' }).id).toBe('sky')
  })
  it('only Sky leaves light or dark to the screen', () => {
    expect(STYLES.filter(s => s.shade === null).map(s => s.id)).toEqual(['sky'])
    expect(styleFrom({ style: 'glass' }).shade).toBe('light')
    expect(styleFrom({ style: 'clay' }).shade).toBe('light')
    expect(styleFrom({ style: 'midnight' }).shade).toBe('dark')
    expect(styleFrom({ style: 'neon' }).shade).toBe('dark')
    expect(styleFrom({ style: 'ember' }).shade).toBe('dark')
  })
  it('a preview wins over what the house stored, and a preview it does not know is ignored', () => {
    expect(styleFrom({ style: 'clay' }, 'midnight').id).toBe('midnight')
    expect(styleFrom({ style: 'clay' }, 'cats').id).toBe('clay')
    expect(isStyle('glass')).toBe(true)
    expect(isStyle('nightfall')).toBe(false)
  })
})

describe('trying one', () => {
  afterEach(() => { stopTrying(); vi.useRealTimers() })
  it('shows it for a minute and then goes back on its own', () => {
    vi.useFakeTimers()
    tryStyle('clay')
    expect(trying.value?.id).toBe('clay')
    vi.advanceTimersByTime(TRY_FOR - 1)
    expect(trying.value?.id).toBe('clay')
    vi.advanceTimersByTime(1)
    expect(trying.value).toBeNull()
  })
  it('trying another starts the minute again', () => {
    vi.useFakeTimers()
    tryStyle('clay')
    vi.advanceTimersByTime(TRY_FOR - 1000)
    tryStyle('glass')
    vi.advanceTimersByTime(TRY_FOR - 1)
    expect(trying.value?.id).toBe('glass')
  })
})
