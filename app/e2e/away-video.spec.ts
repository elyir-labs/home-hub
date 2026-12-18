// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A camera watched away from home (design/away-video/, B with A's line).
 *
 * Away, motion JPEG is never tried: through the relay it is the dearest picture there is. When WebRTC can't get
 * through, a line under the still says so. A camera with a smaller stream starts on it, said under the picture, and
 * Sharper asks for the full one until the viewer closes. At home none of it shows. "Away" is the brain's word for a
 * request that came through the relay (`/phones/me`'s `away`), faked here.
 */
import { expect, test, type Page } from '@playwright/test'

const PHONE = '/?face=glass&at=19:40'

async function asAway(page: Page, away = true) {
  await page.route('**/phones/me', r => r.fulfill({ json: { locked: false, paired: true, home: 'Maple Court', phone: null, away } }))
}

async function open(page: Page, name: string) {
  await page.goto(PHONE, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.locator('.tile.camera', { hasText: name }).first().click()
  await expect(page.locator('.viewer-frame')).toBeVisible()
}

test.use({ viewport: { width: 390, height: 844 } })

test('away, a picture that cannot get through says so and never falls back to motion JPEG', async ({ page }) => {
  await asAway(page)
  const streams: string[] = []
  page.on('request', r => { if (/\/devices\/[^/]+\/stream/.test(r.url())) streams.push(r.url()) })
  await open(page, 'Garage View')
  await expect(page.locator('.viewer-under')).toHaveText(/Live video can’t get through from where you are\. A new picture comes every few seconds instead\./)
  await expect(page.locator('.viewer-live')).not.toHaveText(/Still trying|Connecting/)
  await expect(page.locator('.viewer-size')).toHaveCount(0)
  expect(streams, 'motion JPEG was asked for away from home').toEqual([])
})

test('away, a camera with a smaller stream starts on it, and Sharper lasts until the viewer closes', async ({ page }) => {
  await asAway(page)
  const asked: string[] = []
  await page.routeWebSocket('**/webrtc*', ws => { asked.push(ws.url()) })     // held open: the picture is on its way
  await open(page, 'Doorbell')
  const row = page.locator('.viewer-size')
  await expect(row).toContainText('Smaller picture while you’re away, to spare your data.')
  await expect.poll(() => asked.at(-1)).toMatch(/\/webrtc\?stream=smaller$/)

  await row.getByRole('button', { name: 'Sharper' }).click()
  await expect(row).toContainText('Sharper until you close it. Next time it starts smaller again.')
  await expect(row.getByRole('button', { name: 'Sharper' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => asked.at(-1)).toMatch(/\/webrtc$/)

  await page.locator('.viewer').getByRole('button', { name: 'Close', exact: true }).click()
  await page.locator('.tile.camera', { hasText: 'Doorbell' }).first().click()
  await expect(page.locator('.viewer-size')).toContainText('Smaller picture while you’re away')
  await expect.poll(() => asked.at(-1)).toMatch(/\?stream=smaller$/)
})

test('at home, nothing is said under the picture and the full stream is asked for', async ({ page }) => {
  await asAway(page, false)
  const asked: string[] = []
  await page.routeWebSocket('**/webrtc*', ws => { asked.push(ws.url()) })
  await open(page, 'Doorbell')
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  expect(asked[0]).toMatch(/\/webrtc$/)
  await expect(page.locator('.viewer-under')).toHaveCount(0)
})
