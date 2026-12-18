// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Turning recording on (design/recording-on/, A). On a Hub Plus that isn't recording, the Cameras tab offers in the
 * place the clips will have, under the frames already set in their one row: with no drive it waits for one (OfferA),
 * with a drive in it asks the rest at once, already answered, in three columns (ReadyA), and on a phone it is one card,
 * one thing to a line (PhoneA). The hub's Cameras row says what it records and opens a page to change it (HubOn).
 * The hub's answers are played by the test, so each state is the one drawn.
 */
import { expect, test, type Page } from '@playwright/test'

const WALL = '/?at=13:00&wx=sunny'
const SANDISK = { serial: 'SN1', model: 'SanDisk Extreme', bytes: 1000204886016, free: 931e9, writable: true, recording: false }
const OLD = { serial: 'SN2', model: 'Old drive', bytes: 500107862016, free: 0, writable: false, recording: false }
const CAMS = [
  { id: 'f2', name: 'Doorbell', room: 'Front door', can: true, maker: null, on: true },
  { id: 'g1', name: 'Garage View', room: 'Garage', can: true, maker: null, on: true },
  { id: 'y1', name: 'Backyard cam', room: 'Backyard', can: true, maker: null, on: true },
  { id: 'y5', name: 'Side gate', room: 'Backyard', can: false, maker: 'Ring', on: false },
]

type Hub = { on: boolean; drives: any[]; declined: boolean; asked: any[] }
async function hub(page: Page, h: Partial<Hub> = {}) {
  const s: Hub = { on: false, drives: [], declined: false, asked: [], ...h }
  const state = () => ({ can: true, on: s.on, plugged: s.on, days: 14, offered: [7, 14, 30], cameras: CAMS, declined: s.declined,
    busy: false, refused: null, drive: s.on ? { ...SANDISK, free: 912e9, recording: true } : null, drives: s.on ? [] : s.drives })
  await page.route('**/cameras/recording**', async r => {
    const req = r.request(), body = req.postDataJSON?.() ?? null
    s.asked.push([req.method(), new URL(req.url()).pathname, body])
    if (req.url().endsWith('/later')) s.declined = true
    else if (req.method() === 'POST' && new URL(req.url()).pathname === '/cameras/recording') s.on = true
    else if (req.method() === 'DELETE') s.on = false
    await r.fulfill({ json: state() })
  })
  await page.route('**/cameras/moments?*', r => r.fulfill({ json: { on: s.on, day: 'today', moments: [], cameras: s.on ? ['f2', 'g1', 'y1'] : [] } }))
  return s
}
async function cameras(page: Page, url = WALL) {
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /^Cameras$/ }).first().click()
  await page.waitForTimeout(1200)
}
const box = (page: Page, sel: string) => page.locator(sel).first().evaluate(e => e.getBoundingClientRect().toJSON())

test.describe('on the wall', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('with no drive, the offer sits under the frames’ one row and waits for one (OfferA)', async ({ page }) => {
    await hub(page)
    await cameras(page)
    const offer = page.locator('.rec-offer')
    await expect(offer.getByRole('heading', { name: 'Save camera recordings' })).toBeVisible()
    await expect(offer).toContainText('Plug a USB drive into the hub')
    await expect(offer).toContainText('Waiting for a drive…')
    await expect(offer.locator('.rec-ghost')).toHaveCount(3)
    const frames = await page.locator('.cameras-all > .tile.camera').evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))
    expect(new Set(frames.map(f => Math.round(f.top))).size, 'the frames are one row').toBe(1)
    for (const f of frames) expect(Math.abs(f.width / f.height - 16 / 9)).toBeLessThan(0.05)
    const o = await box(page, '.rec-offer')
    expect(o.top).toBeGreaterThan(frames[0].bottom)
    expect(o.bottom, 'the offer ends above the dock').toBeLessThanOrEqual(800)
    const stage = await page.locator('.stage').evaluate(e => e.scrollHeight - e.clientHeight)
    expect(stage, 'the wall scrolls').toBeLessThanOrEqual(1)
  })

  test('with a drive in, it asks the rest at once in three columns, already answered (ReadyA)', async ({ page }) => {
    const s = await hub(page, { drives: [SANDISK] })
    await cameras(page)
    const cols = await page.locator('.rec-col').evaluateAll(els => els.map(e => ({ ...e.getBoundingClientRect().toJSON(), k: e.querySelector('.rec-k')?.textContent })))
    expect(cols.map(c => c.k)).toEqual(['Drive', 'Keep clips for', 'Cameras'])
    expect(new Set(cols.map(c => Math.round(c.top))).size).toBe(1)
    expect(cols[0].right).toBeLessThan(cols[1].left)
    expect(cols[1].right).toBeLessThan(cols[2].left)
    await expect(page.locator('.rec-offer')).toContainText('SanDisk Extreme, 1 TB')
    await expect(page.locator('.rec-offer')).toContainText('931 GB free. Files already on the drive aren’t changed.')
    await expect(page.getByRole('radio', { name: '2 weeks' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('.rec-offer')).toContainText('2 weeks from 3 cameras uses about 20 GB.')
    await expect(page.locator('.rec-cams [role=switch]')).toHaveCount(3)
    await expect(page.locator('.rec-cams li').nth(3)).toContainText('Can’t be recorded. Its video goes to Ring, not the hub.')
    const foot = await box(page, '.rec-foot'), o = await box(page, '.rec-offer')
    expect(foot.bottom).toBeLessThanOrEqual(o.bottom)
    expect(o.bottom).toBeLessThanOrEqual(800)

    await page.getByRole('radio', { name: '1 month' }).click()
    await page.getByRole('switch', { name: 'Garage View' }).click()
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect.poll(() => s.asked.find(a => a[0] === 'POST' && a[1] === '/cameras/recording')?.[2]).toEqual({ serial: 'SN1', days: 30, off: ['g1'], erase: false })
    await expect(page.locator('.rec-offer')).toHaveCount(0)
    await expect(page.locator('section.cameras')).toHaveClass(/recorded/)
  })

  test('a drive the hub can’t write to is used only once erase is typed', async ({ page }) => {
    const s = await hub(page, { drives: [OLD] })
    await cameras(page)
    await expect(page.locator('.rec-offer')).toContainText('The hub can’t write to this drive as it is.')
    const start = page.getByRole('button', { name: 'Start recording' })
    await expect(start).toBeDisabled()
    await page.getByPlaceholder('Type erase to use this drive').fill('eras')
    await expect(start).toBeDisabled()
    await page.getByPlaceholder('Type erase to use this drive').fill('erase')
    await start.click()
    await expect.poll(() => s.asked.find(a => a[0] === 'POST' && a[1] === '/cameras/recording')?.[2]?.erase).toBe(true)
  })

  test('Not now is kept, and The hub’s Set up brings the offer back', async ({ page }) => {
    const s = await hub(page, { drives: [SANDISK] })
    await cameras(page)
    await page.locator('.rec-offer').getByRole('button', { name: 'Not now' }).click()
    await expect(page.locator('.rec-offer')).toHaveCount(0)
    expect(s.declined).toBe(true)
    await page.goto(`${WALL}&sheet=hub`, { waitUntil: 'networkidle' })
    const row = page.locator('.hub-recording')
    await expect(row).toContainText('Not recording')
    await row.getByRole('button', { name: 'Set up' }).click()
    await expect(page.locator('.rec-offer')).toBeVisible()
  })

  test('The hub says what it records and opens a page to change it (HubOn)', async ({ page }) => {
    const s = await hub(page, { on: true })
    await page.goto(`${WALL}&sheet=hub`, { waitUntil: 'networkidle' })
    const row = page.locator('.hub-recording')
    await expect(row.locator('.hub-k')).toHaveText('Cameras')
    await expect(row.locator('.hub-v')).toContainText('Recording 3 cameras')
    await expect(row.locator('.hub-sub')).toHaveText('Clips kept for 2 weeks on SanDisk Extreme · 912 GB free. Side gate can’t be recorded.')
    const order = await page.locator('.hub-rows > li .hub-k').allTextContents()
    expect(order.indexOf('Cameras'), 'right after Updates').toBe(order.indexOf('Updates') + 1)
    await row.getByRole('button', { name: 'Change' }).click()
    const sheet = page.getByRole('dialog', { name: 'Camera recordings' })
    await expect(sheet).toContainText('SanDisk Extreme, 1 TB')
    await sheet.getByRole('button', { name: 'Stop recording' }).click()
    await expect(sheet.getByRole('button', { name: 'Recording stopped' })).toBeDisabled()
    expect(s.asked.some(a => a[0] === 'DELETE')).toBe(true)
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('one card under the frames, one thing to a line (PhoneA)', async ({ page }) => {
    await hub(page, { drives: [SANDISK] })
    await cameras(page, '/?at=13:00')
    const frames = await page.locator('.cameras-all > .tile.camera').evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))
    expect(Math.round(frames[0].top)).toBe(Math.round(frames[1].top))
    expect(frames[2].top).toBeGreaterThan(frames[0].bottom)
    const card = page.locator('.rec-offer.phone')
    expect((await box(page, '.rec-offer')).top).toBeGreaterThan(frames[2].bottom)
    await expect(card).toContainText('SanDisk Extreme, 1 TB')
    await expect(card).toContainText('931 GB free')
    await expect(card).toContainText('Recording 3 of 4 cameras')
    await expect(card).toContainText('Side gate can’t be recorded. Its video goes to Ring.')
    await expect(card.locator('[role=switch]')).toHaveCount(0)
    await card.getByRole('button', { name: 'Change' }).click()
    await expect(card.locator('[role=switch]')).toHaveCount(3)
    await expect(card.getByRole('button', { name: 'Start recording' })).toBeVisible()
  })
})
