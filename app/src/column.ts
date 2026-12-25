// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A phone that keeps its own column down one side (design/duo/, A, chosen 21 December 2026).

   The iPhone Duo puts its clock, Wi-Fi and Dynamic Island in a column down the right edge, open and
   closed, and an app made for it draws its picture under that column and puts its own way around in it.
   The panel's bar goes there, turned on its side, and everything else keeps clear of it.

   A browser says so the only way a page can hear it: a safe-area inset on one side and not the other.
   A phone on its side reports the same inset on both sides (the notch could be at either end), so that
   is not a column, and nothing changes there. The Elyir app says so outright, because the house is framed
   inside the Houses app and a frame hears no safe area: the app sets window.shellColumn and fires
   shell:column, and the Houses app passes it on to the house as houses:column. What the app says wins. */
import { ref } from 'vue'
import { APP_ORIGINS } from './inapp'

export type Column = { side: 'left' | 'right'; width: number; top?: number }
export type Insets = { top: number; right: number; bottom: number; left: number }

const AT_LEAST = 40     // a column, not a rounded corner
const NONE = 8          // the other side, which has to be clear

export function columnOf(i: Insets): Column | null {
  if (i.right >= AT_LEAST && i.left <= NONE) return { side: 'right', width: Math.round(i.right) }
  if (i.left >= AT_LEAST && i.right <= NONE) return { side: 'left', width: Math.round(i.left) }
  return null
}

/* The open Duo beside its column is about a small tablet on its side: whole cards in a grid, and Rooms as two
   panes. Measured on what is left beside the column, at the seam a tablet held tall stops being a phone. */
export const WIDE_BESIDE = 640
export const wideBeside = (width: number, c: Column | null) => !!c && width - c.width >= WIDE_BESIDE

/* Read off the page, because env() is the only place the phone says it: an element padded by the insets,
   measured, and measured again when the screen turns or unfolds. The Houses app in a browser reads it the same
   way, on its own window, and tells the house it frames. */
export function measure(): Insets {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
  document.body.appendChild(probe)
  const s = getComputedStyle(probe)
  const i = { top: parseFloat(s.paddingTop) || 0, right: parseFloat(s.paddingRight) || 0, bottom: parseFloat(s.paddingBottom) || 0, left: parseFloat(s.paddingLeft) || 0 }
  probe.remove()
  return i
}

/** What the app said, checked: undefined when it said nothing usable, null when it said there is no column. */
export function toldColumn(v: unknown): Column | null | undefined {
  if (v === null) return null
  const c = v as Partial<Column> | undefined
  if (!c || (c.side !== 'left' && c.side !== 'right')) return undefined
  const width = Number(c.width), top = Number(c.top ?? 0)
  if (!(width > 0 && width < 400) || !(top >= 0 && top < 1000)) return undefined
  return { side: c.side, width: Math.round(width), top: Math.round(top) }
}

export const column = ref<Column | null>(null)

let told: Column | null | undefined = toldColumn((globalThis as { shellColumn?: unknown }).shellColumn)
let read = () => {}

const same = (a: Column | null, b: Column | null) => a?.side === b?.side && a?.width === b?.width && a?.top === b?.top

if (typeof window !== 'undefined') {
  addEventListener('shell:column', ev => {
    const got = toldColumn((ev as CustomEvent).detail)
    if (got !== undefined) { told = got; read() }
  })
  addEventListener('message', ev => {
    if (ev.source !== window.parent || ev.source === window || !APP_ORIGINS.includes(ev.origin) || ev.data?.type !== 'houses:column') return
    const got = toldColumn(ev.data.column)
    if (got !== undefined) { told = got; read() }
  })
}

export function watchColumn() {
  read = () => {
    const c = told !== undefined ? told : columnOf(measure())
    if (!same(c, column.value)) column.value = c
  }
  read()
  addEventListener('resize', read)
  screen.orientation?.addEventListener?.('change', read)
}
