// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A garage door the house can see and can't move (design/garage-door-watched/, A, 2 December 2026): an
   ordinary door without the button. The house is stubbed into the three the board was drawn with, one
   open, one closing from somebody's car, one not seen to move since the house started. Nothing the
   panel does here may reach the house, so every action sent is recorded and the list must stay empty. */
import { expect, test, type Page } from '@playwright/test'

const DOORS = [['g2', 'Left door', 'open', 40 * 60], ['g3', 'Middle door', 'closing', 5], ['g4', 'Right door', 'unknown', 0]] as const

async function threeWatched(page: Page, more: Record<string, Record<string, unknown>> = {}) {
  const sent: string[] = []
  await page.route('**/home', async (route) => {
    const res = await route.fetch(), home = await res.json()
    const garage = home.rooms.find((r: { id: string }) => r.id === 'garage')
    garage.devices = garage.devices.filter((d: { capability: string }) => d.capability !== 'cover').concat(DOORS.map(([id, name, state, ago]) =>
      ({ id, name, room_id: 'garage', capability: 'cover', state, attrs: { device_class: 'garage', watches: true, ...more[id] }, since: ago ? Date.now() / 1000 - ago : null })))
    route.fulfill({ json: home })
  })
  /* anything that would move a door, whatever the panel called it: the pane's own reads are let through */
  await page.route(/\/devices\/g[234]\/\w+$/, async (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    sent.push(route.request().url()); route.fulfill({ json: { ok: true } })
  })
  return sent
}
const door = (page: Page, name: string) => page.locator('.tile.garage', { hasText: name })

test('its tile says where the door is and promises nothing', async ({ page }) => {
  await threeWatched(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await expect(door(page, 'Left door').locator('.tile-state')).toHaveText('Open · 40 min')
  await expect(door(page, 'Middle door').locator('.tile-state')).toHaveText('Closing')
  await expect(door(page, 'Middle door')).not.toHaveClass(/\barming\b/)
  await expect(door(page, 'Right door').locator('.tile-state')).toHaveText('Not known yet')
  await expect(door(page, 'Right door')).not.toHaveClass(/\b(on|dead)\b/)
  await expect(page.locator('.room-head .lede')).toContainText('Door open')
  await expect(page.getByText('Close every door')).toHaveCount(0)
})

test('a tap opens the pane, where the button\'s place says what to use, and nothing is sent', async ({ page }) => {
  const sent = await threeWatched(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await door(page, 'Left door').click()
  await expect(page.locator('.opened-big')).toHaveText('Open')
  await expect(page.locator('.garage-say b')).toContainText('Opens and closes from its remote, or the button by the door')
  await expect(page.locator('.garage-say > span')).toHaveText("The house can see this door and can't move it.")
  await expect(page.locator('.rig-garage .rig-big')).toHaveCount(0)
  expect(sent).toEqual([])
})

test('a door moving right now is not stopped by a tap', async ({ page }) => {
  const sent = await threeWatched(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await door(page, 'Middle door').click()
  await expect(page.locator('.opened-big')).toHaveText('Closing')
  await expect(page.locator('.garage-say')).toBeVisible()
  expect(sent).toEqual([])
})

test('a door not seen to move yet says so, and why', async ({ page }) => {
  const sent = await threeWatched(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await door(page, 'Right door').click()
  await expect(page.locator('.opened-big')).toHaveText('Not known yet')
  await expect(page.locator('.opened-big')).not.toHaveClass(/\babsent\b/)
  await expect(page.locator('.pane-why')).toHaveText("The house finds out where this door is each time it moves, and it hasn't moved since the house last started.")
  await expect(page.locator('.garage-stage')).toHaveClass(/\bfaint\b/)
  expect(sent).toEqual([])
})

test('the light on its box is one switch on the pane, and flipping it tells that box', async ({ page }) => {
  const sent = await threeWatched(page, { g2: { box: '94a9902e4258', find: true } })
  let asked: unknown = null
  await page.route('**/devices/g2/find', async (route) => { asked = route.request().postDataJSON(); route.fulfill({ json: { ok: true, find: false } }) })
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await door(page, 'Left door').click()
  const sw = page.locator('.garage-find')
  await expect(sw).toContainText('Light on its box')
  await expect(sw).toHaveAttribute('aria-checked', 'true')
  await sw.click()
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  expect(asked).toEqual({ on: false })
  expect(sent).toEqual([])
  await page.keyboard.press('Escape')
  await door(page, 'Right door').click()
  await expect(page.locator('.garage-find')).toHaveCount(0)   // a door whose box says nothing of a light has no switch
})
