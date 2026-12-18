// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The top of a room on a phone (design/room-head/, C, chosen 18 December 2026): the readings side by side across
   the screen's width, no line repeating what is on, and the hand-hold said only once it has kept a routine out.
   The mock kitchen is held by hand and its lights were kept from going off; stubbing its story takes that away. */
import { expect, test } from '@playwright/test'

const PHONE = { width: 390, height: 844 }

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, isMobile: true, hasTouch: true })

  test('the readings use the width, and nothing repeats what is on', async ({ page }) => {
    await page.goto('/?at=19:40&room=kitchen')
    await expect(page.locator('.room-head .lede')).toHaveCount(0)
    const readings = page.locator('.room-line > .reading')
    await expect(readings).toHaveCount(2)
    const [door, humidity] = await readings.evaluateAll(els => els.map(e => e.getBoundingClientRect()).map(r => ({ x: r.x, y: r.y, right: r.right })))
    const back = (await page.locator('.room-head .back').first().boundingBox())!
    expect(door.x).toBeCloseTo(back.x, 0)                 // out from under the name, to the screen's edge
    expect(humidity.y).toBe(door.y)                       // side by side, not one to a row
    expect(humidity.right).toBeLessThanOrEqual(PHONE.width - 16)
    await expect(readings.nth(1)).toHaveText('51%')       // the drop says it is humidity
    await expect(readings.nth(0)).toContainText('Back door')
  })

  test('a hand-hold is said once it has kept a routine out, wrapped inside the screen', async ({ page }) => {
    await page.goto('/?at=19:40&room=kitchen')
    const kept = page.locator('.room-line > .kept-line')
    await expect(kept).toContainText(/^A routine wanted Kitchen lights off at .+\. Left as you set it for .+ more\./)
    const box = (await kept.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width - 16 + 1)
    await kept.click()
    await expect(page.getByRole('dialog', { name: 'Why this room is like this' })).toBeVisible()
  })

  test('a card that needs the width takes it, and none sits alone beside a hole (Fit)', async ({ page }) => {
    await page.goto('/?at=19:40&room=kitchen')
    const width = async (sel: string) => (await page.locator(sel).first().boundingBox())!.width
    const full = PHONE.width - 32
    expect(await width('.tiles > .tile.media')).toBeCloseTo(full, 0)         // Play something and the last two again
    expect(await width('.tiles > .tile.machine')).toBeCloseTo(full, 0)       // an appliance's features, whole
    expect(await width('.tiles > .tile.light.on')).toBeCloseTo(full, 0)      // the only card left in the columns
    await page.goto('/?at=19:40&room=garage')
    expect(await width('.tiles > .tile.camera')).toBeCloseTo(full, 0)
  })

  test('a hold that has kept nothing out says nothing', async ({ page }) => {
    await page.route(/\/rooms\/kitchen\/why/, route => route.fulfill({ json: [] }))
    await page.goto('/?at=19:40&room=kitchen')
    await expect(page.locator('.room-line > .reading')).toHaveCount(2)
    await expect(page.locator('.room-line > .kept-line')).toHaveCount(0)
  })
})

test('a wall keeps the line saying what is on', async ({ page }) => {
  await page.goto('/?layout=wall&nav=top&at=19:40&room=kitchen')
  await expect(page.locator('.room-head .lede')).toHaveText('1 light on')
  await expect(page.locator('.room-line > .kept-line')).toBeVisible()
})
