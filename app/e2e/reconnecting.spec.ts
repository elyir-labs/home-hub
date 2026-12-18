// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* When the hub's own engine refuses it (design/reconnecting/, A). While the hub lets itself back in, every
   screen says only that it is starting; a person is asked for only when it couldn't, and then gets the two
   ways out the hub has. The corner never says Connected while nothing works. */
import { test, expect, type Page } from '@playwright/test'

const STUCK = 'It tried by itself and couldn’t. The switches on the wall still work, but nothing on the screens does until this is fixed.'

async function engine(page: Page, driver: string, reason: string) {
  await page.route('**/setup/status', async r => r.fulfill({ json: { ...(await (await r.fetch()).json()), driver, reason, setup_done: true } }))
}

test('while it lets itself back in, the screen says only that it is starting', async ({ page }) => {
  await engine(page, 'down', 'This takes a minute or two. Nothing needs doing.')
  await page.goto('/')
  await expect(page.locator('.offline h1')).toHaveText('The hub is starting')
  await expect(page.locator('.offline')).toContainText('This takes a minute or two. Nothing needs doing.')
  await expect(page.locator('.offline-actions')).toHaveCount(0)
  await expect(page.locator('.link').first()).toHaveText('Starting')
})

test('when it could not, it says so and offers a full restart, then Start over', async ({ page }) => {
  await engine(page, 'stuck', STUCK)
  const asked: unknown[] = []
  await page.route('**/restart', async r => {
    if (r.request().method() !== 'POST') return r.fallback()
    asked.push(r.request().postDataJSON())
    return r.fulfill({ json: { seconds: 90 } })
  })
  await page.goto('/')
  await expect(page.locator('.offline h1')).toHaveText('The hub can’t get back into its records')
  await expect(page.locator('.offline')).toContainText(STUCK)
  await expect(page.locator('.link').first()).toHaveText('Not working')
  const ways = page.locator('.offline-actions button')
  await expect(ways).toHaveText(['Restart the hub', 'Start over…'])

  await ways.nth(1).click()
  await expect(page.getByRole('dialog', { name: 'Start over' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('.sheet-back').click({ position: { x: 5, y: 5 } })

  await ways.nth(0).click()
  await expect.poll(() => asked).toEqual([expect.objectContaining({ rung: 'everything' })])
})
