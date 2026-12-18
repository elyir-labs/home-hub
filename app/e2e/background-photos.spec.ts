// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'
import path from 'node:path'

for (const width of [1440, 390]) test(`room photo at ${width}: upload, failed replacement, removal and undo preserve the row`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  const image = path.resolve('../design/glass-background/assets/living-room-generated.png')
  let photos: Record<string, string> = {}, fail = false, uploads = 0
  await page.route('**/ambient', async route => {
    const response = await route.fetch()
    await route.fulfill({ json: { ...await response.json(), backgrounds: photos } })
  })
  await page.route('**/backgrounds/**', async route => {
    const req = route.request(), target = decodeURIComponent(new URL(req.url()).pathname.split('/').pop()!)
    if (req.method() === 'GET') return route.fulfill({ path: image, contentType: 'image/png' })
    if (req.method() === 'DELETE') delete photos[target]
    else {
      if (fail) return route.fulfill({ status: 500, json: { detail: 'The photo could not be saved.' } })
      if (!uploads) expect(req.postDataBuffer()!.subarray(0, 3).toString('hex')).toBe('ffd8ff')
      uploads++
      photos = { ...photos, [target]: uploads.toString(16).padStart(16, '0') }
    }
    return route.fulfill({ json: photos })
  })
  await page.goto('/?sheet=look&style=glass&night=as-is', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Background photos/ }).click()
  const row = page.locator('.background-photo-row', { hasText: 'Living room' })
  await row.locator('input[type=file]').setInputFiles(image)
  await expect(row.getByRole('button', { name: 'Change photo' })).toBeVisible()
  const first = photos['room:living']
  fail = true
  await row.locator('input[type=file]').setInputFiles(image)
  await expect(row.getByRole('alert')).toContainText('could not be saved')
  expect(photos['room:living']).toBe(first)
  fail = false
  await row.getByRole('button', { name: 'Retry' }).click()
  await expect(row.getByRole('alert')).toHaveCount(0)
  await row.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(row).toContainText('Photo removed')
  expect(photos['room:living']).toBeUndefined()
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(row).toContainText('Your room photo')
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Background photos/ }).click()
  await expect(row).toContainText('Your room photo')
})
