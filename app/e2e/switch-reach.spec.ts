// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Which wall switches are reaching the hub (design/switch-reach/, B with A's check as its button). The mock house has
 * nine switches (mock/switch-reach.mjs): one the bridge talks to, four and three further out, and one in the garage
 * that has not answered since Tuesday.
 */
import { expect, test } from '@playwright/test'

test('The hub says how many switches are getting through, and the picture shows which', async ({ page }) => {
  await page.goto('/?at=20:30&sheet=hub')
  const row = page.locator('.hub-switches')
  await expect(row).toContainText('8 of 9 switches are reaching the hub.')
  await row.getByRole('button', { name: 'Look' }).click()

  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await expect(sheet.locator('.sr-say')).toHaveText('8 of 9 switches are reaching the hub.')
  await expect(sheet.locator('.sr-dot')).toHaveCount(9)
  await expect(sheet.locator('.sr-key li span')).toHaveText(['1', '4', '3'])
  // the silent one is said without being asked for, and is outside every ring
  await expect(sheet.locator('.sr-card.bad h3')).toHaveText('Garage · Ceiling isn’t reaching the hub')
  const [bridge, garage, outer] = await Promise.all([
    sheet.locator('.sr-map .core').boundingBox(), sheet.locator('.sr-dot[data-state="none"] .none').boundingBox(),
    sheet.locator('.sr-map .ring').first().boundingBox()])
  const far = Math.hypot(garage!.x - bridge!.x, garage!.y - bridge!.y)
  expect(far).toBeGreaterThan(outer!.width / 2)
})

test('a switch that is tapped has a card of its own, and going back brings the house', async ({ page }) => {
  await page.goto('/?at=20:30&sheet=hub')
  await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await sheet.locator('.sr-dot[data-switch="0027"]').click()
  await expect(sheet.locator('.sr-card h3')).toHaveText('Front door · Porch')
  await expect(sheet.locator('.sr-card')).toContainText('through two other switches')
  await expect(sheet.getByRole('button', { name: 'Check this one' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Back to all' }).click()
  await expect(sheet.locator('.sr-card h3')).toHaveText('Garage · Ceiling isn’t reaching the hub')
})

test('a check fills the picture in as each switch answers, and ends on the sentence', async ({ page }) => {
  await page.goto('/?at=20:30&sheet=hub')
  await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await sheet.getByRole('button', { name: 'Check them now' }).click()
  await expect(sheet.locator('.sr-say')).toContainText('Asking each switch.')
  await expect(sheet.locator('.sr-dot[data-state="waiting"]').first()).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Checking' })).toBeDisabled()
  await expect(sheet.locator('.sr-say')).toHaveText('8 of 9 switches are reaching the hub.', { timeout: 10_000 })
  await expect(sheet.locator('.sr-dot[data-state="waiting"]')).toHaveCount(0)
  await expect(sheet.locator('.sr-foot')).toContainText('Checked just now')
})

test('on a phone the rings are a list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?at=20:30&sheet=hub')
  await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await expect(sheet.locator('.sr-map')).toBeHidden()
  await expect(sheet.locator('.sr-groups h3')).toHaveText(['The bridge talks to it directly', 'One switch passes it on', 'Two switches pass it on', 'Not reaching the hub'])
  await expect(sheet.locator('.sr-groups li')).toHaveCount(9)
})
