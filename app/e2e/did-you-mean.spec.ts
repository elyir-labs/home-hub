// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* "Did you mean ...?" (design/listening/, B, chosen 18 December 2026). When the house is not sure which thing was
   meant it asks instead of acting: each thing it might be is a button, and after a spoken sentence it listens for
   the answer once the question has been said. Yes or a name runs the sentence on that thing; no asks once what was
   meant; silence leaves the card up with its buttons. It never asks more than twice in a row. */
import { expect, test, type Page } from '@playwright/test'

const WALL = '/?face=glass&layout=wall&nav=top&at=19:40&listen=1'

const tapTheBar = (page: Page) =>
  page.evaluate(() => {
    document.querySelector('.say-box')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
const hear = (page: Page, said: string) => page.waitForFunction(() => typeof (window as any).__hear === 'function').then(() => page.evaluate((s) => (window as any).__hear(s), said))
const silence = (page: Page) => page.waitForFunction(() => typeof (window as any).__ended === 'function').then(() => page.evaluate(() => (window as any).__ended()))

async function ask(page: Page, said = 'turn on the disco light') {
  await page.goto(WALL, { waitUntil: 'networkidle' })
  await tapTheBar(page)
  await hear(page, said)
  await expect(page.locator('.say-heard-did')).toHaveText(/^Did you mean/)
}

test('the question is asked, then answered by saying yes', async ({ page }) => {
  await ask(page)
  const card = page.locator('.say-heard')
  await expect(card.locator('.say-heard-said')).toHaveText('“turn on the disco light”')
  await expect(card.locator('.say-heard-meant button')).toHaveText(['Floor lamp on'])
  /* listening again, with the question still up over the wave */
  await expect(page.locator('.say')).toHaveClass(/listening/)
  await expect(card.locator('.say-heard-listen')).toHaveText('Say yes or no')
  await expect(page.locator('.say-hint')).toHaveCount(0)
  await hear(page, 'yes')
  await expect(page.locator('.say-heard-did')).toHaveText('Floor lamp on.')
  await expect(page.locator('.say-heard-tick')).toBeVisible()
  await expect(page.locator('.say')).not.toHaveClass(/listening/)
})

test('no asks once what was meant, and the next sentence is its own', async ({ page }) => {
  await ask(page)
  await hear(page, 'no')
  await expect(page.locator('.say-heard-did')).toHaveText('OK, what did you mean?')
  await expect(page.locator('.say-heard-meant')).toHaveCount(0)
  await expect(page.locator('.say')).toHaveClass(/listening/)
  await expect(page.locator('.say-heard-listen')).toHaveText('Listening…')
  await hear(page, 'kitchen lights off')
  await expect(page.locator('.say-heard-did')).toHaveText('Kitchen lights off.')
})

test('silence leaves the card up, and a tap on the thing does it', async ({ page }) => {
  await ask(page)
  await expect(page.locator('.say')).toHaveClass(/listening/)
  await silence(page)
  await expect(page.locator('.say')).not.toHaveClass(/listening/)
  await expect(page.locator('.say-heard-did')).toHaveText('Did you mean Floor lamp?')
  await page.locator('.say-heard-meant button').click()
  await expect(page.locator('.say-heard-did')).toHaveText('Floor lamp on.')
})

test('several things: a name picks one, and the house stops asking after twice', async ({ page }) => {
  await ask(page, 'the sparkly light on')
  await expect(page.locator('.say-heard-meant button')).toHaveText(['Floor lamp on', 'Ceiling light on'])
  await expect(page.locator('.say-heard-listen')).toHaveText('Say which one, or no')
  await hear(page, 'yes')
  await expect(page.locator('.say-heard-did')).toHaveText('Which one?')
  await expect(page.locator('.say-heard-meant button')).toHaveCount(2)
  await hear(page, 'the ceiling one')
  await expect(page.locator('.say-heard-did')).toHaveText('Ceiling light on.')

  await tapTheBar(page)
  await hear(page, 'the sparkly light on')
  await hear(page, 'no')
  await expect(page.locator('.say-heard-did')).toHaveText('OK, what did you mean?')
  await hear(page, 'the disco light')
  await expect(page.locator('.say-heard-did')).toHaveText('Did you mean Floor lamp?')
  /* the third question in a row waits for a tap rather than listening again */
  await page.waitForTimeout(300)
  await expect(page.locator('.say')).not.toHaveClass(/listening/)
  await expect(page.locator('.say-heard-meant button')).toHaveText(['Floor lamp on'])
})

test('typed, the question is a line with the things as buttons', async ({ page }) => {
  await page.goto('/?face=glass&layout=wall&nav=top&at=19:40', { waitUntil: 'networkidle' })
  await page.locator('.say-box input').fill('turn on the disco light')
  await page.locator('.say-box input').press('Enter')
  await expect(page.locator('.say-note')).toContainText('Did you mean Floor lamp?')
  await page.locator('.say-note .say-heard-meant button').click()
  await expect(page.getByText('Floor lamp on.')).toBeVisible()
})
