// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A plug that cut out (design/plug-cutout/, A in amber, decided 18 December 2026). The mock's Office plug is
   given the brain's word that it cut out at 12:52 PM drawing 1,950 W: its card is held in amber and opens its
   pane, and the pane says what happened and the one step, with Switch it on left in place and disabled. */
import { expect, test, type Page } from '@playwright/test'

const AT = Date.parse('2026-12-18T12:52:00-06:00') / 1000   // the browser is in the house's zone (playwright.config.ts), the runner may not be

async function cutOff(page: Page) {
  await page.route('**/home', async r => {
    const h = await (await r.fetch()).json()
    for (const room of h.rooms) for (const d of room.devices)
      if (d.id === 'o3') { d.state = 'off'; Object.assign(d.attrs, { watts: 0, working: false, working_since: null, cut_at: AT, cut_watts: 1950 }) }
    await r.fulfill({ json: h })
  })
  await page.goto('/?room=office&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
}
const plugTile = (page: Page) => page.locator('.tile.plain.cut')

test('its card says Cut out in amber, and the step under it (CardAmber)', async ({ page }) => {
  await cutOff(page)
  const tile = plugTile(page)
  await expect(tile).toHaveCount(1)
  await expect(tile.locator('.held-state')).toHaveText('Cut out')
  await expect(tile.locator('.held-why')).toHaveText('Press the button on the plug')
  const amber = await tile.locator('.held-state').evaluate(e => getComputedStyle(e).color)
  expect(amber).toBe('rgb(242, 150, 58)')
  await expect(tile).not.toHaveAttribute('aria-pressed', /.*/)
})

test('a tap opens its pane rather than trying a switch that cannot work (PaneAmber)', async ({ page }) => {
  await cutOff(page)
  let asked = false
  await page.route(/\/devices\/o3\/(on|off)$/, r => { asked = true; return r.continue() })
  await plugTile(page).click()
  await expect(page.locator('.opened-panel.warn')).toBeVisible()
  await expect(page.locator('.opened-big')).toHaveText('Cut out')
  await expect(page.locator('.held-text')).toHaveText(/^It turned off at 12:52\sPM while drawing 1,950\sW\. Its limit is 1,800\sW\.$/)
  await expect(page.locator('.held-step b')).toHaveText('Press the button on the plug')
  await expect(page.locator('.held-step small')).toHaveText('That turns it back on. If it cuts out again, unplug one of the devices on it.')
  await expect(page.locator('.plug-day')).toHaveCount(0)
  await expect(page.locator('.pane-rig.held .rig-big')).toBeDisabled()
  await expect(page.locator('.opened-acts .ctl').first()).toBeDisabled()
  expect(asked).toBe(false)
})
