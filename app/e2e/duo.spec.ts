// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A phone with its own column (design/duo/, A closed, A with C's Rooms open, chosen 21 December 2026). The iPhone
   Duo keeps its clock, Wi-Fi and Dynamic Island down the right edge; the panel draws under that column, puts its
   bar there on its side, and keeps everything else clear of it. Open, Home is whole cards in a grid and Rooms is
   two panes. The column is the phone's real inset, given to Chromium through CDP, so env() is what is tested. */
import { expect, test, type Page } from '@playwright/test'

const CLOSED = { width: 466, height: 678 }, OPEN = { width: 890, height: 626 }, COLUMN = 84

async function withInsets(page: Page, size: { width: number; height: number }, insets: Record<string, number>) {
  await page.setViewportSize(size)
  const cdp = await page.context().newCDPSession(page)
  const full: Record<string, number> = { top: 0, topMax: 0, left: 0, leftMax: 0, bottom: 0, bottomMax: 0, right: 0, rightMax: 0 }
  for (const [k, v] of Object.entries(insets)) { full[k] = v; full[`${k}Max`] = v }
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: full })
}

const order = (page: Page) => page.evaluate(() => [...document.querySelector('.dock-body')!.children]
  .filter(c => getComputedStyle(c).display !== 'none')
  .map(c => c.classList.contains('say') ? 'orb' : c.classList.contains('dock-places') ? `places:${[...c.children].map(p => p.textContent!.trim()).join('|')}`
    : c.classList.contains('dock-add') ? 'add' : c.classList.contains('dock-house') ? 'house' : c.className))

/* everything the person reads or taps on the page, apart from the bar, ends before the column */
const pastTheColumn = (page: Page, edge: number) => page.evaluate((edge) => {
  const found: string[] = []
  for (const el of document.querySelectorAll('.stage *, .topbar *')) {
    const s = getComputedStyle(el), r = el.getBoundingClientRect()
    if (s.display === 'none' || s.visibility === 'hidden' || !r.width || !r.height || el.closest('.bottombar')) continue
    if (!(el.matches('button, a, input') || [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim()))) continue
    if (r.right > edge + 1 && r.left < innerWidth) found.push(`${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')}: ${(el.textContent ?? '').trim().slice(0, 30)}`)
  }
  return found
}, edge)

test.describe('the Duo closed', () => {
  /* the slim rail (design/duo/, slim rail A, 26 December 2026): icons only, low in the column under the thumb, the
     places, Add and the menu, then the orb at the foot; the phone's clock and Wi-Fi keep the top of the column */
  test('the bar is a slim rail of icons low in the column, the orb at its foot', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await expect(page.locator('.shell')).toHaveAttribute('data-column', 'right')
    const dock = (await page.locator('.dock-body').boundingBox())!
    expect(dock.x).toBeGreaterThanOrEqual(CLOSED.width - COLUMN)
    expect(dock.x + dock.width).toBeLessThanOrEqual(CLOSED.width)
    expect(dock.width).toBeLessThanOrEqual(48)
    expect(dock.height).toBeGreaterThan(dock.width * 3)
    expect(dock.y).toBeGreaterThan(CLOSED.height / 3)                       // well under the phone's clock and Wi-Fi
    expect(CLOSED.height - (dock.y + dock.height)).toBeGreaterThanOrEqual(26) // and clear of the home bar
    expect(CLOSED.height - (dock.y + dock.height)).toBeLessThanOrEqual(40)
    expect(await order(page)).toEqual(['places:Evening|Rooms|Cameras', 'add', 'house', 'orb'])
    const names = await page.locator('.dock-place span').evaluateAll(els => els.map(e => e.getBoundingClientRect().width))
    for (const w of names) expect(w).toBeLessThanOrEqual(1)                  // icons only; the names are for a screen reader
    const orb = (await page.locator('.bottombar .say-orb').boundingBox())!
    expect(orb.x).toBeGreaterThanOrEqual(dock.x)
    expect(orb.x + orb.width).toBeLessThanOrEqual(dock.x + dock.width)
  })

  test('the top right is only the person signed in on this phone, with no way to add somebody there', async ({ page }) => {
    await page.route('**/phones/me', async route => {
      const me = await (await route.fetch()).json()
      await route.fulfill({ json: { ...me, phone: { ...(me.phone ?? { id: 'p1', name: 'iPhone', kind: 'phone', joined: 0, expires: null, remote: false, last_seen: null, how: 'account', me: true }), account: { email: 'jordan@example.com', role: 'owner' } } } })
    })
    await withInsets(page, CLOSED, { right: COLUMN })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await expect(page.locator('.topbar-me')).toHaveText('J')
    await expect(page.locator('.household')).toHaveCount(0)
    await expect(page.locator('.person.add')).toHaveCount(0)
    await page.locator('.topbar-me').click()
    await expect(page.locator('.phones').first()).toBeVisible()   // People, where adding somebody now lives
  })

  test('the picture runs under the column and nothing else does', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    const shell = (await page.locator('.shell').boundingBox())!
    expect(shell.width).toBe(CLOSED.width)
    expect(await pastTheColumn(page, CLOSED.width - COLUMN)).toEqual([])
  })

  test('nothing waits behind a bar that is no longer along the foot', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    const pad = await page.locator('.stage').evaluate(el => parseFloat(getComputedStyle(el).paddingBottom))
    expect(pad).toBeLessThan(60)
  })

  test('a place in the column goes there', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await page.locator('.dock-place', { hasText: 'Rooms' }).click()
    await expect(page.locator('.dock-place.active')).toHaveText('Rooms')
    expect(await pastTheColumn(page, CLOSED.width - COLUMN)).toEqual([])
  })

  test('the command box opens across the foot, beside the column, with what it says back', async ({ page }) => {
    await withInsets(page, CLOSED, { right: COLUMN })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await page.locator('.say-box input').focus()
    await page.keyboard.type('lights off')
    await expect.poll(async () => (await page.locator('.say-box').boundingBox())!.width).toBeGreaterThan(280)   // it opens over 460ms
    const box = (await page.locator('.say-box').boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(CLOSED.width - COLUMN + 1)
    expect(box.y + box.height).toBeLessThanOrEqual(CLOSED.height)
    expect(await pastTheColumn(page, CLOSED.width - COLUMN)).toEqual([])
    const said = await page.locator('.bottombar .say :is(.say-hint, .say-look, .drafts)').evaluateAll(els => els
      .filter(e => getComputedStyle(e).display !== 'none').map(e => e.getBoundingClientRect().right))
    for (const right of said) expect(right).toBeLessThanOrEqual(CLOSED.width - COLUMN + 1)
  })
})

test.describe('the Duo open', () => {
  test('Home is whole cards, none of them in the column or off the foot', async ({ page }) => {
    await withInsets(page, OPEN, { right: COLUMN })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await expect(page.locator('.shell')).toHaveAttribute('data-column', 'right')
    const cards = await page.locator('.bento > *').evaluateAll(els => els.filter(e => getComputedStyle(e).display !== 'none')
      .map(e => { const r = e.getBoundingClientRect(); return { right: r.right, bottom: r.bottom, top: Math.round(r.top) } }))
    expect(cards.length).toBeGreaterThan(2)
    for (const c of cards) {
      expect(c.right).toBeLessThanOrEqual(OPEN.width - COLUMN + 1)
      expect(c.bottom).toBeLessThanOrEqual(OPEN.height + 1)
    }
    expect(new Set(cards.map(c => c.top)).size).toBeGreaterThan(1)   // a grid, not a row that runs off sideways
    expect(await pastTheColumn(page, OPEN.width - COLUMN)).toEqual([])
  })

  test('a card that needs more height than its row costs a row, never a card cut off at the foot', async ({ page }) => {
    /* a playing TV's cover, buttons and volume do not shrink to a short row (26 December 2026); here every card is
       made too tall for two rows, as on that phone, and the grid has to give a row back */
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style'); s.textContent = '.bento > * { min-height: 175px !important }'; document.head.appendChild(s)
    }))
    await withInsets(page, OPEN, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=glass&at=20:59', { waitUntil: 'networkidle' })
    await expect(page.locator('.shell')).toHaveAttribute('data-column', 'right')
    const foot = await page.locator('.bento').evaluate(el => el.parentElement!.getBoundingClientRect().bottom)
    await expect.poll(() => page.locator('.bento > *').evaluateAll(els => Math.max(...els.map(e => e.getBoundingClientRect().bottom))))
      .toBeLessThanOrEqual(foot + 1)
    await expect(page.locator('.bento-card').filter({ hasText: /more/ })).toHaveCount(1)
  })

  test('Rooms is the rooms down the left and the open room beside them', async ({ page }) => {
    await withInsets(page, OPEN, { right: COLUMN })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await page.locator('.dock-place', { hasText: 'Rooms' }).click()
    const list = page.locator('.split-rooms')
    await expect(list).toBeVisible()
    const first = (await list.locator('.split-room').first().textContent())!.trim()
    await expect(page.locator('.split-room.active')).toHaveCount(1)
    await expect(page.locator('.split-pane h1')).toBeVisible()
    expect(first.startsWith((await page.locator('.split-pane h1').textContent())!.trim())).toBe(true)

    await list.locator('.split-room', { hasText: 'Kitchen' }).click()
    await expect(page.locator('.split-pane h1')).toHaveText('Kitchen')
    await expect(list).toBeVisible()                                     // the list stays where the finger was
    await expect(page.locator('.split-room.active')).toContainText('Kitchen')
    await expect(page.locator('.split-pane .back:not(.room-edit)')).toHaveCount(0)        // nothing to go back to: the list is beside it
    expect(await pastTheColumn(page, OPEN.width - COLUMN)).toEqual([])
  })

  test('the panes run to the foot as drawn, and what scrolls ends clear of the home bar', async ({ page }) => {
    await withInsets(page, OPEN, { right: COLUMN, bottom: 30 })
    await page.goto('/?face=glass&at=19:40', { waitUntil: 'networkidle' })
    await page.locator('.dock-place', { hasText: 'Rooms' }).click()
    await expect(page.locator('.split-pane h1')).toBeVisible()
    await expect.poll(() => page.evaluate(() => ['.split-rooms', '.split-pane'].map(s => Math.round(innerHeight - document.querySelector(s)!.getBoundingClientRect().bottom))))
      .toEqual([18, 18])   // once the page has finished arriving
    const ends = await page.evaluate(() => ['.split-rooms', '.split-scroll'].map(s => {
      const e = document.querySelector(s)!; e.scrollTop = e.scrollHeight
      const last = [...e.querySelectorAll('.split-room, .tile')].pop()!.getBoundingClientRect()
      return Math.round(e.getBoundingClientRect().bottom - last.bottom)
    }))
    for (const gap of ends) expect(gap).toBeGreaterThanOrEqual(30)
  })
})

/* An iPhone bringing an app back from the background says its column late, with no resize after it (26 December
   2026): the panel looks again when it is shown, and for a few seconds after, so the bar finds its column. */
test('the bar finds the column the phone says late, after the app is shown again', async ({ page }) => {
  await withInsets(page, CLOSED, {})
  await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.shell')).not.toHaveAttribute('data-column', /./)
  const cdp = await page.context().newCDPSession(page)
  const full = (right: number) => ({ insets: { top: 0, topMax: 0, left: 0, leftMax: 0, bottom: 0, bottomMax: 0, right, rightMax: right } })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))   // shown again, the column not said yet
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, full(COLUMN))         // ...and said a moment later
  await expect(page.locator('.shell')).toHaveAttribute('data-column', 'right', { timeout: 4000 })
})

test.describe('screens without a column are as they were', () => {
  test('an iPhone on its side has the notch at both ends, and the bar stays along the foot', async ({ page }) => {
    await withInsets(page, { width: 844, height: 390 }, { left: 59, right: 59, bottom: 21 })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await expect(page.locator('.shell')).not.toHaveAttribute('data-column', /.+/)
    const dock = (await page.locator('.dock-body').boundingBox())!
    expect(dock.width).toBeGreaterThan(dock.height * 3)
  })

  test('the Duo before the app draws under its column is a phone, with the bar along the foot', async ({ page }) => {
    await page.setViewportSize({ width: CLOSED.width - COLUMN, height: CLOSED.height })
    await page.goto('/?face=paper&at=19:40', { waitUntil: 'networkidle' })
    await expect(page.locator('.shell')).not.toHaveAttribute('data-column', /.+/)
    expect(await order(page)).toEqual(['orb', 'places:Your evening|Rooms|Cameras', 'add', 'house'])
  })
})
