// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * A thing that has to hear that it is leaving (design/other-switch/, the last board).
 *
 * Some switches stay tied to the hub they were set up with until they are told to let go, and one
 * taken off the house's list untold can be added nowhere afterwards. So removing one answers `tell`,
 * and the screen that asked waits here for three taps on it. The words are the same on the pane and
 * on What this house has, which is why they are in one place.
 */
import { getPair, stopPair } from './api'
import { t } from './words'

export const TOLD = {
  ask: t('things.toldAsk'),
  why: t('things.toldWhy'),
  waiting: t('things.toldWaiting'),
  gone: t('things.toldGone'),
  goneWhy: t('things.toldGoneWhy'),
  left: t('things.toldLeft'),
  untold: t('things.toldUntold'),
} as const

/** Wait for the taps. Calls `left` when the thing has gone, `stopped` with why when it has not, and
    hands back the way to stop waiting. */
export function waitForTaps(on: { left: () => void; stopped: (why: string) => void }): () => void {
  let timer = 0, over = false
  const look = async () => {
    if (over) return
    let p; try { p = await getPair() } catch { timer = window.setTimeout(look, 1500); return }
    if (over) return
    if (p.state === 'left') { over = true; return on.left() }
    if (p.state !== 'leaving' && p.state !== 'working') { over = true; return on.stopped(p.text ?? t('things.toldNotHeard')) }
    timer = window.setTimeout(look, 1500)
  }
  timer = window.setTimeout(look, 1500)
  return () => { if (over) return; over = true; clearTimeout(timer); stopPair().catch(() => {}) }
}
