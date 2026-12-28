// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A new thermostat in place of the old one, as design/matter-thermostat/NoticeC.dc.html draws it (C, picked
   27 December 2026). The old one came off the wall and stopped answering; the new one joins by the code on
   its screen and takes over, Added. says so with a tick for each thing that moved, and Keep both instead is
   the undo, kept on the room's line until the screen rests. With the old one still answering it asks (B's
   question). This fails on purpose if it drifts.

   The join is staged with routes: the mock has no radio, and the takeover's own rules are the brain's
   (brain/tests/test_replaced.py). */
import { expect, test, type Page } from '@playwright/test'

const NEW = { id: 'climate.new_stat', name: 'Smart Thermostat', room_id: 'unassigned', capability: 'climate', state: 'heat',
  attrs: { current_temperature: 69, temperature: 70, hvac_modes: ['heat', 'cool', 'off'] }, hw: 'hw-new-stat', hw_name: 'Smart Thermostat' }
const QUIET = Date.UTC(2026, 11, 27, 15, 40) / 1000      // 9:40 AM in Chicago
const TOOK = { from: 't1', name: 'Thermostat', quiet_since: QUIET, room: 'Living room', room_id: 'living',
  routines: ['Bedtime', 'Leaving'], follows: 'Bedroom', missing: [{ routine: 'Leaving', id: 'leaving', what: 'eco' }] }

async function join(page: Page, answer: object) {
  let joined = false
  const asked: string[] = []
  await page.route('**/pair', route => {
    if (route.request().method() === 'POST') { joined = true; return route.fulfill({ json: { state: 'listening' } }) }
    return route.fulfill({ json: joined ? { state: 'done', text: 'Added.' } : { state: 'idle' } })
  })
  await page.route('**/home*', async route => {
    const res = await route.fetch(), home = await res.json()
    if (joined) home.rooms.find((r: any) => r.id === 'unassigned').devices.push(NEW)
    await route.fulfill({ response: res, json: home })
  })
  await page.route('**/devices/climate.new_stat/take-over', route => {
    const body = route.request().postData() || '{}'
    asked.push(body)
    return route.fulfill({ json: JSON.parse(body).from ? { took: { ...TOOK, quiet_since: null } } : answer })
  })
  await page.route('**/devices/climate.new_stat/keep-both', route => { asked.push('keep-both'); return route.fulfill({ json: { ok: true, name: 'Thermostat' } }) })

  await page.goto('/?at=10:02&sheet=add', { waitUntil: 'networkidle' })
  await page.locator('.way', { hasText: 'Something with its own app' }).click()
  await page.getByRole('searchbox').fill('thermostat')
  await page.getByRole('button', { name: /A thermostat with a code on its screen/ }).click()
  await expect(page.locator('.shared-else')).toHaveText('A thermostat? Put it up first. Its code is on its own screen, in its settings.')
  await page.locator('input.input').fill('3497-011-2332')
  await page.locator('input.input').press('Enter')
  await expect(page.locator('.flow-title')).toHaveText('Added.', { timeout: 20000 })
  return asked
}

test('the old one went quiet, so the new one takes over and Added. says what moved', async ({ page }) => {
  const asked = await join(page, { took: TOOK })

  await expect(page.locator('.flow-desc:visible').first()).toHaveText('It took over from Thermostat, which stopped answering at 9:40 AM.')
  await expect(page.locator('.add-steps li')).toHaveText([
    'Its name and room', 'Bedtime and Leaving', 'Follows the temperature in Bedroom', /Leaving sets eco, which this one doesn’t have\.\s*Change/,
  ])
  await expect(page.getByText('Which room is it in?')).toHaveCount(0)            // it took the old one's room and name
  await expect(page.getByRole('button', { name: 'Keep both instead' })).toBeVisible()

  await page.getByRole('button', { name: 'Keep both instead' }).click()
  await expect(page.locator('.flow-desc:visible').first()).toHaveText('Thermostat is back, beside this one.')
  await expect(page.getByText('Which room is it in?')).toBeVisible()             // and now it is asked, like anything else
  await expect(page.locator('.press-rooms .chip-btn.on')).toHaveText('Living room')
  expect(asked).toEqual(['{}', 'keep-both'])
})

test('with the old one still answering, it asks, and Instead of it takes over', async ({ page }) => {
  const asked = await join(page, { ask: [{ id: 't1', name: 'Thermostat', room: 'Living room', answering: true, quiet_since: null }] })

  await expect(page.getByText('Is it instead of Thermostat?')).toBeVisible()
  await expect(page.getByText('Which room is it in?')).toHaveCount(0)
  await page.getByRole('button', { name: /Instead of it/ }).click()
  await expect(page.locator('.flow-desc:visible').first()).toHaveText('It took over from Thermostat.')
  expect(asked).toEqual(['{}', '{"from":"t1"}'])
})

test('As well as it is today\'s Added., room and name', async ({ page }) => {
  await join(page, { ask: [{ id: 't1', name: 'Thermostat', room: 'Living room', answering: true, quiet_since: null }] })
  await page.getByRole('button', { name: /As well as it/ }).click()
  await expect(page.getByText('Which room is it in?')).toBeVisible()
  await expect(page.locator('.flow-desc:visible').first()).toHaveText('It turned out to be a thermostat.')
})

test('the room says its thermostat was replaced until the screen rests, and Keep both works from there', async ({ page }) => {
  const asked = await join(page, { took: TOOK })
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Close' }).click().catch(() => {})
  await page.getByRole('button', { name: /^Rooms/ }).click()
  await page.getByRole('button', { name: 'Open Living room' }).click()
  const line = page.getByRole('button', { name: 'Keep both' })
  await expect(page.locator('.room-line')).toContainText('Thermostat was replaced')
  await line.click()
  await expect(page.locator('.room-line')).toContainText('Thermostat is back')          // it stays, saying what it now is
  expect(asked).toEqual(['{}', 'keep-both'])
})
