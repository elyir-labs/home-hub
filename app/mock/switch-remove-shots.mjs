/* The boards for design/switch-remove/: the built Light switches sheet on the mock house (NAMES=plain), given three
   switches the hub has never heard, with each board's way of taking one out drawn in by design/switch-remove/boards.js.
   `npm run build`, then `node mock/switch-remove-shots.mjs`. Writes design/switch-remove/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(HERE, '..', '..', 'design', 'switch-remove')
const OUT = path.join(DIR, 'shots')
const PORT = process.env.PORT || '8488'
const BASE = `http://localhost:${PORT}`
const DRAW = readFileSync(path.join(DIR, 'boards.js'), 'utf8')
const WALL = { width: 1440, height: 900 }
const BOARDS = ['today', 'a', 'a-after', 'b', 'b-after', 'c']
const ONLY = process.argv[2]

const WHY = 'It may have no power, or be too far from the other switches for them to pass its messages on. If its light works from the wall, a bridge nearer would bring it in.'
const NEVER = [['0031', 'Kitchen', 'Under cabinet'], ['0032', 'Dining room', 'Ceiling'], ['0033', null, 'A switch']]
const never = ([id, room, name]) => ({ switch: id, room, name, state: 'none', step: null, hears: [], way: [],
  card: { title: `${room ? `${room} · ` : ''}${name} isn’t reaching the hub`, bad: true, rows: [], text: ['It has not answered.', WHY] } })
/* The never-heard switches first, so the card the sheet opens on is one of them. */
const leftovers = (reach) => ({ ...reach, say: '8 of 12 switches are reaching the hub.', tone: 'look',
  switches: [...reach.switches.filter((s) => s.state !== 'none'), ...NEVER.map(never), ...reach.switches.filter((s) => s.state === 'none')] })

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
    await page.route('**/bridge/reach', async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, json: leftovers(await res.json()) })
    })
    await page.goto(`${BASE}/?sheet=hub&at=20:30&wx=clear`, { waitUntil: 'networkidle' })
    await page.locator('.hub-switches .button').click()
    await page.waitForSelector('.sr-say')
    await page.waitForTimeout(500)
    await page.evaluate((id) => window.GONE.draw(id), id)
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), quality: 88 })
    await page.close()
  }
  await browser.close()
} finally {
  mock.kill()
}
