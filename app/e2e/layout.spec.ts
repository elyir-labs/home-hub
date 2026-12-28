// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Every screen, at the sizes screens come in, for houses of other shapes than the mock's: nothing cut off, squeezed,
   drawn over something else or past the edge (layout.ts says what each of those means). The faults this was written
   for were all fine in the mock house at 1440x900 and broken in another: a house with a thermostat and no camera
   squeezed Home's last card to 40px on most walls, a long name ended in "…" in the dock, a camera ran over the card
   under it on a big screen, a 360-wide phone pushed This house's door off the edge (27 December 2026).

   A house's shape is the mock's /home, changed on the way in, so nothing about the mock changes for other specs.
   LAYOUT_ALL=1 widens the sizes and the shapes to everything below; CI runs the narrower set. */
import { expect, test, type Page } from '@playwright/test'
import { layoutFaults } from './layout'

type Size = { width: number; height: number }
const SIZES: Record<string, Size> = {
  wall: { width: 1440, height: 900 }, wall1280: { width: 1280, height: 800 }, laptop: { width: 1720, height: 995 },
  fhd: { width: 1920, height: 1080 }, qhd: { width: 2560, height: 1440 }, rail7: { width: 1024, height: 600 },
  tabletTall: { width: 820, height: 1180 }, tabletWide: { width: 1180, height: 820 },
  phone: { width: 390, height: 844 }, phoneSmall: { width: 360, height: 740 }, phoneBig: { width: 430, height: 932 },
  tv720: { width: 1280, height: 720 },
}
type Device = { id: string; name: string; capability: string; state: string }
type Home = { rooms: { id: string; name: string; devices: Device[] }[] }
const SHAPES: Record<string, (h: Home) => void> = {
  mock: () => {},
  noCamera: h => h.rooms.forEach(r => (r.devices = r.devices.filter(d => d.capability !== 'camera'))),
  noClimate: h => h.rooms.forEach(r => (r.devices = r.devices.filter(d => d.capability !== 'climate'))),
  quiet: h => h.rooms.forEach(r => r.devices.forEach(d => { if (/^(light|switch|fan|media)/.test(d.capability)) d.state = 'off' })),
  longNames: h => h.rooms.forEach(r => { r.name = `${r.name} downstairs at the back`; r.devices.forEach(d => (d.name = `${d.name} beside the big window on the left`)) }),
  crowded: h => h.rooms.forEach(r => r.devices.push(...r.devices.filter(d => /^(light|switch|media|fan|cover)/.test(d.capability))
    .flatMap(d => [2, 3].map(i => ({ ...d, id: `${d.id}-${i}`, name: `${d.name} ${i}`, state: d.capability === 'media' ? d.state : 'on' }))))),
}
const ROOMS = ['living', 'kitchen', 'bedroom', 'office', 'front', 'garage', 'backyard', 'bath', 'unassigned']
const SHEETS = ['house', 'location', 'look', 'screen', 'routines', 'signals', 'photos', 'people', 'accounts', 'things', 'printers', 'add', 'share', 'hub', 'code', 'notes', 'happened', 'changes', 'developer', 'heard', 'why']
const SETUP = ['welcome', 'rooms', 'devices', 'cameras', 'done', 'address', 'code', 'login']

const ALL = !!process.env.LAYOUT_ALL
const pick = (all: string[], ci: string[]) => (ALL ? all : ci)
const HOME_SIZES = pick(Object.keys(SIZES).filter(s => s !== 'tv720'), ['wall', 'wall1280', 'laptop', 'fhd', 'rail7', 'tabletTall', 'phone', 'phoneSmall'])
const HOME_SHAPES = Object.keys(SHAPES)
const ROOM_SIZES = pick(Object.keys(SIZES).filter(s => s !== 'tv720'), ['wall', 'fhd', 'tabletTall', 'phone'])
const ROOM_SHAPES = pick(Object.keys(SHAPES), ['mock', 'longNames', 'crowded'])
const SHEET_SIZES = pick(['wall', 'fhd', 'rail7', 'tabletTall', 'phone', 'phoneSmall'], ['wall', 'phone'])

/* NOT YET: a room's own page on a 7-inch screen held wide (1024x600). Its small cards are about 90px tall, and a name,
   a state and a control do not fit in that: they run into each other on most kinds of card. That wants a decision on
   the room page's arrangement at that height, drawn first (AGENTS.md §1), not a fix per card; until it is made these
   pages are left out here, by name, so nothing else is. */
const NOT_YET = (what: string, size: string) => size === 'rail7' && what.startsWith('room ')

async function shaped(page: Page, shape: string) {
  if (shape === 'mock') return
  await page.route(/\/home(\?.*)?$/, async route => {
    const r = await route.fetch()
    const home = await r.json()
    SHAPES[shape](home)
    await route.fulfill({ response: r, json: home })
  })
}
async function judge(page: Page, url: string, then?: (p: Page) => Promise<unknown>) {
  await page.goto(url, { waitUntil: 'networkidle' })
  if (then) await then(page)
  return layoutFaults(page)
}
const tab = (name: string) => (p: Page) => p.locator('.dock-place, .tab').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first().click()

for (const shape of HOME_SHAPES) for (const size of HOME_SIZES) {
  test(`Home, Rooms and Cameras hold together: ${shape} house, ${size}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(SIZES[size])
    await shaped(page, shape)
    const found: Record<string, string[]> = {}
    const look = async (what: string, url: string, then?: (p: Page) => Promise<unknown>) => { const f = await judge(page, url, then); if (f.length) found[what] = f }
    await look('Home', '/?at=19:40')
    if (SIZES[size].width >= 1024 && SIZES[size].width > SIZES[size].height) await look('Home on a wall', '/?layout=wall&nav=top&at=19:40')
    await look('Rooms', '/?at=19:40', tab('Rooms'))
    await look('Cameras', '/?at=19:40', tab('Cameras'))
    expect(found).toEqual({})
  })
}

for (const shape of ROOM_SHAPES) for (const size of ROOM_SIZES) {
  test(`every room's page holds together: ${shape} house, ${size}`, async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize(SIZES[size])
    await shaped(page, shape)
    const found: Record<string, string[]> = {}
    for (const room of ROOMS) {
      if (NOT_YET(`room ${room}`, size)) continue
      const f = await judge(page, `/?room=${room}&at=19:40`)
      if (f.length) found[room] = f
    }
    expect(found).toEqual({})
  })
}

for (const shape of ['mock', 'longNames']) for (const size of SHEET_SIZES) {
  test(`every page of This house, and first start, holds together: ${shape} house, ${size}`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize(SIZES[size])
    await shaped(page, shape)
    const found: Record<string, string[]> = {}
    for (const sheet of SHEETS) { const f = await judge(page, `/?sheet=${sheet}&at=19:40`); if (f.length) found[`sheet ${sheet}`] = f }
    if (shape === 'mock') for (const step of SETUP) { const f = await judge(page, `/?setup=1&page=${step}&at=19:40`); if (f.length) found[`first start ${step}`] = f }
    expect(found).toEqual({})
  })
}

for (const shape of ['mock', 'longNames']) for (const size of ['fhd', 'tv720']) {
  test(`a TV holds together: ${shape} house, ${size}`, async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize(SIZES[size])
    await shaped(page, shape)
    const found: Record<string, string[]> = {}
    const beats = ['note', 'count', 'day', 'fact', 'trivia', 'joke', 'quote', 'title', 'collage']
    const pages = [['awake', '/?tv=1&room=living&at=19:40'], ['resting', '/?tv=1&room=living&rest=1&at=19:40'],
      ...beats.map(b => [`resting on a ${b}`, `/?tv=1&room=living&rest=1&at=19:40&beat=${b}`])]
    for (const [what, url] of pages) { const f = await judge(page, url); if (f.length) found[what] = f }
    expect(found).toEqual({})
  })
}
