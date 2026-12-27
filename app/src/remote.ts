// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The remote for a streaming box on a phone (design/phone-remote/, A, picked 26 December 2026).

   Its pane only steers by what is playing, so once the box is on its own menus the plastic remote was the only way
   through them. The remote is a page of its own: Turn on while the box is off, then a swipe pad (a swipe moves, a tap
   is OK, a tap near an edge steps once) and the keys under it. On a wall or tablet the same pad and keys take the
   pane's right-hand panel instead (design/wall-remote/, B, picked 26 December 2026). The brain says which keys a box takes (`keys`, from
   hub/boxes.py KEYS), and only those are drawn. These are the rules; Remote.vue draws them. */
import type { Device } from './api'
import { isDead } from './store'
import { t } from './words'

export type RemoteKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'home' | 'play_pause' | 'louder' | 'quieter' | 'mute'
export type Arrow = 'up' | 'down' | 'left' | 'right'

/** How far a finger travels for one step along a row; a long swipe sends several. */
export const STEP = 56
/** Under this much travel a touch is a tap. */
export const TAP = 18
/** A tap this close to the pad's edge steps once that way instead of choosing. */
export const EDGE = 52

export function keysOf(d: Device | null | undefined): RemoteKey[] {
  const k = d?.attrs?.keys
  return Array.isArray(k) ? (k as RemoteKey[]) : []
}

/** Offered on a box whose remote the brain can reach: a page of its own on a phone, the pane's right-hand panel elsewhere. */
export const remoteOffered = (d: Device | null | undefined) => keysOf(d).includes('ok')

export const isOff = (d: Device) => d.state === 'off' || d.state === 'standby'

export function stateLine(d: Device): string {
  if (isDead(d)) return t('remote.notAnswering')
  if (isOff(d)) return t('remote.off')
  const app = (d.attrs.app_name || d.attrs.source) as string | undefined
  if (!app) return t('remote.onHome')
  if (d.state === 'playing') return t('remote.playingIn', { app })
  if (d.state === 'paused') return t('remote.pausedIn', { app })
  return t('remote.onIn', { app })
}

/** The arrow a swipe so far points along, or null while it is still a tap. */
export function axis(dx: number, dy: number): Arrow | null {
  if (Math.hypot(dx, dy) < TAP) return null
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')
}

/** How many steps a swipe has earned along its arrow, counting the first as soon as it stops being a tap. */
export function steps(dx: number, dy: number): number {
  const a = axis(dx, dy)
  if (!a) return 0
  const along = Math.abs(a === 'left' || a === 'right' ? dx : dy)
  return 1 + Math.floor(Math.max(0, along - TAP) / STEP)
}

/** What a tap at (x, y) on a pad of this size means: one step toward a near edge, or OK. */
export function tapKey(x: number, y: number, w: number, h: number): RemoteKey {
  const near = [['left', x], ['right', w - x], ['up', y], ['down', h - y]] as [Arrow, number][]
  const [arrow, d] = near.reduce((a, b) => (b[1] < a[1] ? b : a))
  return d < EDGE ? arrow : 'ok'
}
