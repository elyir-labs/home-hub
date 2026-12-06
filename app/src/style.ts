// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The house's style: one of seven whole looks a household picks on the Look page (design/polish/,
 * "Styles to choose from" and "Styles with depth", both decided 3 December 2026). A style
 * restyles the house and never rearranges it -- the markup is the same in every one, and
 * styles.css is the only place a style is drawn. Each one also settles the older dials under it (what the panel is made of, which way
 * the cards lean, and light or dark where it has an opinion), so a style is one answer rather
 * than several to keep in step.
 *
 * Sky is the house as it was, with what is on lit up, and follows the
 * hour and lets each screen choose light or dark for itself.
 *
 * A screen may keep a style of its own (design/polish/, A style for just this screen, AskA, chosen
 * 5 December 2026). Like light or dark it is kept in this screen's browser and never sent to the hub,
 * so it changes no other screen, and it stays when the house changes its style.
 */

import { ref } from 'vue'
import type { FaceName } from './layout'
import type { Shade } from './shade'
import type { ToneName } from './tone'

export type StyleName = 'warm' | 'sky' | 'glass' | 'clay' | 'midnight' | 'neon' | 'ember'

export type Style = {
  id: StyleName
  label: string
  hint: string
  face: FaceName
  tone: ToneName
  /* null: this screen's own light or dark, as before styles */
  shade: Shade | null
  /* bright enough to be the loudest thing in a dark room, so it dims after sunset unless told not to */
  dims: boolean
}

export const STYLES: Style[] = [
  { id: 'warm', label: 'Warm', hint: 'Quiet surfaces. A little warmth where the lights are on.', face: 'glass', tone: 'follow', shade: null, dims: true },
  { id: 'sky', label: 'Sky', hint: 'The evening sky behind it, and what’s on lights up.', face: 'glass', tone: 'follow', shade: null, dims: false },
  { id: 'glass', label: 'Glass', hint: 'Frosted panes, bright and crisp.', face: 'glass', tone: 'pastel', shade: 'light', dims: true },
  { id: 'clay', label: 'Clay', hint: 'Soft, rounded and playful.', face: 'paper', tone: 'pastel', shade: 'light', dims: true },
  { id: 'midnight', label: 'Midnight', hint: 'Dark and quiet, with a violet glow.', face: 'paper', tone: 'follow', shade: 'dark', dims: false },
  { id: 'neon', label: 'Neon', hint: 'Dark glass with glowing edges. What’s on glows brightest.', face: 'paper', tone: 'follow', shade: 'dark', dims: false },
  { id: 'ember', label: 'Ember', hint: 'Black, with an orange layer the house sits under.', face: 'paper', tone: 'follow', shade: 'dark', dims: true },
]

// Compatibility fallback: new houses receive an explicit Warm from the hub.
export const DEFAULT_STYLE: StyleName = 'sky'

export function isStyle(v: unknown): v is StyleName {
  return STYLES.some(s => s.id === v)
}

export function styleOf(v: unknown): Style {
  return STYLES.find(s => s.id === v) ?? STYLES.find(s => s.id === DEFAULT_STYLE)!
}

/* What a style asks of the screen it is on: a preview (?style=, or one being tried) first, then this
   screen's own, then the house's stored answer. A hub that has never stored a style is on Sky. */
export function styleFrom(look: { style?: string } | null | undefined, preview?: unknown, own?: unknown): Style {
  if (isStyle(preview)) return styleOf(preview)
  if (isStyle(own)) return styleOf(own)
  return styleOf(look?.style)
}

const OWN = 'style'
const readOwn = () => { try { const v = localStorage.getItem(OWN); return isStyle(v) ? v : null } catch { return null } }

/** This screen's own style, or null when it shows the house's. */
export const own = ref<StyleName | null>(readOwn())

export function keepHere(id: StyleName | null) {
  own.value = id
  try { id ? localStorage.setItem(OWN, id) : localStorage.removeItem(OWN) } catch { /* a private window keeps it for the visit */ }
}

/* Trying a style before keeping it (design/polish/, Trying-Clay): it is shown on this screen for a
   minute, and goes back on its own if nobody answers, so a curious tap on a shared wall never
   changes the house. */
export const TRY_FOR = 60_000

export const trying = ref<{ id: StyleName; until: number } | null>(null)
// Only the optional detour from setup uses this; it never marks setup complete.
export const setupLookPreview = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
export function tryStyle(id: StyleName, now = Date.now()) {
  clearTimeout(timer)
  trying.value = { id, until: now + TRY_FOR }
  timer = setTimeout(() => { trying.value = null }, TRY_FOR)
}
export function holdTrying() { clearTimeout(timer) }
export function stopTrying() {
  clearTimeout(timer)
  trying.value = null
}

/* At night (design/polish/, Pick): a style that dims does so after sunset, under a warm veil that
   deepens with the sun from sunset to dusk, so the screen never changes all at once while somebody
   is looking at it. The house answers Dim or Stay as is; a house that never answered dims. */
export type Night = 'dim' | 'as-is'
export const isNightAnswer = (v: unknown): v is Night => v === 'dim' || v === 'as-is'
export function nightFrom(look: { night?: string } | null | undefined): Night {
  const v = look?.night
  return isNightAnswer(v) ? v : 'dim'
}

export const DUSK = -6

/** How deep the night veil is, 0 to 1, for a style, the house's answer and the sun's height. */
export function veilAt(style: Style, night: Night, elevation: number): number {
  if (!style.dims || night === 'as-is') return 0
  return Math.min(1, Math.max(0, elevation / DUSK))
}
