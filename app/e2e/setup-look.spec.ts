// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* design/home-experience/, B: choosing is optional, preview never finishes setup. */
import { expect, test } from '@playwright/test'

for (const width of [1440, 390]) {
  test(`setup look is optional and local at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const writes: string[] = []
    await page.route('**/look', r => { writes.push(r.request().method()); return r.fulfill({ json: {} }) })
    await page.route('**/setup/done', r => { writes.push('done'); return r.fulfill({ json: {} }) })
    await page.goto('/?setup=1&page=done&at=19:40', { waitUntil: 'networkidle' })
    await expect(page.getByRole('button', { name: 'Start using the house' })).toBeVisible()
    await page.getByRole('button', { name: 'Choose a look' }).click()
    await expect(page.locator('.look-style')).toHaveCount(7)
    await page.getByRole('button', { name: 'Back to setup' }).click()
    await page.getByRole('button', { name: 'Choose a look' }).click()
    await page.locator('.look-style', { hasText: 'Clay' }).click()
    await expect(page.locator('.try-style')).toContainText('Trying Clay')
    await expect(page.locator('.stage')).toBeVisible()
    await expect(page.locator('.stage')).toHaveAttribute('inert', '')
    await page.getByRole('button', { name: 'Go back' }).click()
    await expect(page.getByRole('button', { name: 'Start using the house' })).toBeVisible()
    expect(writes).toEqual([])
    await page.getByRole('button', { name: 'Choose a look' }).click()
    await page.locator('.look-style', { hasText: 'Clay' }).click()
    await page.getByRole('button', { name: 'Just this screen' }).click()
    await expect(page.locator('.setup-ready-choice')).toContainText('Clay')
    expect(await page.evaluate(() => localStorage.getItem('style'))).toBe('clay')
    expect(writes).toEqual([])
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.locator('.setup-ready-choice')).toContainText('Clay')
  })
}

test('timeout returns to ready without saving or completing', async ({ page }) => {
  await page.clock.install()
  const writes: string[] = []
  page.on('request', r => { if (r.method() === 'POST') writes.push(r.url()) })
  await page.goto('/?setup=1&page=done&at=19:40', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Choose a look' }).click()
  await page.locator('.look-style', { hasText: 'Warm' }).click()
  await page.clock.fastForward(61000)
  await expect(page.locator('.try-style')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Start using the house' })).toBeVisible()
  expect(writes.filter(u => /\/(look|setup\/done)$/.test(u))).toEqual([])
})

test('a failed house save stays in preview; retry saves only the style', async ({ page }) => {
  let fail = true
  const writes: unknown[] = []
  await page.route('**/look', r => {
    writes.push(r.request().postDataJSON())
    return fail ? r.fulfill({ status: 503, json: { detail: 'Try again shortly' } }) : r.fulfill({ json: { style: 'warm' } })
  })
  await page.goto('/?setup=1&page=done&at=19:40', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Choose a look' }).click()
  await page.locator('.look-style', { hasText: 'Warm' }).click()
  await page.getByRole('button', { name: 'Every screen' }).click()
  await expect(page.locator('.try-style-error')).toBeVisible()
  await expect(page.locator('.try-style')).toContainText('Trying Warm')
  fail = false
  await page.getByRole('button', { name: 'Every screen' }).click()
  await expect(page.locator('.try-style')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Start using the house' })).toBeVisible()
  expect(writes).toEqual([{ style: 'warm' }, { style: 'warm' }])
})

test('Warm keeps the wall on one screen and the weather off-card', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?style=warm&at=19:40', { waitUntil: 'networkidle' })
  const reading = await page.locator('.wall-loz').evaluate(el => ({ radius: getComputedStyle(el).borderRadius, background: getComputedStyle(el).backgroundColor }))
  expect(reading).toEqual({ radius: '0px', background: 'rgba(0, 0, 0, 0)' })
  expect(await page.locator('.stage').evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
  await expect(page.locator('.tile.media').first()).toBeVisible()
  await expect.poll(async () => {
    const box = await page.locator('.bento-rest').boundingBox()
    return box ? Math.abs(1395 - box.x - box.width) : Infinity
  }, { message: 'the final column stays flush with the wall margin' }).toBeLessThan(10)
})
