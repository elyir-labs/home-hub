// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Measuring the screen again whenever it may have changed, and again while it settles.

   An iPhone bringing an app back from the background reports its size and its safe areas late: the first frames after
   it is shown can say the screen is shorter than it is and that the iPhone Duo has no column, and no resize follows
   when it corrects itself. So a measurement taken on resize alone kept the wrong answer, and the bar went back to the
   foot or the page stopped short of the bottom (26 December 2026). Every reason to look again, being shown again
   included, measures at once and then a few more times over the next seconds. */
const AGAIN = [150, 500, 1200, 2500]

export function onSettle(measure: () => void): () => void {
  let timers: number[] = []
  const run = () => {
    timers.forEach(clearTimeout)
    measure()
    timers = AGAIN.map(ms => window.setTimeout(measure, ms))
  }
  const shown = () => { if (document.visibilityState === 'visible') run() }
  addEventListener('resize', run)
  addEventListener('pageshow', run)
  addEventListener('focus', run)
  document.addEventListener('visibilitychange', shown)
  screen.orientation?.addEventListener?.('change', run)
  return () => {
    timers.forEach(clearTimeout)
    removeEventListener('resize', run)
    removeEventListener('pageshow', run)
    removeEventListener('focus', run)
    document.removeEventListener('visibilitychange', shown)
    screen.orientation?.removeEventListener?.('change', run)
  }
}
