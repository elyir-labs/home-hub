// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Away from home, pinned to the boards chosen on 13 December 2026 (design/one-address/, B). Setup never asks for it and
 * nobody names the house. The first time somebody sets a phone to Anywhere, People says it isn't on yet, under that
 * phone, with the price and a code to pay on a phone; once our service carries the house, the phone is set to Anywhere.
 * The hub's row says Off and how it turns on, with no button, until then, and On or Off after -- never a name.
 *
 * Every answer about the address is this test's own (page.route), because the suite's mock is one shared house.
 */
import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const OFFER = { open: true, price: '$3 a month', pay: 'https://pay.example/start' }
const NAME = 'h-7f3k2qmx'

async function house(page: Page) {
  const calls: string[] = []
  let claimed = 0
  await page.route('**/status', async r => { const res = await r.fetch(); await r.fulfill({ json: { ...(await res.json()), locked: true } }) })
  await page.route('**/address', async r => {
    const m = r.request().method()
    calls.push(m)
    if (m === 'POST') { claimed = Date.now(); return r.fulfill({ json: { offer: OFFER, house: NAME, address: `${NAME}.elyir.app`, want: 'on', carried: false, pay: 'https://pay.example/start?c=hc_1' } }) }
    if (m === 'DELETE') { claimed = 0; return r.fulfill({ json: { offer: OFFER, house: null } }) }
    if (!claimed) return r.fulfill({ json: { offer: OFFER, house: null } })
    const carried = Date.now() - claimed > 2500
    return r.fulfill({ json: { offer: OFFER, house: NAME, address: `${NAME}.elyir.app`, want: 'on', on: carried, carried } })
  })
  await page.route('**/phones/*/remote', r => r.fulfill({ json: { ok: true } }))
  return calls
}

test('setup ends without a step for it', async ({ page }) => {
  await page.goto('/?setup=1&page=address')
  await expect(page.getByRole('heading', { name: 'Use it anywhere?' })).toHaveCount(0)
  await expect(page.locator('.address-step')).toHaveCount(0)
})

test('the first Anywhere asks under that phone, with the price and a code, and never a name', async ({ page }) => {
  const calls = await house(page)
  await page.goto('/?sheet=people')
  const row = page.locator('.phones > li').filter({ hasText: 'Jordan\'s iPhone' }).first()
  await row.getByRole('radio', { name: 'Anywhere' }).click()
  const ask = row.locator('.away-ask')
  await expect(ask).toBeVisible()
  await expect(ask.locator('.away-ask-t')).toHaveText('Away from home isn’t on for this house yet.')
  await expect(ask).toContainText('It’s $3 a month from an Elyir account, and you can stop any time.')
  await expect(ask).toContainText('point a phone’s camera at the code and pay on that phone')
  expect(decodeURIComponent((await ask.locator('img').getAttribute('src'))!)).toContain('https://pay.example/start?c=hc_1')
  await expect(page.locator('.page')).not.toContainText(NAME)
  await expect(page.locator('.page')).not.toContainText('elyir.app')
  expect(calls).toContain('POST')

  const [askBox, rowBox] = [(await ask.boundingBox())!, (await row.boundingBox())!]
  expect(askBox.y, 'the ask is inside the phone it is about').toBeGreaterThan(rowBox.y)
  expect(askBox.y + askBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 1)
})

test('once it is carried, the phone is set to Anywhere and the ask goes', async ({ page }) => {
  await house(page)
  const remote = page.waitForRequest(r => /\/phones\/[^/]+\/remote$/.test(r.url()) && r.method() === 'POST')
  await page.goto('/?sheet=people')
  const row = page.locator('.phones > li').filter({ hasText: 'Jordan\'s iPhone' }).first()
  await row.getByRole('radio', { name: 'Anywhere' }).click()
  await expect(row.locator('.away-ask')).toBeVisible()
  expect(JSON.parse((await remote).postData() || '{}').remote).toBe(true)
  await expect(row.locator('.away-ask')).toHaveCount(0)
})

test('Not now gives the name back', async ({ page }) => {
  const calls = await house(page)
  await page.goto('/?sheet=people')
  const row = page.locator('.phones > li').filter({ hasText: 'Jordan\'s iPhone' }).first()
  await row.getByRole('radio', { name: 'Anywhere' }).click()
  await row.locator('.away-ask').getByRole('button', { name: 'Not now' }).click()
  await expect(row.locator('.away-ask')).toHaveCount(0)
  expect(calls).toContain('DELETE')
})

test('The hub says how it turns on, with no button, between Network and Language', async ({ page }) => {
  await page.route('**/address', r => r.fulfill({ json: { offer: OFFER, house: null } }))
  await page.goto('/?sheet=hub')
  const keys = page.locator('.hub-rows > li > .hub-k')
  const order = await keys.allTextContents()
  expect(order.indexOf('Away from home')).toBe(order.indexOf('Network') + 1)
  expect(order.indexOf('Language')).toBe(order.indexOf('Away from home') + 1)
  const row = page.locator('.hub-rows > li').filter({ has: page.locator('.hub-k', { hasText: 'Away from home' }) })
  await expect(row.locator('.hub-v')).toContainText('Off')
  await expect(row).toContainText('It turns on the first time a phone is set to Anywhere on People, and is paid for on a phone.')
  await expect(row.getByRole('button')).toHaveCount(0)
})

test('The hub says On, and offers Turn off, once the house is carried', async ({ page }) => {
  await page.route('**/address', r => r.request().method() === 'GET'
    ? r.fulfill({ json: { offer: OFFER, house: NAME, address: `${NAME}.elyir.app`, want: 'on', on: true, carried: true, entitled_until: Date.UTC(2027, 9, 1) / 1000 } })
    : r.continue())
  await page.goto('/?sheet=hub')
  const row = page.locator('.hub-rows > li').filter({ has: page.locator('.hub-k', { hasText: 'Away from home' }) })
  await expect(row).toContainText('Paid up until October 1, 2027.')
  await expect(row.getByRole('button', { name: 'Turn off' })).toBeVisible()
  await expect(row).not.toContainText(NAME)
})
