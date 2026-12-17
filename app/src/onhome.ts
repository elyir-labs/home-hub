// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * What stays on Home, and what never does (design/home-keep/, B, chosen 9 October 2026).
 *
 * Home is the house's row of what is on, and a household corrects it one thing at a time, from the
 * thing's own pane. Always keeps a thing on THIS screen even while it is off: the screen's answer,
 * kept on the screen like the wall's light or dark (shade.ts), because the hub cannot tell the wall
 * from a laptop on the same Wi-Fi. Never is the house's: the brain keeps it, and every screen leaves
 * the thing out (`off_home` on the device). Everything else is When it's on, which is the row as it
 * has always been, and what a house that never chooses keeps.
 */
import { ref } from 'vue'
import type { Device } from './api'
import { t } from './words'

export type OnHome = 'always' | 'on' | 'never'

/* Four, so the row cannot turn back into a list somebody has to keep */
export const ALWAYS_MAX = 4
const KEY = 'home-always'

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}
const ids = ref<string[]>(read())

export const alwaysIds = () => ids.value
export const isAlways = (id: string) => ids.value.includes(id)

/** Where a thing stands. Never wins over Always: another screen may have set it since this one kept it. */
export function onHomeOf(d: Device): OnHome {
  return d.attrs?.off_home ? 'never' : isAlways(d.id) ? 'always' : 'on'
}

/** Keep it here, or let it go. A fifth is refused rather than pushing the oldest out: which one goes is the person's to say. */
export function keepAlways(id: string, yes: boolean): boolean {
  const now = ids.value.filter(x => x !== id)
  if (yes) {
    if (now.length >= ALWAYS_MAX) return false
    now.push(id)
  }
  ids.value = now
  try { localStorage.setItem(KEY, JSON.stringify(now)) } catch { /* a private window keeps nothing; the choice lasts the visit */ }
  return true
}

/* The doorbell and the thermostat are always on Home, a sensor never is, and an appliance's feature
   is on its own tile -- so none of them is offered the choice. */
const NOT_OFFERED = new Set(['sensor', 'motion', 'contact', 'camera', 'charger', 'climate', 'appliance'])
export const offersOnHome = (kind: string) => !NOT_OFFERED.has(kind)

/* The row in the pane, said the way the board says it: closed, where the thing stands; open, what the choice means here. */
export const ON_HOME_SAY: Record<OnHome, string> = { always: t('home.onHomeAlways'), on: t('home.onHomeWhenOn'), never: t('home.onHomeNever') }

const MORE = [t('home.moreNothing'), t('home.moreOne'), t('home.moreTwo'), t('home.moreThree')]
const inRoom = (name: string | null) => !name ? t('home.itsRoom') : /['’]/.test(name) ? name : t('home.theRoom', { name })
const listOf = (names: string[]) => names.length < 2 ? names.join('') : t('home.listAnd', { list: names.slice(0, -1).join(', '), last: names[names.length - 1] })

/** The line under the chips. `full` names what already stays here, when Always was asked for a fifth. */
export function onHomeWhy(o: OnHome, room: string | null, full: string[] = []): string {
  if (full.length) return t('home.onHomeFull', { names: listOf(full) })
  if (o === 'never') return t('home.onHomeNeverWhy', { room: inRoom(room) })
  if (o === 'always') return t('home.onHomeAlwaysWhy', { more: MORE[Math.max(0, ALWAYS_MAX - ids.value.length)] })
  return t('home.onHomeWhenOnWhy')
}

export type RowCard<P> =
  | { key: string; kind: 'device'; device: Device; always: boolean }
  | { key: string; kind: 'print'; printer: P }
  | { key: 'scenes'; kind: 'scenes' }

/**
 * The row, in the order drawn (design/nightfall/Main, then design/home-keep/KeepB): a print, then what
 * is playing, tall; the two glance cards in one column; what this screen keeps, in the order it was
 * kept; the first thing that is on; the scenes; the rest of what is on; the other glance cards.
 *
 * What is kept goes after the glance column and never in front of it, and a speaker that is kept and
 * playing stays the tall first card rather than being shown twice.
 */
export function homeRow<P extends { id: string }>(o: {
  prints: P[]; on: Device[]; lead: string | null; glance: Device[]; always: Device[]; scenes: boolean
}): RowCard<P>[] {
  const card = (d: Device, always = false): RowCard<P> => ({ key: d.id, kind: 'device', device: d, always })
  const playing = o.on.find(d => d.id === o.lead)
  const kept = o.always.filter(d => d.id !== playing?.id && !d.attrs?.off_home)
  const shown = new Set(kept.map(d => d.id))
  const tall = o.on.filter(d => d !== playing && !shown.has(d.id)).slice(0, 8)
  const out: RowCard<P>[] = o.prints.map(p => ({ key: `print:${p.id}`, kind: 'print', printer: p }))
  if (playing) out.push(card(playing, isAlways(playing.id)))
  out.push(...o.glance.slice(0, 2).map(d => card(d)))
  out.push(...kept.map(d => card(d, true)))
  out.push(...tall.slice(0, 1).map(d => card(d)))
  if (o.scenes) out.push({ key: 'scenes', kind: 'scenes' })
  out.push(...tall.slice(1).map(d => card(d)))
  out.push(...o.glance.slice(2).map(d => card(d)))
  return out
}

/**
 * The row on a tall screen (design/every-screen/, Tall10): it does not run on past the edge, it fills a
 * grid of `cells` places and stops, and the last place says what is left and opens Rooms. The row's order
 * is kept, so a card is only ever cut from the end, which is where a thing that has just come on joins
 * and never where a card somebody touched is standing. What is playing is two places wide, and so are
 * the scenes; everything else is one.
 */
export function fitRow<P>(row: RowCard<P>[], cells: number): { shown: RowCard<P>[]; left: Device[] } {
  const media = (d: Device) => (d.kind || d.guess || d.capability).split('.')[0] === 'media'   // store.ts's cap(), which this module stays clear of
  const size = (c: RowCard<P>) => c.kind === 'scenes' || (c.kind === 'device' && media(c.device)) ? 2 : 1
  if (row.reduce((n, c) => n + size(c), 0) <= cells) return { shown: row, left: [] }
  const shown: RowCard<P>[] = []
  let used = 0
  for (const c of row) {
    if (used + size(c) > cells - 1) break
    shown.push(c); used += size(c)
  }
  const left = row.slice(shown.length).flatMap(c => c.kind === 'device' ? [c.device] : [])
  return { shown, left }
}

/** What the last place says: how many more, and the first two by name. */
export function leftLine(left: Device[]): { count: string; names: string } {
  const names = left.slice(0, 2).map(d => d.name)
  return { count: t('home.leftCount', { n: left.length }), names: left.length > 2 ? t('home.leftOthers', { names: names.join(', ') }) : listOf(names) }
}
