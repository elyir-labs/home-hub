// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Choosing a style on the Look page (design/polish/, Pick and Trying-Clay): a tap tries it on this
   screen for a minute, Go back leaves the house as it was, and only Keep it tells the hub. */
import { expect, test } from '@playwright/test'

const styleOf = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.dataset.style)

test('a house that never chose a style is on Sky', async ({ page }) => {
  await page.goto('/?at=19:40', { waitUntil: 'networkidle' })
  expect(await styleOf(page)).toBe('sky')
})

test('a tap tries a style on this screen, and Go back leaves the house as it was without telling the hub', async ({ page }) => {
  const told: unknown[] = []
  await page.route('**/look', route => { if (route.request().method() === 'POST') told.push(route.request().postDataJSON()); return route.continue() })
  await page.goto('/?sheet=look&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.look-style')).toHaveCount(4)
  await page.locator('.look-style', { hasText: 'Clay' }).click()
  await expect(page.locator('.try-style')).toContainText('Trying Clay')
  expect(await styleOf(page)).toBe('clay')
  expect(await page.evaluate(() => document.documentElement.dataset.shade)).toBe('light')
  await page.getByRole('button', { name: 'Go back' }).click()
  await expect(page.locator('.try-style')).toHaveCount(0)
  expect(await styleOf(page)).toBe('sky')
  expect(told).toEqual([])
})

test('Keep it tells the hub, and the style stays once the minute is over', async ({ page }) => {
  let look: Record<string, string> = {}
  await page.route('**/look', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    look = { ...look, ...route.request().postDataJSON() }
    return route.fulfill({ json: { feel: 'nightfall', tone: 'follow', face: 'glass', layout: 'auto', nav: 'auto', ...look } })
  })
  await page.goto('/?sheet=look&at=19:40', { waitUntil: 'networkidle' })
  await page.locator('.look-style', { hasText: 'Midnight' }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.locator('.try-style')).toHaveCount(0)
  expect(look.style).toBe('midnight')
  expect(await styleOf(page)).toBe('midnight')
})
