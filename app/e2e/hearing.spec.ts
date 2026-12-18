// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/* The hub's ear, with a real microphone path: Chromium is handed a sound file as its microphone, so the
   page really opens it, really decides when the sentence is over, and really sends a recording. What
   the hub makes of the recording is its own test (brain/tests/test_ear.py); here it answers a sentence.

   The sound is made here rather than kept in the tree: a second of something voice-shaped -- a pitch
   that wanders, syllables that come and go -- because the browser's noise suppression removes a
   steady tone, and then six seconds of nothing. */
const MIC = path.join(os.tmpdir(), `elyir-mic-${process.pid}.wav`)
const RATE = 48000, LEAD = 0.6, SPEECH = 1.1, AFTER = 6
{
  const n = Math.round(RATE * (LEAD + SPEECH + AFTER)), buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34)
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40)
  let phase = 0
  for (let i = 0; i < Math.round(RATE * SPEECH); i++) {
    const t = i / RATE
    phase += (2 * Math.PI * (140 + 40 * Math.sin(2 * Math.PI * 2.3 * t))) / RATE
    const syllable = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t)
    const v = syllable * (0.5 * Math.sin(phase) + 0.3 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase) + 0.1 * Math.sin(5 * phase))
    buf.writeInt16LE(Math.round(v * 0.5 * 32767), 44 + (Math.round(RATE * LEAD) + i) * 2)
  }
  fs.writeFileSync(MIC, buf)
}
test.afterAll(() => { try { fs.unlinkSync(MIC) } catch {} })

test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${MIC}%noloop`] },
})

const WALL = '/?face=glass&layout=wall&nav=top&at=19:40'
const tapTheOrb = (page: Page) =>
  page.evaluate(() => { document.querySelector('.say-box')!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })

/** A hub that says it hears, answering every recording with one sentence. */
async function aHubThatHears(page: Page, said: string) {
  const sent: Buffer[] = []
  await page.route('**/home', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), hears: true } })
  })
  await page.route('**/say/audio', async (route) => {
    sent.push(route.request().postDataBuffer()!)
    await route.fulfill({ json: { said } })
  })
  await page.goto(WALL, { waitUntil: 'networkidle' })
  await expect(page.locator('.say-box')).toBeVisible()
  return sent
}

test('a tap on the orb listens, and the sentence runs when the person stops talking', async ({ page }) => {
  const sent = await aHubThatHears(page, 'Kitchen lights off.')
  const asked = page.waitForRequest((r) => r.url().endsWith('/say') && r.method() === 'POST')
  await tapTheOrb(page)
  await expect(page.locator('.say')).toHaveClass(/listening/)
  await expect(page.locator('.say-hint')).toHaveText('Listening…')

  expect((await asked).postDataJSON()).toMatchObject({ text: 'Kitchen lights off.', spoken: true })
  await expect(page.locator('.say')).not.toHaveClass(/listening/)
  await expect(page.getByText('Kitchen lights off.').first()).toBeVisible()

  /* one recording, shaped the way the hub's speech model takes it: 16 kHz, one channel, 16-bit, and
     about as long as what was said -- not the silence before it or the six seconds after */
  expect(sent).toHaveLength(1)
  const wav = sent[0]
  expect([wav.toString('latin1', 0, 4), wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)]).toEqual(['RIFF', 1, 16000, 16])
  const seconds = (wav.length - 44) / 32000
  expect(seconds).toBeGreaterThan(0.8)
  expect(seconds).toBeLessThan(2.2)
})

test('a second tap stops it, and nothing is sent', async ({ page }) => {
  const sent = await aHubThatHears(page, 'Kitchen lights off.')
  await tapTheOrb(page)
  await expect(page.locator('.say')).toHaveClass(/listening/)
  await page.waitForTimeout(300)
  await tapTheOrb(page)
  await expect(page.locator('.say')).not.toHaveClass(/listening/)
  await page.waitForTimeout(3500)
  expect(sent).toHaveLength(0)
})

test('a recording the hub made nothing of says so, where every answer appears', async ({ page }) => {
  await aHubThatHears(page, '')
  await tapTheOrb(page)
  await expect(page.getByText("Didn't catch that.")).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.say')).not.toHaveClass(/listening/)
})
