// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Sensors are read, not tapped: a room shows them as one line of readings above its tiles. */
import type { Device, Room } from './api'
import { cap, isDead, shortName } from './store'
import { t } from './words'

export const isReading = (d: Device) => ['sensor', 'motion', 'contact'].includes(cap(d))
/** The words for what a sensor says right now. */
export function readingLabel(d: Device): string {
  if (isDead(d)) return t('devices.notAnswering')
  const k = cap(d)
  if (k === 'sensor') {
    const cls = d.capability.split('.')[1]
    const unit = cls === 'temperature' ? '°' : cls === 'humidity' ? '%' : cls === 'illuminance' ? ' lx' : ''
    const v = Number(d.state)
    return Number.isFinite(v) ? `${Math.round(v)}${unit}` : d.state
  }
  if (k === 'motion') return d.state === 'on' ? t('devices.readingMotion') : t('devices.readingNoMotion')
  if (k === 'contact') return d.state === 'on' ? t('devices.readingOpen') : t('devices.readingClosed')
  return d.state
}
/** A sensor called "Motion" or "Sensor" has nothing to add to its reading; a named one ("Hallway", "Under the stairs") does. */
export function readingName(d: Device, room?: Room | null): string {
  const n = shortName(d, room)
  const kind = room ? n.slice(n.toLowerCase().startsWith(room.name.toLowerCase() + ' ') ? room.name.length + 1 : 0) : n   // "Garage temperature" in the Garage
  return /^((motion|sensor|detector|temperature|humidity)\s*)+$/i.test(kind) && (cap(d) === 'motion' || d.capability === 'sensor.temperature' || d.capability === 'sensor.humidity') ? '' : n
}
/** The icon that says what a reading is, so a reading named only for its kind can go without the name. */
export const readingIcon = (d: Device) => d.capability === 'sensor.humidity' ? 'drop' : d.capability === 'sensor.temperature' ? 'thermometer' : cap(d)
/** Motion seen or a door open: the reading lights up. */
export const readingOn = (d: Device) => (cap(d) === 'motion' || cap(d) === 'contact') && d.state === 'on'
