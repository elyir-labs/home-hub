// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The remote for a streaming box on a phone (design/phone-remote/, A, decided 26 December 2026). Remote joins the TV
 * pane's row of round buttons, whatever the box is doing, and opens a page of its own: Turn on while it is off, then
 * a swipe pad with Back, Home, play or pause and the volume under it. The arrangement is the board's (PadAOn): the
 * name at the top, the pad filling the middle, the keys under it, nothing past the foot. Device requests are answered
 * here, so the mock house is left as it was. */
import { expect, test, type Page } from '@playwright/test'

const asked: string[] = []
async function room(page: Page, size: { width: number; height: number }, state: string) {
  asked.length = 0
  await page.setViewportSize(size)
  await page.route('**/devices/*/*', r => r.request().method() === 'POST'
    ? (asked.push(new URL(r.request().url()).pathname + ' ' + (r.request().postData() ?? '')), r.fulfill({ status: 200, body: '{}' }))
    : r.fallback())
  await page.route('**/home', async r => {
    const res = await r.fetch(), home = await res.json()
    for (const rm of home.rooms) for (const d of rm.devices) if (d.id === 'm1') {
      d.state = state
      if (state !== 'playing') for (const k of ['media_title', 'media_artist', 'app_name', 'entity_picture', 'media_position', 'media_duration']) delete d.attrs[k]
    }
    await r.fulfill({ response: res, json: home })
  })
  await page.goto('/?room=living&at=20:10', { waitUntil: 'networkidle' })
}
/* held open, as a person opens any card's pane: down near its top edge, clear of its buttons, until the pane is up */
async function openPane(page: Page) {
  const tile = page.locator('.tile.media').first()
  await expect(tile).toBeVisible()
  await page.waitForTimeout(500)      // the cards finish arriving before a gesture means anything
  const b = (await tile.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + 20)
  await page.mouse.down()
  await expect(page.locator('.opened-acts')).toHaveCount(1, { timeout: 10_000 })
  await page.mouse.up()
}
const keys = () => asked.filter(a => a.startsWith('/devices/m1/key')).map(a => JSON.parse(a.split(' ')[1]).key)
const PHONE = { width: 390, height: 844 }

for (const state of ['standby', 'idle', 'playing']) {
  test(`on a phone, Remote is in the TV's pane while it is ${state}`, async ({ page }) => {
    await room(page, PHONE, state)
    await openPane(page)
    await expect(page.locator('.opened-acts').getByRole('button', { name: 'Remote' })).toBeVisible()
  })
}

test('off, the remote is one Turn on, and the keys wait drained where they will be', async ({ page }) => {
  await room(page, PHONE, 'standby')
  await openPane(page)
  await page.locator('.opened-acts').getByRole('button', { name: 'Remote' }).click()
  const remote = page.locator('.remote')
  await expect(remote.locator('.remote-name')).toHaveText('Living room TV')
  await expect(remote.locator('.remote-line')).toHaveText('Off')
  await expect(remote.locator('.remote-keys.drained')).toBeVisible()
  await expect(remote.locator('.remote-edge')).toHaveCount(0)
  await remote.locator('.remote-go').click()
  await expect.poll(() => asked).toContainEqual('/devices/m1/on ')
  await expect(remote.locator('.remote-line')).toHaveText('On · its home screen')
  await expect(remote.locator('.remote-edge')).toHaveCount(4)
  await expect(remote.locator('.remote-keys.drained')).toHaveCount(0)
})

test('on, the pad takes a tap as OK, an edge as one step, and a long swipe as several', async ({ page }) => {
  await room(page, PHONE, 'idle')
  await openPane(page)
  await page.locator('.opened-acts').getByRole('button', { name: 'Remote' }).click()
  const pad = page.locator('.remote-pad'), box = (await pad.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await page.mouse.click(cx, cy)
  await page.mouse.click(box.x + 30, cy - 70)                // near the left edge, clear of its arrow
  await page.mouse.move(cx - 120, cy + 60); await page.mouse.down()
  await page.mouse.move(cx + 120, cy + 60, { steps: 12 }); await page.mouse.up()
  await expect.poll(keys).toEqual(['ok', 'left', 'right', 'right', 'right', 'right'])   // 240px: one at 18, then one at each 56 after
  await page.locator('.remote').getByRole('button', { name: 'Back', exact: true }).click()
  await page.locator('.remote').getByRole('button', { name: 'Home', exact: true }).click()
  await page.locator('.remote').getByRole('button', { name: 'Louder' }).click()
  await expect.poll(keys).toEqual(['ok', 'left', 'right', 'right', 'right', 'right', 'back', 'home', 'louder'])
})

test('the arrangement is the board: the name on top, the pad filling the middle, the keys under it, all on one screen', async ({ page }) => {
  await room(page, PHONE, 'playing')
  await openPane(page)
  await page.locator('.opened-acts').getByRole('button', { name: 'Remote' }).click()
  await expect(page.locator('.remote-line')).toHaveText('Playing · Disney+')
  const top = (await page.locator('.remote-top').boundingBox())!, pad = (await page.locator('.remote-pad').boundingBox())!
  const rows = page.locator('.remote-keys')
  await expect(rows).toHaveCount(2)
  const first = (await rows.nth(0).boundingBox())!, last = (await rows.nth(1).boundingBox())!
  expect(pad.y).toBeGreaterThan(top.y + top.height)
  expect(pad.width).toBeGreaterThan(PHONE.width - 50)
  expect(pad.height).toBeGreaterThan(PHONE.height * 0.4)
  expect(first.y).toBeGreaterThan(pad.y + pad.height)
  expect(last.y).toBeGreaterThan(first.y + first.height)
  expect(last.y + last.height).toBeLessThanOrEqual(PHONE.height)
  await expect(page.getByRole('button', { name: 'Sound off' })).toHaveCount(0)    // an Apple TV's remote has no mute, so none is drawn
  await page.getByRole('button', { name: 'Back to the room' }).click()
  await expect(page.locator('.remote')).toHaveCount(0)
})

/* On a wall or tablet (design/wall-remote/, B, decided 26 December 2026) Remote turns the pane's right-hand panel
   into the remote and lights while it is; the left column stays the TV. The arrangement is RigBOn's: the pad, and the
   keys in a column beside it under the heading Remote, all inside the panel. */
const WALL = { width: 1440, height: 900 }
const remoteButton = (page: Page) => page.locator('.opened-acts').getByRole('button', { name: 'Remote' })

test('on the wall Remote turns the right-hand panel into the remote, and back', async ({ page }) => {
  await room(page, WALL, 'standby')
  await openPane(page)
  await expect(page.locator('.pane-rig .watch').first()).toBeVisible()      // asleep, the panel is the choice of apps
  await remoteButton(page).click()
  await expect(remoteButton(page)).toHaveClass(/lit/)
  const panel = page.locator('.pane-rig .remote-controls.panel')
  await expect(panel).toBeVisible()
  await expect(page.locator('.pane-rig .watch')).toHaveCount(0)
  await expect(page.locator('.opened-big')).toHaveText('Asleep')          // the left column is still the TV
  await expect(page.locator('.remote')).toHaveCount(0)                     // not the phone's page
  await expect(panel.locator('.remote-keys.drained')).toHaveCount(2)
  await panel.locator('.remote-go').click()
  await expect.poll(() => asked).toContainEqual('/devices/m1/on ')
  await expect(panel.locator('.remote-edge')).toHaveCount(4)
  await expect(panel.locator('.remote-keys.drained')).toHaveCount(0)
  await remoteButton(page).click()
  await expect(panel).toHaveCount(0)
  await expect(remoteButton(page)).not.toHaveClass(/lit/)
})

test("on the wall the pad and keys send what the phone's do", async ({ page }) => {
  await room(page, WALL, 'idle')
  await openPane(page)
  await remoteButton(page).click()
  const panel = page.locator('.remote-controls.panel'), pad = (await panel.locator('.remote-pad').boundingBox())!
  await page.mouse.click(pad.x + pad.width / 2, pad.y + pad.height / 2)
  await panel.getByRole('button', { name: 'Back', exact: true }).click()
  await panel.getByRole('button', { name: 'Quieter' }).click()
  await expect.poll(keys).toEqual(['ok', 'back', 'quieter'])
})

test('on the wall the arrangement is the board: the pad, and the keys in a column beside it, inside the panel', async ({ page }) => {
  await room(page, WALL, 'idle')
  await openPane(page)
  await remoteButton(page).click()
  const rig = (await page.locator('.pane-rig').boundingBox())!, left = (await page.locator('.opened-big').boundingBox())!
  const pad = (await page.locator('.remote-controls.panel .remote-pad').boundingBox())!
  const side = (await page.locator('.remote-controls.panel .remote-side').boundingBox())!
  const back = (await page.locator('.remote-controls.panel').getByRole('button', { name: 'Back', exact: true }).boundingBox())!
  const home = (await page.locator('.remote-controls.panel').getByRole('button', { name: 'Home', exact: true }).boundingBox())!
  await expect(page.locator('.remote-heading')).toHaveText('Remote')
  expect(left.x + left.width).toBeLessThanOrEqual(rig.x)                   // the TV on the left, the remote on the right
  expect(side.x).toBeGreaterThan(pad.x + pad.width)                        // keys beside the pad, not under it
  expect(pad.width).toBeGreaterThan(400)
  expect(pad.height).toBeGreaterThan(380)
  expect(home.y).toBeGreaterThan(back.y + back.height - 1)                 // a column, not a row
  for (const b of [pad, side]) {
    expect(b.x).toBeGreaterThanOrEqual(rig.x); expect(b.x + b.width).toBeLessThanOrEqual(rig.x + rig.width)
    expect(b.y).toBeGreaterThanOrEqual(rig.y); expect(b.y + b.height).toBeLessThanOrEqual(rig.y + rig.height)
  }
})

test('closing the pane puts the panel back, so it opens on the apps again', async ({ page }) => {
  await room(page, WALL, 'idle')
  await openPane(page)
  await remoteButton(page).click()
  await expect(page.locator('.remote-controls.panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.opened-acts')).toHaveCount(0)
  await openPane(page)
  await expect(page.locator('.remote-controls.panel')).toHaveCount(0)
  await expect(remoteButton(page)).not.toHaveClass(/lit/)
})
