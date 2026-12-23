// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A built-in picture behind Glass for a room with no photo of its own, matched from the room's
   name (design/room-pictures/, B, Soft clay, chosen December 12, 2026). Home shows the house.
   A household can choose another picture or a plain background; the hub keeps only that choice,
   and the kinds here must stay the hub's KINDS in brain/hub/backgrounds.py. */
import { t } from './words'

export const KINDS = ['living', 'kitchen', 'dining', 'bedroom', 'kids', 'bathroom', 'office', 'hallway', 'laundry',
  'garage', 'garden', 'basement', 'house'] as const
export type Kind = typeof KINDS[number]
export type Pictures = Record<string, string>

export const NAMES: Record<Kind, string> = {
  living: t('look.kindLiving'), kitchen: t('look.kindKitchen'), dining: t('look.kindDining'), bedroom: t('look.kindBedroom'),
  kids: t('look.kindKids'), bathroom: t('look.kindBathroom'), office: t('look.kindOffice'), hallway: t('look.kindHallway'),
  laundry: t('look.kindLaundry'), garage: t('look.kindGarage'), garden: t('look.kindGarden'), basement: t('look.kindBasement'),
  house: t('look.kindHouse'),
}
const A: Record<Kind, string> = {
  living: t('look.kindALiving'), kitchen: t('look.kindAKitchen'), dining: t('look.kindADining'), bedroom: t('look.kindABedroom'),
  kids: t('look.kindAKids'), bathroom: t('look.kindABathroom'), office: t('look.kindAOffice'), hallway: t('look.kindAHallway'),
  laundry: t('look.kindALaundry'), garage: t('look.kindAGarage'), garden: t('look.kindAGarden'), basement: t('look.kindABasement'),
  house: t('look.kindAHouse'),
}

// The most particular room wins: a kids' bathroom is a bathroom, a basement bedroom a bedroom.
const WORDS: [Kind, RegExp][] = [
  ['bathroom', /\b(bath(room)?s?|loo|toilet|washroom|en ?suite|restroom|powder room|shower|wc)\b/],
  ['laundry', /\b(laundry|utility)\b/],
  ['kitchen', /\b(kitchen(ette)?|pantry)\b/],
  ['dining', /\b(dining|breakfast nook)\b/],
  ['garage', /\b(garage|workshop|shed)\b/],
  ['office', /\b(office|study|library|workroom)\b/],
  ['kids', /\b(kids?|kid'?s|children'?s?|child'?s|nursery|playroom|baby)\b/],
  ['bedroom', /\b(bed ?rooms?|master|main bedroom|our room|guest ?room|guest)\b/],
  ['basement', /\b(basement|cellar)\b/],
  ['hallway', /\b(hall(way)?|landing|corridor|entry(way)?|entrance|foyer|stairs|staircase|mud ?room|(front|back|side) door)\b/],
  ['living', /\b(living|lounge|family room|front room|sitting room|tv room|den|great room|media room|theat(er|re)|cinema)\b/],
  ['garden', /\b(garden|back ?yard|front ?yard|yard|patio|porch|deck|terrace|balcony|stoop|pool|outside|outdoors?)\b/],
]

export function guessKind(name: string): Kind | null {
  const n = name.toLowerCase().replace(/[’`]/g, "'")
  return WORDS.find(([, w]) => w.test(n))?.[0] ?? null
}

const isKind = (v: unknown): v is Kind => (KINDS as readonly unknown[]).includes(v)

/** The picture a scope shows when it has no photo: the household's choice, else the room's name, else none. */
export function pictureOf(pictures: Pictures | undefined, scope: string, name: string): Kind | null {
  const chosen = pictures?.[scope]
  if (chosen === 'plain') return null
  if (isKind(chosen)) return chosen
  return scope === 'home' ? 'house' : guessKind(name)
}

/** The same order Glass uses for photos: the opened room, then this screen's room, then the house. */
export function pictureFor(pictures: Pictures | undefined, rooms: { id: string; name: string }[], opened: string | null, assigned: string | null): Kind | null {
  const room = opened ?? assigned
  if (!room) return pictureOf(pictures, 'home', '')
  return pictureOf(pictures, `room:${room}`, rooms.find(r => r.id === room)?.name ?? '')
}

/** What a row says about a scope with no photo. */
export function pictureLine(pictures: Pictures | undefined, scope: string, name: string): string {
  const kind = pictureOf(pictures, scope, name)
  if (kind) return t('look.builtIn', { kind: A[kind] })
  return pictures?.[scope] === 'plain' ? t('look.plainBackground') : t('look.noMatch')
}

/** What to save when a picture is tapped: choosing what the name already matches follows the name again. */
export function choiceFor(scope: string, name: string, kind: Kind | 'plain'): Kind | 'plain' | null {
  const own = scope === 'home' ? 'house' : guessKind(name)
  return kind === own ? null : kind
}

export const pictureSrc = (kind: Kind) => `/rooms/${kind}.webp`
export const pictureThumb = (kind: Kind) => `/rooms/small/${kind}.webp`
