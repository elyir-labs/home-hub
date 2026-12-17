// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What the cameras saw (design/camera-recording/, B with C's line). On a hub that keeps recordings the frames are one
 * row along the top and the day's moments run under them, whole, with one card for the rest; a moment plays in the
 * viewer with Earlier, Keep it and Watch live; What happened's first line opens the tab. A hub that keeps nothing
 * draws the tab as it always was.
 */
import { expect, test, type Page } from '@playwright/test'

const WALL = '/?at=13:00&wx=sunny'

async function cameras(page: Page, url = WALL) {
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: /^Cameras$/ }).first().click()
  await expect(page.locator('.moments')).toBeVisible()
  await page.waitForTimeout(1200)       // the frames' entrance, which lifts them one after another
}

test.describe('on the wall', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('the frames are one row of three, and the moments fit whole under them', async ({ page }) => {
    await cameras(page)
    const frames = await page.locator('.cameras-all > .tile.camera').evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))
    expect(frames).toHaveLength(3)
    expect(new Set(frames.map(f => Math.round(f.top))).size).toBe(1)
    for (const f of frames) expect(Math.abs(f.width / f.height - 16 / 9)).toBeLessThan(0.05)
    await expect(page.locator('.moments-h')).toHaveText('Seen today')
    await expect(page.locator('.moments-s')).toHaveText('8 times, on all three')
    await expect(page.locator('.moment:not(.rest)')).toHaveCount(4)
    await expect(page.locator('.moment.rest .moment-n')).toHaveText('4 more')
    const row = await page.locator('.moments-row').evaluate(e => e.getBoundingClientRect().right)
    for (const r of await page.locator('.moment').evaluateAll(els => els.map(e => e.getBoundingClientRect().right))) expect(r).toBeLessThanOrEqual(row + 0.5)
    const stage = await page.locator('.stage').evaluate(e => e.scrollHeight - e.clientHeight)
    expect(stage, 'the wall scrolls').toBeLessThanOrEqual(1)
  })

  test('a moment plays in the viewer, Keep it stays where it was pressed, and Earlier walks back', async ({ page }) => {
    await cameras(page)
    const kept: unknown[] = []
    await page.route('**/cameras/moments/*/keep', async r => { kept.push(r.request().postDataJSON()); await r.fulfill({ json: { kept: true } }) })
    await page.locator('.moment').first().click()
    await expect(page.locator('.moment-viewer .viewer-name')).toHaveText('Somebody at the front door')
    await expect(page.locator('.moment-viewer .viewer-sub')).toHaveText(/^Doorbell · .+ · rang the bell$/)
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByRole('button', { name: 'Kept' })).toHaveAttribute('aria-pressed', 'true')
    expect(kept).toEqual([expect.objectContaining({ keep: true })])
    await page.getByRole('button', { name: 'Earlier' }).click()
    await expect(page.locator('.moment-viewer .viewer-name')).toHaveText('A car at the garage')
    await page.getByRole('button', { name: 'Watch live' }).click()
    await expect(page.locator('.moment-viewer')).toHaveCount(0)
    await expect(page.locator('.viewer .viewer-name')).toHaveText('Garage View')
  })

  test('another day comes from the switch beside the heading', async ({ page }) => {
    await cameras(page)
    await page.getByRole('tab', { name: 'Yesterday' }).click()
    await expect(page.locator('.moments-h')).toHaveText('Seen yesterday')
    await expect(page.locator('.moment:not(.rest)')).toHaveCount(2)
  })

  test("What happened's first line says what the cameras saw and opens the tab", async ({ page }) => {
    await page.goto(`${WALL}&sheet=happened`, { waitUntil: 'networkidle' })
    const line = page.locator('.happened-over li').first()
    await expect(line).toContainText(/The cameras saw something 8 times, last at/)
    await line.getByRole('button').click()
    await expect(page.locator('.moments')).toBeVisible()
    await expect(page.locator('.moments-h')).toHaveText('Seen today')
  })

  test('a tile only ever says how old its picture is', async ({ page }) => {
    await cameras(page)
    await expect(page.locator('.tile.camera .chip')).not.toContainText(['Recording'])
  })

  test('a hub that keeps nothing draws the tab as it was', async ({ page }) => {
    await page.route('**/cameras/moments?*', r => r.fulfill({ json: { on: false, day: 'today', moments: [], cameras: [] } }))
    await page.goto(WALL, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /^Cameras$/ }).first().click()
    await expect(page.locator('.cameras-all > .tile.camera')).toHaveCount(3)
    await expect(page.locator('.moments')).toHaveCount(0)
    await expect(page.locator('section.cameras')).not.toHaveClass(/recorded/)
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the frames go two across and the moments are a list of three and the rest', async ({ page }) => {
    await cameras(page, '/?at=13:00')
    const frames = await page.locator('.cameras-all > .tile.camera').evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))
    expect(Math.round(frames[0].top)).toBe(Math.round(frames[1].top))
    expect(frames[2].top).toBeGreaterThan(frames[0].bottom)
    expect(frames[0].width).toBeGreaterThan(140)
    await expect(page.locator('.moments-h')).toHaveText('Seen today · 8 times')
    await expect(page.locator('.moment-row:not(.rest)')).toHaveCount(3)
    await page.getByRole('button', { name: /5 more/ }).click()
    await expect(page.locator('.moment-row:not(.rest)')).toHaveCount(8)
  })
})
