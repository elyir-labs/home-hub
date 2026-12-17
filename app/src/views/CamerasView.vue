<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * The Cameras tab of the Top navigation: every camera in the house, each a tap
 * to watch and a hold to open.
 *
 * The frame is the Rooms tab's, for the Rooms tab's reason: the stage does not
 * scroll, the head stays where it is, and what does not fit runs off to the
 * RIGHT. This used to be a grid that wrapped DOWNWARDS inside a scrolling
 * stage, and because a camera tile is `.tile.wide` -- two columns of the grid
 * the room screen used to use -- only one of them fitted on a row. Three
 * cameras made a 1483px column inside a 618px stage: the heading scrolled away
 * and the last camera was cut off behind the command box.
 *
 * Rows are counted here rather than in CSS because only the browser knows how
 * many frames fit across: one row while they all fit, two once they do not, and
 * the rest of the house off to the right. A row is then capped at 4:3 of the
 * frame's own width. Without the cap a house with three cameras would stretch
 * three frames down the whole stage and `object-fit: cover` would crop each
 * 16:9 view to portrait -- throwing away two thirds of the scene the camera was
 * put up to watch, which is a strange way to fill a screen.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { getMoments, momentPicture, type Moment, type Moments, type Room } from '../api'
import { cap, deviceById, store } from '../store'
import { useArrive } from '../arrive'
import { narrow } from '../band'
import { DAYS, fit, heading, length, phoneFit, restCard, restRow, summary, times, whenLine } from '../moments'
import CameraTile from '../tiles/CameraTile.vue'

const props = defineProps<{ rooms: Room[]; woke?: number }>()
const cameras = computed(() => props.rooms.flatMap(r => r.devices.filter(d => cap(d) === 'camera')))
/* The lift, not the sweep: the frames come up from below as one block. That was
   chosen when this grid wrapped downwards; the grid runs right now, so the case
   for the sweep Rooms uses is open, and e2e/arrive.spec.ts pins the lift until
   somebody decides. Either way it is the same entrance, not a second one. */
const flow = useArrive(() => !cameras.value.length, () => props.woke)

/* What the cameras saw (design/camera-recording/, B): on a hub that keeps it, the live frames become one row along
   the top and the day's moments run under them, as many as fit whole and then one card for the rest. On a phone the
   frames go two across and the moments are a list. A hub that keeps nothing draws the tab as it always was. */
const seen = ref<Moments | null>(null)
const recorded = computed(() => !!seen.value?.on)
const phone = computed(() => narrow.value)
const list = computed(() => seen.value?.moments ?? [])
const nameOf = (id: string) => deviceById(id)?.name ?? 'camera'
const now = () => Date.now() / 1000

async function load() {
  try { seen.value = await getMoments(store.cameraDay) } catch { /* the tab stays as it was */ }
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { load(); timer = setInterval(load, 60_000) })
onUnmounted(() => clearInterval(timer))
watch(() => store.cameraDay, load)
watch(() => store.moment, (m, was) => { if (was && !m) load() })

const row = ref<HTMLElement>()
const rowWidth = ref(1360)
const phoneOpen = ref(false)
watch(() => store.cameraDay, () => { phoneOpen.value = false })
const shape = computed(() => phone.value ? phoneFit(list.value.length, phoneOpen.value) : fit(rowWidth.value, list.value.length))
const shown = computed(() => list.value.slice(0, shape.value.shown))
const rest = computed(() => list.value.slice(shape.value.shown))
const card = computed(() => restCard(rest.value, store.cameraDay, now(), nameOf))
const line = computed(() => summary(list.value, seen.value?.cameras ?? [], nameOf))

function play(m: Moment) { store.moment = { list: list.value, i: list.value.indexOf(m) } }
/* The rest card plays the first one it stands for; Earlier walks on back through the day from there. */
function playRest() { if (rest.value[0]) play(rest.value[0]) }

const GAP_X = 20, GAP_Y = 16     // the gaps in .cameras-all; measuring beats guessing but not by enough to read the sheet
const WIDEST = 4 / 3             // the squarest a 16:9 frame may be squeezed before it is left short instead

const grid = ref<HTMLElement>()
const rows = ref(1)
const rowHeight = ref(0)
function measure() {
  const el = grid.value
  const first = el?.firstElementChild as HTMLElement | undefined
  if (!el || !first || !cameras.value.length) return
  const cell = first.getBoundingClientRect().width || 340       // the column width CSS chose for this screen
  if (recorded.value) {                                          // one row along the top, each frame 16:9
    rows.value = 1
    rowHeight.value = phone.value ? 0 : Math.round(cell * 9 / 16)
    return
  }
  const across = Math.max(1, Math.floor((el.clientWidth + GAP_X) / (cell + GAP_X)))
  const r = cameras.value.length <= across ? 1 : 2
  // Exact heights rather than fractions: a row that is capped must not be able to push its neighbor
  // past the bottom of a stage that no longer scrolls.
  const share = Math.floor((el.clientHeight - (r - 1) * GAP_Y) / r)
  rows.value = r
  rowHeight.value = Math.max(0, Math.min(share, Math.round(cell / WIDEST)))
}

let watching: ResizeObserver | undefined
function measureRow() { if (row.value) rowWidth.value = row.value.clientWidth }
onMounted(() => {
  measure(); watching = new ResizeObserver(() => { measure(); measureRow() })
  if (grid.value) watching.observe(grid.value)
})
onUnmounted(() => watching?.disconnect())
watch(() => cameras.value.length, () => nextTick(measure))
watch(recorded, () => nextTick(() => { measure(); if (row.value) { watching?.observe(row.value); measureRow() } }))
</script>

<template>
  <section class="cameras" :class="{ recorded, 'on-phone': phone }">
    <header class="stage-head"><h1 class="display">Cameras</h1></header>
    <div
      class="cameras-all" ref="grid" :class="flow" v-if="cameras.length"
      :style="{ '--cam-rows': rows, '--cam-row': rowHeight ? `${rowHeight}px` : recorded ? 'auto' : '1fr' }"
    >
      <CameraTile v-for="(c, i) in cameras" :key="c.id" :device="c" :quiet="recorded && phone" :style="{ '--flow-i': i }" v-hold="() => (store.opened = c)" />
    </div>
    <p class="empty" v-else>No cameras yet. Add one and it shows up here on its own.</p>

    <section class="moments" v-if="recorded && cameras.length" aria-label="What the cameras saw">
      <header class="moments-head">
        <p class="moments-title">
          <span class="moments-h">{{ phone && list.length ? `${heading(store.cameraDay)} · ${times(list.length)}` : heading(store.cameraDay) }}</span>
          <span class="moments-s" v-if="!phone">{{ line }}</span>
        </p>
        <div class="moments-days" role="tablist" v-if="!phone">
          <button v-for="d in DAYS" :key="d.id" role="tab" :aria-selected="store.cameraDay === d.id" :class="{ on: store.cameraDay === d.id }" @click="store.cameraDay = d.id">{{ d.label }}</button>
        </div>
      </header>

      <div class="moments-row" ref="row" v-if="!phone">
        <button v-for="m in shown" :key="m.id" class="moment" :class="{ new: m.new }" @click="play(m)">
          <span class="moment-pic"><img :src="momentPicture(m.id)" alt="" loading="lazy" /><span class="moment-len">{{ length(m.seconds) }}</span></span>
          <span class="moment-what">{{ m.what }}</span>
          <span class="moment-when"><b v-if="m.new">New · </b>{{ whenLine(m, now()) }}</span>
        </button>
        <button v-if="rest.length" class="moment rest" @click="playRest">
          <span class="moment-pic"><span class="moment-n">{{ card.count }}</span><span class="moment-l">{{ card.line }}</span></span>
          <span class="moment-what">See them all</span>
          <span class="moment-when">{{ card.cameras }}</span>
        </button>
      </div>

      <ul class="moments-list" v-else>
        <li v-for="m in shown" :key="m.id">
          <button class="moment-row" :class="{ new: m.new }" @click="play(m)">
            <span class="moment-pic"><img :src="momentPicture(m.id)" alt="" loading="lazy" /><span class="moment-len">{{ length(m.seconds) }}</span></span>
            <span class="moment-text">
              <span class="moment-what">{{ m.what }}</span>
              <span class="moment-when"><b v-if="m.new">New · </b>{{ whenLine(m, now()) }}</span>
            </span>
          </button>
        </li>
        <li v-if="rest.length">
          <button class="moment-row rest" @click="phoneOpen = true">
            <span class="moment-pic"><span class="moment-n">{{ restRow(rest.length, store.cameraDay).count }}</span></span>
            <span class="moment-text"><span class="moment-what">{{ restRow(rest.length, store.cameraDay).line }}</span></span>
          </button>
        </li>
      </ul>
      <p class="moments-none" v-if="!list.length">{{ seen?.trouble ? 'The recordings aren’t answering right now.' : 'When a camera sees somebody, a car or an animal, it shows here.' }}</p>
    </section>
  </section>
</template>
