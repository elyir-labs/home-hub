// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Which wall switches are reaching the hub (design/switch-reach/, B with A's check as its button). The mock house has
 * nine switches (mock/switch-reach.mjs): one the bridge talks to, four and three further out, and one in the garage
 * that has not answered since Tuesday.
 */
import { expect, test } from '@playwright/test'

test('The hub says how many switches are getting through, and the picture shows which', async ({ page }) => {
  await page.goto('/?at=20:30&sheet=hub')
  const row = page.locator('.hub-switches')
  await expect(row).toContainText('8 of 9 switches are reaching the hub.')
  await row.getByRole('button', { name: 'Look' }).click()

  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await expect(sheet.locator('.sr-say')).toHaveText('8 of 9 switches are reaching the hub.')
  await expect(sheet.locator('.sr-dot')).toHaveCount(9)
  await expect(sheet.locator('.sr-key li span')).toHaveText(['1', '4', '3'])
  // the silent one is said without being asked for, and is outside every ring
  await expect(sheet.locator('.sr-card.bad h3')).toHaveText('Garage · Ceiling isn’t reaching the hub')
  const [bridge, garage, outer] = await Promise.all([
    sheet.locator('.sr-map .core').boundingBox(), sheet.locator('.sr-dot[data-state="none"] .none').boundingBox(),
    sheet.locator('.sr-map .ring').first().boundingBox()])
  const far = Math.hypot(garage!.x - bridge!.x, garage!.y - bridge!.y)
  expect(far).toBeGreaterThan(outer!.width / 2)
})

test('a switch that is tapped has a card of its own, and going back brings the house', async ({ page }) => {
  await page.goto('/?at=20:30&sheet=hub')
  await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await sheet.locator('.sr-dot[data-switch="0027"]').click()
  await expect(sheet.locator('.sr-card h3')).toHaveText('Front door · Porch')
  await expect(sheet.locator('.sr-card')).toContainText('through two other switches')
  await expect(sheet.getByRole('button', { name: 'Check this one' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Back to all' }).click()
  await expect(sheet.locator('.sr-card h3')).toHaveText('Garage · Ceiling isn’t reaching the hub')
})

test('a check fills the picture in as each switch answers, and ends on the sentence', async ({ page }) => {
  await page.goto('/?at=20:30&sheet=hub')
  await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await sheet.getByRole('button', { name: 'Check them now' }).click()
  await expect(sheet.locator('.sr-say')).toContainText('Asking each switch.')
  await expect(sheet.locator('.sr-dot[data-state="waiting"]').first()).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Checking' })).toBeDisabled()
  await expect(sheet.locator('.sr-say')).toHaveText('8 of 9 switches are reaching the hub.', { timeout: 10_000 })
  await expect(sheet.locator('.sr-dot[data-state="waiting"]')).toHaveCount(0)
  await expect(sheet.locator('.sr-foot')).toContainText('Checked just now')
})

test('on a phone the rings are a list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?at=20:30&sheet=hub')
  await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await expect(sheet.locator('.sr-map')).toBeHidden()
  await expect(sheet.locator('.sr-groups h3')).toHaveText(['The bridge talks to it directly', 'One switch passes it on', 'Two switches pass it on', 'Not reaching the hub'])
  await expect(sheet.locator('.sr-groups li')).toHaveCount(9)
})

/* What each switch talks through (design/switch-links/, B). */
test('at rest only the certain links are drawn; a tapped switch shows who it hears and a way to the hub', async ({ page }) => {
  await page.goto('/?at=20:30&sheet=hub')
  await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
  const sheet = page.getByRole('dialog', { name: 'Light switches' })
  await expect(sheet.locator('.sr-line')).toHaveCount(2 + 2)   // the two in the picture, and the two in its legend
  await expect(sheet.locator('.sr-map .sr-line.wifi')).toHaveCount(1)
  await expect(sheet.locator('.sr-map .sr-line.own')).toHaveCount(1)
  await expect(sheet.locator('.sr-how')).toContainText('Tap a switch')

  await sheet.locator('.sr-dot[data-switch="0027"]').click()
  await expect(sheet.locator('.sr-map .sr-line.way')).toHaveCount(3)
  await expect(sheet.locator('.sr-dot.on')).toHaveCount(3)
  await expect(sheet.locator('.sr-card')).toContainText('Office · Ceiling, and no other switch')
  await expect(sheet.locator('.sr-card')).toContainText('Office · Ceiling, then Living room · Ceiling, then the bridge')
  await expect(sheet.locator('.sr-card')).toContainText('Everything from this switch goes through Office · Ceiling.')
  const dim = await sheet.locator('.sr-dot[data-switch="0021"]').evaluate((e) => getComputedStyle(e).opacity)
  expect(Number(dim)).toBeLessThan(0.5)

  await sheet.getByRole('button', { name: 'Back to all' }).click()
  await expect(sheet.locator('.sr-map .sr-line.way')).toHaveCount(0)
  await expect(sheet.locator('.sr-dot.on')).toHaveCount(0)
})

/* Finding which switches hear each other (design/switch-links-ask/, B). The mock house has already looked, so the
 * sheet before anybody has is made here from the mock's own words. */
test.describe('finding which switches hear each other', () => {
  test.describe.configure({ mode: 'serial' })

  test('afterward one line says when, and offers to look again', async ({ page }) => {
    await page.goto('/?at=20:30&sheet=hub')
    await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
    const sheet = page.getByRole('dialog', { name: 'Light switches' })
    await expect(sheet.locator('.sr-found')).toContainText('Which switches hear each other was found')
    await expect(sheet.locator('.sr-found button')).toHaveText('Look again')
    await expect(sheet.locator('.sr-ask')).toHaveCount(0)
  })

  test('it is offered once in words, counted while it runs, and ends on the lines', async ({ page }) => {
    const { neverLooked } = await import('../mock/switch-reach.mjs')
    let looked = false
    await page.route('**/bridge/reach', async (route) => {
      const res = await route.fetch(), body = await res.json()
      await route.fulfill({ response: res, json: looked && !body.links?.running ? body : neverLooked(body) })
    })
    await page.route('**/bridge/reach/links', async (route) => { looked = true; await route.continue() })
    await page.goto('/?at=20:30&sheet=hub')
    await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
    const sheet = page.getByRole('dialog', { name: 'Light switches' })

    const offer = sheet.locator('.sr-ask')
    await expect(offer.locator('h3')).toHaveText('See what each switch talks through')
    await expect(offer).toContainText('No light changes, and every switch works as usual.')
    await expect(sheet.locator('.sr-found')).toHaveCount(0)
    // the offer sits where the lines are explained: under the legend, above Check them now
    const [legend, card, foot] = await Promise.all([sheet.locator('.sr-legend').boundingBox(), offer.boundingBox(), sheet.locator('.sr-foot').boundingBox()])
    expect(card!.y).toBeGreaterThan(legend!.y + legend!.height - 1)
    expect(foot!.y).toBeGreaterThan(card!.y + card!.height - 1)

    await offer.getByRole('button', { name: 'Find out' }).click()
    await expect(sheet.locator('.sr-say')).toContainText('Asking each switch in turn.')
    await expect(sheet.locator('.sr-ask h3')).toHaveText('Finding which switches hear each other')
    await expect(sheet.locator('.sr-bar b')).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Check them now' })).toBeDisabled()

    await expect(sheet.locator('.sr-found')).toContainText('was found just now', { timeout: 12_000 })
    await expect(sheet.locator('.sr-ask')).toHaveCount(0)
    await expect(sheet.locator('.sr-how')).toContainText('Tap a switch')
    await expect(sheet.locator('.sr-say')).toHaveText('8 of 9 switches are reaching the hub.')
  })
})

/* Taking out a switch that is gone (design/switch-remove/, B with A's button). */
test.describe('taking out a switch that is gone', () => {
  test.describe.configure({ mode: 'serial' })

  test('one switch not answering can be removed from its card, and the card puts it back', async ({ page }) => {
    await page.goto('/?at=20:30&sheet=hub')
    await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
    const sheet = page.getByRole('dialog', { name: 'Light switches' })
    const card = sheet.locator('.sr-card').first()
    await expect(card).toContainText('Its light leaves the garage and the hub stops waiting for it.')
    await card.getByRole('button', { name: 'Remove it from the house' }).click()

    // nothing vanishes under the finger: the card stays, drained, and so does the dot
    await expect(sheet.locator('.sr-gone.out h3')).toHaveText('Garage · Ceiling was removed')
    await expect(sheet.locator('.sr-say')).toHaveText('All 8 switches are reaching the hub.')
    await expect(sheet.locator('.sr-dot')).toHaveCount(9)
    await expect(sheet.getByRole('button', { name: 'Check this one' })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Put it back' }).click()
    await expect(sheet.locator('.sr-say')).toHaveText('8 of 9 switches are reaching the hub.')
    await expect(sheet.locator('.sr-card.bad h3')).toHaveText('Garage · Ceiling isn’t reaching the hub')
  })

  test('several are one list with since when, and one button takes out the ones never heard', async ({ page }) => {
    const { leftovers } = await import('../mock/switch-reach.mjs')
    const gone = new Set<string>()
    const mend = async (route: any) => {
      const ids = route.request().method() === 'POST' ? route.request().postDataJSON().switches as string[] : []
      const res = await route.fetch(ids.length ? { postData: JSON.stringify({ switches: [] }) } : {})
      for (const id of ids) route.request().url().endsWith('remove') ? gone.add(id) : gone.delete(id)
      await route.fulfill({ response: res, json: leftovers(await res.json(), gone) })
    }
    await page.route('**/bridge/reach', mend)
    await page.route('**/bridge/reach/remove', mend)
    await page.route('**/bridge/reach/restore', mend)
    await page.goto('/?at=20:30&sheet=hub')
    await page.locator('.hub-switches').getByRole('button', { name: 'Look' }).click()
    const sheet = page.getByRole('dialog', { name: 'Light switches' })

    const list = sheet.locator('.sr-gone')
    await expect(list.locator('h3')).toHaveText('4 switches aren’t reaching the hub')
    await expect(list.locator('li small')).toHaveText(['No answer since Tuesday', 'Has never answered', 'Has never answered', 'Has never answered'])
    // the list takes the key's place while it shows
    await expect(sheet.locator('.sr-key')).toHaveCount(0)

    await list.getByRole('button', { name: 'Remove the 3 that never answered' }).click()
    await expect(list.locator('h3')).toHaveText('1 switch isn’t reaching the hub')
    // the three stay where they were, drained, each its own way back; the one that answered before was not touched
    await expect(list.locator('li b')).toHaveText(['Garage · Ceiling', 'Kitchen · Under cabinet', 'Dining room · Ceiling', 'A switch'])
    await expect(list.locator('li.out small')).toHaveText(['Removed just now', 'Removed just now', 'Removed just now'])
    await expect(list.locator('li:not(.out) .button')).toHaveText(['Remove'])
    await expect(sheet.locator('.sr-say')).toHaveText('8 of 9 switches are reaching the hub.')

    await list.locator('li[data-switch="0032"]').getByRole('button', { name: 'Put it back' }).click()
    await expect(list.locator('h3')).toHaveText('2 switches aren’t reaching the hub')
    await expect(list.locator('li.out')).toHaveCount(2)
  })
})
