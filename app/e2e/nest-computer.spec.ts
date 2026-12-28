// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Nest through the Google account is a computer's job (design/nest/, A with B's button). The wall says so and
 * offers to ask somebody; the computer opens /nest, where six steps open one at a time and the house ticks them.
 */
import { expect, test, type Page, type Route } from '@playwright/test'

const IDS = ['project', 'services', 'key', 'nest', 'signin', 'hear'] as const

function house(opts: { open?: boolean; helper?: boolean; at?: number } = {}) {
  const s = { open: opts.open ?? true, helper: !!opts.helper, at: opts.at ?? 0, sent: [] as any[] }
  const now = () => {
    const at = s.at < IDS.length ? IDS[s.at] : null
    const flow = at === 'nest' ? { type: 'form', flow_id: 'n1', step_id: 'device_project', fields: [{ name: 'project_id', label: 'Device Access project ID' }] }
      : at === 'signin' ? { type: 'external', flow_id: 'n1', url: s.helper ? null : 'https://accounts.google.com/pretend', ha_url: 'http://hub.local:8123' } : null
    return { steps: IDS.map((id, i) => ({ id, state: i < s.at ? (i < 2 ? 'said' : 'seen') : i === s.at ? 'now' : 'later' })),
      at, done: Math.min(s.at, 6), of: 6, flow, heard: 0, helper: s.helper, helping: null }
  }
  async function route(r: Route) {
    const req = r.request(), path = new URL(req.url()).pathname, body = req.postDataJSON?.() ?? null
    if (path === '/nest/setup/open') {
      if (body?.link === 'good') { s.helper = true; s.open = true }
      else if (body?.code === '1234') s.open = true
      else return r.fulfill({ status: 403, json: { detail: body?.link ? 'This link has been used. Ask for a new one.' : 'code' } })
      return r.fulfill({ json: { helper: s.helper, until: 0 } })
    }
    if (!s.open) return r.fulfill({ status: 401, json: { detail: 'Open these steps first.' } })
    if (req.method() === 'POST') {
      s.sent.push({ path, body })
      if (path.endsWith('/said') || path.endsWith('/key') || path.endsWith('/answer')) s.at++
    }
    return r.fulfill({ json: now() })
  }
  return { s, route }
}

async function nestPage(page: Page, h: ReturnType<typeof house>, query = '') {
  await page.route('**/nest/setup**', h.route)
  await page.goto(`/nest${query}`)
}

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('the passcode opens the steps, and the first two are ticked on the person’s word', async ({ page }) => {
    const h = house({ open: false })
    await nestPage(page, h)
    await expect(page.getByText('Type the home’s passcode to add Nest from this computer.')).toBeVisible()
    await page.getByLabel('This home’s passcode').fill('0000')
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.getByText('That passcode wasn’t right.')).toBeVisible()
    await page.getByLabel('This home’s passcode').fill('1234')
    await page.getByRole('button', { name: 'Start' }).click()

    await expect(page.locator('.nest-step h2')).toHaveText('Make a Google project')
    await expect(page.locator('.nest-of')).toHaveText('Step 1 of 6')
    await expect(page.locator('.nest-tick')).toHaveCount(6)
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('.nest-step h2')).toHaveText('Turn on Nest’s two services')
    await expect(page.locator('.nest-tick').first()).toHaveClass(/said/)
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('.nest-step h2')).toHaveText('Make the key')
    expect(h.s.sent.map(x => x.body?.step)).toEqual(['project', 'services'])
    await page.screenshot({ path: test.info().outputPath('computer-key.png') })
  })

  test('the key file fills both boxes and its project ID goes with them', async ({ page }) => {
    const h = house({ at: 2 })
    await nestPage(page, h)
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText('Both are needed: the client ID and the client secret.')).toBeVisible()
    await page.locator('.drop input[type=file]').setInputFiles({ name: 'client_secret.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ web: { client_id: 'abc.apps.googleusercontent.com', client_secret: 'shh', project_id: 'maple-nest' } })) })
    await expect(page.getByText('Filled in from client_secret.json.')).toBeVisible()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.locator('.nest-step h2')).toHaveText('Pay Google and make the Nest project')
    expect(h.s.sent.at(-1)).toEqual({ path: '/nest/setup/key', body: { client_id: 'abc.apps.googleusercontent.com', client_secret: 'shh', hints: { cloud_project_id: 'maple-nest' } } })

    await page.getByLabel('Device Access project ID').fill('dap-123')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.locator('.nest-step h2')).toHaveText('Sign in with Google')
    expect(h.s.sent.at(-1).body).toEqual({ data: { project_id: 'dap-123' } })
    await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute('href', 'https://accounts.google.com/pretend')
  })

  test('a helper’s link opens the steps once, and the sign-in is left to the household', async ({ page }) => {
    const h = house({ open: false, at: 4 })
    await nestPage(page, h, '?h=good')
    await expect(page.locator('.nest-step h2')).toHaveText('Sign in with Google')
    await expect(page).toHaveURL(/\/nest$/)
    await expect(page.getByText('The household’s part comes last.', { exact: false })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveCount(0)
  })

  test('a spent link says so', async ({ page }) => {
    await nestPage(page, house({ open: false }), '?h=old')
    await expect(page.getByText('This link has been used. Ask for a new one.')).toBeVisible()
    await expect(page.getByLabel('This home’s passcode')).toHaveCount(0)
  })
})

const KEY = { type: 'credentials', flow_id: null, handler: 'nest', kind: 'Google Nest', step_id: 'credentials',
  title: 'Google Nest needs a key of its own', description: '<p>Google asks each home to bring its own key.</p>', fields: [] }

async function toKey(page: Page) {
  await page.route('**/setup/status', async route => {
    const r = await route.fetch(); const s = await r.json()
    for (const d of s.drivers ?? []) if (d.id === 'matter') d.state = 'ready'
    await route.fulfill({ response: r, json: s })
  })
  await page.route('**/flows', route => route.fulfill({ json: KEY }))
  await page.goto('/?sheet=add&at=19:40', { waitUntil: 'networkidle' })
  await page.locator('.way', { hasText: 'Something with its own app' }).click()
  await page.getByPlaceholder('Hue, Nest, Roku, Ring, Sonos…').fill('nest')
  await page.locator('.results button', { hasText: 'Google Nest' }).click()
  await page.getByRole('button', { name: 'Use my Google account' }).click()
}

test.describe('on the wall and the phone', () => {
  test('the key step says it needs a computer, and a helper gets a link', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/nest/setup/helper', route => route.fulfill({ json: { url: 'http://hub.local/nest?h=abc', until: 0, anywhere: false } }))
    await toKey(page)
    await expect(page.locator('.flow-title')).toHaveText('This part needs a computer')
    await expect(page.locator('.nest-address')).toHaveValue(/\/nest$/)
    await expect(page.getByRole('button', { name: 'Open the steps' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Ask someone to do it' }).click()
    await expect(page.locator('.flow-title')).toHaveText('Send this to whoever is helping')
    await expect(page.getByLabel('The link')).toHaveValue('http://hub.local/nest?h=abc')
    await expect(page.getByText('Away from home isn’t on for this home, so the link works only on your Wi‑Fi', { exact: false })).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('helper-link.png') })
  })
})
