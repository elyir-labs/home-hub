// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * What the band shows on a phone, by kind (design/band/, chosen 2 October: B with C, line and chips).
 *
 * An ordinary week used to be four amber lines stacked under the tabs -- something stopped answering,
 * an update, two things found nearby, the passcode -- which on a phone is half of what is left of the
 * screen, and three of the four were not urgent. So every line in the band is one of three kinds:
 *
 *   needs  something is waiting on a person: it keeps a full line, with its reason, in amber
 *   news   something happened the person may want to see: a quiet chip in one row that sweeps sideways
 *   setup  something the house would like finished: it leaves Home for Finish setting up in This house
 *
 * The wall kept its band as it was until 4 December 2026, when one reminder in one place (foldBand, below)
 * folded its news and setup behind one chip; the passcode is still on the wall, one tap in.
 *
 * Two lines are needs by earlier decisions and must stay so: a thing knocking keeps its own line for
 * its first hour (design/knock/), and Needs a look carries the only Sign in again there is (layout.ts).
 */
import { ref } from 'vue'
import { store } from './store'
import { PHONE } from './look'
import { t } from './words'
import type { Note } from './api'

export type BandItem =
  | 'ask' | 'notes' | 'knock' | 'controller' | 'updating' | 'signal'
  | 'update' | 'whats-new' | 'move' | 'waiting' | 'charging' | 'power' | 'power-out'
  | 'passcode' | 'location' | 'home-screen' | 'joined'
export type BandKind = 'needs' | 'news' | 'setup'

export const KIND: Record<BandItem, BandKind> = {
  ask: 'needs', notes: 'needs', knock: 'needs', controller: 'needs',
  // In progress, with a sentence that changes: a chip would cut the sentence, which is the news.
  updating: 'needs', signal: 'needs',
  /* The power out, and the battery carrying the house: what somebody does next depends on it. */
  'power-out': 'needs',
  update: 'news', 'whats-new': 'news', joined: 'news', move: 'news', waiting: 'news', charging: 'news', power: 'news',
  passcode: 'setup', location: 'setup', 'home-screen': 'setup',
}

/* A phone, at the seam the rest of the panel uses for one (PHONE in look.ts). Reactive, because a
   tablet turned on its side changes which side of it it is on. */
const query = typeof matchMedia === 'function' ? matchMedia(PHONE) : null
export const narrow = ref(query?.matches ?? false)
query?.addEventListener?.('change', e => { narrow.value = e.matches })

/* Whether this page is running from the Home Screen rather than in a browser tab. */
export const standalone = typeof matchMedia === 'function'
  && (matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true)

/* The Home Screen suggestion, once somebody has said Done to it, stays done on this phone. */
const PHONE_DONE = 'phone-nudge'
export function homeScreenDismissed(): boolean { try { return localStorage.getItem(PHONE_DONE) === 'done' } catch { return false } }
export function dismissHomeScreen() { try { localStorage.setItem(PHONE_DONE, 'done') } catch {} }

export type SetupStep = { id: Extract<BandItem, 'passcode' | 'location' | 'home-screen'>; title: string; done: boolean }

/* Finish setting up, as This house shows it: every step that applies to this screen, done or not, so
   the count reads "2 of 3 done" rather than shrinking as it goes. The Home Screen step applies only to a
   phone, and is done once the house is on it or somebody said it is. The passcode is asked only once
   setup is done, as the band always did. */
export function setupSteps(s: { setupDone: boolean; locked: boolean; located: boolean; phone: boolean; onHomeScreen: boolean }): SetupStep[] {
  const steps: SetupStep[] = []
  if (s.setupDone) steps.push({ id: 'passcode', title: t('band.stepPasscode'), done: s.locked })
  steps.push({ id: 'location', title: t('band.stepLocation'), done: s.located })
  if (s.phone) steps.push({ id: 'home-screen', title: t('band.stepHomeScreen'), done: s.onHomeScreen })
  return steps
}

export const setupLeft = (steps: SetupStep[]) => steps.filter(s => !s.done).length

/* The steps as they stand in this house, on this screen. Until the house has said whether it has a
   location, that step counts as done, so the list does not flash a step that was never missing. */
export function setupNow(): SetupStep[] {
  return setupSteps({
    setupDone: !!store.status?.setup_done,
    locked: store.status?.locked !== false,
    located: !store.ambientLoaded || !!store.ambient.location,
    phone: narrow.value,
    onHomeScreen: standalone || homeScreenDismissed() || store.homeScreenDone,
  })
}

/*
 * One reminder, in one place (design/polish/, One reminder, MoreC, chosen 4 December 2026). On every screen,
 * what needs a person now keeps its own line, as above. Everything else -- news, and on a wall the setup lines
 * too -- folds into one chip, "3 more". With nothing that needs anybody, the first of the rest is the line,
 * so an ordinary day is one reminder and, at most, one chip.
 *
 * Tapping the chip opens the band in place rather than going to This house: some of what folds (the car
 * charging, the house's power) has no row there. It stays open until the screen looks away, like anything
 * else just touched (`done` in store.ts), so nothing vanishes under the finger that opened it.
 */
export const BAND_OPEN = 'band:more'

export function foldBand<T>(needs: number, rest: T[], open: boolean): { shown: T[]; more: number } {
  if (open || !rest.length) return { shown: rest, more: 0 }
  if (needs > 0) return { shown: [], more: rest.length }
  return { shown: rest.slice(0, 1), more: rest.length - 1 }
}

/** A note in the band's one row: its thing and state ("Google Nest: needs you to sign in"), or its own words. */
export function bandLine(n: Note): string {
  if (n.band) return n.band
  if (n.head && n.state) return t('band.thingState', { head: n.head, state: n.state[0].toLowerCase() + n.state.slice(1) })
  return n.text
}
