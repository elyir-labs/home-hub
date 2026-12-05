// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Wall: the weather large on the left, and what is on beside it.

   The arrangement is the whole of this layout, so that is what gets asserted -- where things are
   relative to each other, not what they look like. Two of these would pass under Rail as well; the
   ones that matter are that the weather is BESIDE the row rather than above it, and that the row is
   taller here, which is what the greeting's absence buys. */
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/?layout=wall&nav=top&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.bento').first()).toBeVisible()
  await page.waitForTimeout(1500)                 // past the row's arrival
})

test('the house is set to it, and it is its own arrangement', async ({ page }) => {
  expect(await page.getAttribute('.shell', 'data-layout')).toBe('wall')
  await expect(page.locator('.wall-home')).toHaveCount(1)
  await expect(page.locator('.rail-home')).toHaveCount(0)
})

test('there is no greeting taking the top of the screen', async ({ page }) => {
  // the thing Wall is: the row starts near the top because nothing is above it but the bar
  await expect(page.locator('.rail-greet')).toHaveCount(0)
  const row = (await page.locator('.bento').boundingBox())!
  const bar = (await page.locator('.topbar').boundingBox())!
  expect(row.y - (bar.y + bar.height), 'something is sitting between the bar and the row')
    .toBeLessThan(180)
})

test('the weather is beside the row, not above it', async ({ page }) => {
  const wx = (await page.locator('.wall-wx').boundingBox())!
  // the first CARD, not the row: the row spans the whole screen and passes UNDER the weather, which
  // is what lets a swiped card travel across it. What must be clear of the weather is where the row
  // comes to rest, not where its scroller begins.
  const card = (await page.locator('.bento-card').first().boundingBox())!
  expect(wx.x + wx.width, 'the weather overlaps the row at rest').toBeLessThanOrEqual(card.x + 1)
  // and it is actually large: the board gives it just under a third of the screen
  expect(wx.width).toBeGreaterThan(260)
  expect(wx.height).toBeGreaterThan(380)
  // the pane hangs in front of the drawing rather than sitting under it
  const art = (await page.locator('.wall-cloud').boundingBox())!
  const loz = (await page.locator('.wall-loz').boundingBox())!
  expect(loz.x, 'the pane is not in front of the drawing at all').toBeLessThan(art.x + art.width)
  expect(loz.x, 'the pane covers the drawing instead of overlapping it').toBeGreaterThan(art.x)
})

test('the row is taller than the rail can afford', async ({ page }) => {
  const wall = (await page.locator('.bento').boundingBox())!.height
  await page.goto('/?layout=rail&nav=top&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.bento').first()).toBeVisible()
  await page.waitForTimeout(1500)
  const rail = (await page.locator('.bento').boundingBox())!.height
  expect(wall, `wall ${wall} is not taller than rail ${rail}`).toBeGreaterThan(rail + 40)
})

test('it still carries everything Home must carry', async ({ page }) => {
  // layout.ts is explicit that these are not negotiable per-layout: the command box, anything
  // asking to be let in, the nudges, and Needs a look. A layout that drops one strands somebody.
  await expect(page.locator('.bottombar .say-box'), 'no way to tell the house anything').toHaveCount(1)
  await expect(page.locator('.nudges'), 'nowhere for an update or a found device to be offered').toHaveCount(1)
})

/* The two constants this layout brings with it. Wall is the only arrangement allowed any, so the
   half of this that matters is the second half: that Rail is standing exactly where it was. A
   typeface that leaked would not look like a bug, it would look like a redesign. */
test('it brings its own type and corners, and leaves the other arrangements where they were', async ({ page }) => {
  const look = () => page.evaluate(async () => {
    await document.fonts.ready
    const card = document.querySelector('.bento .tile')!
    const asked = getComputedStyle(document.querySelector('.shell')!).fontFamily.split(',')[0].replace(/['"]/g, '')
    return {
      asked,
      // asking for a face the browser does not have is the same as not asking
      loaded: document.fonts.check(`16px "${asked}"`),
      radius: getComputedStyle(card).borderRadius,
    }
  })

  // the top bar's clock goes with the typeface, and so does every title: `display` resolves --sans
  // now, so what a layout answers on the shell is what its headings and its chrome say too. The
  // clock is the sharpest test of it, being the house's own chrome rather than the layout's.
  const clock = () => page.evaluate(() =>
    getComputedStyle(document.querySelector('.topbar-time')!).fontFamily.split(',')[0].replace(/['"]/g, ''))

  const wall = await look()
  expect(wall.asked, 'Wall is not in its own typeface').toBe('Plus Jakarta Sans Variable')
  expect(wall.loaded, 'the typeface was asked for but never loaded, so this is the fallback').toBe(true)
  expect(wall.radius).toBe('28px')
  expect(await clock(), 'the clock is not in the face the rest of the arrangement is').toBe('Plus Jakarta Sans Variable')

  await page.goto('/?layout=rail&nav=top&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.bento').first()).toBeVisible()
  await page.waitForTimeout(800)
  const rail = await look()
  expect(rail.asked, "Wall's typeface leaked into the Rail").toBe('Instrument Sans Variable')
  expect(rail.radius, "Wall's corners leaked into the Rail").toBe('26px')
  expect(await clock(), "Wall's clock leaked into the Rail").toBe('Instrument Sans Variable')
})

/* The panel with everything taken away is still this panel. Rest is the screen a wall is looked at
   on longest -- most of a day, from across a room -- so a house that woke in one typeface and
   rests in another has changed its mind while nobody was watching. Its own navigation, because the
   resting screen is reached by a query rather than by waiting out the idle timer. */
test('it rests in the typeface it woke in', async ({ page }) => {
  const resting = async (url: string) => {
    await page.goto(url, { waitUntil: 'networkidle' })
    await expect(page.locator('.idle-time')).toBeVisible()
    return page.evaluate(async () => {
      await document.fonts.ready
      return getComputedStyle(document.querySelector('.idle-time')!).fontFamily.split(',')[0].replace(/['"]/g, '')
    })
  }
  expect(await resting('/?layout=wall&rest=1&at=22:00'), 'Wall rests in a face it did not wake in')
    .toBe('Plus Jakarta Sans Variable')
  expect(await resting('/?layout=rail&rest=1&at=22:00'), "Wall's typeface leaked into the Rail's resting screen")
    .toBe('Instrument Sans Variable')
})

/* Centered, where design/nightfall draws it flush left, and panel.css says why: the board's pane is
   nearly filled by its numerals and this one is not, so flush left leaves a wedge of empty glass
   down one side of a shape that has no sides.

   The axis rather than the rule. text-align is a property and a property is not a promise; what
   has to hold is that the lines and the 100px radius around them share a center, which stays true
   however the pane is later made to fill. */
test('the weather reads on the pane\'s own axis', async ({ page }) => {
  // the INK, not the box. Each line is a block that fills the pane's content box whichever way it
  // is aligned, so a bounding box here reads the same flush left as centered and asserts nothing.
  // A range over the text measures where the glyphs actually land.
  const off = await page.evaluate(() => {
    const ink = (sel: string) => {
      const r = document.createRange()
      r.selectNodeContents(document.querySelector(sel)!)
      const b = r.getBoundingClientRect()
      return b.x + b.width / 2
    }
    const loz = document.querySelector('.wall-loz')!.getBoundingClientRect()
    const axis = loz.x + loz.width / 2
    return ['.wall-temp', '.wall-says', '.wall-sub'].map(s => [s, ink(s) - axis] as const)
  })
  for (const [line, d] of off)
    expect(Math.abs(d), `${line} sits ${d.toFixed(1)}px off the pane's center line`).toBeLessThan(2)
})

/* Wider than the board it was drawn on, which is where this one used to go wrong and where no other
   test in the suite looks: both projects run at 1440 or less, and the room head's cap was 1360 + a
   40px gutter, so at every width anybody tested it landed exactly where following the room would
   have. Past 1440 the grid kept going and the head did not, and the edit button hung in the middle
   of the screen with nothing to belong to. The invariant is the alignment, not the number. */
test('the edit button keeps to the room\'s own edge however wide the wall is', async ({ page }) => {
  await page.goto('/?room=living&at=19:40', { waitUntil: 'networkidle' })
  await expect(page.locator('.room-edit')).toBeVisible()
  for (const width of [1280, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 800 })
    await page.waitForTimeout(300)
    const edge = await page.evaluate(() => {
      const r = (sel: string) => Math.round(document.querySelector(sel)!.getBoundingClientRect().right)
      return { edit: r('.room-edit'), room: r('.room') }
    })
    expect(edge.edit, `at ${width}px the edit button left the room's right edge`).toBe(edge.room)
  }
})

/* Measured against the board rather than eyeballed. design/nightfall/Main.dc.html is 1440x900, so
   every number here is a share of the screen and holds at any size. The cards keep the proportions
   they were drawn at, which means their widths follow the row's height: the Rail's card lands near
   square and the board's is portrait, and a panel read from across a room wants portrait, because
   more of the house fits on it. */
test('the row is proportioned the way the board draws it', async ({ page }) => {
  const W = 1280, H = 800
  const box = async (sel: string, nth = 0) => {
    const b = (await page.locator(sel).nth(nth).boundingBox())!
    return { x: b.x / W, y: b.y / H, w: b.width / W, h: b.height / H }
  }
  const near = (got: number, want: number, what: string) =>
    expect(Math.abs(got - want), `${what}: ${(got * 100).toFixed(1)}% against the board's ${(want * 100).toFixed(1)}%`)
      .toBeLessThan(0.015)

  /* THE BAND is what the glance pair spans -- 180 to 728 on the board, 548 of 900 -- and it is the
     tallest thing in the row. Every full card is inset into it and centred on it, at two sizes: a
     card that is one device holds 83% of the band, and the scenes card, the only one carrying a
     list rather than a thing, holds 92%. design/nightfall page 4 has the three laid side by side.
     The widths follow each card's own height at the ratios the board drew, so 332/548 is applied
     to the inset height rather than to the band. */
  const BAND = 548 / 900, CARD = BAND * 0.83
  const MID = (180 + 548 / 2) / 900

  // what is playing: the board's 332/548, at the inset height
  const media = await box('.bento-card')
  near(media.x, 506 / 1440, 'the first card starts in the wrong place')
  near(media.h, CARD, 'what is playing is the wrong height')
  near(media.w, (CARD * 900 * 0.606) / 1440, 'what is playing is the wrong width')

  /* the glance column: two 252-wide cards where one tall card would be. Its x is derived rather
     than pinned at the board's 860, because a card's width follows its own height now -- inset the
     cards and everything after the first one moves left. That is not drift, it is the proportion
     being kept; what would be drift is the column landing somewhere the card before it does not
     explain. */
  const glance = await box('.bento-card', 1)
  near(glance.x, media.x + media.w + 18 / 1440, 'the glance column does not follow the card before it')
  near(glance.w, 252 / 1440, 'a glance card is the wrong width')

  /* and the composition itself, which is the thing that would drift without saying so: one centre line.
     The scenes card, the list the board drew at 92%, is the band's on a wall now (design/polish/, Nothing cut
     off), and the row's last place at this size is the card listing the rest, a card's height beside the
     others. */
  const rest = await box('.bento-rest')
  near(rest.h, CARD, 'the rest card is the wrong height')
  expect(rest.x + rest.w, 'the rest card runs past the screen\'s edge').toBeLessThanOrEqual(1 - 40 / W + 0.001)

  for (const [what, b] of [['what is playing', media], ['the rest card', rest]] as const)
    near(b.y + b.h / 2, MID, `${what} is not centred on the band`)
  const pair = await box('.bento-card', 2)          // the lower half of the glance column
  near(pair.y + pair.h - BAND / 2 - (180 / 900), MID - (180 / 900), 'the glance pair does not span the band')

  // the weather: 460 wide of 1440, and the pane 226x372 hung inside it
  // where the weather stops and the row starts, rather than the column's own width: the board's
  // block begins at the screen edge and the app's begins at the stage's padding, so the two
  // widths are not the same measurement even when the edge between them is in the same place
  const wx = await box('.wall-wx')
  near(wx.x + wx.w, 484 / 1440, 'the weather gives way to the row in the wrong place')
  const loz = await box('.wall-loz')
  near(loz.w, 226 / 1440, 'the pane is the wrong width')
  near(loz.h, 372 / 900, 'the pane is the wrong height')
})

/* The sky's drawing, actually drawn. It is the one thing on Home the house does not control and
   the first thing seen from across a room, and it is assembled from paint servers it defines
   itself -- a gradient for the cloud, a mask for the moon's bite. Both are addressed by id, so
   this asserts the drawing is asking ITSELF for them: the copy the top bar carries for a phone is
   hidden at this width, and a reference that lands there paints nothing at all (the cloud) or
   silently drops the mask (a full moon on every clear night). Neither failure logs anything --
   the sky simply comes up empty. */
test('the sky is drawn from its own materials, not a hidden copy of them', async ({ page }) => {
  const art = page.locator('.wall-cloud')
  await expect(art).toBeVisible()

  const refs = await art.evaluate(svg => {
    const out: { attr: string; found: boolean; ownDefs: boolean; hidden: boolean }[] = []
    for (const el of svg.querySelectorAll('*')) {
      for (const attr of ['fill', 'stroke', 'mask', 'filter', 'clip-path']) {
        const v = el.getAttribute(attr)
        const id = v?.match(/^url\(#(.+)\)$/)?.[1]
        if (!id) continue
        const target = svg.ownerDocument.getElementById(id)
        let hidden = false
        for (let n: Element | null = target; n; n = n.parentElement) {
          if (getComputedStyle(n).display === 'none') { hidden = true; break }
        }
        out.push({ attr: `${el.tagName}.${attr}`, found: !!target, ownDefs: !!target && target.closest('svg') === svg, hidden })
      }
    }
    return out
  })

  expect(refs.length, 'the drawing references nothing, so this test is asserting nothing').toBeGreaterThan(1)
  for (const r of refs) {
    expect(r.found, `${r.attr} points at an id nothing answers to`).toBe(true)
    expect(r.ownDefs, `${r.attr} is painted from another copy of the drawing`).toBe(true)
    expect(r.hidden, `${r.attr} is painted from a hidden subtree, which paints nothing`).toBe(false)
  }
})

/* A thermostat in the row, which is the card with the most on it: an icon and a name, the number
   with a step either way, and one line saying what the house is doing. The tile writes that line
   twice -- once at a card's width and once short enough for a third -- and the size picks which,
   so a card showing both is a card saying the same thing twice. It cost more than a repeat: in
   this row .clim-center is `display: contents`, so the spare line becomes a grid item of its own
   in the first column, widens it past the step button, and walks the number off the center of the
   card it is the subject of. */
test('a thermostat in the row says what it is doing once, under a centered number', async ({ page }) => {
  const card = page.locator('.bento .tile.climate').first()
  await expect(card).toBeVisible()

  const lines = await card.locator('.clim-doing, .clim-short, .clim-glance').evaluateAll(
    els => els.filter(e => getComputedStyle(e).display !== 'none').map(e => e.textContent!.trim()))
  expect(lines, `the state line is on the card ${lines.length} times: ${JSON.stringify(lines)}`).toHaveLength(1)

  const off = await card.evaluate(el => {
    const mid = (e: Element) => { const r = e.getBoundingClientRect(); return (r.left + r.right) / 2 }
    return Math.abs(mid(el.querySelector('.clim-face')!) - mid(el.querySelector('.tile-body')!))
  })
  expect(off, 'the number is not on the card\'s center line').toBeLessThan(1)
})

/* The weather receding as the row is swiped across it was tested here until 4 December 2026. A wall's row ends at
   the screen's edge now (design/polish/, Nothing cut off) and is not swiped, so there is nothing for it to recede from. */
