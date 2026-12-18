/* The boards for design/switch-reach/: the built panel on the mock house (NAMES=plain) on The hub, with two bridges,
   and each board's picture put in by design/switch-reach/boards.js, so the drawing is the panel's own CSS.
   `npm run build`, then `node mock/switch-reach-shots.mjs`. Writes design/switch-reach/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(HERE, '..', '..', 'design', 'switch-reach')
const OUT = path.join(DIR, 'shots')
const PORT = process.env.PORT || '8483'
const BASE = `http://localhost:${PORT}`
const DRAW = readFileSync(path.join(DIR, 'boards.js'), 'utf8')
const WALL = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const BOARDS = [['today', WALL], ['a', WALL], ['b', WALL], ['b-checking', WALL], ['b-one', WALL], ['b-phone', PHONE], ['c', WALL]]
const ONLY = process.argv[2]

const bridge = (chip, where, signal, switches) =>
  ({ chip, room: where, where, online: true, signal, switches, fw: '0.7.1', behind: false, shipped: '0.7.1', night: true, level: 110, lift: false })
const BRIDGES = { bridges: [bridge('a1b2c3', 'Living room', 'strong', 9)] }

mkdirSync(OUT, { recursive: true })
const mock = spawn(process.execPath, [path.join(HERE, 'brain.mjs')], { env: { ...process.env, PORT, NAMES: 'plain' }, stdio: 'ignore' })
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) break } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const browser = await chromium.launch()
  for (const [id, viewport] of BOARDS) {
    if (ONLY && ONLY !== id) continue
    const phone = viewport === PHONE
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2, timezoneId: 'America/Chicago', locale: 'en-US', hasTouch: phone, isMobile: phone })
    await page.addInitScript(DRAW)
    await page.route('**/bridge/list', (route) => route.fulfill({ json: BRIDGES }))
    await page.goto(`${BASE}/?sheet=hub&at=20:30&wx=clear`, { waitUntil: 'networkidle' })
    await page.locator('.hub-bridge').first().scrollIntoViewIfNeeded()
    if (id === 'today') await page.locator('.hub-bridge').first().click()
    await page.waitForTimeout(700)
    await page.evaluate((id) => window.REACH.draw(id), id)
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), quality: 88 })
    await page.close()
  }
  await browser.close()
} finally {
  mock.kill()
}
