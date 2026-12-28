// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What a person sees as broken, read off any screen without knowing what is on it: a word split across two lines
   because its box is narrower than the word ("6 / mo / on" in a 40px card, 27 December 2026), words running out of a
   box that hides its overflow, a card squeezed to a sliver, buttons on top of each other, and anything past the edge of
   a screen that doesn't scroll there. cut.spec.ts reads the decided rule ("Nothing is cut off") for one house; this
   reads every screen layout.spec.ts opens, for houses of other shapes and screens of other sizes, which is where the
   bugs were. Each fault names the element and its words, so a failure reads without a screenshot. */
import type { Page } from '@playwright/test'

/* A screen is judged at rest: fonts in, and every animation that ends has ended (cards arriving are mid-flight for
   over a second, and two cards passing each other is not a collision). One that loops, a breathing dot, never ends. */
export async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const until = performance.now() + 4000
    while (performance.now() < until) {
      const running = document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)
      if (!running.length) break
      await new Promise(r => setTimeout(r, 100))
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  })
}

export async function layoutFaults(page: Page): Promise<string[]> {
  await settle(page)
  return page.evaluate(() => {
    const found = new Set<string>()
    const name = (el: Element) => `${el.tagName.toLowerCase()}${[...el.classList].slice(0, 3).map(c => `.${c}`).join('')}`
    const words = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
    const quiet = (el: Element) => !!el.closest('[aria-hidden="true"], .sheet-back:not(.open), [inert], .going, .gone')
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return false
      if (!el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false   // inside a closed <details>, too
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e)
        if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return false
      }
      return !quiet(el)
    }
    const ownText = (el: Element) => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())
    const clips = (s: CSSStyleDeclaration) => /hidden|clip/.test(s.overflowX) || /hidden|clip/.test(s.overflowY)
    const scrolls = (s: CSSStyleDeclaration) => /auto|scroll/.test(s.overflowX) || /auto|scroll/.test(s.overflowY)

    /* words under a sheet or a scrim are not being read; only what is on top is judged */
    const onTop = (el: Element) => {
      const r = el.getBoundingClientRect()
      const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)
      if (r.bottom < 0 || r.top > innerHeight) return true   // scrolled out of view: nothing covers it
      const hit = document.elementFromPoint(x, y)
      if (!hit || el.contains(hit) || hit.contains(el)) return true
      let common: Element | null = hit
      while (common && !common.contains(el)) common = common.parentElement
      return !!common && !(common === document.documentElement || common === document.body || common.id === 'app' || common.parentElement?.id === 'app')
    }
    /* a is in a box that scrolls and b is not: a can be scrolled out from under b */
    const scrollsClear = (a: Element, b: Element) => {
      for (let e = a.parentElement; e; e = e.parentElement) {
        const st = getComputedStyle(e)
        if ((/auto|scroll/.test(st.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/auto|scroll/.test(st.overflowX) && e.scrollWidth > e.clientWidth + 1)) return !e.contains(b)
      }
      return false
    }
    const floats = (el: Element) => { for (let e: Element | null = el; e; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return true; return false }
    const texts: Element[] = []
    for (const el of document.querySelectorAll('body *')) if (ownText(el) && !['SCRIPT', 'STYLE', 'TEMPLATE', 'svg', 'title'].includes(el.tagName) && shown(el)) texts.push(el)

    /* a word broken across lines: one word whose letters land on two lines */
    for (const el of texts) {
      if (!onTop(el)) continue
      for (const n of el.childNodes) {
        if (n.nodeType !== 3) continue
        const s = n.textContent!
        for (const m of s.matchAll(/[^\s\-‐–—/]{2,}/g)) {   // a line may end after a hyphen or a slash
          const range = document.createRange()
          range.setStart(n, m.index!)
          range.setEnd(n, m.index! + m[0].length)
          const tops = new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top / 4)))
          if (tops.size > 1) { found.add(`word broken across lines in ${name(el)}: "${m[0]}" (${words(el)})`); break }
        }
      }
    }

    /* a sentence squeezed into a column a word wide: nearly every word on a line of its own */
    for (const el of texts) {
      if (!onTop(el)) continue
      const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent!.trim())
      const count = own.map(n => n.textContent!).join(' ').trim().split(/\s+/).length
      if (count < 5) continue
      const tops = new Set<number>()
      for (const n of own) {
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top / 4))
      }
      if (tops.size >= 5 && tops.size >= count * 0.75) found.add(`a word a line in ${name(el)}: ${words(el)}`)
    }

    /* words drawn under something else on the same screen: a card's own buttons over its label, one card over the next.
       Read down the stack of what is painted at the words' middle: a transparent box laid over them (a card's stretched
       button) hides nothing, and an open sheet is a layer of its own, not a collision. */
    const paints = (e: Element) => {
      const st = getComputedStyle(e)
      if (parseFloat(st.opacity) < 0.05 || st.visibility === 'hidden') return false
      if (/^(IMG|VIDEO|CANVAS|svg|INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || ownText(e)) return true
      const bg = st.backgroundColor.match(/[\d.]+/g)
      // An empty gradient over everything is a wash for legibility, not a cover; readable.spec judges the contrast.
      const wash = !e.children.length && /gradient/.test(st.backgroundImage) && !/url\(/.test(st.backgroundImage)
      if (wash && (!bg || (bg.length === 4 && parseFloat(bg[3]) <= 0.1))) return false
      return st.backgroundImage !== 'none' || (!!bg && (bg.length < 4 ? bg.length === 3 : parseFloat(bg[3]) > 0.1))
    }
    const layer = (e: Element) => e.closest('.sheet-back, [role="dialog"], .sheet, .pane')
    for (const el of texts) {
      const range = document.createRange()
      range.selectNodeContents(el)
      const r = range.getBoundingClientRect()
      if (r.width < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
      if (!onTop(el.parentElement!)) continue
      const stack = document.elementsFromPoint(Math.min(r.left + r.width / 2, innerWidth - 1), Math.min(r.top + r.height / 2, innerHeight - 1))
      for (const hit of stack) {
        if (el.contains(hit) || hit.contains(el)) break
        if (!paints(hit) || layer(hit) !== layer(el) || scrollsClear(el, hit) || floats(hit) !== floats(el)) continue
        let common: Element | null = hit
        while (common && !common.contains(el)) common = common.parentElement
        if (!common || common === document.body || common.id === 'app' || common.parentElement?.id === 'app') break
        found.add(`words under ${name(hit)}: ${name(el)} "${words(el)}"`)
        break
      }
    }

    /* words running out of a box that hides what overflows, the box's own or an ancestor's */
    for (const el of texts) {
      const s = getComputedStyle(el)
      if (!onTop(el.parentElement!)) continue
      if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) { found.add(`ends in "…" ${name(el)}: ${words(el)}`); continue }
      if (s.webkitLineClamp && s.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 2) { found.add(`clamped ${name(el)}: ${words(el)}`); continue }
      if (clips(s) && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 4)) { found.add(`words cut by their own box ${name(el)}: ${words(el)}`); continue }
      const range = document.createRange()
      range.selectNodeContents(el)
      const r = range.getBoundingClientRect()
      if (r.width < 1) continue
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const as = getComputedStyle(a)
        if (scrolls(as) || a.hasAttribute('data-scrolled')) break   // whoever can scroll to it can read it; data-scrolled is a row the remote's arrows move
        if (!clips(as)) continue
        const b = a.getBoundingClientRect()
        const outX = /hidden|clip/.test(as.overflowX) && (r.left < b.left - 2 || r.right > b.right + 2)
        const outY = /hidden|clip/.test(as.overflowY) && (r.top < b.top - 3 || r.bottom > b.bottom + 3)
        if ((outX || outY) && onTop(a)) { found.add(`words cut by ${name(a)}: ${name(el)} "${words(el)}"`); break }
      }
    }

    /* a card squeezed to a sliver */
    for (const el of document.querySelectorAll('.tile, .bento-card, .room-card, .rest-chip, .card')) {
      if (!shown(el) || !words(el)) continue
      const r = el.getBoundingClientRect()
      if (r.width < 96) found.add(`squeezed to ${Math.round(r.width)}px wide ${name(el)}: ${words(el)}`)
    }

    /* buttons on top of each other: two that can both be reached, partly covering one another. A sheet over the page
       hides what is under it rather than colliding with it, a stretched button under a card's own controls is drawn so,
       and a page scrolling under a floating bar can be scrolled clear of it. */
    const reachable = (el: Element, r: DOMRect) => { const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (el.contains(hit) || hit.contains(el)) }
    const buttons = [...document.querySelectorAll('button, a[href], [role="button"], input, select, textarea')].filter(shown)
    const boxes = buttons.map(b => b.getBoundingClientRect())
    const live = buttons.map((b, i) => reachable(b, boxes[i]))
    for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
      const a = buttons[i], b = buttons[j]
      if (!live[i] || !live[j] || a.contains(b) || b.contains(a)) continue
      const pile = a.closest('[data-overlap]')   // drawn overlapping on purpose, as faces in a row are
      if (pile && pile.contains(b)) continue
      const p = boxes[i], q = boxes[j]
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)
      if (w <= 2 || h <= 2) continue
      const small = Math.min(p.width * p.height, q.width * q.height)
      if (w * h > 0.95 * small) continue
      if (floats(a) !== floats(b) || scrollsClear(a, b) || scrollsClear(b, a)) continue
      found.add(`buttons overlap: ${name(a)} "${words(a)}" and ${name(b)} "${words(b)}"`)
    }

    /* past the edge of a screen that doesn't scroll sideways */
    const page = document.scrollingElement!
    if (page.scrollWidth > innerWidth + 1) found.add(`the page scrolls sideways: ${page.scrollWidth}px on a ${innerWidth}px screen`)
    for (const el of texts) {
      const range = document.createRange()
      range.selectNodeContents(el)
      const r = range.getBoundingClientRect()
      if (r.width < 1 || (r.right <= innerWidth + 1 && r.left >= -1)) continue
      let inScroller = false
      for (let a = el.parentElement; a; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX) || a.hasAttribute('data-scrolled')) { inScroller = true; break }
      if (!inScroller) found.add(`words past the screen's edge ${name(el)}: ${words(el)}`)
    }
    for (const el of buttons) {
      const r = el.getBoundingClientRect()
      if (r.right <= innerWidth + 1 && r.left >= -1) continue
      let inScroller = false
      for (let a = el.parentElement; a; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX) || a.hasAttribute('data-scrolled')) { inScroller = true; break }
      if (!inScroller) found.add(`button past the screen's edge ${name(el)}: ${words(el) || el.getAttribute('aria-label') || ''}`)
    }
    return [...found]
  })
}
