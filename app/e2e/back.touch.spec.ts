// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Going back (design/duo/, Back A with the swipe, 27 December 2026). On the Duo, Back stands on its own just above the
   rail while there is somewhere to go back to, and the page's name starts at the edge. On any phone, and the Duo, a
   finger from the left edge drags the page off to the right with the page it came from showing in the space it leaves;
   past a third of the way, or quickly, it goes back, otherwise it slides home. The motion is read frame by frame. */
import { expect, test, type CDPSession, type Page } from '@playwright/test'

const CLOSED = { width: 466, height: 678 }, COLUMN = 84, PHONE = { width: 390, height: 844 }

async function withInsets(page: Page, size: { width: number; height: number }, insets: Record<string, number>) {
  await page.setViewportSize(size)
  const cdp = await page.context().newCDPSession(page)
  const full: Record<string, number> = { top: 0, topMax: 0, left: 0, leftMax: 0, bottom: 0, bottomMax: 0, right: 0, rightMax: 0 }
  for (const [k, v] of Object.entries(insets)) { full[k] = v; full[`${k}Max`] = v }
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: full })
  return cdp
}

const sampler = () => {
  const w = window as any
  w.__frames = []
  const tick = () => {
    const stage = document.querySelector('main.stage') as HTMLElement | null
    w.__frames.push({
      t: performance.now(),
      x: stage ? new DOMMatrix(getComputedStyle(stage).transform).m41 : null,
      behind: !!document.querySelector('.swipe-behind'),
      room: !!document.querySelector('main.stage .room-head'),
      lit: !!document.querySelector('.dock-back.lit'),
    })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/* a finger from (x, y) to (x + dx, y + dy) in `steps` moves of `every` ms */
/* each touch carries its own time, as a phone's do, so a slow machine running the test doesn't turn a flick into a drag */
async function drag(page: Page, cdp: CDPSession, x: number, y: number, dx: number, dy: number, steps = 12, every = 16) {
  const t0 = Date.now() / 1000
  const at = (i: number) => t0 + i * every / 1000
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: at(0) })
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / steps, y: y + dy * i / steps }], timestamp: at(i) })
    await page.waitForTimeout(every)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: at(steps + 1) })
}

async function openRoom(page: Page) {
  await page.locator('.dock-place', { hasText: 'Rooms' }).click()
  await page.locator('main.stage .room-cell-open').first().click()
  await expect(page.locator('main.stage .room-head h1')).toBeVisible()
}

test.describe('on the Duo', () => {
  test('Back stands on its own just above the rail, and the room starts at the edge', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await expect(page.locator('.dock-back')).toHaveCount(0)              // nowhere to go back to on Home
    await openRoom(page)
    await expect(page.locator('.room-head > .back:not(.room-edit)')).toHaveCount(0)
    const back = (await page.locator('.dock-back').boundingBox())!, rail = (await page.locator('.dock-body').boundingBox())!
    expect(back.width).toBe(48)
    expect(Math.round(back.x + back.width / 2)).toBe(Math.round(rail.x + rail.width / 2))
    expect(Math.round(rail.y - (back.y + back.height))).toBe(12)
    const name = (await page.locator('.room-head h1').boundingBox())!, stage = (await page.locator('main.stage').boundingBox())!
    expect(name.x - stage.x).toBeLessThan(40)                            // only the stage's own padding before the name
    await page.locator('.dock-back').tap()
    await expect(page.locator('main.stage .room-head')).toHaveCount(0)
    await expect(page.locator('.dock-back')).toHaveCount(0)
  })

  test('a room opens at its own top, however far down the Rooms list was', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await page.locator('.dock-place', { hasText: 'Rooms' }).click()
    await page.locator('main.stage .room-cell-open').last().click()      // scrolled down to reach it
    await expect.poll(() => page.locator('main.stage').evaluate(el => el.scrollTop)).toBe(0)
    await expect(page.locator('main.stage .room-head h1')).toBeInViewport()
  })

  test('a page of This house goes back to its list from above the rail', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40&sheet=people', { waitUntil: 'networkidle' })
    await expect(page.locator('.house-main')).toBeVisible()
    await expect(page.locator('.house-back')).toHaveCount(0)
    await page.locator('.dock-back').tap()
    await expect(page.locator('.house.at-doors')).toBeVisible()
    await expect(page.locator('.dock-back')).toHaveCount(0)              // the list has nowhere further back
  })

  test('nothing under a device\'s pane goes back while it is open', async ({ page }) => {
    const cdp = await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await openRoom(page)
    const light = page.locator('main.stage .tile.light').first()
    await light.scrollIntoViewIfNeeded()
    const tile = (await light.boundingBox())!
    await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2)
    await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up()   // a hold opens its pane
    await expect(page.locator('.opened')).toBeVisible()
    await expect(page.locator('.dock-back')).toHaveCount(0)
    await drag(page, cdp, 6, 400, 220, 4)
    await page.waitForTimeout(300)
    await expect(page.locator('main.stage .room-head')).toBeVisible()
  })

  test('a swipe from the left edge takes the room back, the page it came from showing behind', async ({ page }) => {
    const cdp = await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await openRoom(page)
    await page.evaluate(sampler)
    await drag(page, cdp, 6, 400, 220, 6)
    await expect(page.locator('main.stage .room-head')).toHaveCount(0)
    await page.waitForTimeout(150)
    const frames: any[] = await page.evaluate(() => (window as any).__frames)
    const moving = frames.filter(f => f.room && f.x > 0)
    expect(moving.length).toBeGreaterThan(5)
    expect(moving.every(f => f.behind)).toBe(true)                       // the tab shows in the space the page leaves
    expect(moving.some(f => f.lit)).toBe(true)                           // Back lights while the swipe is on
    const xs = moving.map(f => Math.round(f.x))
    expect(Math.max(...xs)).toBeGreaterThan((CLOSED.width - COLUMN) * 0.9) // it leaves by the right
    const last = frames[frames.length - 1]
    expect(last.x).toBe(0)
    expect(last.behind).toBe(false)
  })

  test('a short slow swipe slides the room home again', async ({ page }) => {
    const cdp = await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await openRoom(page)
    await page.evaluate(sampler)
    await drag(page, cdp, 6, 400, 80, 0, 16, 40)
    await page.waitForTimeout(400)
    await expect(page.locator('main.stage .room-head')).toBeVisible()
    const frames: any[] = await page.evaluate(() => (window as any).__frames)
    expect(Math.max(...frames.map(f => f.x ?? 0))).toBeGreaterThan(60)
    expect(frames[frames.length - 1].x).toBe(0)
    expect(frames[frames.length - 1].behind).toBe(false)
  })

  test('a quick flick goes back even when it is short', async ({ page }) => {
    const cdp = await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await openRoom(page)
    await drag(page, cdp, 6, 400, 90, 0, 3, 16)                        // about 2px a millisecond, a third of the way short
    await expect(page.locator('main.stage .room-head')).toHaveCount(0)
  })

  test('a finger that starts away from the edge, or goes down, does not go back', async ({ page }) => {
    const cdp = await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await openRoom(page)
    await drag(page, cdp, 120, 400, 220, 0)
    await page.waitForTimeout(300)
    await expect(page.locator('main.stage .room-head')).toBeVisible()
    await drag(page, cdp, 6, 300, 30, 220)
    await page.waitForTimeout(300)
    await expect(page.locator('main.stage .room-head')).toBeVisible()
  })

  test('a swipe on a page of This house goes back to its list', async ({ page }) => {
    const cdp = await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40&sheet=people', { waitUntil: 'networkidle' })
    await expect(page.locator('.house-main')).toBeVisible()
    await drag(page, cdp, 4, 400, 220, 4)                               // the very edge, a little left of the panel
    await expect(page.locator('.house.at-doors')).toBeVisible()
  })
})

test('on a phone with no column the swipe goes back too, and Back stays at the top', async ({ page }) => {
  await page.setViewportSize(PHONE)
  const cdp = await page.context().newCDPSession(page)
  await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
  await page.locator('.room-card', { hasText: 'Kitchen' }).click()
  await expect(page.locator('main.stage .room-head > .back:not(.room-edit)')).toBeVisible()
  await expect(page.locator('.dock-back')).toHaveCount(0)
  await drag(page, cdp, 4, 500, 240, 4)
  await expect(page.locator('main.stage .room-head')).toHaveCount(0)
})

test('a wall keeps its buttons: no swipe there', async ({ page }) => {
  const cdp = await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
  await page.goto('/?face=paper&at=19:40&wall=1', { waitUntil: 'networkidle' })
  await openRoom(page)
  await expect(page.locator('main.stage .room-head')).toBeVisible()
  await drag(page, cdp, 6, 400, 260, 0)
  await page.waitForTimeout(400)
  await expect(page.locator('main.stage .room-head')).toBeVisible()
})
