/* The boards for design/switch-links/: the built Light switches sheet on the mock house (NAMES=plain), with each
   board's lines or list drawn in by design/switch-links/boards.js. `npm run build`, then
   `node mock/switch-links-shots.mjs`. Writes design/switch-links/shots/.
   These were drawn before B was built. The sheet now draws its own lines, so run this only from a tree without them. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(HERE, '..', '..', 'design', 'switch-links')
const OUT = path.join(DIR, 'shots')
const PORT = process.env.PORT || '8485'
const BASE = `http://localhost:${PORT}`
const DRAW = readFileSync(path.join(DIR, 'boards.js'), 'utf8')
const WALL = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 }
const BOARDS = [['today', WALL], ['a', WALL], ['b-all', WALL], ['b', WALL], ['b-phone', PHONE], ['c', WALL]]
const TAPPED = ['b', 'b-phone']
const ONLY = process.argv[2]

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
    await page.goto(`${BASE}/?sheet=hub&at=20:30&wx=clear`, { waitUntil: 'networkidle' })
    await page.locator('.hub-switches .button').click()
    await page.waitForSelector('.sr-say')
    if (TAPPED.includes(id)) await page.locator(phone ? '.sr-groups li:has-text("Front door")' : '.sr-dot[data-switch="0027"]').click()
    await page.waitForTimeout(500)
    await page.evaluate((id) => window.LINKS.draw(id), id)
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), quality: 88 })
    await page.close()
  }
  await browser.close()
} finally {
  mock.kill()
}
