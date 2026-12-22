// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A phone's own column (design/duo/, A): an inset on one side only is a column the bar moves into; the same
   inset on both sides is a phone on its side, and nothing moves. */
import { describe, expect, it } from 'vitest'
import { columnOf, wideBeside, toldColumn } from '../src/column'

const none = { top: 0, right: 0, bottom: 0, left: 0 }

describe("the phone's column", () => {
  it('the Duo, open or closed, has one down the right', () => {
    expect(columnOf({ ...none, right: 84 })).toEqual({ side: 'right', width: 84 })
  })
  it('a phone with its column on the left is the same, mirrored', () => {
    expect(columnOf({ ...none, left: 84, bottom: 20 })).toEqual({ side: 'left', width: 84 })
  })
  it('an iPhone on its side has the notch at either end, so it is not a column', () => {
    expect(columnOf({ top: 0, right: 59, bottom: 21, left: 59 })).toBeNull()
  })
  it('an iPhone held upright, an iPad and a wall have none', () => {
    expect(columnOf({ top: 59, right: 0, bottom: 34, left: 0 })).toBeNull()
    expect(columnOf({ top: 24, right: 0, bottom: 20, left: 0 })).toBeNull()
    expect(columnOf(none)).toBeNull()
  })
  it('a rounded corner is not a column', () => {
    expect(columnOf({ ...none, right: 12 })).toBeNull()
  })
  it('the open Duo is wide beside its column, the closed one is not', () => {
    const c = { side: 'right' as const, width: 84 }
    expect(wideBeside(890, c)).toBe(true)
    expect(wideBeside(466, c)).toBe(false)
    expect(wideBeside(890, null)).toBe(false)
  })
})

describe('what the app says', () => {
  it('takes the column and how far down the phone draws in it', () => {
    expect(toldColumn({ side: 'right', width: 84, top: 174 })).toEqual({ side: 'right', width: 84, top: 174 })
  })
  it('takes no column as no column', () => {
    expect(toldColumn(null)).toBeNull()
  })
  it('ignores anything it cannot read, so the page goes on measuring', () => {
    expect(toldColumn(undefined)).toBeUndefined()
    expect(toldColumn({ side: 'up', width: 84 })).toBeUndefined()
    expect(toldColumn({ side: 'left', width: -3 })).toBeUndefined()
    expect(toldColumn({ side: 'left', width: 'wide' })).toBeUndefined()
  })
})
