// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A wall switch from another maker: its way in, a used one being freed, and one being removed.
 * design/other-switch/, A on both pages, and the last board.
 *
 * The mock house has no radio a switch like this talks on, so each test gives it one and plays the
 * hub's side of the conversation: what the pairing session answers, in the order a real one does.
 * The words are held to the boards by tests/adding.test.ts; this holds the order of the screens, and
 * that the hub is asked to free a switch only once the first try has heard nothing.
 */
import { expect, test, type Page } from '@playwright/test'

const ADD = '/?sheet=add&at=19:40'

async function aRadio(page: Page) {
  await page.route('**/setup/status', async route => {
    const r = await route.fetch(); const s = await r.json()
    for (const d of s.drivers ?? []) d.state = d.id === 'zwave' ? 'ready' : d.id === 'zigbee' ? 'off' : d.state
    await route.fulfill({ response: r, json: s })
  })
}

/* The hub's pairing session, as a script: what it says next each time it is asked. */
async function session(page: Page, script: { listen?: object[]; free?: object[] }) {
  const asked: string[] = []
  let now: object = { state: 'idle' }, queue: object[] = []
  const start = (q: object[] | undefined, first: object) => { queue = [...(q ?? [])]; now = first }
  await page.route('**/pair/free', route => { asked.push('free'); start(script.free, { state: 'freeing', seconds_left: 60 }); return route.fulfill({ json: now }) })
  await page.route('**/pair', route => {
    const m = route.request().method()
    if (m === 'POST') { asked.push('listen'); start(script.listen, { state: 'listening', seconds_left: 240 }) }
    else if (m === 'DELETE') { asked.push('stop'); now = { state: 'closed', text: 'Stopped.' } }
    else if (queue.length) now = queue.shift()!
    return route.fulfill({ json: now })
  })
  return asked
}

test('a switch on the wall is one row in a house with a radio and no bridge, and it asks for three taps', async ({ page }) => {
  await aRadio(page)
  await session(page, {})
  await page.goto(ADD, { waitUntil: 'networkidle' })
  const row = page.locator('.way', { hasText: 'A switch on the wall' })
  await expect(row).toBeVisible()
  await expect(page.locator('.way').first()).toContainText('A switch on the wall')
  await row.click()
  await expect(page.locator('.flow-title')).toHaveText('Go and tap the switch')
  await expect(page.locator('.flow-desc')).toContainText('Tap the top of it three times, quickly.')
  await expect(page.locator('.tap-stage svg')).toBeVisible()
  await expect(page.locator('.tap-said')).toContainText('Listening for it…')
  await expect(page.locator('.tap-waiting')).toHaveCount(0)        // no bridge, so nothing can already be waiting
})

test('a first try that hears nothing changes the sentence, frees the switch, then adds it', async ({ page }) => {
  await page.clock.install()
  await aRadio(page)
  const asked = await session(page, { free: [{ state: 'freeing' }, { state: 'freed', text: 'It has let go of where it was.' }] })
  await page.goto(ADD, { waitUntil: 'networkidle' })
  await page.locator('.way', { hasText: 'A switch on the wall' }).click()
  await expect(page.locator('.flow-title')).toHaveText('Go and tap the switch')
  expect(asked).toEqual(['listen'])                                 // the hub is not freeing anything yet

  await page.clock.runFor(33_000)
  await expect(page.locator('.flow-title')).toHaveText('Still nothing. Tap it again.')
  await expect(page.locator('.flow-desc')).toContainText('the house tells it to let go')
  expect(asked).toEqual(['listen', 'free'])

  await page.clock.runFor(4_000)
  await expect(page.locator('.flow-title')).toHaveText('It has let go.')
  await expect(page.locator('.flow-title .done-icon')).toBeVisible()
  await expect(page.locator('.flow-desc')).toContainText('Tap it three times once more to add it to this house.')
  expect(asked).toEqual(['listen', 'free', 'listen'])
})

test('one of this house’s own that answered by mistake is told it goes back', async ({ page }) => {
  await page.clock.install()
  await aRadio(page)
  const mine = 'That was Porch light, which was already in this house. Tap it three times once more and it goes back where it was.'
  await session(page, { free: [{ state: 'freed', ours: true, text: mine }] })
  await page.goto(ADD, { waitUntil: 'networkidle' })
  await page.locator('.way', { hasText: 'A switch on the wall' }).click()
  await page.clock.runFor(36_000)
  await expect(page.locator('.flow-desc')).toHaveText(mine)
})

test('taps that are never heard end on the hub’s own sentence, with a way to try again', async ({ page }) => {
  await page.clock.install()
  await aRadio(page)
  const unheard = 'The house did not hear it. Tap the top of the switch three times, quickly; some want one press or a small button, and the leaflet in its box says.'
  await session(page, { free: [{ state: 'closed', text: unheard }] })
  await page.goto(ADD, { waitUntil: 'networkidle' })
  await page.locator('.way', { hasText: 'A switch on the wall' }).click()
  await page.clock.runFor(36_000)
  await expect(page.locator('.flow-title')).toHaveText('It wasn’t added.')
  await expect(page.locator('.flow-desc:visible')).toHaveText(unheard)
  await expect(page.locator('.flow-actions .button').first()).toHaveText('Try again')
})

test('removing one that has to be told waits for the taps, and says it left free', async ({ page }) => {
  let state = 'leaving'
  await page.route('**/pair', route => route.fulfill({ json: { state, text: state === 'left' ? 'Backyard cam is gone from the house and free to be set up again.' : '' } }))
  await page.route('**/devices/*', route => route.request().method() === 'DELETE' ? route.fulfill({ json: { ok: true, tell: true } }) : route.fallback())
  await page.goto('/?sheet=things&at=19:40', { waitUntil: 'networkidle' })
  const row = page.locator('.page-things .things-rows li', { hasText: 'Backyard cam' }).first()
  await row.locator('.button').click()
  await row.locator('.things-ask .button.warn').click()
  const ask = row.locator('.things-ask')
  await expect(ask).toContainText('Tap the switch three times.')
  await expect(ask).toContainText('Waiting for the taps…')
  await expect(ask.locator('.button')).toHaveText('It is broken, or already off the wall')
  await expect(row.locator('.things-why')).toHaveCount(0)            // not removed until it has heard
  state = 'left'
  await expect(row.locator('.things-why')).toHaveText('Removed', { timeout: 6000 })
})
