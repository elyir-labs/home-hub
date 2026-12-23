// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Nothing cut off (design/polish/, Nothing cut off, MoreC, chosen 4 December 2026). No sentence ends in "...",
   no card stops at the screen's edge, and the wall's Home is one screen: as many cards as fit, then one card
   listing the rest. Read off the page rather than off the CSS, in every style, because a style that pads or
   enlarges a card is exactly what pushes the last one over the edge. */
import { expect, test, type Page } from '@playwright/test'

const STYLES = ['warm', 'sky', 'glass', 'clay', 'midnight', 'neon', 'ember']
const WALL = { width: 1440, height: 900 }, SMALL_WALL = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 }
const SCREENS: [string, string, { width: number; height: number }][] = [
  ['wall Home', '?layout=wall&nav=top&at=19:40', WALL],
  ['wall Home, 1280', '?layout=wall&nav=top&at=19:40', SMALL_WALL],
  ['wall Home by day', '?layout=wall&nav=top&at=13:00', WALL],
  ['the living room on a wall', '?layout=wall&nav=top&at=19:40&room=living', WALL],
  ['the kitchen on a wall', '?layout=wall&nav=top&at=19:40&room=kitchen', WALL],
  ['This house on a wall', '?layout=wall&nav=top&at=19:40&sheet=house', WALL],
  ['Home on a phone', '?at=19:40', PHONE],
  ['the living room on a phone', '?at=19:40&room=living', PHONE],
  ['the kitchen on a phone', '?at=19:40&room=kitchen', PHONE],
  ['the garage on a phone', '?at=19:40&room=garage', PHONE],
]

/* What is cut, anywhere on the page: text the browser is drawing an ellipsis over, text clamped short, and a
   row's card that is partly outside the screen or its row. The whole page is read, scrolled or not. */
async function cuts(page: Page) {
  return page.evaluate(() => {
    const shown = (el: Element) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && !el.closest('[aria-hidden="true"], .sheet-back:not(.open)') }
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join('.')}`
    const found: string[] = []
    for (const el of document.querySelectorAll('body *')) {
      if (!shown(el)) continue
      const s = getComputedStyle(el)
      const text = (el.textContent ?? '').trim().slice(0, 50)
      if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) found.push(`"…" ${name(el)}: ${text}`)
      else if (s.webkitLineClamp && s.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 2) found.push(`clamped ${name(el)}: ${text}`)
    }
    for (const card of document.querySelectorAll('.bento > *, .tiles > *, .camera-row > *, .scenes-pills > *, .nudges .nudge')) {
      if (!shown(card)) continue
      const r = card.getBoundingClientRect()
      const row = (card.closest('.nudges, .tiles, .camera-row, .scenes-pills') ?? card.parentElement!).getBoundingClientRect()   // a band's news sits in a display: contents box
      const left = Math.max(0, card.closest('.bento') ? 0 : row.left), right = Math.min(innerWidth, card.closest('.bento') ? innerWidth : row.right)
      if (r.left < left - 1 || r.right > right + 1) found.push(`cut at the edge ${name(card)}: ${(card.textContent ?? '').trim().slice(0, 40)}`)
    }
    /* and what is inside a room's card stays inside its padding: a card can sit squarely in its row while its
       button runs out of the side of it (design/room-head/, Fit) */
    for (const card of document.querySelectorAll('.tiles > *')) {
      if (!shown(card)) continue
      const r = card.getBoundingClientRect(), s = getComputedStyle(card)
      const inner = { left: r.left + parseFloat(s.paddingLeft) - 2, right: r.right - parseFloat(s.paddingRight) + 2 }
      for (const el of card.querySelectorAll('*')) {
        if (!shown(el) || !(el.matches('button') || [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim()))) continue
        const e = el.getBoundingClientRect()
        if (e.left < inner.left || e.right > inner.right) found.push(`past its card ${name(el)} in ${name(card)}: ${(el.textContent ?? '').trim().slice(0, 30)}`)
      }
    }
    return found
  })
}

for (const style of STYLES) {
  test(`nothing is cut off, in ${style}`, async ({ page }) => {
    test.setTimeout(90_000)
    for (const [what, at, size] of SCREENS) {
      await page.setViewportSize(size)
      await page.goto(`/${at}&style=${style}`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(1600)   // the row's arrival is over by 1300ms
      expect(await cuts(page), `${what} in ${style}`).toEqual([])
    }
  })
}

test('the wall\'s Home is one screen: what fits, then one card that lists the rest and opens Rooms', async ({ page }) => {
  for (const size of [WALL, SMALL_WALL]) {
    await page.setViewportSize(size)
    await page.goto('/?layout=wall&nav=top&at=19:40', { waitUntil: 'networkidle' })
    await page.waitForTimeout(1600)
    const row = page.locator('.wall-stage .bento')
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `nothing past the edge at ${size.width}`).toBe(true)
    const rest = page.locator('.bento-rest')
    await expect(rest).toBeVisible()
    await expect(rest).toContainText(/^\d+ more on/)
    await expect(page.locator('.wall-stage .scene-card'), 'the scenes are the band\'s on a wall').toHaveCount(0)
    await expect(page.locator('.nudges .band-scenes .scene').first()).toBeVisible()
    const band = await page.locator('.wall-home > .nudges').evaluate(el => Math.max(...[...el.children].map(c => c.getBoundingClientRect().bottom)))
    const top = await row.evaluate(el => Math.min(...[...el.children].map(c => c.getBoundingClientRect().top)))
    expect(band, `the band stays clear of the row at ${size.width}`).toBeLessThanOrEqual(top)
  }
  await page.locator('.bento-rest-rooms').click()
  await expect(page.locator('.tab.on, [aria-current="page"]').first()).toContainText('Rooms')
})
