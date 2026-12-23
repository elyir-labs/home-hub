/*
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
*/

import { whenText } from './why'
import { t } from './words'

/*
 * SETTING A WALL SWITCH UP, ON THE LIGHT ITSELF (design/switch-setup/, C, picked 22 November).
 *
 * After a switch joins, every question is about what the person can see: the house switches the light,
 * dims it, listens while they press the other switch, and asks what happened. Nobody is asked what
 * their bulbs are. Walking in, and the room and name, are the only things asked in words.
 *
 * The steps depend on the first answer: a switch with no light of its own is the far end of a pair, so
 * it has nothing to dim and nothing to come on, and its only job is to find the switch that has one.
 */

export type Step = 'light' | 'dim' | 'other' | 'walkin' | 'room' | 'end'
export type WalkIn = 'nothing' | 'on' | 'on_off'

export type Answers = {
  light?: boolean | null       // a light came on when the house tried it
  dims?: boolean | null        // what the switch does: dims (true) or only turns it on and off (false), chosen
  canDim?: boolean | null      // what its bulbs can do, found by the dim test; null for a switch set up before it asked
  partner?: string | null      // the other switch for the same light, as the house calls it
  walkin?: WalkIn
  restartOwed?: boolean        // dimming was chosen since the last time the switch was restarted
  otherFirst?: boolean         // set up from the far end: the switch with the light was added second, from inside the setup
}

export function steps(a: Answers): Step[] {
  if (a.light === false) return ['light', 'other', 'room', 'end']
  return ['light', 'dim', 'other', 'walkin', 'room', 'end']
}

export function next(at: Step, a: Answers): Step {
  const s = steps(a)
  const n = s[Math.min(s.indexOf(at) + 1, s.length - 1)]
  // set up from the far end, the other switch was found when this one joined: it isn't asked for again
  return n === 'other' && a.otherFirst ? next('other', a) : n
}

/** "2 of 5": the end is not a step anybody counts. */
export function progress(at: Step, a: Answers): { n: number; of: number } {
  const s: Step[] = steps(a).filter(x => x !== 'end')
  return { n: Math.max(1, s.indexOf(at) + 1), of: s.length }
}

export const WALKIN_WORDS: Record<WalkIn, string> = {
  on_off: t('switches.walkinOnOff'),
  on: t('switches.walkinTurnOn'),
  nothing: t('switches.walkinNothing'),
}

/** The answers so far, as sentences above the question, each with Change beside it. */
export function said(at: Step, a: Answers): { step: Step; lead: string; answer: string }[] {
  const out: { step: Step; lead: string; answer: string }[] = []
  const before = steps(a).slice(0, steps(a).indexOf(at))
  if (before.includes('light') && a.otherFirst) {
    out.push({ step: 'light', lead: t('switches.saidOtherEnd'), answer: t('switches.saidOtherEndAnswer') })
  } else if (before.includes('light') && a.light != null)
    out.push({ step: 'light', lead: a.light ? t('switches.saidLightCame') : t('switches.saidNothingCame'),
               answer: a.light ? t('switches.saidControls') : t('switches.saidOtherFor') })
  if (before.includes('dim') && a.dims != null)
    out.push({ step: 'dim', lead: t('switches.saidDim'), answer: a.dims ? t('switches.saidDimmed') : t('switches.saidOnOff') })
  if (before.includes('other'))
    out.push({ step: 'other', lead: t('switches.saidOther'), answer: a.partner ? a.partner : t('switches.saidJustThis') })
  if (before.includes('walkin') && a.walkin)
    out.push({ step: 'walkin', lead: t('switches.saidWalkin'), answer: WALKIN_WORDS[a.walkin].toLowerCase() })
  return out
}

/** Under "From the switch" on the settings page: what the house found, so the choice above it reads as one. */
export function foundLine(a: Answers): string {
  if (a.canDim === true) return t('switches.foundCanDim')
  if (a.canDim === false) return t('switches.foundCantDim')
  return ''
}

/** The one line on a light's own screen about the switch on the wall behind it. */
export function switchLine(a: Answers, listed = false): string {
  const parts = [t('switches.lineWallSwitch'), a.dims ? t('switches.lineDims') : t('switches.lineOnOff')]
  if (a.light !== false && a.walkin === 'on_off') parts.push(t('switches.lineComesOn'))
  else if (a.light !== false && a.walkin === 'on') parts.push(t('switches.lineTurnsOn'))
  if (!listed) return parts.join(' · ')
  const rest = parts.slice(1).join(' · ')
  return rest[0].toUpperCase() + rest.slice(1)
}

/* TWO SWITCHES FOR ONE LIGHT (design/switch-pair/, B). The room shows one light; its own screen lists
   both switches, the one with the light first, each saying what its sensor last saw. Until somebody
   names one, they are told apart by the one thing the house knows: which has the light. */
/** How many switches, in a word, as the screen says it (design/switch-more/, B's counting words). */
export const countWord = (n: number) => t('switches.numbers').split(' ')[n] ?? String(n)

export type SwitchRow = { switch: string; light: boolean; name: string | null; sees: 'now' | 'before' | 'silent' | 'none'; since: number | null }
export const switchName = (s: SwitchRow) => s.name || (s.light ? t('switches.switchWithLight') : t('switches.otherSwitch'))
export function switchSaw(s: SwitchRow, now = Date.now()): string {
  if (s.sees === 'now') return t('switches.seesNow')
  if (s.sees === 'silent') return t('switches.notAnswering')
  if (s.sees !== 'before' || !s.since) return ''
  const when = whenText(s.since, now)
  return /^\d/.test(when) ? t('switches.lastSawAt', { when }) : t('switches.lastSaw', { when: when[0].toLowerCase() + when.slice(1) })
}

/** A room's light, named after the room, unless somebody already typed a name of their own. */
export function nameFor(room: string, typed: string, suggested: string): string {
  return !typed.trim() || typed === suggested ? t('switches.roomLight', { room }) : typed
}
