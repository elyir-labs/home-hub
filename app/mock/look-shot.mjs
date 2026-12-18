/* The look sheet, and proof that picking in it actually changes the panel. */
import { chromium } from 'playwright'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots')
const BASE = process.env.BASE || `http://localhost:${process.env.PORT || 8399}`
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })

await page.goto(BASE + '/?sheet=look&at=19:40', { waitUntil: 'networkidle' })
await page.waitForTimeout(900)
await page.screenshot({ path: path.join(OUT, 'look-sheet.png') })
console.log('look-sheet')

// try Clay: one tap, the sheet steps aside and the whole screen is Clay for a minute
await page.locator('.look-style', { hasText: 'Clay' }).click()
await page.waitForTimeout(600)
await page.screenshot({ path: path.join(OUT, 'look-trying.png') })
console.log('look-trying (should say "Trying Clay" under the clock)')

await page.getByRole('button', { name: 'Keep it' }).click()
await page.goto(BASE + '/?at=13:00&wx=sunny', { waitUntil: 'networkidle' })
await page.waitForTimeout(900)
await page.screenshot({ path: path.join(OUT, 'look-applied.png') })
console.log('look-applied (should be Clay, with no URL params saying so)')

// the same house on a phone: same style, laid out for what it is on
const phone = await browser.newPage({ viewport: { width: 414, height: 896 }, deviceScaleFactor: 1 })
await phone.goto(BASE + '/?sheet=look&at=19:40', { waitUntil: 'networkidle' })
await phone.waitForTimeout(900)
await phone.screenshot({ path: path.join(OUT, 'look-sheet-phone.png') })
console.log('look-sheet-phone')

await browser.close()
