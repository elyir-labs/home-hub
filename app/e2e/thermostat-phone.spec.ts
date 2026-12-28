// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A thermostat on a phone, as design/thermostat-phone/NumberB-Row.dc.html draws it (B with one row, chosen
   28 December 2026). One surface under the sheet's name: what it is doing, the number between minus and plus,
   a slim bar, the modes in one row, one row for the sensor it keeps right, the fan and one quiet line, all on
   one screen. The row opens the thermostat's own sensors, and choosing one is sent to the thermostat. Taps on
   plus are gathered into one change. This fails on purpose if the arrangement drifts from the board.

   The mock's thermostat is a plain one, so the brain's answer is rewritten into a Nest on our software's. */
import { expect, test, type Page } from '@playwright/test'

const OWN = [
  { choice: 'Living Room [18B430C2DFA47288]', name: 'Living Room', temp: 68.9, unit: '°F' },
  { choice: 'Office [18B430C8BC1FB536]', name: 'Office', temp: 64.04, unit: '°F' },
  { choice: 'Living Room [18B430CB0292653D]', name: 'Living Room', temp: 17.5, unit: '°C' },
  { choice: 'Backplate', name: null, temp: 69.01, unit: '°F' },
]

async function aNest(page: Page, more: Record<string, unknown> = {}) {
  await page.route('**/home*', async (route) => {
    const res = await route.fetch()
    const home = await res.json()
    for (const r of home.rooms ?? []) for (const d of r.devices)
      if (d.id === 't1') {
        d.state = 'heat'
        Object.assign(d.attrs, { temperature: 70, current_temperature: 68, hvac_action: 'heating', own_pick: OWN, own_picked: OWN[0].choice, ...more })
      }
    await route.fulfill({ response: res, json: home })
  })
}

async function openIt(page: Page) {
  await page.goto('/?room=living&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.tile.climate').first()).toBeVisible()
  await page.waitForTimeout(600)
  await page.locator('.tile.climate').first().click({ position: { x: 20, y: 20 }, delay: 700 })   // a hold opens the pane
  await expect(page.locator('.thermo')).toHaveCount(1)
  await page.waitForTimeout(700)
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('one surface, each thing said once, in the board\'s order, on one screen', async ({ page }) => {
    await aNest(page)
    await openIt(page)
    const order = ['.thermo-said', '.thermo-one', '.thermo-bar', '.thermo-modes', '.thermo-keep', '.thermo-fan', '.thermo-foot']
    const at = await page.evaluate((sel) => sel.map(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? { top: r.top, bottom: r.bottom } : null }), order)
    expect(at.every(Boolean), 'every part is drawn').toBe(true)
    for (let i = 1; i < at.length; i++) expect(at[i]!.top, `${order[i]} under ${order[i - 1]}`).toBeGreaterThanOrEqual(at[i - 1]!.bottom - 1)
    const sheet = await page.locator('.opened-panel').evaluate(e => e.getBoundingClientRect().bottom)
    expect(at.at(-1)!.bottom, 'nothing to scroll for: the last line is above the foot of the sheet').toBeLessThanOrEqual(sheet)

    const box = await page.locator('.pane-rig').evaluate(e => { const s = getComputedStyle(e); return { border: s.borderTopWidth, bg: s.backgroundColor } })
    expect(box, 'no box inside the sheet').toEqual({ border: '0px', bg: 'rgba(0, 0, 0, 0)' })
    for (const gone of ['.opened-big', '.pane-facts', '.rig-dial', '.clim-keep'])
      await expect(page.locator(gone), `${gone} is not on a phone`).toHaveCount(0)
    await expect(page.locator('.opened-acts [aria-label="Turn off"]'), 'Off is in the modes').toHaveCount(0)

    await expect(page.locator('.thermo-n')).toHaveText('70°')
    await expect(page.locator('.thermo-modes button.on')).toHaveText('Heat')
    await expect(page.locator('.thermo-keep')).toContainText('Living Room')
    await expect(page.locator('.thermo-keep')).toContainText('69°')
  })

  test('the row opens the thermostat\'s own sensors, and the one chosen is sent to the thermostat', async ({ page }) => {
    await aNest(page)
    await openIt(page)
    await page.locator('.thermo-keep').click()
    const rows = page.locator('.thermo-list-row')
    await expect(rows).toHaveCount(4)
    await expect(rows.locator('.clim-keep-name')).toHaveText(['Living Room', 'Office', 'Living Room 2', 'At the thermostat'])
    await expect(rows.nth(2)).toContainText('64°')                     // read in Celsius, said in the house's Fahrenheit
    await expect(rows.nth(0)).toHaveAttribute('aria-pressed', 'true')
    const sent = page.waitForRequest(r => r.url().includes('/devices/t1/sense') && r.method() === 'POST')
    await rows.nth(1).click()
    expect((await sent).postDataJSON()).toEqual({ own: 'Office [18B430C8BC1FB536]' })
    await expect(page.locator('.thermo-list')).toHaveCount(0)
  })

  test('three taps on plus are one change', async ({ page }) => {
    await aNest(page)
    await openIt(page)
    const sets: any[] = []
    page.on('request', r => { if (r.url().includes('/devices/t1/set') && r.method() === 'POST') sets.push(r.postDataJSON()) })
    const plus = page.locator('.thermo-one .thermo-btn').nth(1)
    for (let i = 0; i < 3; i++) await plus.click()
    await expect(page.locator('.thermo-n')).toHaveText('73°')
    await page.waitForTimeout(1200)
    expect(sets).toEqual([{ temperature: 73 }])
  })

  test('Auto has a number each way', async ({ page }) => {
    await aNest(page, { target_temp_low: 68, target_temp_high: 76, temperature: null })
    await page.route('**/home*', async (route) => {
      const res = await route.fetch()
      const home = await res.json()
      for (const r of home.rooms ?? []) for (const d of r.devices)
        if (d.id === 't1') { d.state = 'heat_cool'; Object.assign(d.attrs, { temperature: null, target_temp_low: 68, target_temp_high: 76, hvac_action: 'idle', own_pick: OWN, own_picked: OWN[0].choice }) }
      await route.fulfill({ response: res, json: home })
    })
    await openIt(page)
    await expect(page.locator('.thermo-half .thermo-n')).toHaveText(['68°', '76°'])
    await expect(page.locator('.thermo-half .rig-lbl')).toHaveText(['Warm to', 'Cool to'])
    const sets: any[] = []
    page.on('request', r => { if (r.url().includes('/devices/t1/set') && r.method() === 'POST') sets.push(r.postDataJSON()) })
    await page.locator('.thermo-half').nth(1).locator('.thermo-btn').nth(0).click()
    await page.waitForTimeout(1200)
    expect(sets).toEqual([{ target_temp_low: 68, target_temp_high: 75 }])
  })
})
