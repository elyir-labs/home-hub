/* The boards for design/adding-wait/: the built panel on the mock house at the wall's size, on the step where a wall
   switch is being let in, and each board's middle put in by design/adding-wait/boards.js, so the drawing is the
   panel's own CSS. `npm run build`, then `node mock/adding-wait-shots.mjs`. Writes design/adding-wait/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(HERE, '..', '..', 'design', 'adding-wait')
const OUT = path.join(DIR, 'shots')
const PORT = process.env.PORT || '8481'
const BASE = `http://localhost:${PORT}`
const DRAW = readFileSync(path.join(DIR, 'boards.js'), 'utf8')
const BOARDS = ['today', 'a', 'b', 'b-slow', 'b-stopped', 'c']

mkdirSync(OUT, { recursive: true })
const mock = spawn(process.execPath, [path.join(HERE, 'brain.mjs')], { env: { ...process.env, PORT, NAMES: 'plain' }, stdio: 'ignore' })
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) break } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const browser = await chromium.launch()
  for (const id of BOARDS) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, timezoneId: 'America/Chicago', locale: 'en-US' })
    await page.addInitScript(DRAW)
    await page.route('**/bridge', (route) => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
    await page.route('**/bridge/switches', () => {})   // the switch is being let in for as long as the picture takes
    await page.goto(`${BASE}/?sheet=add&at=20:30&wx=clear`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /A switch on the wall/ }).click()
    await page.getByRole('button', { name: 'That’s the one' }).click()
    await page.waitForSelector('.adding .bridge-bar')
    await page.waitForTimeout(900)
    await page.evaluate((id) => window.WAITING.draw(id), id)
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), quality: 88 })
    await page.close()
  }
  await browser.close()
} finally {
  mock.kill()
}
