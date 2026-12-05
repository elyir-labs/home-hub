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
  await expect(page.locator('.look-style')).toHaveCount(6)
  await page.locator('.look-style', { hasText: 'Clay' }).click()
  await expect(page.locator('.try-style')).toContainText('Trying Clay')
  expect(await styleOf(page)).toBe('clay')
  expect(await page.evaluate(() => document.documentElement.dataset.shade)).toBe('light')
  await page.getByRole('button', { name: 'Go back' }).click()
  await expect(page.locator('.try-style')).toHaveCount(0)
  expect(await styleOf(page)).toBe('sky')
  expect(told).toEqual([])
})

test('Every screen tells the hub, and the style stays once the minute is over', async ({ page }) => {
  let look: Record<string, string> = {}
  await page.route('**/look', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    look = { ...look, ...route.request().postDataJSON() }
    return route.fulfill({ json: { feel: 'nightfall', tone: 'follow', face: 'glass', layout: 'auto', nav: 'auto', ...look } })
  })
  await page.goto('/?sheet=look&at=19:40', { waitUntil: 'networkidle' })
  await page.locator('.look-style', { hasText: 'Midnight' }).click()
  await page.getByRole('button', { name: 'Every screen' }).click()
  await expect(page.locator('.try-style')).toHaveCount(0)
  expect(look.style).toBe('midnight')
  expect(await styleOf(page)).toBe('midnight')
})

/* A style for just this screen (design/polish/, AskA): kept here without telling the hub, said first on the Look page,
   kept when the house changes its own, and one tap from following the house again. */
test('Just this screen keeps a style here alone, and the Look page says so and leads back', async ({ page }) => {
  let look: Record<string, string> = {}
  const told: unknown[] = []
  await page.route('**/look', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    told.push(route.request().postDataJSON())
    look = { ...look, ...route.request().postDataJSON() }
    return route.fulfill({ json: { feel: 'nightfall', tone: 'follow', face: 'glass', layout: 'auto', nav: 'auto', ...look } })
  })
  await page.goto('/?sheet=look&at=12', { waitUntil: 'networkidle' })
  await page.locator('.look-style', { hasText: 'Clay' }).click()
  await page.getByRole('button', { name: 'Just this screen' }).click()
  await expect(page.locator('.try-style')).toHaveCount(0)
  expect(told, 'the hub is not told').toEqual([])
  expect(await styleOf(page)).toBe('clay')

  await page.reload({ waitUntil: 'networkidle' })
  expect(await styleOf(page), 'it stays on this screen').toBe('clay')
  const lede = page.locator('.page-lede')
  await expect(lede).toContainText('This screen shows Clay, just here. Every other screen shows Sky')
  await expect(page.locator('.look-style', { hasText: 'Clay' }).locator('.look-whose')).toHaveText('This screen')
  await expect(page.locator('.look-style', { hasText: 'Sky' }).locator('.look-whose')).toHaveText('Everyone else')

  await page.locator('.look-style', { hasText: 'Sky' }).click()
  await expect(page.getByRole('button', { name: 'Just this screen' }), 'the house\'s own style needs no question').toHaveCount(0)
  await page.getByRole('button', { name: 'Go back' }).click()
  expect(await styleOf(page)).toBe('clay')

  await page.goto('/?sheet=look&at=12', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Show Sky here too' }).click()
  expect(await styleOf(page)).toBe('sky')
  await expect(lede).not.toContainText('just here')
  expect(told).toEqual([])
})

test('on a phone the question fits on two lines', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?sheet=look&at=12', { waitUntil: 'networkidle' })
  await page.locator('.look-style', { hasText: 'Clay' }).click()
  const bar = page.locator('.try-style')
  await expect(bar).toContainText('Trying Clay. Keep it for')
  const fits = await bar.evaluate(el => {
    const r = el.getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth && [...el.querySelectorAll('button')].every(b => { const t = document.createRange(); t.selectNodeContents(b); return t.getClientRects().length === 1 && b.scrollWidth <= b.clientWidth + 1 })
  })
  expect(fits).toBe(true)
})

/* Ember (design/polish/, Styles with depth): the orange hangs behind the greeting and ends under it, so on a phone the
   greeting is read on orange and the first thing after it never is -- whether a reminder sits between them or not. */
test('on a phone, Ember ends its orange under the greeting and before anything that follows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?at=19:40&style=ember', { waitUntil: 'networkidle' })
  await expect(page.locator('.home-head')).toBeVisible()
  const at = await page.evaluate(() => {
    const stage = document.querySelector('.stage')!, top = stage.getBoundingClientRect().top
    const below = (sel: string) => document.querySelector(sel)!.getBoundingClientRect()
    const head = below('.home-head'), next = below('.home-next')
    const after = Math.min(...[...document.querySelectorAll('.home > *')].map(e => e.getBoundingClientRect())
      .filter(r => r.height > 0 && r.top >= head.bottom).map(r => r.top))
    return { band: parseFloat(getComputedStyle(stage, '::before').height), next: next.bottom - top, head: head.bottom - top, after: after - top }
  })
  expect(at.band, 'the greeting is on orange').toBeGreaterThan(at.next + 60)
  expect(at.band, 'the band reaches past the buttons under the greeting').toBeGreaterThan(at.head)
  expect(at.band, 'nothing after the greeting starts on orange').toBeLessThanOrEqual(at.after + 1)
})

/* At night (design/polish/, Pick): a bright style dims after dusk under a veil that never takes a tap, and Stay as is,
   told to the hub, keeps it bright. */
test('Glass dims at night, the dim never takes a tap, and Stay as is keeps it bright', async ({ page }) => {
  let look: Record<string, string> = { style: 'glass' }
  await page.route('**/look', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    look = { ...look, ...route.request().postDataJSON() }
    return route.fulfill({ json: { feel: 'nightfall', tone: 'follow', face: 'glass', layout: 'auto', nav: 'auto', ...look } })
  })
  await page.goto('/?at=22&style=glass', { waitUntil: 'networkidle' })
  const veil = () => page.evaluate(() => ({ on: 'night' in document.documentElement.dataset, depth: getComputedStyle(document.documentElement).getPropertyValue('--night-veil') }))
  expect(await veil()).toEqual({ on: true, depth: '1.000' })
  expect(await page.evaluate(() => getComputedStyle(document.documentElement, '::after').pointerEvents)).toBe('none')
  await page.goto('/?at=12&style=glass', { waitUntil: 'networkidle' })
  expect((await veil()).on, 'not by day').toBe(false)

  await page.route('**/ambient', async route => {
    const r = await route.fetch(), ambient = await r.json()
    return route.fulfill({ response: r, json: { ...ambient, look: { ...ambient.look, ...look } } })
  })
  await page.goto('/?at=22&sheet=look', { waitUntil: 'networkidle' })
  const row = page.locator('.look-night')
  await expect(row).toContainText('At night')
  await row.getByRole('button', { name: 'Stay as is' }).click()
  await expect(row.getByRole('button', { name: 'Stay as is' })).toHaveAttribute('aria-pressed', 'true')
  expect(look.night).toBe('as-is')
  expect((await veil()).on).toBe(false)
})

test('a style that is already dark has no At night to answer', async ({ page }) => {
  await page.goto('/?at=22&style=midnight', { waitUntil: 'networkidle' })
  expect(await page.evaluate(() => 'night' in document.documentElement.dataset)).toBe(false)
})
