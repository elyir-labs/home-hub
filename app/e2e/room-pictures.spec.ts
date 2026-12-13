// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A built-in picture of its kind behind every Glass room with no photo (design/room-pictures/, B, Soft clay). */
import { expect, test, type Page } from '@playwright/test'

const shell = (page: Page) => page.locator('.shell')
const backdrop = (page: Page) => shell(page).evaluate(e => getComputedStyle(e).backgroundImage)

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`a room and Home stand on their pictures with the composition unchanged at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width: width!, height: height! })
    await page.goto('/?style=glass&room=kitchen&at=19:40&night=as-is', { waitUntil: 'networkidle' })
    await expect(shell(page)).toHaveAttribute('data-room-photo', 'picture:kitchen')
    expect(await backdrop(page)).toContain('/rooms/kitchen.webp')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
    await page.goto('/?style=glass&at=19:40&night=as-is', { waitUntil: 'networkidle' })
    await expect(shell(page)).toHaveAttribute('data-room-photo', 'picture:house')
    const loaded = await page.evaluate(() => fetch('/rooms/house.webp').then(r => [r.status, r.headers.get('content-type')]))
    expect(loaded[0]).toBe(200)
  })
}

test('other styles never show a room picture', async ({ page }) => {
  await page.goto('/?style=warm&room=kitchen&night=as-is', { waitUntil: 'networkidle' })
  await expect(shell(page)).not.toHaveAttribute('data-room-photo')
  expect(await backdrop(page)).not.toContain('/rooms/')
})

for (const width of [1440, 390]) test(`at ${width}, Other pictures changes a room's picture in place, back to its name, and to plain`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  await page.goto('/?sheet=look&style=glass&night=as-is', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Background photos/ }).click()
  await expect(page.locator('.background-photo-row', { hasText: 'Home' }).first()).toContainText('Built-in picture: a house')
  const row = page.locator('.background-photo-row', { hasText: 'Kitchen' })
  await expect(row).toContainText('Built-in picture: a kitchen')
  await row.getByRole('button', { name: 'Other pictures' }).click()
  const pick = row.locator('.picture-pick')
  await expect(pick.getByRole('button', { name: 'Kitchen', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await pick.getByRole('button', { name: 'Garden', exact: true }).click()
  await expect(row).toContainText('Built-in picture: a garden')
  await expect(pick.getByRole('button', { name: 'Garden', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => fetch('/ambient').then(r => r.json()).then(a => a.pictures))).toEqual({ 'room:kitchen': 'garden' })
  await pick.getByRole('button', { name: 'Kitchen', exact: true }).click()
  await expect(row).toContainText('Built-in picture: a kitchen')
  expect(await page.evaluate(() => fetch('/ambient').then(r => r.json()).then(a => a.pictures))).toEqual({})
  await pick.getByRole('button', { name: 'Plain background' }).click()
  await expect(row).toContainText('Plain background')
  await pick.getByRole('button', { name: 'Done' }).click()
  await expect(pick).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Choose a picture' })).toBeVisible()
  await row.getByRole('button', { name: 'Choose a picture' }).click()
  await row.locator('.picture-pick').getByRole('button', { name: 'Kitchen', exact: true }).click()
  await expect(row).toContainText('Built-in picture: a kitchen')
})
