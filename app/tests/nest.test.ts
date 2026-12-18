// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Adding Nest on a computer (design/nest/, A with B's button): which screens are a computer, what to type on one,
 * and when the job shows under Accounts.
 */
import { describe, expect, it } from 'vitest'
import { nestAddress, onComputer, ticked, underWay, type NestSetup } from '../src/nest'

const screen = (fine: boolean, width: number) => ({ matchMedia: (q: string) => ({ matches: q === '(pointer: fine)' && fine }), innerWidth: width })
const setup = (over: Partial<NestSetup>): NestSetup => ({ steps: [], at: 'project', done: 0, of: 6, flow: null, heard: 0, helper: false, helping: null, ...over })

describe('a computer', () => {
  it('is a mouse on a wide screen', () => expect(onComputer(screen(true, 1440))).toBe(true))
  it('is not a wall, a TV or a phone', () => {
    expect(onComputer(screen(false, 1440))).toBe(false)
    expect(onComputer(screen(true, 390))).toBe(false)
  })
  it('is sent to the address this screen reached the house at', () => {
    expect(nestAddress('maple.local')).toBe('maple.local/nest')
    expect(nestAddress('')).toBe('hub.local/nest')
  })
})

describe('the list of steps', () => {
  it('ticks what the person said and what the house saw, never what is still to come', () => {
    expect(['said', 'seen'].every(s => ticked(s as never))).toBe(true)
    expect(['now', 'later'].some(s => ticked(s as never))).toBe(false)
  })
})

describe('under Accounts', () => {
  it('shows once a step is done or somebody was asked, and goes when it is finished', () => {
    expect(underWay(null)).toBe(false)
    expect(underWay(setup({}))).toBe(false)
    expect(underWay(setup({ done: 2, at: 'key' }))).toBe(true)
    expect(underWay(setup({ helping: { until: 1 } }))).toBe(true)
    expect(underWay(setup({ done: 6, at: null }))).toBe(false)
  })
})
