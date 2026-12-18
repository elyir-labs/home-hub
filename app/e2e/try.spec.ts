// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The pretend house (src/try.ts, hub.elyir.com/try): the panel with the mock house running inside the page.
 *
 * Served here the way the site serves it -- app/dist-try as plain files under /try/ (npm run build:try), on a port of
 * its own -- with no mock brain anywhere behind it, so anything that only works because :8399 is running fails here.
 * Every request the page sends over the network is watched, and the only ones allowed to fail are the ones the
 * pretend house says it cannot answer. */
import { expect, test, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

test.describe.configure({ mode: 'serial' })

const SITE = 'http://localhost:5180'
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist-try')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }

let server: Server
test.beforeAll(async () => {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('npm run build:try first')
  server = createServer((req, res) => {
    const path = new URL(req.url || '/', 'http://x').pathname
    if (!path.startsWith('/try/')) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not the site') }
    const file = join(DIST, path.slice('/try/'.length))
    const real = existsSync(file) && statSync(file).isFile() ? file : join(DIST, 'index.html')
    res.writeHead(200, { 'Content-Type': TYPES[extname(real)] ?? 'application/octet-stream' })
    res.end(readFileSync(real))
  })
  await new Promise<void>(r => server.listen(5180, r))
})
test.afterAll(() => server?.close())

/* Routes the hub has and the mock never did, where the panel already takes a 404 well: /alive is still an answer
   (reach.ts), and /strip is no strip being set up (store.ts). */
const UNANSWERED_OK = ['GET /alive', 'GET /strip']

function watch(page: Page) {
  const broken: string[] = [], unanswered: string[] = []
  page.on('requestfailed', r => broken.push(`${r.failure()?.errorText} ${r.url()}`))
  page.on('response', r => { if (r.status() >= 400) broken.push(`${r.status()} ${r.url()}`) })
  page.on('console', m => {
    const said = m.text().match(/^the pretend house has no answer for (.+)$/)
    if (said && !UNANSWERED_OK.includes(said[1])) unanswered.push(said[1])
  })
  page.on('pageerror', e => broken.push(`page error: ${e.message}`))
  page.on('request', r => { if (!r.url().startsWith(`${SITE}/try/`) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) broken.push(`left the page's folder: ${r.url()}`) })
  return { broken, unanswered }
}

const lamp = (page: Page) => page.locator('.tile.light', { has: page.locator('text=Reading lamp') }).first()
const houseSays = (page: Page, id: string) => page.evaluate(async (id) => {
  const home = await (await fetch('/home')).json()
  return home.rooms.flatMap((r: { devices: { id: string; state: string }[] }) => r.devices).find((d: { id: string }) => d.id === id)?.state
}, id)

test('the pretend house: rooms from the page itself, a tap that stays, a still, and a reload that puts it back', async ({ page }) => {
  const seen = watch(page)
  await page.goto(`${SITE}/try/?at=20:10&wx=cloudy`, { waitUntil: 'networkidle' })
  await expect(page.getByText('Connected'), 'the stream is the house in the page').toBeVisible()
  await expect(page.getByText('Set a passcode'), 'a house in use has its code; a visitor is not told to go and set one').toHaveCount(0)
  // its own card, or a line on the card that lists the rest when the row is full (design/polish/, Nothing cut off)
  await expect(page.locator('.wall-stage .bento').getByText('Ceiling light', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Rooms', exact: true }).click()
  for (const room of ['Living room', 'Kitchen', 'Office', 'Backyard']) await expect(page.locator('main').getByText(room, { exact: true }).first()).toBeVisible()

  await page.goto(`${SITE}/try/?room=living&at=20:10&wx=cloudy`, { waitUntil: 'networkidle' })
  await expect(lamp(page)).toBeVisible()
  await expect(lamp(page)).not.toHaveClass(/\bon\b/)
  expect(await houseSays(page, 'l3')).toBe('off')
  await lamp(page).click()
  await expect(lamp(page)).toHaveClass(/\bon\b/)
  await expect.poll(() => houseSays(page, 'l3'), { message: 'the house kept the tap' }).toBe('on')
  await page.waitForTimeout(6000)                  // past the panel's own wait for the house to confirm (store.ts, perform)
  await expect(lamp(page), 'and the card still says so once nothing is guessed').toHaveClass(/\bon\b/)
  /* a change the panel did not make and so cannot have guessed: it can only arrive on the stream */
  const floor = page.locator('.tile.light', { has: page.locator('text=Floor lamp') }).first()
  await expect(floor).toHaveClass(/\bon\b/)
  await page.evaluate(() => fetch('/devices/l2/off', { method: 'POST' }))
  await expect(floor).not.toHaveClass(/\bon\b/)

  await page.goto(`${SITE}/try/?page=cameras&at=20:10&wx=cloudy`, { waitUntil: 'networkidle' })
  await expect.poll(() => page.locator('img[src^="blob:"]').count(), { message: 'a camera still, from the house in the page' }).toBeGreaterThan(0)

  await page.goto(`${SITE}/try/?room=living&at=20:10&wx=cloudy`, { waitUntil: 'networkidle' })
  expect(await houseSays(page, 'l3'), 'a new page is a new house').toBe('off')
  await expect(lamp(page)).not.toHaveClass(/\bon\b/)

  expect(seen.broken, 'nothing the page asked the network for failed').toEqual([])
  expect(seen.unanswered, 'nothing the panel asked the house for went unanswered').toEqual([])
})

test("the pretend house names nobody else's show or brand", async ({ page }) => {
  await page.goto(`${SITE}/try/?at=20:10&wx=cloudy`, { waitUntil: 'networkidle' })
  const said = await page.evaluate(async () => {
    const paths = ['/home', '/things', '/accounts', '/discovered', '/catalog', '/health', '/glance', '/happened/changes', '/setup/status']
    return (await Promise.all(paths.map(p => fetch(p).then(r => r.text())))).join('\n') + document.body.innerText
  })
  for (const name of ['The Bear', 'Disney', 'Philips', 'Hue', 'Sonos', 'Chromecast', 'Miles Davis', 'Nest', 'Google', 'Ring', 'TP-Link', 'Samsung', 'Hunter', 'IKEA', 'Tesla'])
    expect(said, name).not.toContain(name)
})

test('the pretend house answers the widget as a house does, and a routine run there shows in it', async ({ page }) => {
  await page.goto(`${SITE}/try/?at=20:10&wx=cloudy`, { waitUntil: 'networkidle' })
  const [before, after] = await page.evaluate(async () => {
    const glance = () => fetch('/glance').then(r => r.json())
    const was = await glance()
    await fetch('/home/intent/away', { method: 'POST', body: '{}' })
    return [was, await glance()]
  })
  expect(Object.keys(before).sort()).toEqual(['at', 'count', 'name', 'needs', 'said', 'sky', 'temp'])
  expect(before.said).toEqual(['On in 5 rooms', '2 people home'])
  expect(before.temp).toBe('78°')
  expect(after.said[0], 'Everything off reached the rooms it can').not.toBe(before.said[0])
})

test('on a page of its own the pretend house says what it is and leads back to the site, and fits the screen under that', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${SITE}/try/`)
  const back = page.getByRole('link', { name: 'Back to the site' })
  await expect(back).toBeVisible()
  await expect(back).toHaveAttribute('href', '/')
  await expect(page.locator('.try-bar')).toContainText('A pretend house')
  const shell = (await page.locator('.shell').boundingBox())!
  expect(shell.y, 'the panel starts under the bar').toBe(44)
  expect(shell.y + shell.height, 'and ends at the foot of the screen').toBeCloseTo(844, 0)
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight), 'nothing to scroll past the panel').toBeLessThanOrEqual(844)
})

test("inside the site's frame on a computer the pretend house has no bar of its own", async ({ page }) => {
  await page.setContent(`<iframe src="${SITE}/try/" width="1440" height="900"></iframe>`)
  const frame = page.frameLocator('iframe')
  await expect(frame.locator('.shell')).toBeVisible()
  await expect(frame.locator('.try-bar')).toHaveCount(0)
})

test('set up from the box: a pretend hub walks first run, and its bar says what a real one would be doing off the screen', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${SITE}/try/?box`)
  const bar = page.locator('.try-bar')
  await expect(bar).toContainText('A pretend hub')
  await expect(page.getByRole('link', { name: 'Leave' })).toHaveAttribute('href', '/')

  await expect(page.getByRole('heading', { name: 'Which Wi‑Fi is yours?' })).toBeVisible()
  await expect(bar).toContainText('On a real hub this is your own Wi‑Fi. Here, any password joins.')
  const middle = async (part: string) => { const b = (await bar.locator(part).boundingBox())!; return b.y + b.height / 2 }
  expect(Math.abs(await middle('.try-say') - await middle('b')), 'one line, not a class of the panel\'s pulling it up').toBeLessThan(2)
  await page.getByText('Bluebell', { exact: true }).click()
  await page.locator('.wifi-secret input').fill('anything at all')
  await page.getByRole('button', { name: 'Join' }).first().click()
  await expect(bar).toContainText('This one takes a moment.', { timeout: 8000 })
  await expect(page.getByRole('button', { name: 'Get started' })).toBeEnabled({ timeout: 15_000 })
  await expect(bar.locator('.try-say'), 'nothing to say while the screen is doing it all').toBeEmpty()
  await page.getByRole('button', { name: 'Get started' }).click()

  await page.getByLabel('Your name').fill('Robin')
  await page.getByLabel('A name for the house').fill('Maple Court')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Passcode, 4 to 8 digits').fill('2468', { timeout: 8000 })
  await page.getByLabel('Type it again').fill('2468')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await page.getByRole('button', { name: 'Kitchen', exact: true }).click()
  await page.getByRole('button', { name: 'Continue' }).click()

  await page.getByRole('button', { name: /A plug, bulb or sensor/ }).click()
  await expect(bar).toContainText('A plug or bulb joins when you switch it on, or press its button.')
  const switchOn = bar.getByRole('button', { name: 'Switch one on' })
  await page.waitForTimeout(6000)
  await expect(page.getByText('Looking for it…'), 'a bulb in a browser waits for a hand, as a real one does').toBeVisible()
  await switchOn.click()
  // Joining shows for 2.5 s, the screen looks every 1.5 s, and the house waits for two looks 2 s apart to agree
  // (whatArrived): about 7.5 s at best, so a slower machine needs the room.
  await expect(page.getByRole('heading', { name: 'Added.' })).toBeVisible({ timeout: 15_000 })
  await expect(switchOn).toHaveCount(0, { timeout: 3000 })
  await page.screenshot({ path: test.info().outputPath('joined.png') })
})

test('on a phone the pretend hub says it over two lines, and the screen still fits under it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${SITE}/try/?box`)
  const bar = page.locator('.try-bar')
  await expect(bar).toContainText('Here, any password joins.')
  const [top, shell] = [(await bar.boundingBox())!, (await page.locator('.shell').boundingBox())!]
  expect(top.height, 'the line under the name, not squeezed beside it').toBeGreaterThan(60)
  expect(shell.y).toBeCloseTo(top.height, 0)
  expect(shell.y + shell.height).toBeCloseTo(844, 0)
  const code = page.locator('img[src^="data:image/svg+xml"]')
  await expect(code, "the hub's own Wi-Fi as a code, drawn by the pretend house").toHaveCount(1)
  expect(await code.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})
