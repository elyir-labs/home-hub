/* The boards for design/switch-links-ask/: the built Light switches sheet on the mock house (NAMES=plain), with each
   board's way of starting the look drawn in by design/switch-links-ask/boards.js. `npm run build`, then
   `node mock/switch-links-ask-shots.mjs`. Writes design/switch-links-ask/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(HERE, '..', '..', 'design', 'switch-links-ask')
const OUT = path.join(DIR, 'shots')
const PORT = process.env.PORT || '8487'
const BASE = `http://localhost:${PORT}`
const DRAW = readFileSync(path.join(DIR, 'boards.js'), 'utf8')
const WALL = { width: 1440, height: 900 }
const BOARDS = ['today', 'a', 'b', 'b-running', 'b-after', 'c-first', 'c']
const FOUND = ['b-after', 'c']      // the boards where the house already knows who hears whom
const ONLY = process.argv[2]

const unknown = (reach) => ({ ...reach, switches: reach.switches.map((s) => ({ ...s, hears: [], way: [],
  card: { ...s.card, after: s.state === 'slow' ? 'It is at the edge of reach. A bridge nearer would steady it.' : undefined,
    rows: s.card.rows.filter(([k]) => k !== 'Hears directly' && k !== 'A way to the hub') } })) })

mkdirSync(OUT, { recursive: true })
const mock = spawn(process.execPath, [path.join(HERE, 'brain.mjs')], { env: { ...process.env, PORT, NAMES: 'plain' }, stdio: 'ignore' })
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) break } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const browser = await chromium.launch()
  for (const id of BOARDS) {
    if (ONLY && ONLY !== id) continue
    const page = await browser.newPage({ viewport: WALL, deviceScaleFactor: 2, timezoneId: 'America/Chicago', locale: 'en-US' })
    await page.addInitScript(DRAW)
    if (!FOUND.includes(id)) await page.route('**/bridge/reach', async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, json: unknown(await res.json()) })
    })
    await page.goto(`${BASE}/?sheet=hub&at=20:30&wx=clear`, { waitUntil: 'networkidle' })
    await page.locator('.hub-switches .button').click()
    await page.waitForSelector('.sr-say')
    await page.waitForTimeout(500)
    await page.evaluate((id) => window.ASK.draw(id), id)
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), quality: 88 })
    await page.close()
  }
  await browser.close()
} finally {
  mock.kill()
}
