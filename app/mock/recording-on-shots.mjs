/* The pictures behind design/recording-on/: the built panel on the mock house (NAMES=plain, 1:00 PM, sunny) on a Hub
   Plus that keeps no recordings yet (RECORDING=0). The hub's page and Home's band are shot with a row or a line drawn
   into the shipped markup, so every size is the page's own. `npm run build`, then `node mock/recording-on-shots.mjs`.
   Writes design/recording-on/shots/. */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = process.env.OUT || path.join(HERE, '..', '..', 'design', 'recording-on', 'shots')
const PORT = process.env.PORT || '8482'
const BASE = `http://localhost:${PORT}`
const WALL = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 }
const BARE = '.cameras-all, .cameras .stage-head { visibility: hidden !important }'

/* A row of The hub, cloned from Light switches so it carries the page's own sizes, placed after Updates. */
function hubRow([key, line, sub, button]) {
  const rows = [...document.querySelectorAll('.hub-rows > li')]
  const after = rows.find((li) => li.querySelector('.hub-k')?.textContent === 'Updates')
  const row = document.querySelector('.hub-rows > li.hub-switches').cloneNode(true)
  row.classList.remove('hub-switches')
  row.querySelector('.hub-k').textContent = key
  row.querySelector('.hub-v').innerHTML = `${line}<span class="hub-sub line">${sub}</span>`
  row.querySelector('button').textContent = button
  after.after(row)
}

mkdirSync(OUT, { recursive: true })
const mock = spawn(process.execPath, [path.join(HERE, 'brain.mjs')], { env: { ...process.env, PORT, NAMES: 'plain', RECORDING: '0' }, stdio: 'ignore' })
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) break } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const browser = await chromium.launch()
  async function shot(name, act, url = '/?at=13:00&wx=sunny', size = WALL) {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: size === PHONE ? 2 : 1, timezoneId: 'America/Chicago', locale: 'en-US' })
    await page.goto(BASE + url, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    await act(page)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: path.join(OUT, `${name}.jpg`), quality: 88 })
    await page.close()
    console.log(name)
  }
  const cameras = (p) => p.getByRole('button', { name: /^Cameras$/ }).first().click()
  await shot('wall-cameras', cameras)
  await shot('wall-cameras-bare', async (p) => { await cameras(p); await p.addStyleTag({ content: BARE }) })
  await shot('phone-cameras-bare', async (p) => { await cameras(p); await p.addStyleTag({ content: BARE }) }, undefined, PHONE)
  await shot('wall-hub', async () => {}, '/?at=13:00&wx=sunny&sheet=hub')
  await shot('wall-hub-bare', (p) => p.addStyleTag({ content: '.house-page .page > *, .house-head .display { visibility: hidden !important }' }), '/?at=13:00&wx=sunny&sheet=hub')
  await shot('wall-hub-off', (p) => p.evaluate(hubRow, ['Cameras', 'Not recording',
    'Plug a USB drive into the hub to save clips when a camera sees a person, car or animal.', 'Set up']), '/?at=13:00&wx=sunny&sheet=hub')
  await shot('wall-hub-on', (p) => p.evaluate(hubRow, ['Cameras', 'Recording 3 cameras',
    'Clips kept for 2 weeks on SanDisk Extreme · 912 GB free. Side gate can’t be recorded.', 'Change']),
    '/?at=13:00&wx=sunny&sheet=hub')
  await shot('wall-home-drive', (p) => p.evaluate(() => {
    const line = document.querySelector('.nudge')
    line.querySelector('.nudge-title').textContent = 'SanDisk Extreme · Plugged in'
    line.querySelector('.nudge-sub').textContent = 'Use it to save camera recordings.'
    line.querySelector('.nudge-icon').innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="9" width="10" height="12" rx="2"/><path d="M9 9V4h6v5M10.5 6h0M13.5 6h0"/></svg>'
  }))
  await browser.close()
} finally {
  mock.kill()
}
