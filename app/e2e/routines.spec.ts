// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Routines, all three ways in (design/routines/, all three together, Tonight on Routines). A sentence with a time
   in it is read back on the card and never done now; Routines draws tonight and opens each row on the same card;
   New routine starts from a shape; a plug's own pane sets when it comes on and goes off. Every test puts the mock
   house back as it found it, so Home's Next line in other files is not changed by this one. */
import { expect, test, type Page } from '@playwright/test'

function writes(page: Page) {
  const seen: string[] = []
  page.on('request', r => { if (r.method() !== 'GET') seen.push(`${r.method()} ${new URL(r.url()).pathname}`) })
  return seen
}

test('a sentence with a time is read back, not done, and kept only when told', async ({ page }) => {
  const seen = writes(page)
  await page.goto('/?at=14:14', { waitUntil: 'networkidle' })
  await page.locator('.say-box input').fill('coffee maker on at 6:30 am on weekdays for an hour')
  await page.keyboard.press('Enter')
  const card = page.locator('.say-routine')
  await expect(card).toContainText('On at 6:30 AM, for an hour, on weekdays.')
  await expect(card).toContainText(/Starts (later today|tonight|tomorrow|[A-Z][a-z]+day)/)
  expect(seen.filter(w => !w.endsWith('/say'))).toEqual([])

  await card.getByRole('button', { name: 'on weekdays' }).click()
  await card.getByRole('button', { name: 'Every day' }).click()
  await expect(card.locator('.rcard-say')).toHaveText('On at 6:30 AM, for an hour, every day.')

  await card.getByRole('button', { name: 'Keep it' }).click()
  const kept = page.locator('.say-kept')
  await expect(kept).toContainText('Kept. Coffee maker: On at 6:30 AM, for an hour, every day.')
  expect(seen).toContain('POST /rules/new')
  await kept.getByRole('button', { name: 'Undo' }).click()
  await expect(kept).toHaveCount(0)
  expect(seen).toContain('DELETE /rules/coffee-maker')
})

test('a tapped word keeps its place while its choices open', async ({ page }) => {
  await page.goto('/?at=14:14', { waitUntil: 'networkidle' })
  await page.locator('.say-box input').fill('coffee maker on at 7 am')
  await page.keyboard.press('Enter')
  const word = page.locator('.say-routine .rcard-word').nth(1)
  await expect(word).toHaveText('at 7:00 AM')
  await page.waitForTimeout(700)
  const before = (await word.boundingBox())!
  await word.click()
  await expect(page.locator('.say-routine .rcard-pick')).toBeVisible()
  expect(Math.round((await word.boundingBox())!.x)).toBe(Math.round(before.x))
  await page.locator('.say-routine').getByRole('button', { name: '15 minutes later' }).click()
  await expect(word).toHaveText('at 7:15 AM')
  await page.locator('.say-routine').getByRole('button', { name: 'Not now' }).click()
  await expect(page.locator('.say-routine')).toHaveCount(0)
})

test('Routines draws tonight and opens a row on the same card', async ({ page }) => {
  await page.goto('/?sheet=routines&at=14:14', { waitUntil: 'networkidle' })
  await expect(page.locator('.tonight')).toContainText('Living room to Movie')
  await expect(page.locator('.tonight')).toContainText('and after dark: Kitchen lights when someone walks in')
  await page.getByRole('button', { name: 'Change Living room lights on at dusk' }).click()
  const card = page.locator('.routine-editing .rcard')
  await expect(card.locator('.rcard-say')).toHaveText('Movie 20 minutes before sunset, every day.')
  await expect(card.getByRole('button', { name: 'Keep changes' })).toBeDisabled()
  await card.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.routine-editing')).toHaveCount(0)
})

test('New routine starts from a shape and asks the bedtime the house has not got', async ({ page }) => {
  await page.goto('/?sheet=routines&at=14:14', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'New routine' }).click()
  await page.getByRole('button', { name: 'A light for the evenings' }).click()
  await page.locator('.routines-things').getByRole('button', { name: 'Floor lamp' }).click()
  const card = page.locator('.routines-new .rcard')
  await expect(card.locator('.rcard-say')).toHaveText('On at sunset, off at bedtime, every day.')
  await expect(card.locator('.rcard-bed')).toContainText('Bedtime here is')
  await card.getByRole('button', { name: 'Not now' }).click()
  await expect(card).toHaveCount(0)
})

test('a plug says on its own pane when it comes on and goes off', async ({ page }) => {
  const seen = writes(page)
  await page.goto('/?room=kitchen&at=14:14', { waitUntil: 'networkidle' })
  const tile = page.locator('.tile', { hasText: 'Coffee maker' }).first()
  await expect(tile).toBeVisible()
  await page.waitForTimeout(600)
  const box = (await tile.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(24, box.height / 2))
  await page.mouse.down()
  await expect(page.locator('.pane-rig')).toHaveCount(1, { timeout: 10000 })
  await page.mouse.up()
  await page.waitForTimeout(700)

  await page.locator('.own-fold').click()
  const own = page.locator('.own')
  await own.getByRole('button', { name: 'At sunset' }).click()
  await expect(page.locator('.own-fold')).toHaveText('On its own: on at sunset')
  expect(seen).toContain('POST /rules/new')
  await own.locator('.own-row', { hasText: 'Comes on' }).getByRole('button', { name: 'Never' }).click()
  await expect(page.locator('.own-fold')).toHaveText('Set it to come on or go off by itself')
  expect(seen.some(w => w.startsWith('DELETE /rules/'))).toBe(true)
})

test('a plug that shows its day of use keeps On its own behind the clock, so the pane still fits', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?room=office&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  const tile = page.locator('.tile.plain', { has: page.locator('.tile-state b') }).first()
  await expect(tile).toBeVisible()
  await page.waitForTimeout(400)
  const box = (await tile.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(24, box.height / 2))
  await page.mouse.down()
  await expect(page.locator('.pane-rig')).toHaveCount(1, { timeout: 10000 })
  await page.mouse.up()
  await page.waitForTimeout(700)

  await expect(page.locator('.own-fold')).toHaveCount(0)
  await page.getByRole('button', { name: 'Set it to come on or go off by itself' }).click()
  await expect(page.locator('.own')).toBeVisible()
})

test('while a routine is read back the box keeps the sentence and the bar to itself, under a centered card over a veiled page (SayA)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?at=14:14', { waitUntil: 'networkidle' })
  const said = 'coffee maker on at 6:30 am on weekdays for an hour'
  await page.locator('.say-box input').fill(said)
  await page.keyboard.press('Enter')
  const card = page.locator('.say-routine')
  await expect(card).toBeVisible()
  await page.waitForTimeout(700)

  await expect(page.locator('.say-box input')).toHaveValue(said)
  expect(await page.locator('.dock-body > :not(.say)').evaluateAll(els => els.filter(e => e.getBoundingClientRect().width > 0).length), 'the rest of the dock steps aside').toBe(0)
  const c = (await card.boundingBox())!, box = (await page.locator('.say-box').boundingBox())!
  expect(Math.abs(c.x + c.width / 2 - 720), 'the card is centered').toBeLessThan(2)
  expect(c.y + c.height, 'the card stands over the box').toBeLessThanOrEqual(box.y)
  const veil = await page.locator('.bottombar').evaluate(el => { const v = getComputedStyle(el, '::before'); return [v.position, v.backdropFilter] })
  expect(veil).toEqual(['fixed', 'blur(5px)'])

  await card.getByRole('button', { name: 'Not now' }).click()
  await expect(card).toHaveCount(0)
  await expect(page.locator('.say-box input')).toHaveValue('')
  await expect(page.locator('.dock-place').first()).toBeVisible()
})
