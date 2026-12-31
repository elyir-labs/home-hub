// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The Houses app (design/houses/, The app and B), and the panel inside it (src/inapp.ts), driven against the mock
 * brain as the house.
 *
 * Both halves need a page on the app's own dev origin, 5174, served for real from this machine: Chrome lets a page
 * frame a house on this machine only when that page really came from here, and a page the test runner fulfills
 * itself counts as the public internet. So one server here serves the built app (app/dist-houses, npm run
 * build:houses) and, at /stand-in, a stand-in for the app that plays its half of the handshake by hand; a second,
 * on 5175, is some other site. One file, run in order, because two servers cannot both have 5174 -- found 3 October,
 * when two files each started their own and CI ran them side by side.
 *
 * The mock speaks the move: K7Q4MPWR is the code that works, anything else is the brain's 410. */
import { expect, test, type Page } from '@playwright/test'
import { createECDH } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

test.describe.configure({ mode: 'serial' })

const APP = 'http://localhost:5174'
const ELSE = 'http://localhost:5175'
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist-houses')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }

/* The app's half, by hand: frame the panel as the app does, hand it a pass when it says it is ready, keep what it says. */
const standIn = (base: string, others: boolean, extra = '') => `<!doctype html>
  <body style="margin:0"><iframe id="f" allow="local-network-access" src="${base}/?app=1&layout=wall&nav=top&at=19:40${extra}" style="border:0;width:390px;height:844px"></iframe>
  <script>
    window.said = []
    const f = document.getElementById('f')
    addEventListener('message', ev => {
      if (ev.source !== f.contentWindow) return
      window.said.push(ev.data.type)
      if (ev.data.type === 'houses:ready') f.contentWindow.postMessage({ type: 'houses:token', token: 'from-the-app', lan: null, name: 'Lake house', others: ${others} }, ev.origin)
    })
  </script>`

let servers: Server[] = []
test.beforeAll(() => {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('npm run build:houses first')
  const base = process.env.BASE || 'http://localhost:8399'
  const serve = (appToo: boolean) => createServer((req, res) => {
    const path = (req.url || '/').split('#')[0]
    if (!appToo || path.startsWith('/stand-in')) {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(standIn(base, path.includes('others'), new URL(path, 'http://x').searchParams.get('q') ?? ''))
    }
    const file = join(DIST, path.split('?')[0])
    const real = path !== '/' && existsSync(file) && !file.endsWith('/') ? file : join(DIST, 'index.html')    // try_files {path} /index.html
    res.writeHead(200, { 'Content-Type': TYPES[extname(real)] ?? 'application/octet-stream' })
    res.end(readFileSync(real))
  })
  servers = [serve(true).listen(5174), serve(false).listen(5175)]
})
test.afterAll(() => { for (const s of servers) s.close() })
/* On localhost the app finds the pretend house at 8399 (devHouse in houses.ts). With BASE pointing the suite at a mock
   on another port, the app is told so, and the app and the panel it frames talk to the same house. */
test.beforeEach(async ({ context }) => {
  const base = process.env.BASE
  if (base) await context.addInitScript(b => { if (location.port === '5174') localStorage.setItem('houses:dev', b) }, base.replace(/\/$/, ''))
})

async function app(page: Page, origin: string, _base: string, others = false) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${origin}/stand-in${others ? '?others' : ''}`)
}

// ---- the app ------------------------------------------------------------------------------------

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'

async function fresh(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${APP}/`)
  await page.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase('houses'); q.onsuccess = q.onerror = q.onblocked = () => r(null) }))
}

test('a link from the house carries it in: named by the phone, then opened with its name as the switch', async ({ page }) => {
  await fresh(page)
  await page.goto(`${APP}/add#h=maple-court&c=K7Q4MPWR`)
  await expect(page.getByRole('heading', { name: 'Added.' })).toBeVisible()
  expect(new URL(page.url()).hash, 'the code is not kept in the address').toBe('')
  await page.getByRole('button', { name: 'Lake house' }).click()
  await page.getByRole('button', { name: 'Open Lake house' }).click()

  const house = page.frameLocator('.hs-frame')
  const name = house.locator('.house-switch')
  await expect(name).toContainText('Lake house')
  await expect(name, 'connected, with the pass the app handed over').toHaveClass(/\bup\b/)
  await name.click()
  const sheet = page.getByRole('dialog', { name: 'Your homes' })
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('.hs-row', { hasText: 'Lake house' })).toBeVisible()
  await expect(sheet.locator('.hs-row', { hasText: 'Add a home' })).toBeVisible()

  // and it is still there the next time the app opens
  await page.goto(`${APP}/`)
  await expect(page.frameLocator('.hs-frame').locator('.house-switch')).toContainText('Lake house')
})

test('houses a browser tab carried from the old address arrive at the new one, and open (design/home-move/, A)', async ({ page }) => {
  await fresh(page)
  const carry = Buffer.from(JSON.stringify([{ id: 'maple-court', name: 'Lake house', code: 'K7Q4MPWR' }])).toString('base64url')
  await page.goto("about:blank")
  await page.goto(`${APP}/#carry=${carry}`)
  await expect(page.frameLocator('.hs-frame').locator('.house-switch')).toContainText('Lake house')
  await expect(page.frameLocator('.hs-frame').locator('.house-switch'), 'with a pass of its own').toHaveClass(/\bup\b/)
  expect(new URL(page.url()).hash, 'the codes are not kept in the address').toBe('')
})

test('on an iPhone in Safari nothing is added: the code is shown to carry to the Home Screen app', async ({ browser }) => {
  const ctx = await browser.newContext({ userAgent: IPHONE, viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await page.goto(`${APP}/add#h=maple-court&c=K7Q4MPWR`)
  await expect(page.getByRole('heading', { name: 'Add Elyir Home to your Home Screen.' })).toBeVisible()
  await expect(page.locator('.hs-carry .hs-code i:not(.gap)')).toHaveText(['K', '7', 'Q', '4', 'M', 'P', 'W', 'R'])
  const kept = await page.evaluate(() => new Promise(r => { const q = indexedDB.open('houses', 1); q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains('houses')) return r(0); const g = db.transaction('houses').objectStore('houses').count(); g.onsuccess = () => r(g.result) } }))
  expect(kept, 'nothing was added in Safari').toBe(0)
  await ctx.close()
})

/* design/houses-code/, B: with no code, the house on this Wi-Fi is asked, and somebody says yes on its screen. The mock
   says yes on its second look. Open, which led to a page that refused the phone, is gone. */
async function near(page: Page) {
  await page.evaluate(() => localStorage.setItem('houses:near', JSON.stringify(['maple-court'])))
  await page.goto(`${APP}/add`)
  await expect(page.getByRole('heading', { name: 'Add a home' })).toBeVisible()
}

test('the Home Screen app asks for the code, and a wrong one says so', async ({ page }) => {
  await fresh(page)
  await page.goto(`${APP}/add`)
  await expect(page.getByRole('heading', { name: 'Add a home' })).toBeVisible()
  await expect(page.getByLabel('The house’s web address'), 'nobody types which house: design/one-address/, B').toHaveCount(0)
  await page.getByLabel('The code').fill('AAAA BBBB')
  await expect(page.locator('.hs-error')).toHaveText('No home found on this Wi‑Fi. Connect this phone to the home’s Wi‑Fi and try again.')
  await near(page)
  await expect(page.locator('.hs-near-t')).toHaveText('The home on this Wi‑Fi')
  await expect(page.locator('main')).not.toContainText('maple-court')
  await page.getByLabel('The code').fill('AAAA BBBB')
  await expect(page.locator('.hs-error')).toContainText("isn't right")
  await page.getByLabel('The code').fill('k7q4-mpwr')
  await expect(page.getByRole('heading', { name: 'Added.' })).toBeVisible()
})

test('with no code the house on this Wi-Fi is asked, and a yes on its screen adds it', async ({ page }) => {
  await fresh(page)
  await near(page)
  await expect(page.getByText('No code? Ask the home you’re in, and somebody says yes on its screen.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Ask to join' }).click()
  await expect(page.getByRole('heading', { name: 'Say yes on a screen in the home.' })).toBeVisible()
  await expect(page.getByText('Waiting for a yes')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Added.' })).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Open Home' }).click()
  await expect(page.frameLocator('.hs-frame').locator('.house-switch')).toHaveClass(/\bup\b/)
})

test('a new name is a new ask, and Stop asking takes it off the house\'s screen', async ({ page }) => {
  await fresh(page)
  await near(page)
  await page.getByRole('button', { name: 'Ask to join' }).click()
  await page.getByRole('button', { name: 'Change' }).click()
  const back = page.waitForRequest(r => r.method() === 'DELETE' && r.url().includes('/phones/claim/'))
  const asked = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/phones/ask'))
  await page.getByLabel('Your first name').fill('Jordan')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await back
  expect(JSON.parse((await asked).postData() || '{}').name).toMatch(/^Jordan’s /)
  const stopped = page.waitForRequest(r => r.method() === 'DELETE' && r.url().includes('/phones/claim/'))
  await page.getByRole('button', { name: 'Stop asking' }).click()
  await stopped
  await expect(page.getByRole('heading', { name: 'Add a home' })).toBeVisible()
})

test('with no house on this Wi-Fi the way to a code is said, on this phone in Safari', async ({ page }) => {
  await fresh(page)
  await page.evaluate(() => localStorage.removeItem('houses:near'))
  await page.goto(`${APP}/add`)
  await expect(page.getByText('No code? In Safari on this phone, open hub.local, then This home, then Add this phone to Elyir Home.')).toBeVisible()
})

// ---- the panel inside it -------------------------------------------------------------------------

test('inside the app, the house is named where Connected was, and the name opens the houses', async ({ page, baseURL }) => {
  await app(page, APP, baseURL!, true)
  const frame = page.frameLocator('#f')
  const name = frame.locator('.house-switch')
  await expect(name).toContainText('Lake house')
  await expect(frame.locator('.topbar .link')).toHaveCount(0)
  await expect(name).toHaveClass(/others/)                         // another house wants somebody
  await name.click()
  await expect.poll(() => page.evaluate(() => (window as any).said)).toContain('houses:open')
})

test('inside the app the house fills its frame to the bottom, with the dock at the foot', async ({ page, baseURL }) => {
  await app(page, APP, baseURL!)
  const house = page.frameLocator('#f')
  await expect(house.locator('.dock-body')).toBeVisible()
  const got = await house.locator('html').evaluate(() => ({
    frame: document.documentElement.clientHeight,
    said: getComputedStyle(document.documentElement).getPropertyValue('--app-h'),
    shell: document.querySelector('.shell')!.getBoundingClientRect().bottom,
    dock: document.querySelector('.dock-body')!.getBoundingClientRect().bottom,
  }))
  expect(got.said).toBe(`${got.frame}px`)
  expect(Math.round(got.shell)).toBe(got.frame)
  expect(got.frame - got.dock, 'the dock sits at the foot, not over an empty band').toBeLessThan(24)
})

/* 20 December 2026: the command box asked for its examples before the app had handed the pass over. Away from home the
   house refuses that, and one refusal covers the whole home with "Not open to this phone." */
test('away from home, nothing is asked of the house before the pass is handed over', async ({ page, baseURL }) => {
  const bare: string[] = []
  await page.route(u => u.pathname.startsWith('/say/') || u.pathname === '/home', r => {
    if (r.request().headers().authorization) return r.continue()
    bare.push(new URL(r.request().url()).pathname)
    return r.fulfill({ status: 403, json: { detail: 'away', message: 'This home isn’t open to this phone.' } })
  })
  await app(page, APP, baseURL!)
  const frame = page.frameLocator('#f')
  await expect(frame.locator('.house-switch')).toContainText('Lake house')
  await page.waitForTimeout(1000)
  await expect(frame.getByRole('heading', { name: 'Not open to this phone.' })).toHaveCount(0)
  expect(bare).toEqual([])
})

test('the panel takes a pass only from the app', async ({ page, baseURL }) => {
  await app(page, ELSE, baseURL!)
  const frame = page.frameLocator('#f')
  await expect(frame.locator('.topbar')).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(frame.locator('.house-switch')).toHaveCount(0)      // nothing taken, so no name and no switch
})

test('outside the app, nothing changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?layout=wall&nav=top&at=19:40')
  await expect(page.locator('.topbar .link')).toBeVisible()
  await expect(page.locator('.house-switch')).toHaveCount(0)
})

// ---- a phone with no house, signed out (design/account-signin/, B; the pretend house is design/pretend-in-app/, B) ----

test('with no house the app offers sign-in first, stacked, and a code or a pretend house under it', async ({ page }) => {
  await fresh(page)
  await page.goto(`${APP}/`)
  await expect(page.getByRole('heading', { name: 'Your homes on any phone' })).toBeVisible()
  const ways = ['Continue with Apple', 'Continue with Google', 'Continue with email'].map(name => page.getByRole('button', { name }))
  const boxes = await Promise.all(ways.map(async w => (await w.boundingBox())!))
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i].y, 'each way under the one before').toBeGreaterThan(boxes[i - 1].y + boxes[i - 1].height)
    expect(Math.abs(boxes[i].width - boxes[0].width)).toBeLessThan(2)
  }
  const add = page.getByRole('button', { name: 'Add a home with a code' })
  const pretend = page.getByRole('button', { name: 'Try a pretend home' })
  const [a, p] = [(await add.boundingBox())!, (await pretend.boundingBox())!]
  expect(a.y, 'the code and the pretend house under the sign-in').toBeGreaterThan(boxes[2].y + boxes[2].height)
  expect(p.y + p.height).toBeLessThanOrEqual(844)

  await add.click()
  await expect(page.getByRole('heading', { name: 'Add a home' })).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('heading', { name: 'Your homes on any phone' })).toBeVisible()
})

test('the pretend house opens framed like a house, named so, and is never kept', async ({ page }) => {
  await fresh(page)
  await page.goto(`${APP}/?shell=ios&store=US`)
  await page.getByRole('button', { name: 'Try a pretend home' }).click()
  await expect(page.locator('.hs-frame')).toHaveAttribute('src', `${(process.env.BASE || 'http://localhost:8399').replace(/\/$/, '')}/?app=1&shell=ios&store=US`)
  const name = page.frameLocator('.hs-frame').locator('.house-switch')
  await expect(name).toContainText('Pretend home')
  await name.click()
  await expect(page.getByRole('heading', { name: 'Your homes on any phone' })).toBeVisible()
  const kept = await page.evaluate(() => new Promise(r => { const q = indexedDB.open('houses', 1); q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains('houses')) return r(0); const g = db.transaction('houses').objectStore('houses').count(); g.onsuccess = () => r(g.result) } }))
  expect(kept).toBe(0)
})

/* The iPhone Duo (design/duo/, A): the store app says where the phone keeps its side column, on the Houses app's own
   window only, and the house it frames is told, because a frame hears no safe area. */
test('the store app\'s word about the phone\'s side column reaches the house it frames', async ({ page }) => {
  await page.addInitScript(() => { if (location.port === '5174') (window as any).shellColumn = { side: 'right', width: 84, top: 174 } })
  await fresh(page)
  await page.setViewportSize({ width: 466, height: 678 })
  await page.goto(`${APP}/?shell=ios&store=US`)
  await page.getByRole('button', { name: 'Try a pretend home' }).click()
  const shell = page.frameLocator('.hs-frame').locator('.shell')
  await expect(shell).toHaveAttribute('data-column', 'right')
  await expect(shell).toHaveAttribute('style', /--column: 84px; --column-top: 174px/)
  await page.evaluate(() => { (window as any).shellColumn = null; dispatchEvent(new CustomEvent('shell:column', { detail: null })) })
  await expect(shell).not.toHaveAttribute('data-column', /./)
})

/* The same in a browser or from the Home Screen, where no store app says it: the Houses app reads the column off
   its own safe area (given to Chromium through CDP, as in duo.spec.ts) and keeps its own pages clear of it. */
test('in a browser the Houses app reads the phone\'s side column itself and tells the house it frames', async ({ page }) => {
  await fresh(page)
  await page.setViewportSize({ width: 466, height: 678 })
  const cdp = await page.context().newCDPSession(page)
  const insets = (right: number) => ({ insets: { top: 0, topMax: 0, left: 0, leftMax: 0, bottom: 0, bottomMax: 0, right, rightMax: right } })
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, insets(84))
  await page.goto(`${APP}/`)
  await expect(page.locator('body')).toHaveCSS('padding-right', '84px')
  await page.getByRole('button', { name: 'Try a pretend home' }).click()
  const shell = page.frameLocator('.hs-frame').locator('.shell')
  await expect(shell).toHaveAttribute('data-column', 'right')
  await expect(shell).toHaveAttribute('style', /--column: 84px/)
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, insets(0))
  await page.setViewportSize({ width: 467, height: 678 })
  await expect(shell).not.toHaveAttribute('data-column', /./)
})

// ---- the store app around it (design/store-app/, C, chosen 19 October 2026) ------------------------

test('the Houses app hands the store app\'s storefront on to the house it frames', async ({ page }) => {
  await fresh(page)
  await page.goto(`${APP}/add#h=maple-court&c=K7Q4MPWR`)
  await expect(page.getByRole('heading', { name: 'Added.' })).toBeVisible()
  await page.getByRole('button', { name: 'Lake house' }).click()
  await page.getByRole('button', { name: 'Open Lake house' }).click()
  await expect(page.frameLocator('.hs-frame').locator('.house-switch')).toContainText('Lake house')   // kept, before the app is opened again
  await page.goto(`${APP}/?shell=ios&store=US`)
  await expect(page.locator('.hs-frame')).toHaveAttribute('src', /\?app=1&shell=ios&store=US$/)
})

/* Away from home inside the store app (design/store-app/, C; design/one-address/, B): asked on People the first time a
   phone is set to Anywhere. The house is answered here rather than by the mock, which is one house shared by the suite. */
const OFFER = { open: true, price: '$3 a month', pay: 'https://pay.example/start' }
async function people(page: Page, shell: string) {
  await page.context().route(/\/address$/, r => r.request().method() === 'POST'
    ? r.fulfill({ json: { offer: OFFER, house: 'h-7f3k2qmx', address: 'h-7f3k2qmx.elyir.app', want: 'on', carried: false, pay: 'https://pay.example/start?c=hc_1' } })
    : r.fulfill({ json: { offer: OFFER, house: null } }))
  await page.context().route(/\/status$/, async r => { const res = await r.fetch(); await r.fulfill({ json: { ...(await res.json()), locked: true } }) })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${APP}/stand-in?q=${encodeURIComponent(`&sheet=people&${shell}`)}`)
  return page.frameLocator('#f').locator('.phones > li').filter({ hasText: 'Jordan\'s iPhone' }).first()
}

test('on the US storefront Anywhere asks, and paying opens in the browser', async ({ page }) => {
  const row = await people(page, 'shell=ios&store=US')
  await page.context().route('https://pay.example/**', r => r.fulfill({ contentType: 'text/html', body: 'the payment page' }))
  const opened = page.context().waitForEvent('page')
  await row.getByRole('radio', { name: 'Anywhere' }).click()
  expect((await opened).url()).toContain('pay.example/start?c=hc_1')
  const ask = row.locator('.away-ask')
  await expect(ask).toContainText('Paying opens in Safari.')
  await expect(ask.getByRole('button', { name: 'Continue in Safari' })).toBeVisible()
  await expect(ask.locator('img')).toHaveCount(0)
  const box = (await ask.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(390)
})

test('on Android the browser is not named', async ({ page }) => {
  const row = await people(page, 'shell=android&store=US')
  await row.getByRole('radio', { name: 'Anywhere' }).click()
  await expect(row.getByRole('button', { name: 'Continue in your browser' })).toBeVisible()
})

test('on any other storefront there is nothing to ask: phones stay at home', async ({ page }) => {
  for (const shell of ['shell=ios&store=CA', 'shell=android&store=GB', 'shell=ios']) {
    const row = await people(page, shell)
    await expect(row).toBeVisible()
    await expect(row.getByRole('radio', { name: 'Anywhere' })).toHaveCount(0)
  }
})

// ---- telling this phone (design/notify/, B, chosen 20 October 2026) ---------------------------------

/* Headless Chromium has no push service and answers every page that notifications are denied, whatever was
   granted, so the browser's part is played by hand: the permission, and the subscription it hands back.
   Everything after that -- the key, the houses told -- is the app's. */
const NO_PUSH_SERVICE = () => {
  Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
  Notification.requestPermission = async () => 'granted'
  let current: any = null
  const w = window as any
  w.subscribedWith = null
  PushManager.prototype.subscribe = async function (opts?: PushSubscriptionOptionsInit) {
    const key = new Uint8Array(opts!.applicationServerKey as Uint8Array)
    w.subscribedWith = btoa(String.fromCharCode(...key)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    // made up on each run: a fixed sample here reads as a credential to the secret scan
    const b64 = (n: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const json = { endpoint: 'https://push.example/this-phone', expirationTime: null, keys: { p256dh: b64(65), auth: b64(16) } }
    current = { endpoint: json.endpoint, options: { applicationServerKey: key.buffer, userVisibleOnly: true }, toJSON: () => json, unsubscribe: async () => { current = null; w.unsubscribed = true; return true } }
    return current
  }
  PushManager.prototype.getSubscription = async function () { return current }
}

async function addHouse(page: Page, label: string, name: string) {
  await page.goto(`${APP}/add#h=${label}&c=K7Q4MPWR`)
  await expect(page.getByRole('heading', { name: 'Added.' })).toBeVisible()
  await page.getByLabel('What you call this home').fill(name)
  await page.getByRole('button', { name: `Open ${name}` }).click()
  await expect(page.frameLocator('.hs-frame').locator('.house-switch')).toContainText(name)
}

/* A house the app reaches by its Wi-Fi name, lake.test, played by the mock behind page routes: its files and /alive come
   from the mock, and `api` says what its other routes answer. Its live link never opens (a route can't carry one), and its
   own name on the internet is `origin`. */
async function atHome(page: Page, origin: string, api: 'house' | 'not-in') {
  const mock = (process.env.BASE || 'http://localhost:8399').replace(/\/$/, '')
  await page.route('https://lake.test/**', async route => {
    const u = new URL(route.request().url())
    if (u.pathname === '/alive') return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: { ok: true } })
    const file = u.pathname === '/' || u.pathname.startsWith('/assets/') || /\.\w+$/.test(u.pathname)
    if (!file && api === 'not-in') return route.fulfill({ status: 401, headers: { 'Access-Control-Allow-Origin': '*' }, json: { detail: 'phone' } })
    const r = await route.fetch({ url: mock + u.pathname + u.search })
    return route.fulfill({ response: r })
  })
  await addHouse(page, 'maple-court', 'Lake house')
  await page.evaluate(origin => new Promise(done => {
    const q = indexedDB.open('houses', 1)
    q.onsuccess = () => {
      const s = q.result.transaction('houses', 'readwrite').objectStore('houses')
      const all = s.getAll()
      all.onsuccess = () => { for (const h of all.result) s.put({ ...h, lan: 'lake.test', origin }); s.transaction.oncomplete = () => done(null) }
    }
  }), origin)
  await page.goto(`${APP}/`)
  await expect(page.locator('.hs-frame')).toHaveAttribute('src', /^https:\/\/lake\.test\//)
}

test('a phone the house hasn\'t let in keeps its join screen at home, and is not sent the long way round', async ({ page }) => {
  await fresh(page)
  await atHome(page, (process.env.BASE || 'http://localhost:8399').replace(/\/$/, ''), 'not-in')
  await expect(page.frameLocator('.hs-frame').getByRole('button', { name: 'I know the passcode' })).toBeVisible()
  await page.waitForTimeout(9500)
  await expect(page.locator('.hs-frame')).toHaveAttribute('src', /^https:\/\/lake\.test\//)
  await expect(page.frameLocator('.hs-frame').getByRole('button', { name: 'I know the passcode' })).toBeVisible()
})

/* The hub drops a phone when its Elyir sign-in ends, and the app still holds that pass (31 December 2026): each join
   was taken, and the next request was refused with the old pass, so the join screen never went. */
for (const way of ['passcode', 'ask'] as const) {
  test(`a phone the house dropped gets back in by ${way}, and is still in when the app opens again`, async ({ page }) => {
    await fresh(page)
    const mock = (process.env.BASE || 'http://localhost:8399').replace(/\/$/, '')
    await atHome(page, mock, 'not-in')
    const again = { ok: true, state: 'allowed', token: 'the-new-pass', lan: 'lake.test', phone: { id: 'p9', name: 'Jordan\'s iPhone', kind: 'phone' } }
    await page.route('https://lake.test/**', async route => {
      const u = new URL(route.request().url()), sent = route.request().headers()['authorization']
      const answer = (json: unknown) => route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json })
      if (u.pathname === '/phones/code' || u.pathname === '/phones/claim/a1') return answer(again)
      if (u.pathname === '/phones/ask') return answer({ id: 'a1', name: 'An iPhone' })
      if (sent !== 'Bearer the-new-pass') return route.fallback()
      return route.fulfill({ response: await route.fetch({ url: mock + u.pathname + u.search }) })
    })
    const house = page.frameLocator('.hs-frame')
    if (way === 'passcode') {
      await house.getByRole('button', { name: 'I know the passcode' }).click()
      await house.getByLabel('The passcode').fill('4821')
      await house.getByRole('button', { name: 'Join', exact: true }).click()
    } else await house.getByRole('button', { name: 'Ask to join' }).click()
    await expect(house.locator('.house-switch')).toContainText('Lake house')

    await page.goto(`${APP}/`)
    await expect(house.locator('.house-switch')).toContainText('Lake house')
    await expect(house.getByRole('button', { name: 'I know the passcode' })).toHaveCount(0)
  })
}

test('a house slow to go live at home is tried by its own name only when that name answers', async ({ page }) => {
  await fresh(page)
  await atHome(page, 'http://localhost:5199', 'house')      // nothing listens there
  await page.waitForTimeout(13500)
  await expect(page.locator('.hs-frame')).toHaveAttribute('src', /^https:\/\/lake\.test\//)

  const mock = (process.env.BASE || 'http://localhost:8399').replace(/\/$/, '')
  await atHome(page, mock, 'house')                          // the long way round, when it is there to take
  await expect(page.locator('.hs-frame')).toHaveAttribute('src', new RegExp(`^${mock.replace(/[.]/g, '\\.')}/`), { timeout: 15000 })
})

async function houses(page: Page) {
  await page.frameLocator('.hs-frame').locator('.house-switch').click()
  const sheet = page.getByRole('dialog', { name: 'Your homes' })
  await expect(sheet).toBeVisible()
  return sheet
}

test('Houses has a part for this phone under Add a house, drawn as the board draws it', async ({ page }) => {
  await page.addInitScript(NO_PUSH_SERVICE)
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await addHouse(page, 'lake', 'Lake house')
  const sheet = await houses(page)
  const part = sheet.getByRole('region', { name: 'This phone' })
  await expect(part.locator('.hs-phone-cap')).toHaveText('This phone')
  await expect(part.locator('.hs-phone-t')).toHaveText('Notifications')
  await expect(part.locator('.hs-phone-s')).toHaveText('Your homes can send this phone notifications.')
  await expect(part.locator('.hs-phone-fine')).toHaveText(/^Notifications are delivered by (\w+)\. \1 can see when one arrives, but not what it says\.$/)
  const toggle = part.getByRole('switch', { name: 'Notifications' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')

  const add = (await sheet.locator('.hs-row', { hasText: 'Add a home' }).boundingBox())!
  const [box, row, sw] = [(await part.boundingBox())!, (await part.locator('.hs-phone-row').boundingBox())!, (await toggle.boundingBox())!]
  const acct = (await sheet.getByRole('region', { name: 'Your Elyir account' }).boundingBox())!
  expect(acct.y, 'signing in under Add a house (design/account-signin/, B)').toBeGreaterThan(add.y + add.height)
  expect(box.y, 'this phone under signing in').toBeGreaterThan(acct.y + acct.height)
  expect(box.y - (acct.y + acct.height), 'close under it, as drawn').toBeLessThan(30)
  expect(Math.abs(box.x - 26), 'on the rows’ left edge').toBeLessThan(2)
  expect([sw.width, sw.height]).toEqual([50, 30])
  expect(Math.abs(sw.x + sw.width - (row.x + row.width)), 'the switch at the row’s right').toBeLessThan(1)
  expect(Math.abs(sw.x + sw.width - (add.x + add.width - 10)), 'lined up with the houses’ arrows').toBeLessThan(2)
  expect(Math.abs((sw.y + sw.height / 2) - (row.y + row.height / 2))).toBeLessThan(2)
})

test('in the Android app the part is not there until FCM', async ({ page }) => {
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await page.goto(`${APP}/?shell=android&store=US`)
  const sheet = await houses(page)
  await expect(sheet.locator('.hs-row', { hasText: 'Add a home' })).toBeVisible()
  await expect(sheet.locator('.hs-phone')).toHaveCount(0)
})

/* The iOS app's half of notifications, by hand (docs/apps.md, What the page gives the shell): asked for this phone's
   push identity, it answers with an event on the page. The identity is made fresh in the page each run. */
const IOS_PUSH = (answer: 'identity' | 'denied') => {
  const w = window as any
  w.toShell = []
  w.webkit = { messageHandlers: { houses: { postMessage: (m: any) => {
    w.toShell.push(m)
    if (m.type !== 'houses:push-identity') return
    setTimeout(async () => {
      const b64 = (raw: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(raw))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
      const token = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, '0')).join('')
      w.identity = { kind: 'apns', token, env: 'sandbox', p256dh: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), auth: b64(crypto.getRandomValues(new Uint8Array(16))) }
      window.dispatchEvent(new CustomEvent('houses:push-identity', { detail: answer === 'denied' ? { denied: true } : w.identity }))
    }, 50)
  } } } }
}

test('in the iOS app the switch asks the app, and every house is handed what it answered', async ({ page }) => {
  await page.addInitScript(IOS_PUSH, 'identity')
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await addHouse(page, 'lake', 'Lake house')
  await page.goto(`${APP}/?shell=ios&store=US`)
  const asked: { method: string; auth: string | undefined; body: any }[] = []
  page.on('request', r => { if (r.url().endsWith('/phones/me/push') && r.method() !== 'OPTIONS') asked.push({ method: r.method(), auth: r.headers().authorization, body: r.postDataJSON() }) })

  const sheet = await houses(page)
  const part = sheet.getByRole('region', { name: 'This phone' })
  await expect(part.locator('.hs-phone-s')).toHaveText('Your homes can send this phone notifications.')
  await expect(part.locator('.hs-phone-fine')).toHaveText('Notifications are delivered by Apple. Apple can see when one arrives, but not what it says.')
  const toggle = part.getByRole('switch', { name: 'Notifications' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => asked.filter(a => a.method === 'POST').length).toBe(2)
  const identity = await page.evaluate(() => (window as any).identity)
  for (const { auth, body } of asked) {
    expect(auth).toBe('Bearer mocktoken')
    expect(body).toEqual({ apns: { token: identity.token, env: 'sandbox', p256dh: identity.p256dh, auth: identity.auth }, tz: 'America/Chicago', tells: { urgent: true, look: true, kinds: { door_open: true, door_unlocked: true, garage_open: true, doorbell: false, smoke: true, water: true } } })
  }
  expect(await page.evaluate(() => (window as any).toShell.filter((m: any) => m.type === 'houses:push-identity').length)).toBe(1)

  asked.length = 0
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => asked.filter(a => a.method === 'DELETE').length).toBe(2)
  expect(await page.evaluate(() => (window as any).toShell.at(-1))).toEqual({ type: 'houses:push-off' })
})

test('what this phone is told: two kinds, each with a switch, and the list behind Urgent', async ({ page }) => {
  await page.addInitScript(IOS_PUSH, 'identity')
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await addHouse(page, 'lake', 'Lake house')
  await page.goto(`${APP}/?shell=ios&store=US`)
  const told: any[] = []
  page.on('request', r => { if (r.url().endsWith('/phones/me/tells') && r.method() === 'POST') told.push(r.postDataJSON()) })

  const part = (await houses(page)).getByRole('region', { name: 'This phone' })
  await expect(part.locator('.hs-set')).toHaveCount(0)                      // nothing to choose while they are off
  await part.getByRole('switch', { name: 'Notifications' }).click()
  await expect(part.locator('.hs-set li')).toHaveText([
    'UrgentSounds at any hour, even in a Focus. Smoke, carbon monoxide, water leaks, the doorbell if you turn it on, and doors left open or unlocked or the garage left open, at night or with nobody home.',
    'Needs a lookSounds from 7 AM to 10 PM. At night, it waits until 7 AM.'])
  await expect(part.getByRole('switch', { checked: true })).toHaveCount(3)

  await part.getByRole('button', { name: /^Urgent/ }).click()
  const list = page.getByRole('dialog', { name: 'Urgent' })
  await expect(list.locator('.hs-set-t')).toHaveText(['A door left open', 'A door unlocked', 'A garage door left open', 'Somebody at the door', 'Smoke or carbon monoxide', 'A water leak'])
  await expect(list.locator('.none .hs-set-s')).toHaveText(['Nothing in your homes reports it', 'Nothing in your homes reports it'])
  await expect(list.getByRole('switch', { name: 'A water leak' })).toBeDisabled()
  await expect(list.getByRole('switch', { name: 'Somebody at the door' })).toHaveAttribute('aria-checked', 'false')
  await list.getByRole('switch', { name: 'Somebody at the door' }).click()
  await expect.poll(() => told.length, 'both houses hear of it').toBe(2)
  for (const b of told) expect(b.kinds).toMatchObject({ doorbell: true, door_open: true })
  await list.getByRole('button', { name: '‹ Your homes' }).click()
  await expect(list).toHaveCount(0)

  await part.getByRole('switch', { name: 'Urgent' }).click()
  await expect(part.getByRole('button', { name: /^Urgent/ })).toHaveCount(0)      // off, its list has nothing to say
  await expect.poll(() => told.at(-1)).toMatchObject({ urgent: false, look: true, kinds: { doorbell: true } })

  await page.reload()                                                              // kept on the phone
  const again = (await houses(page)).getByRole('region', { name: 'This phone' })
  await expect(again.getByRole('switch', { name: 'Urgent' })).toHaveAttribute('aria-checked', 'false')
})

test('in the iOS app a phone set not to allow them says so, and no house is asked', async ({ page }) => {
  await page.addInitScript(IOS_PUSH, 'denied')
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await page.goto(`${APP}/?shell=ios&store=US`)
  const asked: string[] = []
  page.on('request', r => { if (r.url().endsWith('/phones/me/push') && r.method() === 'POST') asked.push(r.url()) })
  const sheet = await houses(page)
  await sheet.getByRole('switch', { name: 'Notifications' }).click()
  await expect(sheet.locator('.hs-phone-s')).toHaveText('Notifications are blocked on this phone. You can allow them in Settings.')
  expect(asked).toEqual([])
})

test('switched on, every house is handed the subscription and this phone’s key; switched off, every house lets it go', async ({ page }) => {
  await page.addInitScript(NO_PUSH_SERVICE)
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await addHouse(page, 'lake', 'Lake house')
  const asked: { method: string; auth: string | undefined; body: any }[] = []
  page.on('request', r => { if (r.url().endsWith('/phones/me/push') && r.method() !== 'OPTIONS') asked.push({ method: r.method(), auth: r.headers().authorization, body: r.postDataJSON() }) })

  const sheet = await houses(page)
  const toggle = sheet.getByRole('switch', { name: 'Notifications' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(sheet.locator('.hs-phone-s')).toHaveText('Your homes can send this phone notifications.')
  await expect.poll(() => asked.filter(a => a.method === 'POST').length).toBe(2)
  const subscribedWith = await page.evaluate(() => (window as any).subscribedWith)
  for (const { auth, body } of asked) {
    expect(auth).toBe('Bearer mocktoken')
    expect(body.subscription.endpoint).toBe('https://push.example/this-phone')
    expect(body.subscription.keys.auth).toBeTruthy()
    expect(body.tz).toBe('America/Chicago')
    expect(body.vapid.publicKey, 'subscribed with the key it hands the house').toBe(subscribedWith)
    const ecdh = createECDH('prime256v1')
    ecdh.setPrivateKey(Buffer.from(body.vapid.privateKey, 'base64url'))
    expect(ecdh.getPublicKey('base64url'), 'the public half is the private half’s').toBe(body.vapid.publicKey)
  }
  expect(new Set(asked.map(a => a.body.vapid.privateKey)).size, 'one key for every house').toBe(1)

  asked.length = 0
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => asked.filter(a => a.method === 'DELETE').length).toBe(2)
  expect(await page.evaluate(() => (window as any).unsubscribed)).toBe(true)
})

test('a house that could not be told is named, by this phone’s name for it', async ({ page }) => {
  await page.addInitScript(NO_PUSH_SERVICE)
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await addHouse(page, 'lake', 'Lake house')
  let first = true
  await page.route('**/phones/me/push', r => {
    if (r.request().method() !== 'POST' || !first) return r.fallback()
    first = false
    return r.abort()
  })
  const sheet = await houses(page)
  await sheet.getByRole('switch', { name: 'Notifications' }).click()
  await expect(sheet.getByRole('switch', { name: 'Notifications' })).toHaveAttribute('aria-checked', 'true')
  await expect(sheet.locator('.hs-phone-s')).toHaveText(/^(Home|Lake house) can’t send notifications to this phone yet\. This phone will try again when you next open Your homes\.$/)
})

test('People shows which phones the house tells, read only', async ({ page }) => {
  await page.route('**/status', async r => { const res = await r.fetch(); const j = await res.json(); await r.fulfill({ json: { ...j, locked: true } }) })
  await page.goto('/?sheet=people')
  const rows = page.locator('.phones li').filter({ has: page.locator('.phones-icon') })
  const robin = rows.filter({ hasText: "Robin's Android phone" })
  await expect(robin.locator('.phones-sub')).toContainText(' · gets notifications')
  await expect(rows.first().locator('.phones-sub'), 'the wall is never told; it shows').not.toContainText('told')
  await expect(robin.getByRole('switch')).toHaveCount(0)
})

// ---- the widget's houses (design/widget/, A and C, chosen 20 October 2026; docs/apps.md) ----------------------

/* The store app's half, by hand: a message handler where WKWebView puts one, keeping what it is handed. */
const IOS_SHELL = () => {
  const w = window as any
  w.toShell = []
  w.webkit = { messageHandlers: { houses: { postMessage: (m: unknown) => w.toShell.push(m) } } }
}

test('inside the store app the shell is handed every house and the one opened, and opens the one its widget asks for', async ({ page }) => {
  await page.addInitScript(IOS_SHELL)
  await fresh(page)
  await addHouse(page, 'maple-court', 'Home')
  await addHouse(page, 'lake', 'Lake house')
  expect(await page.evaluate(() => (window as any).toShell), 'in a browser nothing is posted, even with a handler there').toEqual([])

  await page.goto(`${APP}/?shell=ios&store=US&open=maple-court`)
  await expect(page.frameLocator('.hs-frame').locator('.house-switch')).toContainText('Home')
  await expect(page.locator('.hs-frame')).toHaveAttribute('src', /\?app=1&shell=ios&store=US$/)
  expect(new URL(page.url()).search, 'only open comes off the address').toBe('?shell=ios&store=US')

  const said = await page.evaluate(() => (window as any).toShell as any[])
  const list = said.find(m => m.type === 'houses:list')
  expect(list.houses.map((h: any) => [h.id, h.name]).sort()).toEqual([['lake', 'Lake house'], ['maple-court', 'Home']])
  for (const h of list.houses) {
    expect(Object.keys(h).sort()).toEqual(['id', 'lan', 'name', 'origin', 'token'])
    expect(h.token).toBe('mocktoken')
    expect(h.origin).toBe((process.env.BASE || 'http://localhost:8399').replace(/\/$/, ''))
  }
  expect(said.filter(m => m.type === 'houses:opened')).toEqual([{ type: 'houses:opened', id: 'maple-court' }])

  await page.frameLocator('.hs-frame').locator('.house-switch').click()
  await page.getByRole('dialog', { name: 'Your homes' }).locator('.hs-row', { hasText: 'Lake house' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).toShell.filter((m: any) => m.type === 'houses:opened').map((m: any) => m.id))).toEqual(['maple-court', 'lake'])
})
