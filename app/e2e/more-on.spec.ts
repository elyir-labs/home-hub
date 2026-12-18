// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The rest of what is on, on the wall's Home (design/more-on/, A, chosen 12 December 2026): small switches
   two across, the last place the rest, and a tap that keeps the chip where it was. */
import { expect, test } from '@playwright/test'

test('the rest card is small switches, and a tapped one keeps its place', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?layout=wall&nav=top&at=19:40&style=midnight', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1600)
  const rest = page.locator('.bento-rest')
  await expect(rest.locator('.bento-rest-head')).toContainText(/^\d+ more on/)

  const chips = rest.locator('.rest-chip:not(.rest-more)')
  const boxes = await chips.evaluateAll(els => els.map(e => e.getBoundingClientRect()).map(r => ({ x: Math.round(r.x), y: Math.round(r.y) })))
  expect(new Set(boxes.map(b => b.x)).size, 'two across, as drawn').toBe(2)
  const grid = await rest.locator('.bento-rest-grid').evaluate(el => ({ inner: el.scrollHeight, outer: el.clientHeight }))
  expect(grid.inner, 'no chip is cut off at the card\'s foot').toBeLessThanOrEqual(grid.outer + 1)

  const lamp = chips.filter({ hasText: 'Floor lamp' })
  const at = await lamp.boundingBox()
  await expect(lamp.locator('.rest-dot')).toHaveClass(/lit/)
  await lamp.click()
  await expect(lamp).toHaveClass(/kept/)
  await expect(lamp).toContainText(/Off · /)
  await expect(lamp.locator('.rest-dot')).not.toHaveClass(/lit/)
  expect(await lamp.boundingBox(), 'the chip stayed under the finger').toEqual(at)
  await lamp.click()
  await expect(lamp.locator('.rest-dot')).toHaveClass(/lit/)
  await expect(lamp).toContainText('Living room')

  await rest.locator('.rest-more').click()
  await expect(page.locator('.tab.on, [aria-current="page"]').first()).toContainText('Rooms')
})
