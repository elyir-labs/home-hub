/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri
 * SPDX-License-Identifier: AGPL-3.0-or-later */
/* Turning camera recording on (design/recording-on/, A, decided 18 December 2026). The offer sits where the clips will
   be, under the live cameras, and asks everything at once with the answers already filled in: the drive plugged in, two
   weeks, every camera that can be recorded. These are its rules and words; RecordOffer.vue and RecordingSheet.vue draw
   them. */
import type { RecordCamera, RecordDrive, RecordOffer } from './api'
import { t } from './words'

/** The Cameras tab offers while it can record, isn't, has a camera, and nobody said Not now (or The hub's Set up asked). */
export function offering(o: RecordOffer | null, cameras: number, asked = false): boolean {
  return !!o && o.can && !o.on && cameras > 0 && (!o.declined || asked)
}

/** Sizes the way a drive's box says them: 1 TB, 931 GB, 1.5 TB. */
export function size(bytes: number): string {
  if (bytes >= 1e12) return `${+(bytes / 1e12).toFixed(bytes >= 1e13 ? 0 : 1)} TB`
  return `${Math.max(0, Math.round(bytes / 1e9))} GB`
}

export function driveName(d: Pick<RecordDrive, 'model' | 'bytes'>): string {
  return t('recordOn.driveName', { model: d.model || t('recordOn.noModel'), size: size(d.bytes) })
}

/** The drive offered first: one the hub can write to, with the most room. */
export function bestDrive(drives: RecordDrive[]): RecordDrive | null {
  return [...drives].sort((a, b) => Number(b.writable) - Number(a.writable) || b.free - a.free)[0] ?? null
}

export const DAY_WORDS: Record<number, string> = { 7: 'recordOn.week', 14: 'recordOn.weeks', 30: 'recordOn.month' }
export const daysWord = (days: number) => t((DAY_WORDS[days] ?? 'recordOn.weeks') as 'recordOn.weeks')

/* A guess of about half a gigabyte a camera a day when only sightings are kept, for a 1080p camera that sees a few
   dozen a day. Not yet measured on a real drive, so it is said as "about" and rounded to tens above ten. */
const GB_A_DAY = 0.48
export function estimate(days: number, cameras: number): number {
  const gb = days * cameras * GB_A_DAY
  return gb < 10 ? Math.max(1, Math.round(gb)) : Math.round(gb / 10) * 10
}
export function keepSay(days: number, cameras: number): string {
  return t('recordOn.keepSay', { n: cameras, days: daysWord(days).toLowerCase(), gb: estimate(days, cameras) })
}

export const why = (c: RecordCamera) => (c.maker ? t('recordOn.why', { maker: c.maker }) : t('recordOn.whyOther'))
export const whyShort = (c: RecordCamera) => (c.maker ? t('recordOn.whyShort', { name: c.name, maker: c.maker }) : t('recordOn.whyShortOther', { name: c.name }))

/** The phone's one line for the cameras: "Recording 3 of 4 cameras", or all of them. */
export function countLine(cams: RecordCamera[], off: Set<string>): string {
  const on = cams.filter(c => c.can && !off.has(c.id)).length
  return on === cams.length ? t('recordOn.countAll', { n: on }) : t('recordOn.count', { n: on, of: cams.length })
}

/** The Cameras row on The hub (design/recording-on/HubOn): what it is doing, and what the button says. */
export function hubRow(o: RecordOffer): { value: string; sub: string; button: string } {
  if (o.on && !o.plugged) {
    return { value: t('recordOn.hubUnplugged'), sub: t('recordOn.hubUnpluggedSub', { model: o.drive?.model || t('recordOn.noModel') }), button: t('common.change') }
  }
  if (!o.on) return { value: t('recordOn.hubOff'), sub: t('recordOn.hubOffSub'), button: t('recordOn.hubSetUp') }
  const on = o.cameras.filter(c => c.on)
  const cant = o.cameras.filter(c => !c.can).map(c => t('recordOn.whyShortOther', { name: c.name }))
  const kept = t('recordOn.hubOnSub', { days: daysWord(o.days).toLowerCase(), model: o.drive?.model || t('recordOn.noModel'), free: size(o.drive?.free ?? 0) })
  return { value: t('recordOn.hubOn', { n: on.length }), sub: [kept, ...cant].join(' '), button: t('common.change') }
}
