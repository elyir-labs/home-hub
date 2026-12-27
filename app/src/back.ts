/*
 * Going back, by a button or by a swipe from the left edge (design/duo/, Back A with the swipe, 27 December 2026).
 *
 * A page that has somewhere to go back to says so here, and whatever is on top wins: a room, the list of things to
 * sort, a page of This house. On a phone with its own column the one Back button stands above the rail, and on every
 * phone and on the Duo a finger from the left edge drags the page off to the right, the page it came from showing in
 * the space it leaves. Past a third of the way, or quickly, it goes back; otherwise it slides home. A wall keeps its
 * buttons.
 */
import { markRaw, onMounted, onUnmounted, reactive, shallowReactive } from 'vue'

export type Behind = 'tab' | 'doors' | null

export interface Way {
  go: () => void
  /* whether this page has a way back right now */
  when: () => boolean
  /* the element that moves with the finger */
  page: () => HTMLElement | null
  /* what shows in the space the page leaves: the tab it came from, This house's list, or only the backdrop */
  behind?: Behind
  /* false for a way back that already has its own button on the page, as editing a room's Done does */
  rail?: boolean
  /* while it has no way back of its own, nothing under it goes back either: This house on its list */
  blocks?: boolean
}

const ways = shallowReactive<Way[]>([])

export function backWay(): Way | null {
  for (let i = ways.length - 1; i >= 0; i--) {
    const w = ways[i]
    if (w.when()) return w
    if (w.blocks) return null
  }
  return null
}

export function useBack(way: Way) {
  markRaw(way)
  onMounted(() => ways.push(way))
  onUnmounted(() => { const i = ways.indexOf(way); if (i >= 0) ways.splice(i, 1) })
}

/* the swipe under way: which page, how far, and how wide the space it moves in */
export const swipe = reactive({ way: null as Way | null, dx: 0, left: 0, top: 0, width: 0, height: 0 })

const EDGE = 28          // px from the left edge a swipe may start
const DECIDE = 10        // px before the swipe knows whether it is sideways
const FLICK = 0.45       // px/ms that counts as quick
const SLIDE = 220        // ms for the page to finish going, or to come back

export function swipeBack(available: () => Way | null): () => void {
  let start: { x: number; y: number; t: number; way: Way; el: HTMLElement } | null = null
  let sideways = false
  let last = { x: 0, t: 0, v: 0 }
  let settling = false

  function place(el: HTMLElement, dx: number) {
    swipe.dx = dx
    el.style.transform = dx ? `translateX(${dx}px)` : ''
  }
  function done(el: HTMLElement) {
    el.style.transition = 'none'
    el.style.transform = ''
    el.style.willChange = ''
    void el.offsetWidth
    el.style.transition = ''
    delete document.documentElement.dataset.swiping
    swipe.way = null
    swipe.dx = 0
    settling = false
  }

  function down(e: TouchEvent) {
    if (settling || e.touches.length !== 1) return
    const tch = e.touches[0]
    const way = available()
    const el = way?.page()
    if (!way || !el) return
    /* from the page's own left edge, which on a phone whose pages stand in from the screen's edge is a little in */
    const box = el.getBoundingClientRect()
    if (tch.clientY < box.top || tch.clientY > box.bottom || tch.clientX < Math.max(0, box.left - 16) || tch.clientX > box.left + EDGE) return
    start = { x: tch.clientX, y: tch.clientY, t: e.timeStamp, way, el }
    sideways = false
    last = { x: tch.clientX, t: e.timeStamp, v: 0 }
  }
  function move(e: TouchEvent) {
    if (!start) return
    const tch = e.touches[0]
    const dx = tch.clientX - start.x, dy = tch.clientY - start.y
    if (!sideways) {
      if (Math.abs(dx) < DECIDE && Math.abs(dy) < DECIDE) return
      if (Math.abs(dy) >= Math.abs(dx) || dx < 0) { start = null; return }
      sideways = true
      const box = start.el.getBoundingClientRect()
      Object.assign(swipe, { left: box.left, top: box.top, width: box.width, height: box.height })
      swipe.way = start.way
      start.el.style.transition = 'none'
      start.el.style.willChange = 'transform'
      document.documentElement.dataset.swiping = ''
    }
    e.preventDefault()
    /* the touch's own time, not when this handler got to it: a busy page would read every flick as slow */
    const dt = e.timeStamp - last.t
    if (dt > 0) last = { x: tch.clientX, t: e.timeStamp, v: (tch.clientX - last.x) / dt }
    place(start.el, Math.max(0, tch.clientX - start.x))
  }
  function up() {
    if (!start) return
    const { el, way } = start
    start = null
    if (!sideways) return
    const going = swipe.dx > swipe.width / 3 || (last.v > FLICK && swipe.dx > 40)
    settling = true
    el.style.transition = `transform ${SLIDE}ms cubic-bezier(.2,.8,.2,1)`
    place(el, going ? swipe.width : 0)
    setTimeout(() => {
      if (!going) { done(el); return }
      way.go()
      /* the page it came from is already drawn behind, so the page stays off to the right until it has gone and the
         new one has taken its place; only then does the stage come back, without moving */
      const begun = performance.now()
      const gone = () => !ways.includes(way) || !way.when()
      const wait = () => (gone() && performance.now() - begun > 32) || performance.now() - begun > 800
        ? requestAnimationFrame(() => done(el)) : requestAnimationFrame(wait)
      requestAnimationFrame(wait)
    }, SLIDE)
  }

  const opts = { passive: false, capture: true } as AddEventListenerOptions
  document.addEventListener('touchstart', down, opts)
  document.addEventListener('touchmove', move, opts)
  document.addEventListener('touchend', up, opts)
  document.addEventListener('touchcancel', up, opts)
  return () => {
    document.removeEventListener('touchstart', down, opts)
    document.removeEventListener('touchmove', move, opts)
    document.removeEventListener('touchend', up, opts)
    document.removeEventListener('touchcancel', up, opts)
  }
}
