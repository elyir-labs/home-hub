// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A phone that cannot read a code by itself still gets the camera.
 *
 * What made this a spec: the wall said "Point your phone at this", the phone opened the house on the
 * same step, and showed the wall's screen again -- "this screen has no camera" -- on an iPhone held
 * in a hand. Safari and the iPhone app have no BarcodeDetector, and the step treated that as having
 * no camera, so there was no way to show the house a switch's code at all.
 *
 * So the browser's own reader is taken away here, as it is on an iPhone, and the camera is a canvas
 * showing a real code. The house has to be handed what the code says.
 */
import { expect, test } from '@playwright/test'

const CODE = '0F1E2D3C4B5A69788796A5B4C3D2E1F0'
const DOTS = [
  '1111111001110111001111111', '1000001001000111001000001', '1011101010011010001011101',
  '1011101011101010101011101', '1011101011110101001011101', '1000001011001000101000001',
  '1111111010101010101111111', '0000000011001010100000000', '1011111000110110001111100',
  '1011000000101101111100010', '1010101010111000110001111', '1011010001001111001101001',
  '0110011001101011100010001', '1100000000000110100101110', '1010101101111011001100010',
  '1010110011010010111110101', '1010011101010011111111001', '0000000010101010100010001',
  '1111111000100000101011001', '1000001010101111100011101', '1011101011101001111110001',
  '1011101011100000100101111', '1011101011011001011001001', '1000001001010000111111100',
  '1111111011011000100110101',
]

test.use({ viewport: { width: 390, height: 844 } })

test('a phone with no code reader of its own reads the switch’s code', async ({ page }) => {
  await page.addInitScript((dots) => {
    delete (window as any).BarcodeDetector
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas'), dot = 16, edge = 4 * dot
      canvas.width = canvas.height = dots.length * dot + 2 * edge
      const ctx = canvas.getContext('2d')!
      const draw = () => {
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.fillStyle = '#000'
        dots.forEach((row, y) => [...row].forEach((d, x) => { if (d === '1') ctx.fillRect(edge + x * dot, edge + y * dot, dot, dot) }))
      }
      draw(); setInterval(draw, 100)   // a canvas only sends a frame when it is drawn on
      return canvas.captureStream(10)
    }
  }, DOTS)

  let handed: string | undefined
  await page.route('**/bridge/switches', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    handed = route.request().postDataJSON().code
    await route.fulfill({ json: { state: 'failed', text: 'Stopped here by the test.' } })
  })

  await page.goto('/?add=switch')
  await expect(page.locator('.finder')).toBeVisible()
  await expect(page.locator('.handoff')).toHaveCount(0)
  await expect.poll(() => handed).toBe(CODE)
})

/* The other half (design/camera-refused/, C with A's line): a phone whose camera says no is never
   shown the wall's screen. It takes one picture, and the house is handed what the picture says. */
test('a phone refused its camera reads the code from one picture, and can ask for the camera again', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).asked = 0
    navigator.mediaDevices.getUserMedia = async () => { (window as any).asked++; throw new DOMException('refused', 'NotAllowedError') }
  })
  let handed: string | undefined
  await page.route('**/bridge/switches', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    handed = route.request().postDataJSON().code
    await route.fulfill({ json: { state: 'failed', text: 'Stopped here by the test.' } })
  })

  await page.goto('/?add=switch')
  const card = page.locator('.code-picture')
  await expect(card).toContainText('Take a picture of the code')
  await expect(page.locator('.handoff-qr')).toHaveCount(0)
  await expect(page.locator('.adding')).not.toContainText('no camera')
  await expect(page.getByRole('button', { name: 'No code on the back?' })).toBeVisible()

  const png = async (dots: string[]) => Buffer.from(await page.evaluate((dots) => {
    const canvas = document.createElement('canvas'), dot = 24, edge = 20 * dot
    canvas.width = canvas.height = 25 * dot + 2 * edge
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#000'
    dots.forEach((row, y) => [...row].forEach((d, x) => { if (d === '1') ctx.fillRect(edge + x * dot, edge + y * dot, dot, dot) }))
    return canvas.toDataURL('image/png').split(',')[1]
  }, dots), 'base64')
  const picture = card.locator('input[type=file]')

  await picture.setInputFiles({ name: 'wall.png', mimeType: 'image/png', buffer: await png([]) })
  await expect(card).toContainText('No code could be read in that picture')
  await expect(card).toContainText('Take another picture')
  expect(handed).toBeUndefined()

  const before = await page.evaluate(() => (window as any).asked)
  await card.getByRole('button', { name: 'try it again' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).asked)).toBe(before + 1)
  await expect(card).toContainText('Take a picture of the code')

  await picture.setInputFiles({ name: 'code.png', mimeType: 'image/png', buffer: await png(DOTS) })
  await expect.poll(() => handed).toBe(CODE)
})

test.describe('on the wall', () => {
  test.use({ viewport: { width: 1280, height: 800 } })
  test('the wall still hands the code to a phone', async ({ page }) => {
    await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 0 } }))
    await page.route('**/bridge/nearby', route => route.fulfill({ json: { state: 'done', waiting: [] } }))
    await page.goto('/?sheet=add')
    await page.getByRole('button', { name: /A switch on the wall/ }).click()
    await page.getByRole('button', { name: 'I can reach the code' }).click()
    const qr = page.locator('.handoff-qr')
    await expect(qr).toBeVisible()
    await expect(page.locator('.code-picture')).toHaveCount(0)
  })

  /* A phone sent to plain http has no live camera, so a house with a web address hands over that. */
  test('a house with a web address puts it in the wall’s code', async ({ page }) => {
    await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 0 } }))
    await page.route('**/bridge/nearby', route => route.fulfill({ json: { state: 'done', waiting: [] } }))
    await page.route('**/phones/me', async route => {
      const me = await (await route.fetch()).json()
      await route.fulfill({ json: { ...me, address: 'https://maple-court.elyir.app' } })
    })
    await page.goto('/?sheet=add')
    await page.getByRole('button', { name: /A switch on the wall/ }).click()
    await page.getByRole('button', { name: 'I can reach the code' }).click()
    await expect(page.locator('.handoff-qr img')).toHaveAttribute('src', `/qr.svg?text=${encodeURIComponent('https://maple-court.elyir.app/?add=switch')}`)
  })
})
