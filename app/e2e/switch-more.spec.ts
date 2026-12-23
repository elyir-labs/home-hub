// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A third switch for one light, as design/switch-more/LightA.dc.html draws it (A with B's counting words,
   picked 30 November 2026).

   Reported from a real house: two switches worked a light and the third had nowhere to go. The light's own
   list now has Add another switch, it opens already knowing the light, and the switches are counted. This
   fails on purpose if the way in, its heading or the count drift. */
import { expect, test } from '@playwright/test'

const NOW = Date.now() / 1000
const PAIR = { switch: '0020', light: true, dims: true, can_dim: true, partner: '0021', walkin: 'on_off', finished: true, switches: [
  { switch: '0020', light: true, name: 'By the fridge', sees: 'now', since: NOW - 40 },
  { switch: '0021', light: false, name: 'By the dining room', sees: 'before', since: NOW - 1500 }] }

test('the light’s list adds a third switch, and the house counts three', async ({ page }) => {
  const asked: string[] = []
  page.on('request', r => { if (r.method() === 'POST' && /\/bridge\/switches\//.test(r.url())) asked.push(`${new URL(r.url()).pathname} ${r.postData() ?? ''}`) })
  await page.request.post('/bridge/switches/start-over')
  await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
  await page.route('**/devices/k1/switch', route => route.fulfill({ json: PAIR }))
  await page.route('**/bridge/switches/0020', route => route.request().method() === 'GET'
    ? route.fulfill({ json: { ...PAIR, device_id: 'k1', name: 'Kitchen lights' } }) : route.fallback())
  await page.route('**/bridge/switches/0020/pair', route => route.fulfill({ json: { state: 'done', restart: false, count: 3 } }))
  await page.goto('/?room=kitchen&at=20:30')
  const box = (await page.locator('.tile.light').first().boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 40); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up()

  await expect(page.locator('.pane-pair-name')).toHaveText(['By the fridge', 'By the dining room'])
  await page.getByRole('button', { name: 'Add another switch' }).click()

  await expect(page.getByRole('heading', { name: 'Another switch for Kitchen lights' })).toBeVisible()
  await expect(page.getByText(/Go to the switch\. Pull its small tab out/)).toBeVisible()
  await expect(page.getByText('Start the other switch over.')).toHaveCount(0)
  await page.getByRole('button', { name: 'That’s the one' }).click()

  await expect(page.getByText('Three switches work this light now.')).toBeVisible()
  await expect(page.getByText(/Both switches/)).toHaveCount(0)
  expect(asked.some(a => /^\/bridge\/switches\/[0-9a-f]{4}\/light \{"light":false\}/.test(a))).toBe(true)
  expect(asked.some(a => a.startsWith('/bridge/switches/0020/pair'))).toBe(true)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog', { name: 'The switch on the wall' })).toHaveCount(0)
})
