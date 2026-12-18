// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A Nest, and anything else already in Google Home, comes in by a code from Google Home's own menu
 * (design/nest/, B with C's row). Searching Nest opens the code first, with the Google account under it;
 * the row above the search opens the same screen for anything else. Without the hub's Matter radio,
 * neither is offered and Nest goes straight to its sign-in, as before.
 */
import { expect, test, type Page } from '@playwright/test'

const ADD = '/?sheet=add&at=19:40'

async function matter(page: Page, state: 'ready' | 'off') {
  await page.route('**/setup/status', async route => {
    const r = await route.fetch(); const s = await r.json()
    for (const d of s.drivers ?? []) if (d.id === 'matter') d.state = state
    await route.fulfill({ response: r, json: s })
  })
}

async function brands(page: Page) {
  await page.goto(ADD, { waitUntil: 'networkidle' })
  await page.locator('.way', { hasText: 'Something with its own app' }).click()
}

const KEY = { type: 'credentials', flow_id: null, handler: 'nest', kind: 'Google Nest', step_id: 'credentials',
  title: 'Google Nest needs a key of its own', description: '<p>Google asks each home to bring its own key.</p>', fields: [] }

test('searching Nest opens the code from Google Home, and the code is looked for on the network', async ({ page }) => {
  await matter(page, 'ready')
  const sent: any[] = []
  let asked = 0
  await page.route('**/pair', async route => {
    if (route.request().method() === 'POST') { sent.push(route.request().postDataJSON()); return route.fulfill({ json: { state: 'working', text: '' } }) }
    if (route.request().method() === 'DELETE') return route.fulfill({ json: { state: 'closed' } })
    return route.fulfill({ json: { state: ++asked > 1 ? 'done' : 'working', text: '' } })
  })
  await page.route('**/flows', route => route.fulfill({ json: KEY }))
  await brands(page)
  await page.getByPlaceholder('Hue, Nest, Roku, Ring, Sonos…').fill('nest')
  await page.locator('.results button', { hasText: 'Google Nest' }).click()

  await expect(page.locator('.flow-title')).toHaveText('Share it from the Google Home app')
  await expect(page.getByText('In the Google Home app, open the thermostat.')).toBeVisible()
  await expect(page.locator('.flow-desc b', { hasText: 'Linked Matter apps & services' })).toBeVisible()
  await expect(page.locator('.shared-else')).toContainText('Google Home doesn’t offer it?')

  await page.getByRole('button', { name: 'Add it' }).click()
  await expect(page.getByText('The code from Google Home is needed.')).toBeVisible()
  await page.getByLabel('The code from Google Home').fill('3497-011-2332')
  await page.getByRole('button', { name: 'Add it' }).click()
  await expect.poll(() => sent).toEqual([{ kind: 'matter', code: '3497-011-2332', shared: true }])
  await expect(page.locator('.flow-title')).toHaveText('Adding it…')      // from here it is any Matter thing's ending
})

test('Use my Google account goes on to the key, without asking for the code again', async ({ page }) => {
  await matter(page, 'ready')
  const started: string[] = []
  await page.route('**/flows', route => { started.push(route.request().postDataJSON().handler); return route.fulfill({ json: KEY }) })
  await brands(page)
  await page.getByPlaceholder('Hue, Nest, Roku, Ring, Sonos…').fill('nest')
  await page.locator('.results button', { hasText: 'Google Nest' }).click()
  await page.getByRole('button', { name: 'Use my Google account' }).click()
  await expect(page.locator('.flow-title')).toHaveText('Google Nest needs a key of its own')
  expect(started).toEqual(['nest'])
})

test('the row above the search opens the same code for anything already in Google Home', async ({ page }) => {
  await matter(page, 'ready')
  await brands(page)
  await expect(page.getByText('Or search the brand on the box.', { exact: false })).toBeVisible()
  await page.locator('.shared-row').click()
  await expect(page.locator('.flow-title')).toHaveText('Share it from the Google Home app')
  await expect(page.getByText('In the Google Home app, open the device.')).toBeVisible()
  await expect(page.getByText('Not there? That device can’t be shared this way: search its brand instead.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use my Google account' })).toHaveCount(0)
})

test('without a way to take the code, Nest goes straight to its sign-in and there is no row', async ({ page }) => {
  await matter(page, 'off')
  await page.route('**/flows', route => route.fulfill({ json: KEY }))
  await brands(page)
  await expect(page.locator('.shared-row')).toHaveCount(0)
  await page.getByPlaceholder('Hue, Nest, Roku, Ring, Sonos…').fill('nest')
  await page.locator('.results button', { hasText: 'Google Nest' }).click()
  await expect(page.locator('.flow-title')).toHaveText('Google Nest needs a key of its own')
})
