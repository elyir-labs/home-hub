// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What a screen can be asked about itself, rather than about the house (design/this-screen/, A).

   The hub serves this panel but cannot reach the glass it is drawn on, so a screen answers for itself:
   startup/screen-helper.py, on the screen's own address, which way up it is drawn, a restart, and whether
   it runs the house or shows another hub's. A screen without it -- a tablet, or a phone -- has nothing
   to say here, and the page shows only what the panel keeps itself. ?helper= points it elsewhere for a
   preview. */
import { ref } from 'vue'
import { t } from './words'

export type Turn = 0 | 90 | 180 | 270
export type Role = 'hub' | 'screen'
export type Here = { role: Role; turn: Turn; turns: boolean; other: { home: string } | null }

const base = new URLSearchParams(location.search).get('helper') || 'http://127.0.0.1:8380'

/** What this screen said about itself, or null when nothing on it answers. */
export const here = ref<Here | null>(null)

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(base + path, body === undefined ? { signal: AbortSignal.timeout(2500) }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) })
  const out = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(out.error || t('screen.noAnswer'))
  return out as T
}

/* Which input the TV shows, over HDMI (design/tv-box/, A): this screen, or the streaming box beside it. Nothing
   answers on a screen without the helper, and then the box switches the TV itself when it wakes. */
export async function showOnTv(show: 'house' | 'box'): Promise<boolean> {
  try { await call('/tv', { show }); return true } catch { return false }
}

/* What the TV is showing, as this screen last heard it over HDMI, and whether a colored button brings the house back
   from a streaming box. Null when nothing on this screen listens. */
export type TvShowing = { showing: 'house' | 'elsewhere' | null; colors: boolean }
export async function tvShowing(): Promise<TvShowing | null> {
  try { return await call<TvShowing>('/tv') } catch { return null }
}

export async function ask(): Promise<Here | null> {
  try { here.value = await call<Here>('/this') } catch { here.value = null }
  return here.value
}

/* The four pictures, each the panel turned that far from how it is drawn now. On a screen hung sideways the
   right answer is the one that looks upright from where somebody is standing, so nobody has to work out
   which way left is. Their order is the board's and is pinned by tests/thisScreen.test.ts. */
export const WAYS: { by: Turn; name: string }[] = [
  { by: 0, name: t('screen.wayAsIs') }, { by: 90, name: t('screen.wayRight') }, { by: 180, name: t('screen.wayOver') }, { by: 270, name: t('screen.wayLeft') },
]

export const turned = (from: Turn, by: Turn): Turn => ((from + by) % 360) as Turn

/** What the row says under the pictures once a turn has been made, beside its Put it back. */
export function turnedLine(by: Turn): string {
  return t(by === 180 ? 'screen.turnedOver' : by === 90 ? 'screen.turnedRight' : 'screen.turnedLeft')
}

/** The last turn made here, so Put it back can undo it. Cleared when the screen goes to rest. */
export const lastTurn = ref<{ by: Turn; from: Turn } | null>(null)

export async function turn(by: Turn) {
  const from = here.value?.turn ?? 0
  if (by === 0) return
  const r = await call<{ turn: Turn }>('/turn', { turn: turned(from, by) })
  if (here.value) here.value = { ...here.value, turn: r.turn }
  lastTurn.value = { by, from }
}

export async function putBack() {
  const last = lastTurn.value; if (!last) return
  const r = await call<{ turn: Turn }>('/turn', { turn: last.from })
  if (here.value) here.value = { ...here.value, turn: r.turn }
  lastTurn.value = null
}

export const restartScreen = () => call('/restart', {})
export const becomeRole = (to: Role) => call('/role', { to })

/** The line under This screen's door: where it is, and what it does. */
export function doorHint(room: string | null, role: Role | null, home: string): string {
  const what = role === 'hub' ? t('screen.doorRunsHouse') : role === 'screen' ? t('screen.doorShows', { home }) : ''
  return [room, what].filter(Boolean).join(' · ') || t('screen.doorFallback')
}

/** The TV this screen is plugged into, sent to standby over HDMI (design/rest-tv/). A screen with no TV behind it has
    nothing to say, and that is not a failure anybody needs to hear about. */
export async function sleepTv(): Promise<boolean> {
  try { await call('/sleep', {}); return true } catch { return false }
}
