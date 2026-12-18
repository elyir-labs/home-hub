// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { readSource } from './source'
import { countWord, foundLine, nameFor, next, progress, said, steps, switchLine, switchName, switchSaw, type SwitchRow } from '../src/switchSetup'

/* Setting a wall switch up on its light, pinned to the board that was picked (design/switch-setup/, C).
   The order is the argument: what can be seen first, what has to be said last. */
describe('the steps of setting a switch up', () => {
  it('goes light, dim, the other switch, walking in, then room and name', () => {
    expect(steps({ light: true })).toEqual(['light', 'dim', 'other', 'walkin', 'room', 'end'])
  })

  it('skips dimming and walking in for the far switch of a pair, which has no light of its own', () => {
    expect(steps({ light: false })).toEqual(['light', 'other', 'room', 'end'])
    expect(next('light', { light: false })).toBe('other')
  })

  it('counts five steps, and never the end', () => {
    expect(progress('dim', { light: true })).toEqual({ n: 2, of: 5 })
    expect(progress('other', { light: false })).toEqual({ n: 2, of: 3 })
  })

  it('keeps the answers so far above the question, in sentences', () => {
    const rows = said('other', { light: true, dims: true })
    expect(rows.map(r => r.answer)).toEqual(['it controls a light', 'it dimmed'])
  })

  it('names a light after its room unless somebody typed a name of their own', () => {
    expect(nameFor('Hallway', 'Brilliant switch 0020', '')).toBe('Brilliant switch 0020')
    expect(nameFor('Hallway', '', '')).toBe('Hallway light')
    expect(nameFor('Kitchen', 'Hallway light', 'Hallway light')).toBe('Kitchen light')
  })
})

describe('two switches for one light, set up from either end (two switches, B)', () => {
  it('started at the far end, the light is set up from the switch added second, and the other switch is not asked for again', () => {
    const a = { light: true, otherFirst: true, partner: 'the other end' }
    expect(next('dim', a)).toBe('walkin')
    expect(said('walkin', a).map(r => r.answer)).toEqual(['the switch just added has the light', 'the other end'])
  })
})

describe('dimming is a choice, apart from what the bulbs can do (dimming is your choice, A)', () => {
  it('says what was found under the choice, and nothing when it was never found', () => {
    expect(foundLine({ canDim: true })).toBe('Its bulbs can dim · you saw it')
    expect(foundLine({ canDim: false })).toBe('Its bulbs can’t dim · you saw it')
    expect(foundLine({})).toBe('')
  })

  it('says how the switch is set up in one line on the light', () => {
    expect(switchLine({ light: true, dims: true, walkin: 'on_off' })).toBe('Wall switch · dims · comes on when someone walks in')
    expect(switchLine({ light: true, dims: false, walkin: 'nothing' })).toBe('Wall switch · on and off only')
  })
})

describe('the board it was built from', () => {
  const canvas = JSON.parse(readFileSync('../design/switch-setup/canvas.json', 'utf8'))

  it('is the one that was decided', () => {
    expect(canvas.pages[0].decided.chose).toMatch(/^C/)
  })

  it('asks about the bulbs by what was seen on the way down, with the four answers the board draws', () => {
    const board = readFileSync('../design/switch-setup/DimDownA.dc.html', 'utf8')
    const vue = readSource('src/SwitchSetup.vue')
    for (const answer of ['It got dimmer, smoothly, all the way down', 'It stayed bright, then went off near the end',
                          'It flickered or buzzed', 'I can&rsquo;t see it from here']) {
      expect(board).toContain(answer)
      expect(vue).toContain(answer.replace('&rsquo;', '’'))
    }
  })

  it('names the row for the choice it is, and the light points back to it', () => {
    const choose = canvas.pages.find((p: { id: string }) => p.id === 'choose')
    expect(choose.decided.chose).toMatch(/^A/)
    expect(readSource('src/SwitchSetup.vue')).toContain('From the switch')
    expect(readFileSync('src/Opened.vue', 'utf8')).toContain('pane-switch')
  })

  it('never sends anybody to the tab in the middle of the dim test (dim test A, picked 22 November)', () => {
    const dimTest = canvas.pages.find((p: { id: string }) => p.id === 'dim-test')
    expect(dimTest.decided.chose).toMatch(/^A/)
    const vue = readSource('src/SwitchSetup.vue')
    expect(vue).not.toContain('Watch again')
    expect(vue).not.toContain('It didn’t change')
  })
})

/* Two switches for one light, on the light's own screen (design/switch-pair/, B, picked 30 November). */
describe('a light with two switches', () => {
  const noon = new Date(2026, 10, 30, 12, 0).getTime()
  const row = (over: Partial<SwitchRow> = {}): SwitchRow => ({ switch: '0030', light: true, name: null, sees: 'now', since: noon / 1000, ...over })

  it('tells them apart by which has the light, until somebody names one', () => {
    expect(switchName(row())).toBe('Switch with the light')
    expect(switchName(row({ light: false }))).toBe('Other switch')
    expect(switchName(row({ light: false, name: 'Top of the stairs' }))).toBe('Top of the stairs')
  })

  it('says what each sensor last saw', () => {
    expect(switchSaw(row(), noon)).toBe('Sees someone now')
    expect(switchSaw(row({ sees: 'before', since: new Date(2026, 10, 30, 6, 52).getTime() / 1000 }), noon)).toMatch(/^Last saw someone at 6:52/)
    expect(switchSaw(row({ sees: 'before', since: new Date(2026, 10, 29, 18, 52).getTime() / 1000 }), noon)).toMatch(/^Last saw someone yesterday, 6:52/)
    expect(switchSaw(row({ sees: 'silent' }), noon)).toBe('Not answering')
    expect(switchSaw(row({ sees: 'none', since: null }), noon)).toBe('')
  })

  it('leaves "Wall switch" off the line under them, which the rows have said', () => {
    expect(switchLine({ light: true, dims: false, walkin: 'on_off' }, true)).toBe('On and off only · comes on when someone walks in')
    expect(switchLine({ light: true, dims: true, walkin: 'nothing' }, true)).toBe('Dims')
  })

  it('was built from the board that was picked', () => {
    const canvas = JSON.parse(readFileSync('../design/switch-pair/canvas.json', 'utf8'))
    expect(canvas.pages[0].decided.chose).toMatch(/^B/)
  })
})

/* design/switch-more/, A with B's counting words (30 November 2026): a light can have more than two
   switches, so the screen counts them and nothing says Both. */
describe('more than two switches for one light', () => {
  it('counts them in a word', () => {
    expect([2, 3, 4].map(countWord)).toEqual(['Two', 'Three', 'Four'])
    expect(countWord(12)).toBe('12')
  })
})
