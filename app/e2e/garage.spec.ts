// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A garage door on the panel (design/garage-door/, A with C's Close every door, 29 November 2026): a door
   and not a blind, opened on a second tap, closed on one, and closed together from the room's line. The
   mock has one shut door, so the house is stubbed into the three the board was drawn with. */
import { expect, test, type Page } from '@playwright/test'

const DOORS = [['g2', 'Left door', 'closed', 9 * 3600], ['g3', 'Middle door', 'open', 25 * 60], ['g4', 'Right door', 'open', 3 * 60]] as const

/** Three doors, and a house that does what it is told: every action is recorded and answered. */
async function threeDoors(page: Page) {
  const state: Record<string, string> = Object.fromEntries(DOORS.map(([id, , s]) => [id, s]))
  const sent: string[] = []
  await page.route('**/home', async (route) => {
    const res = await route.fetch(), home = await res.json()
    const garage = home.rooms.find((r: { id: string }) => r.id === 'garage')
    garage.devices = garage.devices.filter((d: { capability: string }) => d.capability !== 'cover').concat(DOORS.map(([id, name, , ago]) =>
      ({ id, name, room_id: 'garage', capability: 'cover', state: state[id], attrs: { device_class: 'garage' }, since: Date.now() / 1000 - ago })))
    route.fulfill({ json: home })
  })
  await page.route(/\/devices\/g[234]\/(open|close|stop)$/, async (route) => {
    const [, id, action] = route.request().url().match(/devices\/(g[234])\/(\w+)$/)!
    sent.push(`${id}:${action}`)
    state[id] = { open: 'opening', close: 'closing', stop: 'open' }[action] ?? state[id]
    route.fulfill({ json: { ok: true } })
  })
  return sent
}
const door = (page: Page, name: string) => page.locator('.tile.garage', { hasText: name })

test('a garage door is drawn as a door and says what it is doing', async ({ page }) => {
  await threeDoors(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  await expect(page.locator('.tile.garage')).toHaveCount(3)
  await expect(door(page, 'Left door').locator('.tile-state')).toHaveText('Closed')
  await expect(door(page, 'Middle door').locator('.tile-state')).toHaveText('Open · 25 min')
  await expect(door(page, 'Middle door')).toHaveClass(/\bon\b/)
  await expect(page.locator('.room-head .lede')).toContainText('2 doors open')
  await expect(page.locator('.room-head .lede')).not.toContainText('blind')
})

test('opening asks for a second tap, and forgets if it does not come', async ({ page }) => {
  const sent = await threeDoors(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  const left = door(page, 'Left door')
  await left.click()
  await expect(left.locator('.tile-state')).toHaveText('Tap again to open')
  expect(sent).toEqual([])
  await expect(left.locator('.tile-state')).toHaveText('Closed', { timeout: 5000 })
  expect(sent).toEqual([])
  await left.click(); await left.click()
  expect(sent).toEqual(['g2:open'])
  await expect(left.locator('.tile-state')).toHaveText('Opening · Tap to stop')
})

test('closing is one tap, and the tile that was touched stops it', async ({ page }) => {
  const sent = await threeDoors(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  const mid = door(page, 'Middle door')
  await mid.click()
  await expect(mid.locator('.tile-state')).toHaveText('Closing · Tap to stop')
  await mid.click()
  expect(sent).toEqual(['g3:close', 'g3:stop'])
})

test('Close every door closes the open ones together and stays to say so', async ({ page }) => {
  const sent = await threeDoors(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  const line = page.locator('.doors-line')
  await expect(line).toContainText('Two doors open')
  await line.click()
  expect(sent.sort()).toEqual(['g3:close', 'g4:close'])
  await expect(line).toHaveCount(1)
  await expect(line).toHaveText('Closing every door')
})

test('its pane is the door over one button, whose word is the next thing', async ({ page }) => {
  const sent = await threeDoors(page)
  await page.goto('/?room=garage&layout=wall&nav=top&at=13:00', { waitUntil: 'networkidle' })
  const box = (await door(page, 'Left door').boundingBox())!
  await page.mouse.move(box.x + 60, box.y + 100); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up()
  const pane = page.locator('.rig-garage')
  await expect(pane.locator('button')).toHaveCount(1)
  await expect(pane.locator('.rig-big')).toHaveText('Open')
  await pane.locator('.rig-big').click()
  await expect(pane.locator('.rig-big')).toHaveText('Tap again to open')
  expect(sent).toEqual([])
  await pane.locator('.rig-big').click()
  expect(sent).toEqual(['g2:open'])
  await expect(pane.locator('.rig-big')).toHaveText('Stop')
})
