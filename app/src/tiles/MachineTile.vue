<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * One machine, its features as rows: a fridge with its ice maker, its Ice Bites and its power cool
 * on one card rather than as three plugs in a row. machines.ts says which devices make a machine.
 *
 * Each row is its own switch and its own way in: a tap flips the feature, a hold opens it, and the
 * card itself is nothing but the frame around them -- it has no state of its own to be on or off,
 * because "the fridge is on" is not a thing anybody at a wall panel needs telling. A row that is on
 * wears the lamp color the way a lit tile does, so what is running reads from across the room.
 *
 * The card is a plain tile in the grid's eyes (`data-size`, the same body grid), so it packs the
 * column the way any other third or half does.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Device, Room } from '../api'
import { iconFor, isDead, perform, store } from '../store'
import { asDevice, featureName, type Machine } from '../machines'
import Icon from '../Icon.vue'
import { t } from '../words'

const props = defineProps<{ machine: Machine; room?: Room | null }>()
/* As many rows as the card has room for, then one that says how many more and opens the machine. Rows past the card's
   foot were cut off by it (27 December 2026). Measured, because a long name wraps and makes its row taller. */
const rowsEl = ref<HTMLElement | null>(null)
const fits = ref(Infinity)
const shown = computed(() => fits.value >= props.machine.devices.length ? props.machine.devices : props.machine.devices.slice(0, Math.max(0, fits.value - 1)))
const more = computed(() => props.machine.devices.length - shown.value.length)
async function fit() {
  fits.value = Infinity
  await nextTick()
  const box = rowsEl.value, card = box?.closest('.tile') as HTMLElement | null
  if (!box || !card) return
  const foot = card.getBoundingClientRect().bottom - parseFloat(getComputedStyle(card).paddingBottom)
  const top = (card.querySelector('.tile-name')?.getBoundingClientRect().bottom ?? card.getBoundingClientRect().top) + parseFloat(getComputedStyle(box).marginTop)
  const gap = parseFloat(getComputedStyle(box).rowGap) || 0
  let used = 0
  const n = [...box.children].findIndex((r, i) => (used += r.getBoundingClientRect().height + (i ? gap : 0)) > foot - top + 1)
  if (n >= 0) fits.value = n
}
let sized: ResizeObserver | undefined
onMounted(() => {
  const card = rowsEl.value?.closest('.tile')
  sized = new ResizeObserver(() => fit())
  if (card) sized.observe(card)
})
onUnmounted(() => sized?.disconnect())
watch(() => props.machine.devices.map(d => featureName(d, props.machine.name, props.room)).join('\n'), fit, { flush: 'post' })
const on = (d: Device) => d.state === 'on'
const word = (d: Device) => isDead(d) ? t('tiles.notAnswering') : on(d) ? t('common.on') : t('common.off')
function tap(d: Device) {
  if (isDead(d)) return
  perform(d, on(d) ? 'off' : 'on', undefined, { state: on(d) ? 'off' : 'on' })
}
</script>

<template>
  <!-- held anywhere but on a row, the card opens the machine's own page (the rows open their own); hold.ts
       keeps a press on a row for the row, so the two never fight -->
  <div class="tile plain machine" v-hold="() => (store.opened = asDevice(machine))">
    <!-- rung four of the artwork ladder, the same as any plug: no drawing of a fridge, so the glyph, oversized and faint, is the art -->
    <span class="tile-art" aria-hidden="true"><Icon name="appliance" :size="150" /></span>
    <div class="tile-body">
      <span class="tile-icon"><Icon name="appliance" /></span>
      <span class="tile-name">{{ machine.name }}</span>
      <div class="machine-rows" ref="rowsEl" role="group" :aria-label="machine.name">
        <button v-for="d in shown" :key="d.id" class="machine-row"
                :class="{ on: on(d), dead: isDead(d), pending: !!store.pending[d.id] }"
                :disabled="isDead(d)" :aria-pressed="on(d)" @click="tap(d)" v-hold="() => (store.opened = d)"
                :title="t('tiles.holdToOpen', { name: featureName(d, machine.name, room) })">
          <Icon :name="iconFor(d)" :size="15" />
          <span class="machine-row-name">{{ featureName(d, machine.name, room) }}</span>
          <span class="machine-row-state">{{ word(d) }}</span>
        </button>
        <button v-if="more" type="button" class="machine-row machine-more" @click="store.opened = asDevice(machine)">
          <span class="machine-row-name">{{ t('tiles.machineMore', { n: more }) }}</span>
          <Icon name="chevron" :size="15" />
        </button>
      </div>
    </div>
  </div>
</template>
