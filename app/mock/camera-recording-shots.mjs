/* The pictures behind design/camera-recording/: the built panel on the mock house (NAMES=plain, 1:00 PM, sunny) on the
   Cameras tab and in the camera's full screen, at the wall's and the phone's sizes. The `bare` shots hide the stage's
   contents so a board can draw its direction into the panel's own frame. `npm run build`, then
   `node mock/camera-recording-shots.mjs`. Writes design/camera-recording/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(HERE, '..', '..', 'design', 'camera-recording', 'shots')
const PORT = process.env.PORT || '8481'
const BASE = `http://localhost:${PORT}`
const WALL = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 }
const BARE = '.cameras-all, .cameras .stage-head { visibility: hidden !important }'

mkdirSync(OUT, { recursive: true })
const mock = spawn(process.execPath, [path.join(HERE, 'brain.mjs')], { env: { ...process.env, PORT, NAMES: 'plain' }, stdio: 'ignore' })
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) break } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const browser = await chromium.launch()
  async function shot(name, size, act, url = '/?at=13:00&wx=sunny') {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: size === PHONE ? 2 : 1, timezoneId: 'America/Chicago', locale: 'en-US' })
    await page.goto(BASE + url, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    await act(page)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: path.join(OUT, `${name}.jpg`), quality: 88 })
    await page.close()
    console.log(name)
  }
  const cameras = async (p) => { await p.getByRole('button', { name: /^Cameras$/ }).first().click() }
  const viewer = async (p) => { await cameras(p); await p.waitForTimeout(900); await p.getByRole('button', { name: /Open Doorbell camera/ }).click() }
  await shot('wall-cameras', WALL, cameras)
  await shot('wall-cameras-bare', WALL, async (p) => { await cameras(p); await p.addStyleTag({ content: BARE }) })
  await shot('wall-viewer', WALL, viewer)
  await shot('wall-happened', WALL, async () => {}, '/?at=13:00&wx=sunny&sheet=happened')
  await shot('wall-happened-bare', WALL, async (p) => { await p.addStyleTag({ content: '.house-page .page > * { visibility: hidden !important }' }) }, '/?at=13:00&wx=sunny&sheet=happened')
  /* B's line from C: the first row of While you were out says what the cameras saw and opens the Cameras tab. Drawn
     into the shipped list with its own row's markup, so every size is the page's. */
  await shot('wall-happened-line', WALL, async (p) => {
    await p.evaluate(() => {
      const list = document.querySelector('.happened-over')
      const row = list.firstElementChild.cloneNode(true)
      row.querySelector('.recent-icon').innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5a2 2 0 0 1 2-2h1.6l1.2-1.8h6.4l1.2 1.8H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.6" r="3.2"/></svg>'
      row.querySelector('.recent-text').textContent = 'The cameras saw something 8 times, last at 12:42pm.'
      const when = row.querySelector('.recent-when')
      when.innerHTML = 'See them <span style="display:inline-block;transform:translateY(1px)">›</span>'
      when.style.color = 'var(--lamp-text)'
      list.prepend(row)
    })
  }, '/?at=13:00&wx=sunny&sheet=happened')
  await shot('phone-cameras-bare', PHONE, async (p) => { await cameras(p); await p.addStyleTag({ content: BARE }) })
  await browser.close()
} finally {
  mock.kill()
}
