<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useBack } from '../back'
import { column } from '../column'
import { store, activity, cap, openWhy, isDead, scenesFor, printersIn } from '../store'
import { hasCard, printerChip } from '../printers'
import { asDevice } from '../machines'
import { chipAct, chipLevel, chipLook } from '../restcard'
import { stateOf } from '../tv'
import PrinterTile from '../tiles/PrinterTile.vue'
import { keptOut } from '../why'
import { linesFor, noteKept } from '../replaced'
import { keepBoth } from '../api'
import { failed as failedWith } from '../code'
import { readingIcon, readingLabel, readingName, isReading, readingOn } from '../readings'
import { getWhy, type Device, type Event, type Room } from '../api'
import Icon from '../Icon.vue'
import SceneBar from '../SceneBar.vue'
import LightTile from '../tiles/LightTile.vue'
import MediaTile from '../tiles/MediaTile.vue'
import CameraTile from '../tiles/CameraTile.vue'
import PlainTile from '../tiles/PlainTile.vue'
import ClimateTile from '../tiles/ClimateTile.vue'
import MachineTile from '../tiles/MachineTile.vue'
import SortView from '../SortView.vue'
import { machinesOf } from '../machines'
import { isCarried, onATile, sensorName } from '../units'
import { heldIn, heldOf } from '../controller'
import { canStart, follows, leadOf, toAsk, unanswered } from '../music'
import PairAsk from '../PairAsk.vue'
import { shortName, done, markDone, notify, perform, iconFor } from '../store'
import { closeAllLine, isGarage, openDoors, watched } from '../garage'
import { t } from '../words'

/* beside: shown next to the list of rooms on a wide screen (design/duo/, C), where the list is the way out */
const props = defineProps<{ room: Room; beside?: boolean }>()
/* Close every door (garage.ts). The line that was tapped stays, drained, saying what it did: it goes
   when the wall rests, like everything else somebody has just touched (store.ts, `done`). */
const doorsLine = computed(() => closeAllLine(props.room))
const doorsKey = computed(() => `doors:${props.room.id}`)
const doorsClosing = computed(() => !done[doorsKey.value] ? null
  : props.room.devices.some(d => isGarage(d) && !watched(d) && d.state !== 'closed') ? t('rooms.doorsClosing') : t('rooms.doorsClosed'))
function closeDoors() {
  const doors = openDoors(props.room)
  markDone(doorsKey.value, t('rooms.doorsClosing'))
  for (const d of doors) perform(d, 'close', undefined, { state: 'closing' })
}
const emit = defineEmits<{ back: []; open: [id: string] }>()
const editing = ref(false)
const head = ref<HTMLElement | null>(null)
useBack({
  go: () => emit('back'),
  when: () => !props.beside && !editing.value && props.room.id !== 'unassigned',
  page: () => head.value?.closest<HTMLElement>('.stage') ?? null,
  behind: 'tab',
})
/* an empty room is not a dead end: things waiting under New devices can be placed here, or something new added */
const waiting = computed(() => store.rooms.find(r => r.id === 'unassigned')?.devices.length ?? 0)

const order = ['media', 'light', 'cover', 'lock', 'fan', 'switch', 'charger', 'appliance', 'vacuum', 'climate', 'camera', 'motion', 'contact', 'sensor']
const sorted = computed(() => [...props.room.devices].sort((a, b) => order.indexOf(cap(a)) - order.indexOf(cap(b))))
/* sensors say something; they are read, not tapped. A switch's own motion sensor is said on the switch's tile (units.ts), not here as well */
const readings = computed(() => sorted.value.filter(d => isReading(d) && !onATile(d, props.room)))
/* A machine's features are one card between them (machines.ts), so they come out of the device list
   here and go back in as a cell of their own below. */
/* ...and a fan's light, or a light's fan, rides on its partner's tile (units.ts) */
const grouped = computed(() => machinesOf(sorted.value.filter(d => !isReading(d) && !isCarried(d, props.room))))
/* A speaker playing in step with another leads; the other is not a card of its own (design/speaker-pair/, B with C):
   a pair is one card for good, and one nobody has answered for yet is a line under the lead until somebody does. */
const devices = computed(() => grouped.value.rest.filter(d => cap(d) !== 'media' || !follows(d, props.room)))
const withs = computed(() => devices.value.filter(d => cap(d) === 'media').flatMap(lead => unanswered(lead, props.room).map(other => ({ lead, other }))))
const asked = new Set<string>()   // asked on this visit and not answered: not again until the room is come back to
const ask = ref<{ lead: Device; other: Device } | null>(null)
watch(withs, (w) => { if (!ask.value) ask.value = w.find(x => toAsk(x.lead, props.room).includes(x.other) && !asked.has(`${x.lead.id}|${x.other.id}`)) ?? null }, { immediate: true })
function asked_(x: { lead: Device; other: Device }) { asked.add(`${x.lead.id}|${x.other.id}`); ask.value = null }
const machines = computed(() => grouped.value.machines)
const machineByKey = computed(() => new Map(machines.value.map(m => [m.key, m])))
/* The printers a household put in this room (design/printers/WorkshopB): A's tile, among the room's own
   things, and a chip each on the room's line. A print is a whole column, a stopped printer half of one,
   a ready printer a third -- the same three heights as everything else here. */
const printers = computed(() => printersIn(props.room))
const printerByKey = computed(() => new Map(printers.value.map(p => [`printer:${p.id}`, p])))

/*
 * How much room a tile gets, and it is three heights and nothing else.
 *
 * A room does not scroll DOWN -- it fills in columns and runs off to the RIGHT
 * when there is more of it than fits. That is what keeps the way back on the
 * screen: not a sticky rule somebody can break later, but the fact that the
 * only axis that moves is one the head does not sit on. The cost of it is this
 * table: tile height is set by the screen rather than by the content, so every
 * tile has to be a full column, a half or a third, for ever. See design/room.
 *
 * Size is how much the tile has to SAY, which is the ranking made visible. A
 * media tile that is playing carries artwork, a title and transport. The lamp
 * actually lighting the room carries a drawing and a dimmer. A thing that is
 * off has one thing to say and that is its name.
 *
 * The numbers are row tracks, not pixels: a column is THREE slots whatever the
 * screen is, so the same three sizes hold at 800 and at 1080. Three and not six
 * because a column has to come out flush -- with six, a half beside a third
 * filled five sixths of one and left the room ragged along the bottom. Three
 * slots can only be filled exactly: one card, or a big and a small, or three
 * small.
 */
const SIZES = { full: 3, half: 2, third: 1 } as const
type Size = keyof typeof SIZES

/* only ONE lamp leads. A room with four lights on is not a room with four
   headlines in it -- the one doing the most of the lighting is the one worth
   the drawing, and the rest are a name and a number. */
const brightest = computed(() => {
  const lit = props.room.devices.filter(d => cap(d) === 'light' && d.state === 'on')
  return [...lit].sort((a, b) => Number(b.attrs.brightness ?? 0) - Number(a.attrs.brightness ?? 0))[0]?.id ?? null
})

function sizeOf(d: Device): Size {
  if (isDead(d)) return 'third'                                     // nothing to say but that it stopped answering
  const c = cap(d)
  if (c === 'media' && d.state === 'playing') return 'full'
  if (c === 'media' && canStart(d) && d.state !== 'paused' && d.state !== 'buffering') return 'half'   // design/music/RoomA: a quiet speaker the hub can play on offers Play something and its last two again, and that is two lines more than a third holds
  if (c === 'media') return 'third'                                 // paused, it keeps its artwork and one button, and that fits in a third -- which is how both boards draw it
  if (d.id === brightest.value) return 'half'
  if (c === 'camera') return 'half'                                 // it brings a picture, and a picture needs room
  if (c === 'charger') return d.state === 'charging' ? 'half' : 'third'   // design/charger/CardA: charging is the news, so it gets the room
  return 'third'                                                    // a thermostat with it: the number and what it is doing fit, and the dial is in the pane
}

/* Bigger first, and within a size the things that are doing something before
   the things that are not. Equal sizes ending up adjacent is not a nicety: it
   is what lets a column pack full instead of leaving a hole halfway down. */
const doing = (d: Device) => !isDead(d) && (cap(d) === 'charger' ? d.state === 'charging' : d.state !== 'off' && d.state !== 'unavailable')
type Cell = { key: string; size: Size; quiet?: boolean; across?: boolean }

/* A tall screen or a phone (design/every-screen/, room A, chosen 1 November 2026): the room is laid out the
   way Your evening is on the same shape, a grid down the page, and the scenes are a row of pills under the
   room's name rather than a card in it. */
const PILLS = '(max-width: 860px), (orientation: portrait)'
const pillsMq = window.matchMedia(PILLS)
const pillsNow = ref(pillsMq.matches)
const onPills = () => (pillsNow.value = pillsMq.matches)
/* beside the list of rooms the room has a tall screen's width, whatever the screen's own (design/duo/, C) */
const pills = computed(() => pillsNow.value || !!props.beside)
onMounted(() => pillsMq.addEventListener('change', onPills))
onUnmounted(() => pillsMq.removeEventListener('change', onPills))
/* A phone's two columns (panel.css, the same query): 174px each, and some cards need more than that. */
const PHONE = '(max-width: 639px), (max-width: 860px) and (orientation: landscape)'
const phoneMq = window.matchMedia(PHONE)
const phone = ref(phoneMq.matches)
const onPhone = () => (phone.value = phoneMq.matches)
onMounted(() => phoneMq.addEventListener('change', onPhone))
onUnmounted(() => phoneMq.removeEventListener('change', onPhone))
/* The 7-inch wall (design/rail7-room/, A, 28 December 2026): 600px tall cannot hold three heights. The scenes are
   buttons beside the room's name, the cards are full or half, and what doesn't fit whole ends on a card of small
   switches. */
const SHORT = '(min-width: 861px) and (orientation: landscape) and (max-height: 660px)'
const shortMq = window.matchMedia(SHORT)
const shortNow = ref(shortMq.matches)
const onShort = () => (shortNow.value = shortMq.matches)
onMounted(() => shortMq.addEventListener('change', onShort))
onUnmounted(() => shortMq.removeEventListener('change', onShort))
const short = computed(() => shortNow.value && !pills.value)

/*
 * Fit (design/room-head/, 18 December 2026): on a phone a card that needs the width takes it, and a card left
 * alone in its row takes the row rather than sitting beside nothing.
 *
 * A speaker that offers Play something and an appliance's features are drawn for a wall's column, wider than a
 * phone's: in 174px the button ran out of its card and the features ended in "…". Everything else is either a
 * row of its own already (a full card, or a quiet one, which panel.css lays as a line) or one of the two columns,
 * where a half is two of the 64px rows and a third one. An odd number of rows leaves a hole beside the last
 * third, so that third goes across; a single card in the columns goes across whatever its size; and again
 * until neither is so.
 */
function across(cells: Cell[]): Cell[] {
  const kind = (c: Cell) => { const d = byId.value.get(c.key); return d ? cap(d) : '' }
  const ownRow = (c: Cell) => c.size === 'full' || c.key === 'scenes'
    || (!!c.quiet && c.size === 'third' && !!byId.value.get(c.key) && !['media', 'camera', 'climate'].includes(kind(c)))
  const needs = (c: Cell) => machineByKey.value.has(c.key) || (kind(c) === 'media' && c.size === 'half')
  let out = cells.map(c => needs(c) && !ownRow(c) ? { ...c, across: true } : c)
  for (;;) {   // moving one card across can leave another alone (a camera beside a door), so until none is
    const columns = out.filter(c => !c.across && !ownRow(c))
    const rows = columns.reduce((n, c) => n + (c.size === 'half' ? 2 : 1), 0)
    const alone = columns.length === 1 ? columns[0] : rows % 2 ? [...columns].reverse().find(c => c.size === 'third') : undefined
    if (!alone) return out
    out = out.map(c => c === alone ? { ...c, across: true } : c)
  }
}

function arrange(): Cell[] {
  /* A machine is never "doing" something: its ice maker being on is not news the way a lamp is, so
     the card sorts with the things that are off. Three features fit a third; more want a half. */
  const ranked = [
    ...devices.value.map(d => ({ key: d.id, size: sizeOf(d), doing: doing(d), rank: order.indexOf(cap(d)) })),
    ...machines.value.map(m => ({ key: m.key, size: (m.devices.length > 3 ? 'half' : 'third') as Size, doing: false, rank: order.indexOf('appliance') })),
    /* first among its size: a print going is the thing in this room with an end time */
    ...printers.value.map(p => ({ key: `printer:${p.id}`, size: (hasCard(p) ? 'full' : p.state === 'problem' ? 'half' : 'third') as Size,
                                  doing: hasCard(p) || p.state === 'problem', rank: -1 })),
  ]
  const ds: Cell[] = ranked
    .sort((a, b) => SIZES[b.size] - SIZES[a.size] || Number(b.doing) - Number(a.doing) || a.rank - b.rank)
    .map(c => ({ key: c.key, size: c.size, quiet: !c.doing }))
    .flatMap(c => [c, ...withs.value.filter(w => w.lead.id === c.key).map(w => ({ key: `with:${w.other.id}`, size: 'third' as Size }))])
  if (phone.value) return across(ds)
  if (short.value) return fitShort(ds)
  if (pills.value || !scenesFor(props.room).length) return ds
  /* The scenes are a CARD among the devices rather than a bar above them. A bar
     costs 62px off the top of every room in the house before anything in the
     room is shown, and nothing about four scenes is more urgent than the lamp
     that is actually on. They go SECOND -- whatever leads the room leads it,
     and the way to change the whole room is the next thing you reach. Putting
     them first made a kitchen with nothing playing open on its own scene list,
     which reads as a menu rather than as a room.

     A FULL column, because the line under each scene is what makes the card
     readable from the other side of a room -- "All off" and "Lights off, media
     paused" are not the same promise -- and four scenes with their hints do not
     fit in a half however they are set. The cost is one column, and a room
     running a column wider is what this arrangement is for: what goes over the
     right edge is what is OFF. */
  return [...ds.slice(0, 1), { key: 'scenes', size: 'full' }, ...ds.slice(1)]
}

/*
 * The arrangement is decided when you walk into the room, and then HELD.
 *
 * This is not an optimization, it is the whole difference between a panel you
 * can use and one you cannot. Ranked live, turning the main lamp off promoted
 * the next-brightest one, resized both, and reflowed every column -- so on a
 * wall panel the tiles moved under the finger that had just tapped, and a
 * second tap in the same place landed on whatever had slid into the gap. A test
 * caught it by tapping a light twice and getting two different devices.
 *
 * So the plan is recomputed when the room CHANGES or when something is added to
 * it or taken away, and never merely because something in it was switched on.
 * A room is arranged for the state you found it in; it rearranges next time you
 * walk up to it. The tiles themselves stay live -- only their size and their
 * order are frozen, and the device is looked up fresh on every render.
 */
/* Two slots a column; a full card takes both, anything else one. A half there is about the height of a third on a
   bigger wall, so a third keeps its own look, and a speaker offering Play something takes the column it needs. The
   columns that fit at the narrowest a card reads at are filled in rank order; a column to spare makes the first
   half a full; and once something doesn't fit, the last column is the card listing the rest. */
const shortMax = ref(4)
/* a column given back when a card's words don't fit at the narrowest width: long names get wider cards and more of
   the room goes on the card listing the rest. Decided on arriving, like the rest of the arrangement. */
const shortGive = ref(0)
const shortCols = computed(() => Math.max(2, shortMax.value - shortGive.value))
/* and a card whose words still don't fit whole goes to that card, where a name has the chip's whole width */
const spilled = ref<string[]>([])
const left = ref<Device[]>([])
function pack(cells: Cell[], room: number) {
  const free: number[] = []
  const kept: Cell[] = [], over: Cell[] = []
  for (const c of cells) {
    const need = c.size === 'full' ? 2 : 1
    const at = free.findIndex(f => f >= need)
    if (at >= 0) { free[at] -= need; kept.push(c) }
    else if (free.length < room) { free.push(2 - need); kept.push(c) }
    else over.push(c)
  }
  return { kept, over }
}
function fitShort(cells: Cell[]): Cell[] {
  let two = cells.map(c => { const d = byId.value.get(c.key); return d && cap(d) === 'media' && c.size === 'half' ? { ...c, size: 'full' as Size } : c })
  const out = two.filter(c => spilled.value.includes(c.key))
  two = two.filter(c => !spilled.value.includes(c.key))
  const all = pack(two, shortCols.value)
  if (!all.over.length && !out.length) {
    for (const c of two.filter(x => x.size === 'half')) {
      const grown = two.map(x => x === c ? { ...x, size: 'full' as Size } : x)
      if (!pack(grown, shortCols.value).over.length) two = grown
    }
    left.value = []
    return pack(two, shortCols.value).kept
  }
  const some = pack(two, shortCols.value - 1)
  left.value = [...out, ...some.over].flatMap(c => {
    const m = machineByKey.value.get(c.key)
    if (m) return [asDevice(m)]
    const d = byId.value.get(c.key.startsWith('with:') ? c.key.slice(5) : c.key)
    return d ? [d] : []
  })
  return [...some.kept, { key: 'rest', size: 'full' }]
}
/* The rest card's places: as many chips as its height holds, the last saying how many more and showing them. */
const restGrid = ref<HTMLElement | null>(null)
const restRows = ref(4)
const restPage = ref(0)
const REST_H = 52, REST_GAP = 8
const restPages = computed(() => {
  const per = restRows.value, all = left.value
  if (all.length <= per) return [all]
  const out: Device[][] = []
  for (let i = 0; i < all.length; i += per - 1) out.push(all.slice(i, i + per - 1))
  return out
})
const restShown = computed(() => restPages.value[restPage.value % restPages.value.length] ?? [])
const restHidden = computed(() => left.value.length - restShown.value.length)
watch(left, () => (restPage.value = 0))
function restTap(d: Device) {
  const act = chipAct(d)
  if (!act) { store.opened = d; return }
  perform(d, act[0], undefined, { state: act[1] })
}
let restSized: ResizeObserver | undefined
watch(restGrid, el => {
  restSized?.disconnect()
  if (!el) return
  restSized = new ResizeObserver(() => (restRows.value = Math.max(1, Math.floor((el.clientHeight + REST_GAP) / (REST_H + REST_GAP)))))
  restSized.observe(el)
})
onUnmounted(() => restSized?.disconnect())

const plan = ref<Cell[]>([])
watch(() => `${props.room.id}|${props.room.devices.map(d => d.id).join()}`, () => { shortGive.value = 0; spilled.value = [] })
const byId = computed(() => new Map(props.room.devices.map(d => [d.id, d])))
watch(
  () => `${props.room.id}|${devices.value.map(d => d.id).join()}|${withs.value.map(w => w.other.id).join()}|${machines.value.map(m => m.key + m.devices.length).join()}|${printers.value.map(p => p.id).join()}|${pills.value}|${phone.value}|${short.value}|${shortCols.value}|${spilled.value}`,
  () => (plan.value = arrange()),
  { immediate: true },
)
const tile = (c: string) => c === 'light' ? LightTile : c === 'media' ? MediaTile : c === 'camera' ? CameraTile : c === 'climate' ? ClimateTile : PlainTile

/* Ticks so "1 h 20 min more" stays true. */
const now = ref(Date.now())
/* The room's line says a hand is holding it only once that hold has kept a routine out (design/room-head/, C).
   The brain pushes nothing when a routine is held, so the room's story is read again on the tick while a hold runs. */
const story = ref<Event[]>([])
async function readStory() {
  if (!props.room.hold_until || props.room.hold_until * 1000 <= Date.now()) { story.value = []; return }
  try { story.value = await getWhy(props.room.id, 12) } catch { /* the line waits for the next tick */ }
}
watch(() => [props.room.id, props.room.hold_until, store.events, now.value], readStory, { immediate: true })
const kept = computed(() => keptOut(props.room, story.value, now.value))
/* A thermostat replaced from the Added. screen says so on its room until the screen rests, with Keep both as
   the undo (design/matter-thermostat/, C). Tapped, the line stays and says the old one is back. */
const replaced = computed(() => linesFor(props.room.id))
async function bothStay(id: string) {
  try { await keepBoth(id); noteKept(id) } catch (e: any) { notify(failedWith(t('adding.keepBothFailed'), e), 'error') }
}
/* A strip held dark gets the room's line too, first, with a Why? that opens its pane: the fault is in
   the room and so is the fix (design/controller-panel/InRoomA.dc.html). */
const heldHere = computed(() => heldIn(props.room))
let tick: number | undefined
onMounted(() => { tick = window.setInterval(() => (now.value = Date.now()), 30000) })
onUnmounted(() => clearInterval(tick))

/* A room ends at the screen's edge (design/polish/, Nothing cut off, MoreC): when its columns would run past it,
   they narrow until they fit, down to a floor a tile can still be read at. */
const tiles = ref<HTMLElement | null>(null)
const NARROWEST = 200, GAP = 20, END = 40
async function spilling(el: HTMLElement) {
  await nextTick()
  return [...el.children].filter(tile => !tile.classList.contains('room-rest')).filter(tile => {
    const box = tile.getBoundingClientRect()
    const words = [...tile.querySelectorAll<HTMLElement>('*')]
      .filter(w => !w.childElementCount && w.textContent?.trim() && w.checkVisibility())
      .map(w => w.getBoundingClientRect()).filter(r => r.height > 0)
    const over = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
    return words.some((r, i) => r.top < box.top - 1 || r.bottom > box.bottom + 1 || r.right > box.right + 1 || words.slice(i + 1).some(q => over(r, q)))
  })
}
async function fitColumns() {
  const el = tiles.value
  if (!el) return
  if (short.value) {
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0
    const avail = Math.min(el.clientWidth - pad, innerWidth - END - el.getBoundingClientRect().left - pad)
    const cols = Math.max(1, Math.floor((avail + GAP) / (NARROWEST + GAP)))
    if (cols !== shortMax.value) { shortMax.value = cols; return }
    const n = shortCols.value
    el.style.setProperty('--room-col', `${Math.floor((avail - GAP * (n - 1)) / n)}px`)
    const spill = await spilling(el)
    if (!spill.length) return
    if (!shortGive.value && n > 2) shortGive.value = 1
    else spilled.value = [...spilled.value, ...spill.map(k => (k as HTMLElement).dataset.key ?? '').filter(Boolean)]
    return
  }
  el.style.removeProperty('--room-col')
  await nextTick()
  if (el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth - END + 1) return
  const lefts = new Set([...el.children].map(k => (k as HTMLElement).offsetLeft))
  const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0   // a style's room for the shadow, not for cards
  const avail = Math.min(el.clientWidth - pad, innerWidth - END - el.getBoundingClientRect().left - pad)
  const col = Math.floor((avail - GAP * (lefts.size - 1)) / lefts.size)
  if (col >= NARROWEST) el.style.setProperty('--room-col', `${col}px`)
}
watch(plan, fitColumns, { flush: 'post' })
let resized: ResizeObserver | undefined
onMounted(() => { resized = new ResizeObserver(() => fitColumns()); if (tiles.value) resized.observe(tiles.value.parentElement ?? tiles.value) })
onUnmounted(() => resized?.disconnect())
</script>

<template>
  <SortView v-if="room.id === 'unassigned'" :room="room" :beside="beside" @back="$emit('back')" />
  <SortView v-else-if="editing" :room="room" editing @back="editing = false" />
  <section class="room" :class="{ short }" v-else ref="head">
    <header class="stage-head room-head">
      <button v-if="!beside && !column" class="back" @click="$emit('back')" :aria-label="t('common.back')"><Icon name="back" :size="22" /></button>
      <div>
        <h1 class="display">{{ room.name }}</h1>
        <SceneBar v-if="short" :room="room" class="scenes-pills scenes-head" />
        <span v-if="short" class="room-break" />
        <p class="lede" v-if="!pills">{{ activity(room) }}</p>
        <!-- Why the room is like this, and what it can tell you, on ONE line --
             and inside the head rather than under it, so it lines up with the
             room's name instead of with the edge of the screen. These were two
             stacked bands with a scene bar above them: three rows where one
             does, and between them they spent 400 of the stage's 618px before
             the first device. -->
        <div class="room-line" v-if="heldHere || kept || replaced.length || readings.length || printers.length || doorsLine || doorsClosing" :aria-label="t('rooms.readingsLabel')">
          <!-- more than one garage door open: one tap closes them all, and the line stays to say it did
               (design/garage-door/). There is no opening them together. -->
          <button class="why-line doors-line" v-if="doorsLine" @click="closeDoors" :title="t('rooms.closeDoorsTitle')">
            <Icon name="garage" :size="15" /><span>{{ doorsLine }}</span><span class="why-ask">{{ t('rooms.closeDoors') }}</span>
          </button>
          <span class="why-line doors-line" v-else-if="doorsClosing"><Icon name="garage" :size="15" /><span>{{ doorsClosing }}</span></span>
          <!-- each printer in the room as a chip on its line: what it is doing, and a tap is its pane -->
          <button v-for="p in printers" :key="p.id" class="reading printer-chip" :class="{ on: p.state === 'printing', fault: p.state === 'problem' }"
                  @click="store.printer = p.id" :title="t('rooms.openPrinter', { name: p.name })">
            <Icon name="printer" :size="15" /><span class="reading-name">{{ p.name }}</span><span class="reading-value">{{ printerChip(p).slice(p.name.length).trim() }}</span>
          </button>
          <button class="why-line held-line" v-if="heldHere" @click="store.opened = heldHere" :title="t('rooms.heldWhyTitle', { name: heldHere.name })">
            <Icon name="shield" :size="15" /><span>{{ heldOf(heldHere)?.chip }}</span><span class="why-ask">{{ t('rooms.why') }}</span>
          </button>
          <template v-for="r in replaced" :key="r.id">
            <span class="why-line" v-if="r.kept"><Icon name="climate" :size="15" /><span>{{ t('rooms.keptBothLine', { name: r.name }) }}</span></span>
            <button class="why-line" v-else @click="bothStay(r.id)" :title="t('rooms.keepBoth')">
              <Icon name="climate" :size="15" /><span>{{ t('rooms.replacedLine', { name: r.name }) }}</span><span class="why-ask">{{ t('rooms.keepBoth') }}</span>
            </button>
          </template>
          <button class="why-line kept-line" v-if="kept" @click="openWhy(room.id)" :title="t('rooms.whyTitle')">
            <Icon name="lock" :size="15" /><span>{{ kept.text }} <span class="why-ask">{{ t('rooms.why') }}</span></span>
          </button>
          <!-- A reading can be held open like anything else. It is the only way in for the three
               kinds that have no tile -- motion, a thermometer, a door contact -- and it costs the
               room nothing, because the strip is already here. -->
          <button v-for="d in readings" :key="d.id" class="reading" :class="{ on: readingOn(d), dead: isDead(d) }"
                  v-hold="() => (store.opened = d)" :title="t('rooms.holdToOpen', { name: d.name })">
            <Icon :name="readingIcon(d)" :size="15" /><span class="reading-name" v-if="readingName(d, room)">{{ sensorName(d, room) }}</span><span class="reading-value">{{ readingLabel(d) }}</span>
          </button>
        </div>
      </div>
      <button class="back room-edit" @click="editing = true" :aria-label="t('rooms.editLabel')" :title="t('rooms.editTitle')"><Icon name="edit" :size="20" /></button>
      <SceneBar v-if="pills" :room="room" class="scenes-pills" />
    </header>

    <div class="tiles" ref="tiles" v-if="devices.length || machines.length || printers.length">
      <template v-for="c in plan" :key="c.key">
        <div v-if="c.key === 'rest'" class="tile room-rest" data-size="full" role="group" :aria-label="t('rooms.restMore', { n: left.length })">
          <span class="bento-rest-head">{{ t('rooms.restMore', { n: left.length }) }}</span>
          <span class="room-rest-grid" :ref="el => (restGrid = el as HTMLElement | null)">
            <button v-for="d in restShown" :key="d.id" type="button" class="rest-chip" @click="restTap(d)" v-hold="() => (store.opened = d)">
              <span class="rest-dot" :class="chipLook(d)" :style="{ '--l': chipLevel(d) ?? 1 }"><Icon :name="iconFor(d)" :size="16" /></span>
              <span class="rest-chip-words"><span>{{ shortName(d, room) }}</span><span>{{ stateOf(d) }}</span></span>
              <span class="rest-bar" v-if="chipLevel(d) != null"><i :style="{ width: `${Math.round(chipLevel(d)! * 100)}%` }" /></span>
            </button>
            <button v-if="restPages.length > 1" type="button" class="rest-chip rest-more" @click="restPage++">
              <span class="rest-stack"><span v-for="d in left.filter(x => !restShown.includes(x)).slice(0, 3)" :key="d.id" class="rest-dot" :class="chipLook(d)" :style="{ '--l': chipLevel(d) ?? 1 }"><Icon :name="iconFor(d)" :size="12" /></span></span>
              {{ t('rooms.restNext', { n: restHidden }) }}
            </button>
          </span>
        </div>
        <div v-else-if="c.key === 'scenes'" class="tile room-scenes" :data-size="c.size">
          <span class="room-scenes-head">{{ t('rooms.scenesHead', { room: /'s\b|’s\b/.test(room.name) ? room.name : room.name.toLowerCase() }) }}</span>
          <SceneBar :room="room" stacked />
        </div>
        <PrinterTile v-else-if="printerByKey.get(c.key)" :data-key="c.key" :printer="printerByKey.get(c.key)!" :data-size="c.size" :data-across="c.across ? '' : null" />
        <MachineTile v-else-if="machineByKey.get(c.key)" :data-key="c.key" :machine="machineByKey.get(c.key)!" :room="room" :data-size="c.size" :data-across="c.across ? '' : null" />
        <button v-else-if="c.key.startsWith('with:') && byId.get(c.key.slice(5))" class="tile with-tile" :data-key="c.key" :data-size="c.size" :data-across="c.across ? '' : null" @click="store.opened = byId.get(c.key.slice(5))!">
          <span class="with-tile-ic"><Icon name="media" :size="18" /></span>
          <span class="with-tile-text"><span class="with-tile-name">{{ shortName(byId.get(c.key.slice(5))!, room) }}</span>
            <span class="with-tile-sub">{{ t('rooms.playingWith', { name: shortName(leadOf(byId.get(c.key.slice(5))!, room), room) }) }}</span></span>
        </button>
        <component v-else-if="byId.get(c.key)" :data-key="c.key" :is="tile(cap(byId.get(c.key)!))" :data-size="c.size" :data-quiet="c.quiet ? '' : null" :data-across="c.across ? '' : null" :device="byId.get(c.key)!" v-hold="() => (store.opened = byId.get(c.key)!)" />
      </template>
    </div>
    <div v-else-if="!readings.length" class="empty-room">
      <p class="empty">{{ t('rooms.empty') }}</p>
      <p class="empty-sub" v-if="waiting">{{ t('rooms.emptyWaiting', { n: waiting }) }}</p>
      <p class="empty-sub" v-else>{{ t('rooms.emptyAdd', { room: room.name }) }}</p>
      <div class="empty-actions">
        <button class="button" v-if="waiting" @click="$emit('open', 'unassigned')"><Icon name="sparkle" :size="16" /> {{ t('rooms.placeNew') }}</button>
        <button class="button" :class="{ ghost: waiting }" @click="store.sheet = 'add'"><Icon name="plus" :size="16" /> {{ t('rooms.addSomething') }}</button>
      </div>
    </div>
    <PairAsk v-if="ask" :lead="ask.lead" :other="ask.other" :room="room" @done="asked_(ask!)" />
  </section>
</template>
