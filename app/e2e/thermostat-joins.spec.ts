// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A Nest on our software asking to join (design/thermostat-joins/, B): the band's line, the sheet's beats while its own
 * screen asks too, and its end on design/matter-thermostat/'s takeover or its question. The brain's job is staged here;
 * brain/tests/test_thermostat_door.py holds the brain's half.
 */
import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const TOOK = { from: 'climate.nest', name: 'Hallway thermostat', quiet_since: null, room: 'Hallway', room_id: 'hall',
               routines: ['Bedtime', 'Leaving', 'Morning'], follows: 'Bedroom', missing: [] }

async function stage(page: Page) {
  const job: { now: Record<string, unknown> } = { now: { strips: 0, state: 'knocking', kind: 'thermostat', name: 'A thermostat', since: Date.now() / 1000 } }
  const posted: string[] = []
  await page.route(/\/strip$/, r => r.fulfill({ json: job.now }))
  await page.route(/\/strip\/looking$/, r => r.fulfill({ json: job.now }))
  await page.route(/\/strip\/adopt$/, r => { posted.push('adopt'); job.now = { ...job.now, state: 'press' }; return r.fulfill({ json: job.now }) })
  await page.route(/\/strip\/done$/, r => { posted.push('done'); job.now = { strips: 0, state: 'none' }; return r.fulfill({ json: job.now }) })
  await page.route(/\/thermostats\/instead$/, r => { posted.push(`instead:${r.request().postDataJSON().from}`); job.now = { ...job.now, state: 'ready', took: TOOK, device: 'climate.new_stat' }; return r.fulfill({ json: job.now }) })
  await page.route(/\/thermostats\/as-well$/, r => { posted.push('as-well'); job.now = { ...job.now, state: 'room', rooms: [{ id: 'hall', name: 'Hallway' }] }; return r.fulfill({ json: job.now }) })
  await page.route(/\/devices\/climate\.new_stat\/keep-both$/, r => { posted.push('keep-both'); return r.fulfill({ json: { ok: true, name: 'Hallway thermostat' } }) })
  return { job, posted }
}

const sheet = (page: Page) => page.locator('.sheet', { has: page.locator('h2.display') }).last()

test('it knocks as a line in the band, and That\'s the one makes its own screen ask', async ({ page }) => {
  const { posted } = await stage(page)
  await page.goto('/', { waitUntil: 'networkidle' })
  const line = page.getByText('A thermostat is here', { exact: true }).first()
  await expect(line).toBeVisible()
  await expect(page.getByText('Tap to add it. Its own screen will ask too.')).toBeVisible()
  await line.click()
  await expect(sheet(page).locator('h2')).toHaveText('A thermostat is here.')
  await expect(sheet(page)).toContainText('A Nest on this Wi‑Fi is asking to be added.')
  await expect(sheet(page).locator('.stage')).toHaveCount(0)
  await sheet(page).getByRole('button', { name: 'That’s the one' }).click()
  expect(posted).toContain('adopt')
  await expect(sheet(page).locator('h2')).toHaveText('A thermostat is here.')   // the board's heading, not a strip's Press the button on it
  const face = sheet(page).locator('.nest-face')
  await expect(face).toContainText('Join this home’s hub?')
  await expect(face).toContainText('Yes')
  await expect(sheet(page)).toContainText('Press Yes on the thermostat, with nothing to read, count or type.')
  await expect(sheet(page)).toContainText('Waiting for the thermostat')
  await expect(sheet(page).getByRole('button')).toHaveCount(1)   // only Close: nothing to press on the wall
})

test('after its Yes it says it is joining, then what it took over, with Keep both as the undo', async ({ page }) => {
  const { job, posted } = await stage(page)
  job.now = { ...job.now, state: 'working', step: 'joining' }
  await page.goto('/?sheet=add', { waitUntil: 'networkidle' })
  await expect(sheet(page)).toContainText('It said yes, and it’s starting again to join.')
  await expect(sheet(page)).toContainText('Joining the home')
  job.now = { ...job.now, state: 'ready', took: TOOK, device: 'climate.new_stat' }
  await expect(sheet(page).locator('h2')).toHaveText('Added.', { timeout: 8000 })
  await expect(sheet(page)).toContainText('It took over from Hallway thermostat')
  await expect(sheet(page)).toContainText('Bedtime and 2 other routines')
  await expect(sheet(page)).toContainText('Follows the temperature in Bedroom')
  await sheet(page).getByRole('button', { name: 'Keep both instead' }).click()
  await expect(sheet(page)).toContainText('Hallway thermostat')
  await expect(sheet(page).getByRole('button', { name: 'Keep both instead' })).toHaveCount(0)
  expect(posted).toContain('keep-both')
})

test('when which one it replaces is not plain, it asks, and the answer takes over', async ({ page }) => {
  const { job, posted } = await stage(page)
  job.now = { ...job.now, state: 'replace', device: 'climate.new_stat', asks: [
    { id: 'climate.nest', name: 'Hallway thermostat', room: 'Hallway', answering: false, quiet_since: null },
    { id: 'climate.upstairs', name: 'Upstairs', room: 'Bedroom', answering: false, quiet_since: null }] }
  await page.goto('/?sheet=add', { waitUntil: 'networkidle' })
  await expect(sheet(page).locator('h2')).toContainText('instead of')
  await sheet(page).getByRole('button', { name: /Upstairs/ }).click()
  expect(posted).toContain('instead:climate.upstairs')
  await expect(sheet(page)).toContainText('It took over from Hallway thermostat')
})
