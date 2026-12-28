<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * The row of what is on, and everything it knows how to do: compose itself,
 * arrive, and tell CSS where its edges are.
 *
 * It lives apart from any one arrangement because two of them use it. Rail puts
 * it under a greeting with the weather in the corner; Wall gives the weather the
 * left third and lets the row have the rest of the screen. Neither of those is a
 * fact about the row, and a row that had to be told which one it was in would be
 * a row that could disagree with itself in two places.
 *
 * The row is composed, not just listed. As drawn: what is playing first and
 * tall; then the two glance cards -- a camera and the thermostat -- stacked in
 * one column; then the lit things; then the evening's two scenes as a card of
 * their own; then whatever is left. A row of equal boxes is a spreadsheet, and
 * the difference between that and a room is the one small column.
 */
import { TALL_AT, TALL_ROW } from '../look'
import { column, wideBeside } from '../column'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ago, cap, deviceById, done, doneLine, iconFor, justDone, keptPrints, perform, roomOf, scenesFor, shortName, store, whatsOn } from '../store'
import { chipAct, chipFit, chipLevel, chipLook, chipPlaces, restHead } from '../restcard'
import { follows } from '../music'
import { printCards } from '../printers'
import PrintCard from '../tiles/PrintCard.vue'
import { leave } from '../leaving'
import { alwaysIds, fitRow, homeRow, leftLine, type RowCard } from '../onhome'
import type { Device, Printer, Room } from '../api'
import Icon from '../Icon.vue'
import SceneBar from '../SceneBar.vue'
import CameraTile from '../tiles/CameraTile.vue'
import ClimateTile from '../tiles/ClimateTile.vue'
import LightTile from '../tiles/LightTile.vue'
import MediaTile from '../tiles/MediaTile.vue'
import PlainTile from '../tiles/PlainTile.vue'
import { t } from '../words'

/* woke: counts the times the panel has come back from rest, so the row can
   arrive again rather than only on the first load. `when` names the part of the
   day the scenes card serves, and comes from the arrangement above because that
   is where the clock already is. */
/* fit: the row fills the screen above the dock, so a tall one can be fitted to it. edge: the row stops at the
   screen's edge and its last place holds the rest (design/polish/, Cut-MoreC); the scenes are then the band's. */
const props = defineProps<{ rooms: Room[]; when: string; woke?: number; fit?: boolean; edge?: boolean }>()
const emit = defineEmits<{ rooms: [] }>()

/* The row's cards, in the order drawn. A device is a card; the scenes are one
   card among them ('scenes'), so the grid can place them all the same way. */
type Card = RowCard<Printer>
const cameras = computed(() => props.rooms.flatMap(r => r.devices.filter(d => cap(d) === 'camera')))
const climates = computed(() => props.rooms.flatMap(r => r.devices.filter(d => cap(d) === 'climate')))
/* A card here stands for something that is on, so turning it off would take it out of the row. It does
   not, and that is the rule this row is built around: a card you have just quieted KEEPS ITS PLACE --
   drained, saying what it now is and when -- until the panel looks away. A card going out from under
   the finger that touched it is the wrong answer to "did that work", and the row closing over the gap
   moves every other card under the hand as well. Tapping it again puts the thing back, which is where
   the undo lives now. store.ts (`done`) says what clears them; App.vue says when.

   The beat below is what is left for the other way a card can stop being on: a routine, or somebody in
   another room. Nobody's hand is on the screen for that one, so it reads itself off and goes.
   Held rather than computed, because a card keeping its place is the whole point, and a row rebuilt
   from what is still on has no place to keep. */
const followsLead = (d: Device) => { const r = cap(d) === 'media' && roomOf(d); return !!r && follows(d, r) }   // a song on a pair of speakers is one card (design/speaker-pair/)
const live = computed(() => whatsOn().filter(d => cap(d) !== 'camera' && cap(d) !== 'climate' && !followsLead(d)))
const going = reactive<Record<string, true>>({})   // still in the row, on its way out
const gone = reactive<Record<string, true>>({})    // and now faded
const on = ref<Device[]>([])
const lead = ref<string | null>(null)   // the speaker holding the tall first card
function close(now: Device[]) {
  const rest = new Map(now.map(d => [d.id, d]))
  const kept: Device[] = []
  for (const d of on.value) {
    const still = rest.get(d.id)
    if (still) { kept.push(still); rest.delete(d.id) }
    /* The house's copy, not the one this row was holding. The hub answers a tap by sending the device
       again as a new object, so the held one is left behind the moment the light says "off" -- and the
       tap that turns it back on then guessed "on" into that orphan, the store never saw the light come
       on, the kept mark came off, and the card left with a finger still on it. */
    else if (going[d.id] || done[d.id]) kept.push(deviceById(d.id) ?? d)
  }
  /* Kept cards this row has never held: Home was left and come back to while one was standing. They
     join at the end rather than being lost, so what you did is still here however you got back. */
  const held = new Set([...kept, ...rest.values()].map(d => d.id))
  const back = justDone().filter(d => !held.has(d.id) && cap(d) !== 'camera' && cap(d) !== 'climate')
  on.value = [...kept, ...rest.values(), ...back]
  /* The tall first card is a speaker's, and it STAYS that speaker's while its card is in the row. It
     used to be picked afresh on every change -- the first one playing -- so pausing the TV while the
     Sonos played put the Sonos where the TV had been, under the finger that had just paused it, and
     sent the TV to the far end. Only when its card leaves does the slot go to someone else. */
  const media = on.value.filter(d => cap(d) === 'media')
  if (!media.some(d => d.id === lead.value))
    lead.value = (media.find(d => d.state === 'playing') ?? media[0])?.id ?? null
}
watch(live, (now, was) => {
  for (const d of was ?? []) {
    /* leaving.ts has the beat, the fade and the sweep -- and the reason the fade must check the card
       is still going, which is what a wall that rested with a speaker playing found out. */
    if (!now.some(x => x.id === d.id) && !going[d.id] && !done[d.id]) leave(d.id, going, gone, () => close(live.value))
  }
  close(now)
}, { immediate: true })
/* Swept: the panel looked away and the kept cards are not owed a place any more. No beat and no fade --
   the whole point of the moment is that there is nobody in front of it to see one. */
watch(() => Object.keys(done).length, () => close(live.value))
/* When a kept card was quieted, re-read on the half-minute so "just now" does not sit there for an hour.
   Only the WHEN: the card's own state line is already saying what it is, and a corner chip repeating
   "Off" next to the word Off is the kind of thing a wall panel has no room for. */
const tick = ref(Date.now())
let minute: number | undefined
onMounted(() => (minute = window.setInterval(() => (tick.value = Date.now()), 30000)))
onUnmounted(() => clearInterval(minute))
const keptLine = (d: Device) => done[d.id] && !live.value.some(x => x.id === d.id) ? ago(done[d.id].at / 1000, tick.value) : ''
const scenes = computed(() => scenesFor(null).length > 0)
/* A PRINT LEADS THE ROW, the way a show that is playing does (design/printers/NowB, chosen 2 October):
   it is the one thing in the house with an end time, and this is where the household already looks.
   Everything else moves along one card. Which prints, and in what order, is printers.ts's. */
const prints = computed(() => printCards(store.printers?.printers ?? [], keptPrints()))
const always = computed(() => alwaysIds().map(deviceById).filter((d): d is Device => !!d))
const cards = computed<Card[]>(() => {
  /* the glance cards, two to a column: the first column pairs a camera with the
     thermostat, as drawn, and the rest follow in their own columns at the end */
  const [cam0, ...cams] = cameras.value, [clim0, ...clims] = climates.value
  const glance = [cam0, clim0, ...cams, ...clims].filter((d): d is Device => !!d)
  return homeRow({ prints: prints.value, on: on.value, lead: lead.value, glance, always: always.value, scenes: scenes.value && !props.edge })
})
const empty = computed(() => !cards.value.length)

/* A tall screen (design/every-screen/, Tall10): the row becomes a grid three across that fits the screen,
   and the last place says what is left and opens Rooms. How many rows fit is measured, because what is
   above the row (a nudge, a longer sentence) changes it; each row is about as tall as a card is wide. */
const tallMq = window.matchMedia(TALL_ROW)
const tallNow = ref(tallMq.matches)
const onTall = () => (tallNow.value = tallMq.matches)
/* ...and the open Duo beside its column, which is held wide but arranged as a tall screen is (design/duo/, A) */
const tall = computed(() => tallNow.value || wideBeside(window.innerWidth, column.value))
const GAP = 18, CELL = 200, WIDE_CELL = 150
const rows = ref(0), across = ref(3)
let sized: ResizeObserver | undefined
function measure() {
  const h = bento.value?.parentElement?.clientHeight ?? 0
  across.value = window.innerWidth < TALL_AT ? 2 : 3   // a 7-inch hung tall is two across; the size rule counts the screen, not the row
  bento.value?.style.setProperty('--across', String(across.value))
  /* a screen held wide is short: its cards are smaller so two rows of them fit (design/duo/, A) */
  const cell = wideBeside(window.innerWidth, column.value) ? WIDE_CELL : CELL
  setRows(Math.max(1, Math.floor((h + GAP) / (cell + GAP))), h)
}
function setRows(n: number, h: number) {
  rows.value = n
  bento.value?.style.setProperty('--cell', `${Math.floor((h - GAP * (n - 1)) / n)}px`)
}
/* A card can need more height than its share: a playing TV's cover, its buttons and its volume do not shrink to a
   short row, so the row grows and the last one ran past the foot of the open Duo (26 December 2026). Once laid out,
   a grid that overflows takes a row fewer, and what no longer fits joins the card listing the rest. */
async function settleRows() {
  await nextTick()
  const el = bento.value, box = el?.parentElement
  if (!el || !box || !tall.value || rows.value <= 1) return
  const foot = box.getBoundingClientRect().bottom
  const lowest = Math.max(...[...el.children].map(k => k.getBoundingClientRect().bottom))
  if (lowest > foot + 1) setRows(rows.value - 1, box.clientHeight)
}
/* On a wall the row ends at the screen's edge: as many cards as fit whole, then a card listing the rest, in the
   room left before the edge or, when that is too narrow, under the last card, which gives it its lower half.
   Measured, because the cards' widths follow the screen's height. */
const upTo = ref(Infinity)
const beside = ref(0)
const END = 40, BESIDE = 230
async function edgeFit() {
  if (!props.edge) return
  upTo.value = Infinity
  beside.value = 0
  await nextTick()
  const el = bento.value
  if (!el) return
  el.scrollLeft = 0
  const kids = [...el.children].filter(k => !k.classList.contains('bento-left')) as HTMLElement[]
  const leftOf = (k: HTMLElement) => k.offsetParent === el ? k.offsetLeft : k.offsetLeft - el.offsetLeft
  const right = (k: HTMLElement) => leftOf(k) + k.offsetWidth
  const end = el.clientWidth - END
  if (!kids.length || right(kids[kids.length - 1]) <= end) return
  let n = 0
  while (n < kids.length && right(kids[n]) <= end) n++
  const room = n ? end - leftOf(kids[n]) : 0
  if (room >= BESIDE) { beside.value = room; upTo.value = n; return }
  while (n > 0 && getComputedStyle(kids[n - 1]).gridRowStart !== 'span 2') n--
  if (n > 0) upTo.value = n
}
const fitted = computed(() => {
  if (props.fit && tall.value && rows.value) return fitRow(cards.value, rows.value * across.value)
  if (props.edge && upTo.value < cards.value.length) return { shown: cards.value.slice(0, upTo.value), left: cards.value.slice(upTo.value).flatMap(c => c.kind === 'device' ? [c.device!] : []) }
  return { shown: cards.value, left: [] as Device[] }
})
const left = computed(() => leftLine(fitted.value.left))
/* The rest card's places come from its own size: two across under the last card, more beside it. */
const restGrid = ref<HTMLElement | null>(null)
const places = ref({ across: 2, rows: 3 })
let placed: ResizeObserver | undefined
watch(restGrid, el => {
  placed?.disconnect()
  if (!el) return
  placed = new ResizeObserver(() => {
    const p = chipPlaces(el.clientWidth, el.clientHeight)
    if (p.across !== places.value.across || p.rows !== places.value.rows) { given.value = 0; places.value = p }
  })
  placed.observe(el)
})
onUnmounted(() => placed?.disconnect())
/* rows given back because a long name needs more height than its row has: the name is never cut off, so the card
   shows fewer and the last place says how many more */
const given = ref(0)
const chipRows = computed(() => Math.max(1, places.value.rows - given.value))
const chips = computed(() => chipFit(fitted.value.left, places.value.across * chipRows.value))
watch(() => fitted.value.left.map(d => d.name).join('\n'), () => (given.value = 0))
/* the words must end above the level bar along the chip's foot (8px of padding there) */
function spills(grid: HTMLElement) {
  if (grid.scrollHeight > grid.clientHeight + 1) return true
  return [...grid.querySelectorAll('.rest-chip')].some(c => {
    const r = c.getBoundingClientRect(), w = c.querySelector('.rest-chip-words')?.getBoundingClientRect()
    return !!w && (w.top < r.top - 1 || w.bottom > r.bottom - 7)
  })
}
watch(chips, async () => {
  await nextTick()
  const el = restGrid.value
  if (el && chipRows.value > 1 && spills(el)) given.value++
}, { flush: 'post' })
const chipLine = (d: Device) => keptLine(d) ? doneLine(d.id, tick.value) : roomOf(d)?.name ?? ''
function chipTap(d: Device) {
  const act = chipAct(d)
  if (!act) { store.opened = d; return }
  perform(d, act[0], undefined, { state: act[1] })
}
watch(() => cards.value.map(c => c.key).join(), () => { edgeFit(); if (props.fit && tall.value) { measure(); settleRows() } }, { flush: 'post' })
watch(() => [rows.value, fitted.value.shown.length].join(), settleRows, { flush: 'post' })
onMounted(() => {
  tallMq.addEventListener('change', onTall)
  sized = new ResizeObserver(() => { measure(); edgeFit(); settleRows() })
  if (bento.value?.parentElement) sized.observe(bento.value.parentElement)
})
onUnmounted(() => { tallMq.removeEventListener('change', onTall); sized?.disconnect() })
const tile = (d: Device) => cap(d) === 'light' ? LightTile : cap(d) === 'media' ? MediaTile : cap(d) === 'climate' ? ClimateTile : cap(d) === 'camera' ? CameraTile : PlainTile

/* The row's edge fade is CSS where the browser can drive it from scroll. These
   two attributes are what is left over for CSS that cannot be: the fallback
   mask, which lifts an end that has nothing beyond it, and -- under glass -- the
   weather, which has to know the row has moved off home without being in the
   row to find out. Two toggleAttribute calls on a passive listener, so it is
   cheap enough to keep true on every browser rather than only the old ones. */
const bento = ref<HTMLElement | null>(null)
function edges() {
  const el = bento.value; if (!el) return
  el.toggleAttribute('data-at-start', el.scrollLeft <= 1)
  el.toggleAttribute('data-at-end', el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)
}
onMounted(() => { edges(); bento.value?.addEventListener('scroll', edges, { passive: true }); addEventListener('resize', edges) })
onUnmounted(() => { bento.value?.removeEventListener('scroll', edges); removeEventListener('resize', edges) })

/*
 * The row arrives. On the first load, on waking from rest, and on coming back
 * from a room, the cards come in from off the right edge one after another,
 * left to right, and settle.
 *
 * It is two things in one move: a screen coming to life, and the row saying
 * which way it goes. They travel the way a swipe would take them, so the
 * direction they arrive from is the direction there is more in -- a flow the
 * other way would look just as pretty and point at nothing.
 *
 * Done as a transition rather than an animation on purpose: each card already
 * carries the two scroll-driven animations that soften the row's edges, and a
 * third would have to be merged into the same animation-* lists. `translate` is
 * a property neither of them touches. Nothing is left on a card once it is
 * home, so a held card, a dimmer drag and the edge fade all behave as if this
 * had never happened.
 */
const flow = ref<'' | 'set' | 'go'>('')
let settle: number | undefined
function arrive() {
  if (empty.value) return                      // nothing to arrive, and an empty row must not be left at opacity 0
  /* Armed under reduced motion too. What arrives is not the same thing: panel.css
     cancels the travel there and leaves a 180ms fade, which is what the whole
     face collapses to. Arming it in both cases is what stops the two from
     drifting apart -- the decision about what a move becomes belongs in one
     place, and it is the stylesheet. */
  flow.value = 'set'                           // every card a step to the right of where it belongs, no transition
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (flow.value !== 'set') return
    flow.value = 'go'
    clearTimeout(settle)
    settle = window.setTimeout(() => (flow.value = ''), 1300)   // past the last card's 56ms x 9 wait plus its 560ms, so none is cut off mid-slide
  }))
}
onMounted(arrive)
watch(() => props.woke, arrive)
onUnmounted(() => clearTimeout(settle))
</script>

<template>
  <!-- --flow-i is the card's place in the row: the entrance leans on it for the stagger -->
  <div class="bento" ref="bento" v-if="!empty" :class="[flow, { halving: edge && !beside && fitted.left.length > 0 }]" role="group" :aria-label="t('home.onNow')">
    <template v-for="(c, i) in fitted.shown" :key="c.key">
      <PrintCard v-if="c.kind === 'print'" class="bento-card" :style="{ '--flow-i': i }" :printer="c.printer!" />
      <component v-else-if="c.kind === 'device'" :is="tile(c.device!)" class="bento-card" :class="{ going: !!going[c.device!.id], gone: !!gone[c.device!.id], kept: !!keptLine(c.device!), halved: edge && !beside && fitted.left.length > 0 && i === fitted.shown.length - 1 }" :data-kept="keptLine(c.device!) || null" :style="{ '--flow-i': i }" :device="c.device!" :always="c.always || undefined" v-hold="() => (store.opened = c.device!)" />
      <div v-else class="bento-card tile scene-card" :style="{ '--flow-i': i }">
        <span class="scene-card-when">{{ when }}</span>
        <SceneBar :room="null" />
      </div>
    </template>
    <div v-if="fitted.left.length && edge" class="bento-card tile bento-left bento-rest" role="group" :aria-label="restHead(fitted.left)" :class="{ beside: !!beside }" :style="{ '--flow-i': fitted.shown.length, '--beside': beside ? `${beside}px` : undefined, '--across': places.across }">
      <span class="bento-rest-head">{{ restHead(fitted.left) }}<button type="button" class="bento-rest-rooms" :aria-label="t('home.restRoomsLabel')" @click="emit('rooms')">{{ t('home.restRooms') }}<Icon name="chevron" :size="16" /></button></span>
      <span class="bento-rest-grid" ref="restGrid">
        <button v-for="d in chips.shown" :key="d.id" type="button" class="rest-chip" :class="{ kept: !!keptLine(d) }" @click="chipTap(d)" v-hold="() => (store.opened = d)">
          <span class="rest-dot" :class="chipLook(d)" :style="{ '--l': chipLevel(d) ?? 1 }"><Icon :name="iconFor(d)" :size="16" /></span>
          <span class="rest-chip-words"><span>{{ shortName(d, roomOf(d)) }}</span><span>{{ chipLine(d) }}</span></span>
          <span class="rest-bar" v-if="chipLevel(d) != null"><i :style="{ width: `${Math.round(chipLevel(d)! * 100)}%` }" /></span>
        </button>
        <button v-if="chips.more.length" type="button" class="rest-chip rest-more" @click="emit('rooms')">
          <span class="rest-stack"><span v-for="d in chips.more.slice(0, 3)" :key="d.id" class="rest-dot" :class="chipLook(d)" :style="{ '--l': chipLevel(d) ?? 1 }"><Icon :name="iconFor(d)" :size="12" /></span></span>
          {{ t('home.restChipsMore', { n: chips.more.length }) }}
        </button>
      </span>
    </div>
    <button v-else-if="fitted.left.length" class="bento-card tile bento-left" type="button" @click="emit('rooms')">
      <span class="bento-left-count">{{ left.count }}</span>
      <span class="bento-left-go">{{ t('home.leftGo') }}</span>
      <span class="bento-left-names">{{ left.names }}</span>
    </button>
  </div>
  <slot name="quiet" v-else />
</template>
