// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A wall switch set up on its light, as design/switch-setup/ShowC.dc.html draws it (C, picked 22 November).

   Reported from a real house: a reset switch was added, the page said Added., and nothing else happened --
   no question about dimming, the other switch, or walking in, and no name to find it by afterward. Now the
   house tries each thing on the light and asks what was seen, and ends on the switch's settings. This
   fails on purpose if the order or the questions drift. */
import { expect, test as base } from '@playwright/test'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Every worker needs its own switches: start-over in a neighboring test used to
// remove the light between Done and opening its room, including across spec files.
const test = base.extend<object, { switchHub: string }>({
  // Playwright requires the fixture argument to be destructured.
  // eslint-disable-next-line no-empty-pattern
  switchHub: [async ({}, use) => {
    const mock = spawn(process.execPath, [fileURLToPath(new URL('../mock/brain.mjs', import.meta.url))], {
      env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
    })
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The isolated switch mock did not start')), 10_000)
        mock.once('error', e => { clearTimeout(timer); reject(e) })
        mock.once('exit', code => { clearTimeout(timer); reject(new Error(`The switch mock exited: ${code}`)) })
        mock.stdout.on('data', data => {
          const found = String(data).match(/http:\/\/localhost:\d+/)
          if (found) { clearTimeout(timer); resolve(found[0]) }
        })
      })
      await use(url)
    } finally { mock.kill() }
  }, { scope: 'worker' }],
  baseURL: async ({ switchHub }, use) => { await use(switchHub) },
})

test.beforeEach(async ({ page }) => { await page.request.post('/bridge/switches/start-over') })

test('a switch that joins is set up on its light, then named after its room', async ({ page }) => {
  const steps: string[] = []
  page.on('request', r => {
    const m = new URL(r.url()).pathname.match(/^\/bridge\/switches\/[0-9a-f]{4}\/([a-z]+)$/)
    if (m && r.method() === 'POST') steps.push(`${m[1]} ${r.postData() ?? ''}`.trim())
  })
  await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
  await page.goto('/?sheet=add')

  await page.getByRole('button', { name: /A switch on the wall/ }).click()
  await page.locator('.tap-waiting').getByRole('button', { name: 'Set up' }).click()     // the one a bridge already hears, among every way in (design/other-switch/)
  await page.getByRole('button', { name: 'That’s the one' }).click()

  await expect(page.getByText('Did a light come on?')).toBeVisible()
  await page.getByRole('button', { name: /Yes, a light came on/ }).click()

  await expect(page.getByText('What did it do?')).toBeVisible()
  await expect(page.getByText(/Going down… \d+%/)).toBeVisible()
  for (const answer of ['It got dimmer, smoothly, all the way down', 'It stayed bright, then went off near the end',
                        'It flickered or buzzed', 'I can’t see it from here'])
    await expect(page.getByRole('button', { name: new RegExp(answer) })).toBeVisible()
  await page.getByRole('button', { name: /It got dimmer, smoothly/ }).click()

  await expect(page.getByText('Is there another switch for this light?')).toBeVisible()
  await expect(page.getByText(/Heard: the switch at the top of the stairs/)).toBeVisible()
  let joined: () => void = () => {}
  await page.route('**/bridge/switches/*/pair', async route => {
    await new Promise<void>(go => { joined = go })
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Joining it to this light…')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next' })).toHaveCount(0)
  joined()

  await expect(page.getByText('Should it come on when someone walks in?')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()

  await expect(page.getByText('Which room is it in?')).toBeVisible()
  const room = page.locator('.press-rooms .chip-btn').first()
  const roomName = (await room.innerText()).trim()
  await room.click()
  await expect(page.locator('.sw-setup input')).toHaveValue(`${roomName} light`)
  await page.getByRole('button', { name: 'Next' }).click()

  await expect(page.getByText(`${roomName} light is set up.`)).toBeVisible()
  await expect(page.getByText('From the switch')).toBeVisible()
  await expect(page.getByText('Its bulbs can dim · you saw it')).toBeVisible()
  await expect(page.getByText('Last step: restart both switches')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Not now' })).toHaveCount(0)

  expect(steps.filter(s => !s.startsWith('show'))).toEqual([
    'light {"light":true}', 'dims {"dims":true,"alone":true}', 'dims {"dims":true,"found":true}', 'listen {}', 'pair {"with":"0021"}',
    // the room and name chosen on this screen go with it: the hub's own picture of the light catches up a moment later
    'walkin {"mode":"on_off","room":"living","name":"Living room light"}',
  ])
})

test('a switch that joined and was not finished is finished by Try again, not looked for again', async ({ page }) => {
  // Reported from a real house, four times running: the switch joined, finishing it failed, and Try again
  // went looking for a blinking switch that had stopped blinking the moment it joined.
  const asked: string[] = []
  page.on('request', r => { if (r.method() === 'POST' || r.url().includes('/bridge/nearby')) asked.push(new URL(r.url()).pathname) })
  await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
  await page.route('**/bridge/switches', async route => {
    const joined = await (await route.fetch()).json()
    await route.fulfill({ json: { state: 'failed', switch: joined.switch, retry: true, text: 'The bridge could not reach the wall switches.' } })
  })
  await page.goto('/?sheet=add')
  await page.getByRole('button', { name: /A switch on the wall/ }).click()
  await page.locator('.tap-waiting').getByRole('button', { name: 'Set up' }).click()     // the one a bridge already hears, among every way in (design/other-switch/)
  await page.getByRole('button', { name: 'That’s the one' }).click()

  // design/adding-wait/, B: it joined, so the heading says so, and the list shows the part it stopped at
  await expect(page.getByText('It joined, but it isn’t set up yet.')).toBeVisible()
  await expect(page.locator('.add-steps li.done')).toHaveText(['Found your switch', 'It joined the house'])
  await expect(page.locator('.add-steps li.stopped')).toContainText('Setting it up to work its light')
  await expect(page.locator('.add-steps li.stopped small')).toHaveText('The bridge could not reach the wall switches.')
  await expect(page.getByText(/Try again carries on from here/)).toBeVisible()
  const before = asked.length
  await page.getByRole('button', { name: 'Try again' }).click()

  await expect(page.getByText('Did a light come on?')).toBeVisible()
  const after = asked.slice(before)
  expect(after[0]).toMatch(/^\/bridge\/switches\/[0-9a-f]{4}\/finish$/)
  expect(after).not.toContain('/bridge/nearby')
  expect(after).not.toContain('/bridge/switches')
})

test('while a switch is added the screen ticks off each part as the house gets to it', async ({ page }) => {
  // design/adding-wait/StepsB.dc.html. The bar this replaces was drawn at 52% and never moved.
  let at: string | null = 'join', joined: () => void = () => {}
  await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
  await page.route('**/bridge/adding', route => route.fulfill({ json: { at, switch: null } }))
  await page.route('**/bridge/switches', async route => { await new Promise<void>(go => { joined = go }); await route.fallback() })
  await page.goto('/?sheet=add')
  await page.getByRole('button', { name: /A switch on the wall/ }).click()
  await page.locator('.tap-waiting').getByRole('button', { name: 'Set up' }).click()     // the one a bridge already hears, among every way in (design/other-switch/)
  await page.getByRole('button', { name: 'That’s the one' }).click()

  await expect(page.getByText('Adding it…')).toBeVisible()
  await expect(page.locator('.adding .bridge-bar')).toHaveCount(0)
  await expect(page.locator('.add-steps li')).toHaveText(['Found your switch', 'It joined the house', 'Setting it up to work its light', 'Finding its light'])
  await expect(page.locator('.add-steps li.live')).toHaveText('It joined the house')
  at = 'setup'
  await expect(page.locator('.add-steps li.live')).toHaveText('Setting it up to work its light')
  await expect(page.locator('.add-steps li.done')).toHaveCount(2)
  at = 'find'
  await expect(page.locator('.add-steps li.live')).toHaveText('Finding its light')
  joined()
  await expect(page.getByText('Did a light come on?')).toBeVisible()
})

test('a bulb that stays bright and then goes off is on and off only, and nobody is sent to the tab midway', async ({ page }) => {
  await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
  await page.goto('/?sheet=add')
  await page.getByRole('button', { name: /A switch on the wall/ }).click()
  await page.locator('.tap-waiting').getByRole('button', { name: 'Set up' }).click()     // the one a bridge already hears, among every way in (design/other-switch/)
  await page.getByRole('button', { name: 'That’s the one' }).click()
  await page.getByRole('button', { name: /Yes, a light came on/ }).click()

  await page.getByRole('button', { name: /It stayed bright, then went off near the end/ }).click()
  await expect(page.getByText('Restart the switch.')).toHaveCount(0)
  await expect(page.getByText('Is there another switch for this light?')).toBeVisible()
  await expect(page.getByText(/it stays on and off/)).toBeVisible()
})

test('a light that can dim can still be on and off only, chosen from the light itself', async ({ page }) => {
  await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
  await page.goto('/?sheet=add')
  await page.getByRole('button', { name: /A switch on the wall/ }).click()
  await page.locator('.tap-waiting').getByRole('button', { name: 'Set up' }).click()     // the one a bridge already hears, among every way in (design/other-switch/)
  await page.getByRole('button', { name: 'That’s the one' }).click()
  await page.getByRole('button', { name: /Yes, a light came on/ }).click()
  await page.getByRole('button', { name: /It got dimmer, smoothly/ }).click()
  await page.getByRole('button', { name: 'There isn’t another' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  const office = page.locator('.press-rooms .chip-btn', { hasText: 'Office' })
  await office.click()
  await page.locator('.sw-setup input').fill('Stair light')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Done' }).click()

  await page.goto('/?room=office')
  const card = page.locator('.tile').getByText('Stair light', { exact: true }).first()   // the room's own tile, not a chip on Home's rest card
  const box = (await card.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up()
  await expect(page.locator('.pane-switch')).toContainText('Wall switch · dims · comes on when someone walks in')

  await page.locator('.pane-switch').getByRole('button', { name: 'Change' }).click()
  await expect(page.getByText('How the switch for this light is set up.')).toBeVisible()
  await expect(page.getByText('Its bulbs can dim · you saw it')).toBeVisible()

  // Refused: the choice goes back and the reason stays in the row (design/switch-setup/ChooseA-refused).
  await page.route('**/bridge/switches/*/dims', route => route.fulfill({ json: { state: 'failed', text: 'The switch didn’t take that. Try again.' } }))
  await page.getByRole('button', { name: 'On and off only' }).click()
  await expect(page.locator('.sw-refused')).toHaveText('The switch didn’t take that. Try again.')
  await expect(page.getByRole('button', { name: 'Dim', exact: true })).toHaveClass(/\bon\b/)
  await page.unroute('**/bridge/switches/*/dims')

  // On its way: the choice moves at once and breathes, the row says so, and the other answer can't be tapped.
  let landed: () => void = () => {}
  await page.route('**/bridge/switches/*/dims', async route => { await new Promise<void>(go => { landed = go }); await route.fallback() })
  await page.getByRole('button', { name: 'On and off only' }).click()
  await expect(page.locator('.sw-k .sw-going')).toHaveText('Setting the switch…')
  await expect(page.getByRole('button', { name: 'On and off only' })).toHaveClass(/sw-going/)
  await expect(page.getByRole('button', { name: 'Dim', exact: true })).toBeDisabled()
  landed()
  await expect(page.getByText('Then restart the switch')).toBeVisible()
  await expect(page.getByText('Its bulbs can dim · you saw it')).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.pane-switch')).toContainText('Wall switch · on and off only')
})

/* Two switches for one light, both freshly started over, set up from whichever end somebody happens to start at
   (design/switch-setup/, two switches for one light, B, from either end), and a room made on the way
   (room, A). The other switch is added from inside the step, and never left half set up. */
async function startAt(page: import('@playwright/test').Page, light: boolean) {
  const calls: string[] = []
  page.on('request', r => {
    const m = new URL(r.url()).pathname.match(/^\/bridge\/switches\/([0-9a-f]{4})\/([a-z]+)$/)
    if (m && r.method() === 'POST' && !['show', 'listen'].includes(m[2])) calls.push(`${m[1]} ${m[2]} ${r.postData() ?? ''}`.trim())
  })
  await page.route('**/bridge', route => route.fulfill({ json: { state: 'none', bridges: 1, waiting: 1 } }))
  // nobody presses anything (answered, not held open: a held request ties up one of the browser's few connections)
  await page.route('**/bridge/switches/*/listen', route => setTimeout(() => route.fulfill({ json: { heard: null } }), 300))
  await page.goto('/?sheet=add')
  await page.getByRole('button', { name: /A switch on the wall/ }).click()
  await page.locator('.tap-waiting').getByRole('button', { name: 'Set up' }).click()     // the one a bridge already hears, among every way in (design/other-switch/)
  await page.getByRole('button', { name: 'That’s the one' }).click()
  await page.getByRole('button', { name: light ? /Yes, a light came on/ : /No, nothing came on/ }).click()
  return calls
}

async function addTheOtherHere(page: import('@playwright/test').Page, label: RegExp) {
  await page.getByRole('button', { name: label }).click()
  await expect(page.getByText('Start the other switch over.')).toBeVisible()
  await page.getByRole('button', { name: 'That’s the one' }).click()
}

async function inANewRoom(page: import('@playwright/test').Page) {
  await expect(page.getByText('Which room is it in?')).toBeVisible()
  await page.getByRole('button', { name: 'New room' }).click()
  await page.getByLabel('The new room’s name').fill('Stairway')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('.press-rooms .chip-btn.on')).toHaveText('Stairway')
  await expect(page.locator('.sw-setup input.input')).toHaveValue('Stairway light')
  await page.getByRole('button', { name: 'Next' }).click()
}

test('started at the switch with the light, the other end is added from inside the step and joins paired', async ({ page }) => {
  const calls = await startAt(page, true)
  await page.getByRole('button', { name: /It got dimmer, smoothly/ }).click()
  await expect(page.getByText('If the other one is already on the house, go and press it.')).toBeVisible()
  await addTheOtherHere(page, /There is, but it isn’t added yet/)
  await expect(page.getByText('Two switches work this light now.')).toBeVisible()
  await expect(page.getByText('one other, just added')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Should it come on when someone walks in?')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await inANewRoom(page)
  await expect(page.getByText('Stairway light is set up.')).toBeVisible()
  await expect(page.getByText('Added with this one')).toBeVisible()
  expect(calls).toContain('0021 light {"light":false}')
  expect(calls).toContain('0020 pair {"with":"0021"}')

  // design/switch-pair/, B: the two are one light in its room, and its own screen lists both switches
  await page.getByRole('button', { name: 'Done' }).click()
  await page.goto('/?room=stairway')
  await expect(page.locator('.tile.light')).toHaveCount(1)
  await page.goto('/?room=unassigned')
  await expect(page.getByText(/Brilliant switch|Wall switch 0021/)).toHaveCount(0)
  await page.goto('/?room=stairway')
  const box = (await page.locator('.tile.light').boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up()
  await expect(page.locator('.pane-pair-name')).toHaveText(['Switch with the light', 'Other switch'])
  await expect(page.locator('.pane-pair-saw')).toHaveText(['Sees someone now', /^Last saw someone /])
  await expect(page.locator('.pane-switch')).not.toContainText('Wall switch')
  await page.getByRole('button', { name: 'Name Other switch' }).click()
  await page.getByLabel('What this switch is called').fill('Top of the stairs')
  await page.keyboard.press('Enter')
  await expect(page.locator('.pane-pair-name')).toHaveText(['Switch with the light', 'Top of the stairs'])
})

test('started at the far end, the switch added second has the light, and the light is set up from it', async ({ page }) => {
  const calls = await startAt(page, false)
  await expect(page.getByText('Which switch has the light?')).toBeVisible()
  await addTheOtherHere(page, /It isn’t added yet/)
  await expect(page.getByText('What did it do?')).toBeVisible()
  await expect(page.getByText('the switch just added has the light')).toBeVisible()
  await page.getByRole('button', { name: /It got dimmer, smoothly/ }).click()
  await expect(page.getByText('Should it come on when someone walks in?')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await inANewRoom(page)
  await expect(page.getByText('Stairway light is set up.')).toBeVisible()
  await expect(page.getByText('Its bulbs can dim · you saw it')).toBeVisible()
  expect(calls).toContain('0021 light {"light":true}')
  expect(calls).toContain('0020 pair {"with":"0021"}')
  expect(calls).toContain('0021 walkin {"mode":"on_off","room":"stairway","name":"Stairway light"}')
})
