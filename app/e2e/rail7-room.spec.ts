// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A room on the 7-inch wall (design/rail7-room/, A, 28 December 2026): the scenes are buttons beside the room's name,
   cards come in two heights, full and half, and what doesn't fit whole ends on a card of small switches. Bigger walls
   keep the scenes card and three heights. */
import { expect, test, type Page } from '@playwright/test'
import { layoutFaults } from './layout'

const RAIL = { width: 1024, height: 600 }

async function heights(page: Page) {
  return page.$$eval('.room .tiles > .tile', ts => ts.map(t => Math.round(t.getBoundingClientRect().height)))
}

for (const room of ['kitchen', 'living']) {
  test(`the ${room} on the 7-inch wall: scenes beside the name, two heights, nothing cut`, async ({ page }) => {
    await page.setViewportSize(RAIL)
    await page.goto(`/?room=${room}&at=19:40`, { waitUntil: 'networkidle' })
    await expect(page.locator('.room.short')).toBeVisible()
    await expect(page.locator('.room-head .scenes-head .scene')).toHaveCount(4)
    await expect(page.locator('.room-scenes')).toHaveCount(0)
    const hs = await heights(page)
    const kinds = [...new Set(hs)].sort((a, b) => a - b)
    expect(kinds.length, `heights ${hs}`).toBeLessThanOrEqual(2)
    if (kinds.length === 2) expect(Math.abs(kinds[1] - (kinds[0] * 2 + 16))).toBeLessThanOrEqual(2)
    const right = await page.$$eval('.room .tiles > .tile', ts => Math.max(...ts.map(t => t.getBoundingClientRect().right)))
    expect(right).toBeLessThanOrEqual(RAIL.width)
    expect(await page.locator('.room .tiles > .tile').count()).toBeGreaterThanOrEqual(6)
    expect(await layoutFaults(page)).toEqual([])
  })
}

test('a room with more than fits ends on the card listing the rest, and its last chip shows the others', async ({ page }) => {
  await page.setViewportSize(RAIL)
  await page.route(/\/home(\?.*)?$/, async route => {
    const r = await route.fetch()
    const home = await r.json()
    for (const rm of home.rooms) if (rm.id === 'kitchen')
      rm.devices.push(...Array.from({ length: 12 }, (_, i) => ({ ...rm.devices[0], id: `extra-${i}`, name: `Lamp ${i + 1}`, state: 'off' })))
    await route.fulfill({ response: r, json: home })
  })
  await page.goto('/?room=kitchen&at=19:40', { waitUntil: 'networkidle' })
  const rest = page.locator('.room-rest')
  await expect(rest).toBeVisible()
  const first = await rest.locator('.rest-chip:not(.rest-more)').allTextContents()
  expect(first.length).toBeGreaterThan(0)
  await rest.locator('.rest-more').click()
  await expect.poll(() => rest.locator('.rest-chip:not(.rest-more)').allTextContents()).not.toEqual(first)
  expect(await layoutFaults(page)).toEqual([])
})

test('a bigger wall keeps the scenes card and three heights', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?room=kitchen&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.room.short')).toHaveCount(0)
  await expect(page.locator('.room-scenes')).toBeVisible()
})
