// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* One reminder, in one place (design/polish/, One reminder, MoreC, chosen 4 December 2026): what needs a person
   keeps its own line, everything else is one chip, and the chip opens the rest in place, where it stays.

   Counted against what the chip opens rather than against a fixed list, because what the mock house has
   waiting (a passcode, things found) is shared with the rest of the suite and can change under it. */
import { expect, test, type Page } from '@playwright/test'

const lines = (page: Page) => page.locator('.nudges button.nudge:not(.band-more) .nudge-title').allTextContents()
const more = (page: Page) => page.locator('.nudges .band-more')

test('something that needs a look keeps its line, and the rest is one chip that opens in place', async ({ page }) => {
  await page.route('**/health', route => route.fulfill({ json: { notes: [{ kind: 'offline', text: 'The porch light isn’t answering.', since: null, subject: 'light.porch' }] } }))
  await page.goto('/?layout=wall&nav=top&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.nudges').getByText('Something needs a look')).toBeVisible()
  expect(await lines(page), 'only what needs a person is a line').toEqual(['Something needs a look'])
  await expect(more(page)).toBeVisible()
  const folded = Number((await more(page).innerText()).match(/\d+/)![0])
  expect(folded).toBeGreaterThan(0)

  await more(page).click()
  await expect(more(page)).toHaveCount(0)
  expect((await lines(page)).length, 'every folded line, in full').toBe(1 + folded)
  await page.waitForTimeout(1500)
  expect((await lines(page)).length, 'still open: nothing goes while somebody is looking').toBeGreaterThanOrEqual(1 + folded)
})

test('with nothing that needs anybody, one reminder is the line and the rest wait behind the chip', async ({ page }) => {
  await page.route('**/health', route => route.fulfill({ json: { notes: [] } }))
  await page.goto('/?layout=wall&nav=top&at=19:40', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  const shown = await lines(page)
  expect(shown.length, 'one reminder at most').toBeLessThanOrEqual(1)
  if (await more(page).count()) expect(shown.length, 'a chip never stands without the one line in front of it').toBe(1)
})
