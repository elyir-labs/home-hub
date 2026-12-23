// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The house listening (design/listening/, C, chosen 17 December 2026). The bar becomes the wave for the
   turn, with the keyboard at one end and Stop at the other, and the words stand on the sheet above it.
   After the sentence, the card says what was heard above what came of it.

   The wave is read off the canvas rather than judged from a screenshot: a screenshot takes longer than
   the wave takes to change, and "it is moving" is the thing in question. */
import { expect, test, type Page } from '@playwright/test'

const WALL = '/?face=glass&layout=wall&nav=top&at=19:40'

const tapTheBar = (page: Page) =>
  page.evaluate(() => {
    document.querySelector('.say-box')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })

const hear = (page: Page, said: string) => page.evaluate((s) => (window as any).__hear(s), said)

/** how tall the drawn wave is, in device pixels: rows of the canvas with anything painted on them */
const waveHeight = (page: Page) =>
  page.locator('.say-wave').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!
    if (!c.width || !c.height) return 0
    const { data } = ctx.getImageData(0, 0, c.width, c.height)
    let rows = 0
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x += 2) if (data[(y * c.width + x) * 4 + 3] > 24) { rows++; break }
    }
    return rows
  })

/** the ring, frame by frame, while `during` happens */
async function ringTrace(page: Page, during: () => Promise<void>, ms = 900) {
  await page.evaluate((dur) => {
    const w = window as any
    w.__frames = []
    const t0 = performance.now()
    const tick = () => {
      const ring = document.querySelector('.say-ring')
      w.__frames.push({ ring: ring ? new DOMMatrixReadOnly(getComputedStyle(ring).transform).a : null })
      if (performance.now() - t0 < dur) requestAnimationFrame(tick)
    }
    tick()
  }, ms)
  await during()
  await page.waitForTimeout(ms + 60)
  return page.evaluate(() => (window as any).__frames as { ring: number | null }[])
}

test.describe('a panel with nothing to listen with', () => {
  test('a tap on the orb opens the box to type in, exactly as it always has', async ({ page }) => {
    await page.goto(WALL, { waitUntil: 'networkidle' })
    await expect(page.locator('.say-box')).toBeVisible()
    await page.waitForTimeout(600)
    const rest = (await page.locator('.say-box').boundingBox())!.width
    await tapTheBar(page)
    await page.waitForTimeout(700)
    expect((await page.locator('.say-box').boundingBox())!.width, 'the box did not open').toBeGreaterThan(rest * 4)
    await expect(page.locator('.say')).not.toHaveClass(/listening/)
    await expect(page.locator('.say-wave')).toBeHidden()
  })
})

test.describe('a panel that can hear', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${WALL}&listen=1`, { waitUntil: 'networkidle' })
    await expect(page.locator('.say-box')).toBeVisible()
    await page.waitForTimeout(600)
  })

  test('the bar becomes the wave, centered, with the keyboard at one end and Stop at the other', async ({ page }) => {
    await tapTheBar(page)
    await page.waitForTimeout(1000)
    await expect(page.locator('.say')).toHaveClass(/listening/)
    const box = (await page.locator('.say-box').boundingBox())!
    expect(box.width, 'the bar did not open to the wave').toBeGreaterThan(Math.min(900, page.viewportSize()!.width - 100))
    expect(Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2), 'the wave is off center').toBeLessThan(12)
    await expect(page.locator('.say-orb')).toBeHidden()
    await expect(page.getByRole('button', { name: 'Type instead' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible()
    await expect(page.locator('.say-hint')).toHaveText('Listening…')
    const hint = (await page.locator('.say-hint').boundingBox())!
    expect(hint.y + hint.height, 'the words are not above the bar').toBeLessThanOrEqual(box.y)
    expect(await waveHeight(page), 'nothing is drawn on the bar').toBeGreaterThan(0)
  })

  test('the wave follows the voice: taller when somebody speaks, back down when they stop', async ({ page }) => {
    await tapTheBar(page)
    await page.waitForTimeout(700)
    const quiet = await waveHeight(page)
    await page.evaluate(() => {
      const w = window as any
      w.__talk = setInterval(() => w.__level(0.9), 30)
    })
    await page.waitForTimeout(500)
    const speaking = await waveHeight(page)
    expect(speaking, `the wave did not rise with the voice (${quiet} → ${speaking})`).toBeGreaterThan(quiet * 3)
    await page.evaluate(() => {
      const w = window as any
      clearInterval(w.__talk)
      w.__level(0)
    })
    await page.waitForTimeout(700)
    expect(await waveHeight(page), 'the wave stayed up after the voice stopped').toBeLessThan(speaking / 2)
  })

  test('once the sentence ends, the bar says the house is working it out', async ({ page }) => {
    await tapTheBar(page)
    await page.waitForTimeout(400)
    await page.evaluate(() => (window as any).__sent())
    await expect(page.locator('.say')).toHaveClass(/thinking/)
    await expect(page.locator('.say-hint')).toHaveText('Working it out…')
  })

  test('the words appear above the bar as they are said, and stay while the house works it out', async ({ page }) => {
    await tapTheBar(page)
    await page.waitForTimeout(400)
    const words = (s: string) => page.evaluate((w) => (window as any).__words(w), s)
    await words('kitchen')
    await expect(page.locator('.say-hint .say-words')).toHaveText('kitchen')
    await expect(page.locator('.say-hint .say-wait')).toHaveCount(0)
    await words('kitchen lights off')
    await expect(page.locator('.say-hint .say-words')).toHaveText('kitchen lights off')
    await page.evaluate(() => (window as any).__sent())
    await expect(page.locator('.say-hint .say-words')).toHaveText('kitchen lights off')
    await expect(page.locator('.say-hint .say-work')).toHaveText('Working it out…')
    // what runs is the hub's own reading of the whole sentence, and the card says that one
    await hear(page, 'kitchen lights on')
    await expect(page.locator('.say-heard .say-heard-said')).toHaveText('“kitchen lights on”')
  })

  test('Type it carries the words heard so far into the box', async ({ page }) => {
    await tapTheBar(page)
    await page.waitForTimeout(400)
    await page.evaluate(() => (window as any).__words('dim the den land'))
    await page.getByRole('button', { name: 'Type instead' }).click()
    await expect(page.getByLabel('Tell this home')).toBeFocused()
    await expect(page.getByLabel('Tell this home')).toHaveValue('dim the den land')
  })

  test('a sentence lands: one ring, and a card with what was heard above what was done', async ({ page }) => {
    await tapTheBar(page)
    await page.waitForTimeout(400)
    const frames = await ringTrace(page, () => hear(page, 'kitchen lights off'))
    const rings = frames.filter((f) => f.ring !== null)
    expect(rings.length, 'no ring was drawn').toBeGreaterThan(4)
    expect(Math.max(...rings.map((f) => f.ring!)), "the ring did not reach the board's 2.2").toBeGreaterThan(2.1)
    expect(frames[frames.length - 1].ring, 'the ring was left on the screen').toBeNull()
    await expect(page.locator('.say')).not.toHaveClass(/listening/)
    const card = page.locator('.say-heard')
    await expect(card.locator('.say-heard-said')).toHaveText('“kitchen lights off”')
    await expect(card.locator('.say-heard-did')).toHaveText('Kitchen lights off.')
    await expect(card.locator('.say-heard-tick')).toBeVisible()
    // the card is what was just acted on, so it stays while somebody is looking
    await page.waitForTimeout(6000)
    await expect(card).toBeVisible()
  })

  test('a sentence the house could not make out says so, with what it heard and the two ways on', async ({ page }) => {
    await tapTheBar(page)
    await page.waitForTimeout(400)
    await hear(page, 'uh')
    const card = page.locator('.say-heard')
    await expect(card.locator('.say-heard-said')).toHaveText('“uh”')
    await expect(card.locator('.say-heard-did')).toContainText("didn't catch that")
    await expect(card.locator('.say-heard-tick')).toHaveCount(0)
    await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible()
    await card.getByRole('button', { name: 'Type it' }).click()
    await expect(page.getByLabel('Tell this home')).toBeFocused()
    await expect(page.getByLabel('Tell this home')).toHaveValue('uh')
    await expect(card).toHaveCount(0)
  })

  test('the keyboard in the bar stops listening and opens the box to type in', async ({ page }) => {
    await tapTheBar(page)
    await expect(page.locator('.say')).toHaveClass(/listening/)
    await page.getByRole('button', { name: 'Type instead' }).click()
    await expect(page.locator('.say')).not.toHaveClass(/listening/)
    await expect(page.getByLabel('Tell this home')).toBeFocused()
    await expect(page.locator('.say-wave')).toBeHidden()
  })

  test('Stop, or a second tap on the bar, stops listening and leaves nothing behind', async ({ page }) => {
    await tapTheBar(page)
    await expect(page.locator('.say')).toHaveClass(/listening/)
    await page.getByRole('button', { name: 'Stop listening' }).click()
    await expect(page.locator('.say')).not.toHaveClass(/listening/)
    await expect(page.locator('.say-heard')).toHaveCount(0)
    await page.waitForTimeout(500)
    await tapTheBar(page)
    await expect(page.locator('.say')).toHaveClass(/listening/)
    await tapTheBar(page)
    await expect(page.locator('.say')).not.toHaveClass(/listening/)
    expect(await page.evaluate(() => typeof (window as any).__hear), 'the page is still listening').toBe('undefined')
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the wave runs the width of the screen and the words stay readable', async ({ page }) => {
    await page.goto('/?face=glass&at=19:40&listen=1', { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    await tapTheBar(page)
    await page.waitForTimeout(700)
    const box = (await page.locator('.say-box').boundingBox())!
    expect(box.width, 'the wave does not run the width of the phone').toBeGreaterThan(340)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    const size = await page.locator('.say-hint').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    expect(size).toBeGreaterThanOrEqual(22)
  })
})

test.describe('asked not to move', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the house still says it is listening, and says it in words', async ({ page }) => {
    await page.goto(`${WALL}&listen=1`, { waitUntil: 'networkidle' })
    await expect(page.locator('.say-box')).toBeVisible()
    await page.waitForTimeout(600)
    await tapTheBar(page)
    await page.waitForTimeout(500)
    await expect(page.locator('.say-hint')).toHaveText('Listening…')
    expect(await waveHeight(page), 'the line is not drawn').toBeGreaterThan(0)
  })
})
