// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'

/* design/orb-at-home/, C. The mock serves http://localhost, which a browser counts as secure, so the page is told it
   is not (as http://hub.local is) before anything loads. The phone is one of the house's, in a house with an address. */
const PHONE = '/?nav=top&at=19:40'

async function onHubLocal(page: Page, hears: boolean) {
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { get: () => false }))
  await page.route('**/home', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), ...(hears ? { hears: true } : {}) } })
  })
  await page.route('**/phones/me', (route) => route.fulfill({ json: {
    locked: false, paired: true, home: 'Maple Court', away: false,
    phone: { id: 'p1', name: "Jordan's iPhone", kind: 'phone', me: true, remote: false },
    lan: '192-168-1-53.maple-court.home.elyir.app', address: 'https://maple-court.elyir.app' } }))
  await page.setViewportSize({ width: 390, height: 788 })
  await page.goto(PHONE, { waitUntil: 'networkidle' })
  await expect(page.locator('.say-box')).toBeVisible()
  await page.waitForTimeout(500)
}
const tapTheOrb = (page: Page) =>
  page.evaluate(() => { document.querySelector('.say-box')!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })

test('on hub.local the orb says talking works in the Houses app, and opens the switch', async ({ page }) => {
  await onHubLocal(page, true)
  await tapTheOrb(page)
  const card = page.locator('.say-elsewhere')
  await expect(card).toContainText('Talking to the house works in the Houses app.')
  await expect(page.locator('.say-hint')).toHaveCount(0)
  await card.getByRole('button', { name: 'Switch this phone' }).click()
  await expect(page.getByText('One app for your houses.')).toBeVisible()
})

test('Type instead opens the keyboard, and the orb stops asking while the page is open', async ({ page }) => {
  await onHubLocal(page, true)
  await tapTheOrb(page)
  await page.locator('.say-elsewhere').getByRole('button', { name: 'Type instead' }).click()
  await expect(page.locator('.say-elsewhere')).toHaveCount(0)
  await expect(page.locator('.say-box input')).toBeFocused()
  await page.locator('.say-box input').blur()
  await page.waitForTimeout(700)
  await tapTheOrb(page)
  await expect(page.locator('.say-elsewhere')).toHaveCount(0)
})

test('a hub that cannot hear: the tap types, as it always has', async ({ page }) => {
  await onHubLocal(page, false)
  await tapTheOrb(page)
  await expect(page.locator('.say-box input')).toBeFocused()
  await expect(page.locator('.say-elsewhere')).toHaveCount(0)
})
