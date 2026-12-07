// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The styles a household chooses between (design/polish/, Styles to choose from and Styles with
   depth, both decided 3 December 2026). Pins what
   each one settles, that a house that never chose is on Sky, and that a style being tried goes back
   on its own. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DUSK, STYLES, TRY_FOR, holdTrying, isStyle, keepHere, nightFrom, own, stopTrying, styleFrom, styleOf, trying, tryStyle, veilAt } from '../src/style'

describe('the styles', () => {
  it('are the ones that were picked, in the order the Look page shows them', () => {
    expect(STYLES.map(s => s.label)).toEqual(['Warm', 'Sky', 'Glass', 'Clay', 'Midnight', 'Neon', 'Ember'])
  })
  it('a house that never chose one is on Sky, and so is one that stored a style this panel does not know', () => {
    expect(styleFrom(undefined).id).toBe('sky')
    expect(styleFrom({}).id).toBe('sky')
    expect(styleFrom({ style: 'porcelain' }).id).toBe('sky')
    expect(styleFrom({ style: 'lime' }).id).toBe('sky')
  })
  it('Warm and Sky leave light or dark to the screen', () => {
    expect(STYLES.filter(s => s.shade === null).map(s => s.id)).toEqual(['warm', 'sky'])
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

describe('a style for just this screen', () => {
  afterEach(() => keepHere(null))
  it('wins over the house\'s, and a preview still wins over it', () => {
    expect(styleFrom({ style: 'sky' }, null, 'clay').id).toBe('clay')
    expect(styleFrom({ style: 'sky' }, 'neon', 'clay').id).toBe('neon')
    expect(styleFrom({ style: 'glass' }, null, 'cats').id).toBe('glass')
  })
  it('is kept on this screen, and following the house again forgets it', () => {
    keepHere('ember')
    expect(own.value).toBe('ember')
    expect(localStorage.getItem('style')).toBe('ember')
    keepHere(null)
    expect(own.value).toBe(null)
    expect(localStorage.getItem('style')).toBe(null)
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
  it('a pending save holds its preview until the request finishes', () => {
    vi.useFakeTimers()
    tryStyle('warm')
    holdTrying()
    vi.advanceTimersByTime(TRY_FOR * 2)
    expect(trying.value?.id).toBe('warm')
    stopTrying()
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

describe('at night', () => {
  it('the bright styles dim, and the dark ones and Sky do not', () => {
    expect(STYLES.filter(s => s.dims).map(s => s.id)).toEqual(['warm', 'glass', 'clay', 'ember'])
  })
  it('a house that never answered dims, and Stay as is keeps it bright', () => {
    expect(nightFrom(undefined)).toBe('dim')
    expect(nightFrom({ night: 'sometimes' })).toBe('dim')
    expect(nightFrom({ night: 'as-is' })).toBe('as-is')
    expect(veilAt(styleOf('glass'), 'as-is', -30)).toBe(0)
  })
  it('the veil comes in with the sun, from nothing at sunset to all of it at dusk, and nothing by day', () => {
    const glass = styleOf('glass')
    expect(veilAt(glass, 'dim', 30)).toBe(0)
    expect(veilAt(glass, 'dim', 0)).toBe(0)
    expect(veilAt(glass, 'dim', DUSK / 2)).toBeCloseTo(0.5)
    expect(veilAt(glass, 'dim', DUSK)).toBe(1)
    expect(veilAt(glass, 'dim', -40)).toBe(1)
    expect(veilAt(styleOf('midnight'), 'dim', -40)).toBe(0)
  })
})
