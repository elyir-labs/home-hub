// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A screen on the wall that is not the hub (design/companion/, C).

   The wall unit and the tablet open the panel with ?screen=1. That is remembered, so a reload or a
   restart without it is still a screen. A screen joins the house the way a phone does, then says
   which room it hangs in: it opens on that room and wakes to it. The room is kept here as well as on
   the hub, because a house with no passcode has no phone records to keep it on. */
import { ref } from 'vue'
import type { Phone, Room } from './api'
import { kindFor } from './art'
import { t } from './words'

const SCREEN = 'screen', ROOM = 'screen-room', ID = 'screen-id', KIND = 'screen-kind'

function get(k: string) { try { return localStorage.getItem(k) } catch { return null } }
function put(k: string, v: string | null) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch {} }

export function isScreen(search = location.search): boolean {
  if (new URLSearchParams(search).get('screen') === '1') { put(SCREEN, '1'); return true }
  return get(SCREEN) === '1'
}

/** This screen's own id at the hub, made once and kept: a house with no passcode has no phone record to name it by (design/which-tv/). */
export function screenId(): string {
  let id = get(ID)
  if (!id || !/^[a-f0-9]{32}$/.test(id)) { id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); put(ID, id) }
  return id
}

/** What somebody said this screen is on This screen, which beats the panel's own guess (design/which-tv/, B's row). */
export type ScreenKind = 'tv' | 'wall'
export const screenKind = (): ScreenKind | null => { const k = get(KIND); return k === 'tv' || k === 'wall' ? k : null }
export const keepScreenKind = (k: ScreenKind) => put(KIND, k)

const room = ref(get(ROOM))   // a ref, so the panel notices when the room is changed from How it looks
export const screenRoom = () => room.value
export function keepScreenRoom(id: string | null) { room.value = id; put(ROOM, id) }

/** The room a screen opens on and wakes to, if it has one the house still has. */
export function homeRoom(rooms: Room[], screen = isScreen(), id = screenRoom()): string | null {
  return screen && id && rooms.some(r => r.id === id) ? id : null
}

/** Ask which room this screen is in: a screen, in the house, with no room yet (or one since taken away). */
export function needsRoom(rooms: Room[], screen = isScreen(), id = screenRoom()): boolean {
  return screen && rooms.length > 0 && !homeRoom(rooms, screen, id)
}

const WORD: Record<string, string> = { lock: t('app.wordDoor'), tv: t('app.wordTv'), speaker: t('app.wordSpeaker'), thermostat: t('app.wordHeating'), camera: t('app.wordCamera'),
  doorbell: t('app.wordDoorbell'), blind: t('app.wordBlinds'), fan: t('app.wordFan'), plug: t('app.wordPlug'), vacuum: t('app.wordVacuum'), charger: t('app.wordCharger') }

/** What is in a room, in the few words under its name: "4 lights · door". */
export function roomLine(room: Room, screens: Phone[] = []): string {
  const others = screens.filter(p => p.room === room.id && !p.me)
  if (others.length) return t('app.screensAlready', { n: others.length })
  const lights = room.devices.filter(d => d.capability === 'light').length
  const words: string[] = []
  for (const d of room.devices) {
    if (d.capability === 'light') continue
    const k = kindFor(d.capability, d.name), w = k && WORD[k]
    if (w && !words.includes(w)) words.push(w)
  }
  const parts = [lights ? t('app.roomLights', { n: lights }) : '', ...words.slice(0, lights ? 1 : 2)].filter(Boolean)
  return parts.length ? parts.join(' · ') : t('app.nothingInIt')
}

/** The button under the rooms: "Open on the hallway", or "Open on Jordan's room" for a name that is somebody's. */
export function openOn(name: string): string {
  return /['’]/.test(name) ? t('app.openOnNamed', { name }) : t('app.openOnThe', { name: name.toLowerCase() })
}
