// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

const photo = '2222222222222222', home = '1111111111111111'
const asset = path.resolve('../design/glass-background/assets/living-room-generated.png')
async function house(page: Page, broken = false) {
  await page.route('**/ambient', async route => {
    const response = await route.fetch(), json = await response.json()
    await route.fulfill({ json: { ...json, backgrounds: { home, 'room:living': photo } } })
  })
  await page.route('**/backgrounds/photos/*', route => broken
    ? route.fulfill({ status: 404 }) : route.fulfill({ path: asset, contentType: 'image/png' }))
}

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`Glass preserves the composition with a room image at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width: width!, height: height! })
    await house(page)
    await page.goto('/?style=glass&room=living&at=19:40&night=as-is', { waitUntil: 'networkidle' })
    await expect(page.locator('.shell')).toHaveAttribute('data-room-photo', photo)
    expect(await page.locator('.shell').evaluate(e => getComputedStyle(e).backgroundImage)).toContain('blob:')
    expect(await page.locator('.tile.light').first().evaluate(e => getComputedStyle(e).backdropFilter)).toContain('blur(20px)')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
    await expect(page.getByRole('button', { name: 'Rooms', exact: true }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cameras', exact: true }).first()).toBeVisible()
  })
}

test('a room with no photo shows its own built-in picture, never the house photo, and a broken photo falls back to it', async ({ page }) => {
  await house(page)
  await page.goto('/?style=glass&room=kitchen&night=as-is', { waitUntil: 'networkidle' })
  await expect(page.locator('.shell')).toHaveAttribute('data-room-photo', 'picture:kitchen')
  const kitchen = await page.locator('.shell').evaluate(e => getComputedStyle(e).backgroundImage)
  expect(kitchen).toContain('/rooms/kitchen.webp')
  expect(kitchen).not.toContain('blob:')
  await page.unroute('**/backgrounds/photos/*')
  await page.route('**/backgrounds/photos/*', route => route.fulfill({ status: 404 }))
  await page.goto('/?style=glass&room=living&night=as-is', { waitUntil: 'networkidle' })
  await expect(page.locator('.shell')).toHaveAttribute('data-room-photo', 'picture:living')
})

test('other styles never request the room image', async ({ page }) => {
  let requested = 0
  await house(page)
  await page.route('**/backgrounds/photos/*', route => { requested++; return route.fulfill({ status: 404 }) })
  await page.goto('/?style=warm&room=living&night=as-is', { waitUntil: 'networkidle' })
  await expect(page.locator('.shell')).not.toHaveAttribute('data-room-photo')
  expect(requested).toBe(0)
})
