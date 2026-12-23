// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { KINDS, choiceFor, guessKind, pictureFor, pictureLine, pictureOf } from '../src/roomPictures'

describe('room pictures (design/room-pictures/, B)', () => {
  it('match a kind from the words a room is usually called, the most particular first', () => {
    const cases: [string, string | null][] = [
      ['Living room', 'living'], ['Lounge', 'living'], ['Family room', 'living'], ['Den', 'living'], ['TV room', 'living'],
      ['Kitchen', 'kitchen'], ['Dining room', 'dining'], ['Master', 'bedroom'], ['Guest bedroom', 'bedroom'],
      ['Basement bedroom', 'bedroom'], ['Nursery', 'kids'], ['Kids’ room', 'kids'], ['Playroom', 'kids'],
      ['Kids bathroom', 'bathroom'], ['En suite', 'bathroom'], ['Downstairs loo', 'bathroom'], ['Study', 'office'],
      ['Hallway', 'hallway'], ['Front door', 'hallway'], ['Front hall', 'hallway'], ['Mudroom', 'hallway'], ['Laundry', 'laundry'],
      ['Utility room', 'laundry'], ['Garage', 'garage'], ['Backyard', 'garden'], ['Front porch', 'garden'],
      ['Patio', 'garden'], ['Cellar', 'basement'], ['Robin’s room', null], ['Upstairs', null], ['Bedlam', null],
    ]
    for (const [name, kind] of cases) expect(guessKind(name), name).toBe(kind)
  })

  it('show the household’s choice first, then the name, and the house for Home', () => {
    expect(pictureOf({}, 'home', '')).toBe('house')
    expect(pictureOf({ home: 'plain' }, 'home', '')).toBeNull()
    expect(pictureOf({ 'room:a': 'garden' }, 'room:a', 'Kitchen')).toBe('garden')
    expect(pictureOf({ 'room:a': 'castle' }, 'room:a', 'Kitchen')).toBe('kitchen')
    expect(pictureOf({ 'room:a': 'plain' }, 'room:a', 'Kitchen')).toBeNull()
  })

  it('follow Glass’s order: the opened room, then this screen’s room, then the house, never borrowing', () => {
    const rooms = [{ id: 'k', name: 'Kitchen' }, { id: 'r', name: 'Robin’s room' }]
    expect(pictureFor({}, rooms, 'k', 'r')).toBe('kitchen')
    expect(pictureFor({}, rooms, null, 'k')).toBe('kitchen')
    expect(pictureFor({}, rooms, 'r', null)).toBeNull()
    expect(pictureFor({}, rooms, null, null)).toBe('house')
  })

  it('say what a row shows, and save nothing when the name already matches the tap', () => {
    expect(pictureLine({}, 'room:k', 'Kitchen')).toBe('Built-in picture: a kitchen')
    expect(pictureLine({}, 'home', '')).toBe('Built-in picture: a house')
    expect(pictureLine({}, 'room:r', 'Robin’s room')).toBe('No picture matches this name, so it has a plain background')
    expect(pictureLine({ 'room:k': 'plain' }, 'room:k', 'Kitchen')).toBe('Plain background')
    expect(choiceFor('room:k', 'Kitchen', 'kitchen')).toBeNull()
    expect(choiceFor('room:k', 'Kitchen', 'garden')).toBe('garden')
    expect(choiceFor('home', '', 'house')).toBeNull()
    expect(choiceFor('room:r', 'Robin’s room', 'plain')).toBe('plain')
  })

  it('are the kinds the hub accepts, and every one ships in both sizes', () => {
    const hub = readFileSync(resolve(__dirname, '../../brain/hub/backgrounds.py'), 'utf8')
    const listed = [...hub.match(/KINDS = \(([^)]*)\)/s)![1]!.matchAll(/"(\w+)"/g)].map(m => m[1])
    expect(listed).toEqual([...KINDS])
    for (const kind of KINDS) {
      expect(existsSync(resolve(__dirname, `../public/rooms/${kind}.webp`)), kind).toBe(true)
      expect(existsSync(resolve(__dirname, `../public/rooms/small/${kind}.webp`)), kind).toBe(true)
    }
  })
})
