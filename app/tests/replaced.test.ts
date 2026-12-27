// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A new thermostat in place of the old one, pinned to the board picked on 27 December 2026
   (design/matter-thermostat/, C): the one sentence on Added., a tick for each thing that moved, and a line for a
   routine step the new one can't do. */
import { describe, expect, it } from 'vitest'
import { candidateSub, routinesLine, ticks, tookSentence, type TookOver } from '../src/replaced'

const took: TookOver = { from: 'climate.nest', name: 'Hallway thermostat', quiet_since: null, room: 'Hallway', room_id: 'hall',
  routines: ['Bedtime', 'Leaving', 'Morning'], follows: 'Bedroom', missing: [{ routine: 'Leaving', id: 'leaving', what: 'eco' }] }

describe('a thermostat that took over', () => {
  it('says when the old one went quiet, and says nothing about time when it was still answering', () => {
    expect(tookSentence({ ...took, quiet_since: 1_800_000_000 }).key).toBe('adding.tookOverQuiet')
    expect(tookSentence({ ...took, quiet_since: 1_800_000_000 }).time).toMatch(/\d{1,2}:\d{2}/)
    expect(tookSentence(took)).toEqual({ key: 'adding.tookOver' })
  })

  it('names the routines that moved the way a person counts them', () => {
    expect(routinesLine(['Bedtime'])).toBe('The Bedtime routine')
    expect(routinesLine(['Bedtime', 'Leaving'])).toBe('Bedtime and Leaving')
    expect(routinesLine(['Bedtime', 'Leaving', 'Morning'])).toBe('Bedtime and 2 other routines')
    expect(routinesLine(['Bedtime', 'Leaving', 'Away', 'Noon'])).toBe('Bedtime and 3 other routines')
  })

  it('ticks what moved in the board\'s order, then the step it can\'t do', () => {
    expect(ticks(took)).toEqual([
      { text: 'Its name and room' },
      { text: 'Bedtime and 2 other routines' },
      { text: 'Follows the temperature in Bedroom' },
      { text: 'Leaving sets eco, which this one doesn’t have.', missing: true },
    ])
  })

  it('leaves out what did not move', () => {
    expect(ticks({ ...took, room: null, routines: [], follows: null, missing: [] })).toEqual([{ text: 'Its name' }])
  })

  it('says of each thermostat it asks about where it is and whether it answers', () => {
    expect(candidateSub({ id: 'a', name: 'Upstairs', room: 'Landing', answering: true, quiet_since: null })).toBe('Landing · answering')
    expect(candidateSub({ id: 'b', name: 'Den', room: null, answering: false, quiet_since: null })).toBe('not answering')
  })
})
