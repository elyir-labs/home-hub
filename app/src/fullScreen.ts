// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * A Home Screen app reaches the bottom of the glass.
 *
 * On an iPhone, a Home Screen app under its see-through status bar is laid out one status bar short: 100dvh, and a
 * layer fixed at inset 0, stop about 55pt above the bottom, and the page's own background showed under the dock
 * until a drag stretched it (17 December) -- in the Houses app around its frame, and in the panel added to the Home
 * Screen by itself. The screen still says how tall it is, so a Home Screen app as wide as the screen is drawn as tall
 * as it, and --short-by carries the difference to the CSS
 * (--app-h, the whole height, for the panel). A window narrower than the screen (an iPad beside another
 * app) is left as it is. The panel inside the Houses app takes its frame's height instead (inapp.ts).
 */

/** How far short of the screen a Home Screen app's page stops; 0 when it fills it, or when it is not one. */
export function shortBy(homeScreen: boolean, width: number, height: number, screenW: number, screenH: number): number {
  if (!homeScreen) return 0
  const long = Math.max(screenW, screenH), short = Math.min(screenW, screenH)
  const [fullW, fullH] = width <= height ? [short, long] : [long, short]
  if (Math.abs(width - fullW) > 1) return 0
  const gap = fullH - height
  return gap > 0 && gap <= 80 ? gap : 0
}

export function fillScreen(root = document.documentElement) {
  const homeScreen = (navigator as Navigator & { standalone?: boolean }).standalone === true
  const fit = () => {
    const gap = shortBy(homeScreen, root.clientWidth, root.clientHeight, screen.width, screen.height)
    root.style.setProperty('--short-by', `${gap}px`)
    root.toggleAttribute('data-short', gap > 0)
    if (gap > 0) root.style.setProperty('--app-h', `${root.clientHeight + gap}px`)
    else root.style.removeProperty('--app-h')
  }
  fit()
  window.addEventListener('resize', fit)
  return fit
}
