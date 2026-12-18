// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Turning recording on (design/recording-on/, A): when the Cameras tab offers, which drive it offers first, and the
   words of the offer and of The hub's Cameras row, as the boards drew them. */
import { describe, expect, it } from 'vitest'
import type { RecordCamera, RecordDrive, RecordOffer } from '../src/api'
import { bestDrive, countLine, driveName, estimate, hubRow, keepSay, offering, size, why, whyShort } from '../src/recordOn'

const drive = (more: Partial<RecordDrive> = {}): RecordDrive =>
  ({ serial: 'SN1', model: 'SanDisk Extreme', bytes: 1000204886016, free: 931e9, writable: true, recording: false, ...more })
const cam = (id: string, name: string, more: Partial<RecordCamera> = {}): RecordCamera =>
  ({ id, name, room: '', can: true, maker: null, on: true, ...more })
const CAMS = [cam('f2', 'Doorbell'), cam('g1', 'Garage View'), cam('y1', 'Backyard cam'), cam('y5', 'Side gate', { can: false, maker: 'Ring', on: false })]
const offer = (more: Partial<RecordOffer> = {}): RecordOffer => ({
  can: true, on: false, plugged: false, drive: null, drives: [], days: 14, offered: [7, 14, 30], cameras: CAMS,
  declined: false, busy: false, refused: null, ...more })

describe('when the Cameras tab offers', () => {
  it('only on a hub that can record, isn’t, has a camera, and wasn’t told Not now', () => {
    expect(offering(offer(), 3)).toBe(true)
    expect(offering(offer({ can: false }), 3)).toBe(false)
    expect(offering(offer({ on: true }), 3)).toBe(false)
    expect(offering(offer(), 0)).toBe(false)
    expect(offering(offer({ declined: true }), 3)).toBe(false)
    expect(offering(null, 3)).toBe(false)
  })
  it('The hub’s Set up asks again after Not now', () => {
    expect(offering(offer({ declined: true }), 3, true)).toBe(true)
  })
})

describe('the drive', () => {
  it('is named the way its box says it', () => {
    expect(driveName(drive())).toBe('SanDisk Extreme, 1 TB')
    expect(driveName(drive({ model: '', bytes: 64e9 }))).toBe('USB drive, 64 GB')
    expect(size(931e9)).toBe('931 GB')
    expect(size(1.5e12)).toBe('1.5 TB')
    expect(size(16e12)).toBe('16 TB')
  })
  it('offered first is one the hub can write to, with the most room', () => {
    const old = drive({ serial: 'SN2', writable: false, free: 0 }), small = drive({ serial: 'SN3', free: 50e9 })
    expect(bestDrive([old, small, drive()])?.serial).toBe('SN1')
    expect(bestDrive([old])?.serial).toBe('SN2')
    expect(bestDrive([])).toBeNull()
  })
})

describe('the words', () => {
  it('say how much room, about, as the board did', () => {
    expect(keepSay(14, 3)).toBe('Clips you keep stay until you delete them. 2 weeks from 3 cameras uses about 20 GB.')
    expect(keepSay(7, 1)).toBe('Clips you keep stay until you delete them. 1 week from 1 camera uses about 3 GB.')
    expect(estimate(30, 4)).toBe(60)
  })
  it('say who a camera that can’t be recorded sends its video to', () => {
    expect(why(CAMS[3])).toBe('Can’t be recorded. Its video goes to Ring, not the hub.')
    expect(why(cam('x', 'Porch', { can: false }))).toBe('Can’t be recorded. Its video doesn’t come to the hub.')
    expect(whyShort(CAMS[3])).toBe('Side gate can’t be recorded. Its video goes to Ring.')
  })
  it('count the cameras on a phone', () => {
    expect(countLine(CAMS, new Set())).toBe('Recording 3 of 4 cameras')
    expect(countLine(CAMS.slice(0, 3), new Set())).toBe('Recording all 3 cameras')
    expect(countLine(CAMS.slice(0, 3), new Set(['g1']))).toBe('Recording 2 of 3 cameras')
  })
})

describe('The hub’s Cameras row (HubOn)', () => {
  it('says what it records, for how long, where, and what it can’t', () => {
    const o = offer({ on: true, plugged: true, drive: drive({ free: 912e9, recording: true }) })
    expect(hubRow(o)).toEqual({ value: 'Recording 3 cameras',
      sub: 'Clips kept for 2 weeks on SanDisk Extreme · 912 GB free. Side gate can’t be recorded.', button: 'Change' })
  })
  it('off, it offers Set up; with the drive pulled out, it says so', () => {
    expect(hubRow(offer())).toMatchObject({ value: 'Not recording', button: 'Set up' })
    expect(hubRow(offer({ on: true, plugged: false, drive: drive({ recording: true }) }))).toMatchObject({
      value: 'The drive isn’t plugged in', sub: 'Plug SanDisk Extreme back into the hub to keep recording.' })
  })
})
