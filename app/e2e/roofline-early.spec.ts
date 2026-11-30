// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The Roofline set by hand, pinned to the board the household chose on 28 November 2026
 * (design/roofline-early/OfferAHandB: A with B's colors and C's sentences). In the four weeks before an
 * occasion the look card offers to start it now; the chip a finger tapped stays where it was, drained, as
 * the undo; after that the card says when it was started, with the way back to the dates; and the roof's
 * eleven colors sit on the card in one row, the look's own ringed in order, with Back to ours once they
 * are the household's. Held still with ?roofline=, the brain's answers caught on their way out.
 */
import { expect, test, type Page } from '@playwright/test'

test.describe.configure({ timeout: 60_000 })

async function openRoof(page: Page, kind: string) {
  await page.goto(`/?room=backyard&at=19:40&roofline=${kind}`, { waitUntil: 'networkidle' })
  const t = page.locator('.tile.light:has-text("Roofline")').first()
  await expect(t).toBeVisible()
  await page.waitForTimeout(400)
  const b = (await t.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(24, b.height / 2))
  await page.mouse.down()
  await expect(page.locator('.pane-rig')).toHaveCount(1, { timeout: 10_000 })
  await page.mouse.up()
  await expect(page.locator('.roof-look')).toBeVisible()
  await page.waitForTimeout(900)
}
/* What the pane asks the brain, by path, with its body. */
function asks(page: Page) {
  const out: { path: string; body: any }[] = []
  page.on('request', r => {
    const u = new URL(r.url())
    if (r.method() === 'POST' && u.pathname.startsWith('/roofline/')) out.push({ path: u.pathname, body: r.postDataJSON() })
  })
  return out
}
const card = (page: Page) => page.locator('.roof-look')
/* How far apart the middles of a row of things are, top to bottom: under a few pixels is one line. */
const spread = async (page: Page, sel: string) => {
  const mids = await page.locator(sel).evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2 }))
  return Math.max(...mids) - Math.min(...mids)
}

for (const [screen, viewport] of [['wall', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test.describe(`on a ${screen}`, () => {
    test.use({ viewport })

    test('the coming occasion is offered, and the chip tapped stays where it was as the undo', async ({ page }) => {
      const asked = asks(page)
      await openRoof(page, 'offer')
      await expect(card(page)).toContainText('Its everyday light')
      await expect(card(page)).toContainText('Warm white until Christmas starts on Dec 1.')
      const chip = card(page).locator('.roof-start')
      await expect(chip).toHaveText('Start Christmas now')
      const before = (await chip.boundingBox())!
      await chip.click()
      await expect.poll(() => asked.map(a => a.path)).toContain('/roofline/early')
      expect(asked.find(a => a.path === '/roofline/early')!.body).toEqual({ occasion: 'christmas' })
      await expect(chip).toContainText(/^Started \d{1,2}:\d{2} [AP]M · Undo$/)
      const after = (await chip.boundingBox())!
      expect(Math.abs(after.x - before.x)).toBeLessThan(1)
      expect(Math.abs(after.y - before.y)).toBeLessThan(1)
      await chip.locator('u').click()
      await expect.poll(() => asked.map(a => a.path)).toContain('/roofline/dates')
      await expect(chip).toHaveText('Start Christmas now')
    })

    test('started early, it says when, with the way back to the dates, and its motion comes back', async ({ page }) => {
      const asked = asks(page)
      await openRoof(page, 'early')
      await expect(card(page).locator('.roof-card-name')).toHaveText('Christmas')
      await expect(card(page).locator('.roof-card-when')).toHaveText('until Jan 6')
      await expect(card(page).locator('.roof-since')).toHaveText('Started early, on Nov 28 · Back to the dates')
      await expect(card(page).locator('.roof-chips .chip-btn')).toHaveText(['Moving', 'Hold it still'])
      await expect(page.locator('.opened')).toContainText('Christmas started early, so that is how it looks.')
      await card(page).getByRole('button', { name: 'Back to the dates' }).click()
      await expect.poll(() => asked.map(a => a.path)).toContain('/roofline/dates')
    })

    test('the roof’s eleven colors in one row, its own ringed in order; tapped, they are kept', async ({ page }) => {
      const asked = asks(page)
      await openRoof(page, 'early')
      const sw = card(page).locator('.roof-sw')
      await expect(sw).toHaveCount(11)
      expect(await spread(page, '.roof-look .roof-sw')).toBeLessThan(4)
      await expect(card(page).locator('.roof-sw.on')).toHaveCount(2)
      await expect(card(page).locator('.roof-sw.on b')).toHaveText(['1', '2'])
      await expect(card(page).locator('.roof-sw.on').first()).toHaveAttribute('aria-label', 'red')
      await card(page).getByRole('button', { name: 'white', exact: true }).click()
      await expect.poll(() => asked.find(a => a.path === '/roofline/colors')?.body).toEqual({ colors: ['red', 'green', 'white'] })
      /* the row, the chips and the link sit inside the card, and the card above the roof */
      const c = (await card(page).boundingBox())!
      const foot = (await card(page).locator('.roof-card-foot').boundingBox())!
      expect(foot.y + foot.height).toBeLessThanOrEqual(c.y + c.height)
      if (screen === 'wall') {
        const plate = (await page.locator('.roof-plate').boundingBox())!
        expect(c.y + c.height).toBeLessThanOrEqual(plate.y)
      }
    })

    test('colors by hand read back as the sentence, and Back to ours undoes them', async ({ page }) => {
      const asked = asks(page)
      await openRoof(page, 'hand')
      await expect(card(page).locator('.roof-card-sub')).toHaveText('Red, white and gold, chasing slowly')
      await expect(card(page).locator('.roof-sw.on')).toHaveCount(3)
      await expect(card(page).getByRole('button', { name: 'Say another look' })).toHaveCount(0)
      await card(page).getByRole('button', { name: 'Back to ours' }).click()
      await expect.poll(() => asked.find(a => a.path === '/roofline/look/forget')?.body).toEqual({ occasion: 'christmas' })
    })
  })
}

test('the wall’s drained chip and its link keep one line', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openRoof(page, 'offer')
  await card(page).locator('.roof-start').click()
  await expect(card(page).locator('.roof-start')).toContainText('Undo')
  expect(await spread(page, '.roof-look .roof-card-foot > *')).toBeLessThan(6)
})
