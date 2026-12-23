/* The boards for design/camera-refused/: the built panel on the mock house at a phone's size, on the step that reads a
   switch's code with the camera refused, and each board's middle put in by design/camera-refused/boards.js, so the
   drawing is the panel's own CSS. `npm run build`, then `node mock/camera-refused-shots.mjs`.
   Writes design/camera-refused/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(HERE, '..', '..', 'design', 'camera-refused')
const OUT = path.join(DIR, 'shots')
const PORT = process.env.PORT || '8479'
const BASE = `http://localhost:${PORT}`
const DRAW = readFileSync(path.join(DIR, 'boards.js'), 'utf8')
const BOARDS = ['today', 'a', 'b', 'c', 'c-missed']

mkdirSync(OUT, { recursive: true })
const mock = spawn(process.execPath, [path.join(HERE, 'brain.mjs')], { env: { ...process.env, PORT, NAMES: 'plain' }, stdio: 'ignore' })
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) break } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const browser = await chromium.launch()
  for (const id of BOARDS) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Chicago', locale: 'en-US' })
    await page.addInitScript(DRAW)
    await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('refused', 'NotAllowedError') } })
    await page.goto(`${BASE}/?add=switch&at=13:00&wx=sunny&shade=light`, { waitUntil: 'networkidle' })
    await page.waitForSelector('.handoff')
    await page.waitForTimeout(1200)
    await page.evaluate((id) => window.REFUSED.draw(id), id)
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), quality: 88 })
    await page.close()
  }
  await browser.close()
} finally {
  mock.kill()
}
