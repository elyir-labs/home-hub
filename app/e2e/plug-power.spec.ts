// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What a plug draws, and its overload limit (design/plug-power/, 18 December 2026: C for what it draws, A
   for its limit). The mock's Office plug has a heater in it: working at 1,240 W, set to cut out above
   1,800 W. A limit chosen here is caught before it reaches the house, and recorded. */
import { expect, test, type Page } from '@playwright/test'

const plugTile = (page: Page) => page.locator('.tile.plain', { has: page.locator('.tile-state b') }).first()

async function openPlug(page: Page) {
  const t = plugTile(page)
  await expect(t).toBeVisible()
  await page.waitForTimeout(400)
  const b = (await t.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(24, b.height / 2))
  await page.mouse.down()
  await expect(page.locator('.pane-rig')).toHaveCount(1, { timeout: 10_000 })
  await page.mouse.up()
}

test('a working plug says what it draws on its card, in kW (CardC)', async ({ page }) => {
  await page.goto('/?room=office&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await expect(plugTile(page).locator('.tile-state')).toHaveText('Using 1.2 kW')
  await expect(plugTile(page).locator('.tile-state b')).toHaveText('1.2 kW')
})

test('its pane says now, then the day, then the totals, in that order (PaneC)', async ({ page }) => {
  await page.goto('/?room=office&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await openPlug(page)
  await expect(page.locator('.opened-big')).toHaveText('On')
  await expect(page.locator('.plug-now')).toContainText('Using 1,240 W right now, since')
  await expect(page.locator('.plug-day rect')).toHaveCount(24)
  await expect(page.locator('.plug-day rect.now')).toHaveCount(1)
  await expect(page.locator('.plug-day-axis span')).toHaveText(['12 AM', '6 AM', 'Noon', '6 PM', '12 AM'])
  await expect(page.locator('.plug-sums')).toHaveText('4.6 kWh today · 61 kWh this month')
  // read in one frame: the pane is still sliding up on a slow machine, so four separate reads land at four heights
  const ys = await page.evaluate(() => ['.opened-big', '.plug-now', '.plug-day', '.plug-sums'].map(s => document.querySelector(s)!.getBoundingClientRect().y))
  expect(ys).toEqual([...ys].sort((a, b) => a - b))
})

test('its limit is a quiet line under the name that opens into three answers (LineA, LineOpenA)', async ({ page }) => {
  const sent: unknown[] = []
  await page.route(/\/devices\/o3\/limit$/, async (route) => { sent.push(route.request().postDataJSON()); route.fulfill({ json: { ok: true } }) })
  await page.goto('/?room=office&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await openPlug(page)
  const line = page.locator('.opened-limit .opened-kind-say')
  await expect(line).toHaveText('Cuts out above 1,800 W')
  const lines = page.locator('.opened-kind-say')
  await expect(lines.last()).toHaveText('Cuts out above 1,800 W')
  await line.click()
  await expect(page.locator('.opened-limit .opened-kind-one')).toHaveText(['Never', '1,200 W', '1,800 W'])
  await expect(page.locator('.opened-limit .opened-kind-one.on')).toHaveText('1,800 W')
  await expect(page.locator('.opened-limit .opened-kind-why')).toHaveText('Over that it switches itself off, and only its own button turns it back on.')
  await page.locator('.opened-limit .opened-kind-one', { hasText: 'Never' }).click()
  await expect(line).toHaveText('Never cuts out')
  await expect(page.locator('.opened-limit .opened-kind-why')).toHaveText('It stays on however much is plugged into it.')
  expect(sent).toEqual([{ watts: 0 }])
})
