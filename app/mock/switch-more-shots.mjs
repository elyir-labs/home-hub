/* The boards for design/switch-more/: the built panel on the mock house at the wall's size, on a light two switches
   work and on the steps of setting a switch up that ask about another, each board's change put in by
   design/switch-more/boards.js. `npm run build`, then `node mock/switch-more-shots.mjs`. Writes design/switch-more/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(HERE, '..', '..', 'design', 'switch-more')
const OUT = path.join(DIR, 'shots')
const PORT = process.env.PORT || '8485'
const BASE = `http://localhost:${PORT}`
const DRAW = readFileSync(path.join(DIR, 'boards.js'), 'utf8')
const NOW = Date.now() / 1000
const PAIR = { switch: '0020', light: true, dims: true, can_dim: true, partner: '0021', walkin: 'on_off', finished: true, switches: [
  { switch: '0020', light: true, name: 'By the fridge', sees: 'now', since: NOW - 40 },
  { switch: '0021', light: false, name: 'By the dining room', sees: 'before', since: NOW - 1500 }] }

const SCENES = {
  async light(page) {
    await page.route('**/devices/k1/switch', (r) => r.fulfill({ json: PAIR }))
    await page.goto(`${BASE}/?room=kitchen&at=20:30&wx=clear`, { waitUntil: 'networkidle' })
    const box = await page.locator('.tile.light').first().boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + 40); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up()
    await page.waitForSelector('.pane-pair-row')
  },
  async another(page) {
    await page.route('**/bridge/switches/0020', (r) => r.request().method() === 'GET' ? r.fulfill({ json: { ...PAIR, device_id: 'k1', name: 'Kitchen lights' } }) : r.fallback())
    await page.route('**/bridge/switches/0020/pair', (r) => r.fulfill({ json: { state: 'done', restart: false, count: 3 } }))
    await SCENES.light(page)
    await page.getByRole('button', { name: 'Add another switch' }).click()
    await page.getByRole('button', { name: 'That’s the one' }).waitFor()
  },
  async anotherJoined(page) {
    await SCENES.another(page)
    await page.getByRole('button', { name: 'That’s the one' }).click()
    await page.getByText('Three switches work this light now.').waitFor()
  },
  async setup(page, light) {
    await page.route('**/bridge/switches/*/listen', (r) => setTimeout(() => r.fulfill({ json: { heard: null } }), 300))
    await page.goto(`${BASE}/?sheet=add&at=20:30&wx=clear`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /A switch on the wall/ }).click()
    await page.getByRole('button', { name: 'That’s the one' }).click()
    await page.getByRole('button', { name: light ? /Yes, a light came on/ : /No, nothing came on/ }).click()
  },
  async joined(page) {
    await SCENES.setup(page, true)
    await page.getByRole('button', { name: /It got dimmer, smoothly/ }).click()
    await page.getByRole('button', { name: /There is, but it isn’t added yet/ }).click()
    await page.getByRole('button', { name: 'That’s the one' }).click()
    await page.getByText('Two switches work this light now.').waitFor()
  },
  async far(page) { await SCENES.setup(page, false); await page.getByText('Which switch has the light?').waitFor(); await page.getByText('Nothing was pressed.').waitFor() },
}
const BOARDS = [['today-light', 'light'], ['today-setup', 'joined'], ['a-light', 'light'], ['a-add', 'another'], ['a-joined', 'anotherJoined'], ['a-done', 'light'],
                ['b-setup', 'joined'], ['b-setup-3', 'joined'], ['c-pick', 'far']]

mkdirSync(OUT, { recursive: true })
const mock = spawn(process.execPath, [path.join(HERE, 'brain.mjs')], { env: { ...process.env, PORT, NAMES: 'plain' }, stdio: 'ignore' })
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) break } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const browser = await chromium.launch()
  for (const [id, scene] of BOARDS) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, timezoneId: 'America/Chicago', locale: 'en-US' })
    await page.addInitScript(DRAW)
    await page.route('**/bridge', (r) => r.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
    await page.request.post(`${BASE}/bridge/switches/start-over`)
    await SCENES[scene](page)
    await page.waitForTimeout(900)
    await page.evaluate((id) => window.MORE.draw(id), id)
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), quality: 88 })
    await page.close()
  }
  await browser.close()
} finally {
  mock.kill()
}
