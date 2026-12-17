// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The Houses app reaches the bottom of the glass.
 *
 * On an iPhone, the Home Screen app under its see-through status bar is laid out one status bar short: a layer
 * fixed at inset 0 stops about 55pt above the bottom, so the house's frame ended there and the app's own dark
 * background showed under the house's dock until a drag stretched it (17 December). The screen still says how tall
 * it is, so a Home Screen app as wide as the screen is drawn as tall as it, and --short-by carries the difference to
 * houses.css. A window narrower than the screen (an iPad beside another app) is left as it is.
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
  const fit = () => root.style.setProperty('--short-by',
    `${shortBy(homeScreen, root.clientWidth, root.clientHeight, screen.width, screen.height)}px`)
  fit()
  window.addEventListener('resize', fit)
  return fit
}
