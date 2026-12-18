<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* On its own, on a lamp's or a plug's pane (design/routines/ThingC, part of all three together): when it comes on,
   when it goes off, and which days. It writes the same routine the card does, so it is listed under Routines and
   can be opened there; anything more than one thing on a clock is a routine, and the link at the foot makes one.
   `summary` is its one line under the thing's state; the rows open in the instrument's place, which is the only
   room on a wall's pane for three rows of choices. */
import { computed, ref, watch } from 'vue'
import { addRoutine, changeRoutine, removeRoutine, type Device, type Routine } from './api'
import { store, loadRoutines, notify } from './store'
import { simpleFor, ownLine, daysOf, withDays, timeWord, asHHMM, minuteOf } from './routine'
import Icon from './Icon.vue'
import { t } from './words'

const props = defineProps<{ device: Device; summary?: boolean }>()
const emit = defineEmits<{ open: []; done: [] }>()

type When = Record<string, any> | null
const found = computed(() => simpleFor(props.device.id, store.routines))
const comesOn = ref<When>(null), goesOff = ref<When>(null), days = ref<'every' | 'weekdays' | 'weekends'>('every')
function read() {
  const { on, off } = found.value
  comesOn.value = on ? on.when : null
  goesOff.value = on?.until ?? off?.when ?? null
  const d = daysOf(on ?? off ?? ({ if: [] } as unknown as Routine))
  days.value = d === 'weekdays' || d === 'weekends' ? d : 'every'
}
watch(found, read, { immediate: true })

const kindOf = (w: When) => !w ? 'never' : 'time' in w ? 'time' : 'sun' in w ? 'sun' : 'bedtime' in w ? 'bedtime' : 'other'
const line = computed(() => ownLine(props.device.id, store.routines))

const busy = ref(false)
let soon: number | undefined
function later() { clearTimeout(soon); soon = window.setTimeout(save, 700) }
async function save() {
  clearTimeout(soon)
  if (busy.value) { later(); return }
  busy.value = true
  const d = props.device, { on, off } = found.value
  const base = { room: d.room_id, enabled: true, by: 'panel' }
  const routine = (r: Omit<Routine, 'id'>) => withDays(r as Routine, days.value) as Routine
  try {
    if (comesOn.value) {
      const r = routine({ ...base, name: d.name, when: comesOn.value, if: [], then: [{ device: d.id, action: 'on' }],
        ...(goesOff.value ? { until: goesOff.value, after: [{ device: d.id, action: 'off' }] } : {}) })
      const { id: _, ...k } = r
      if (on) await changeRoutine(on.id, { routine: k }); else await addRoutine({ routine: k })
      if (off) await removeRoutine(off.id)
    } else {
      if (on) await removeRoutine(on.id)
      if (goesOff.value) {
        const { id: _, ...k } = routine({ ...base, name: t('routines.offName', { thing: d.name }), when: goesOff.value, if: [], then: [{ device: d.id, action: 'off' }] })
        if (off) await changeRoutine(off.id, { routine: k }); else await addRoutine({ routine: k })
      } else if (off) await removeRoutine(off.id)
    }
  } catch (e: any) { notify(e.message, 'error') }
  await loadRoutines()
  busy.value = false
}

function setOn(k: string) { comesOn.value = k === 'never' ? null : k === 'sun' ? { sun: 'set' } : { time: '18:00' }; save() }
function setOff(k: string) { goesOff.value = k === 'never' ? null : k === 'bedtime' ? { bedtime: true } : { time: '23:00' }; save() }
function setDays(d: typeof days.value) { days.value = d; if (comesOn.value || goesOff.value) save() }
function step(which: 'on' | 'off', by: number) {
  const w = which === 'on' ? comesOn : goesOff
  if (!w.value || !('time' in w.value)) return
  w.value = { time: asHHMM(minuteOf(w.value, new Date())! + by) }
  later()
}
function more() { store.routineFor = props.device.id; store.opened = null; store.sheet = 'routines' }
</script>

<template>
  <button class="own-fold" v-if="summary" @click="emit('open')">
    <Icon name="sparkle" :size="15" /><span class="own-sum">{{ line }}</span><Icon name="chevron" :size="15" />
  </button>
  <section class="own" v-else>
    <div class="own-top"><span class="own-head">{{ t('routines.ownHead') }}</span><button class="button small ghost" @click="emit('done')">{{ t('common.done') }}</button></div>
      <div class="own-row">
        <span class="own-what">{{ t('routines.ownComesOn') }}</span>
        <div class="own-chips">
          <button class="chip-btn" :class="{ on: kindOf(comesOn) === 'never' }" :aria-pressed="kindOf(comesOn) === 'never'" @click="setOn('never')">{{ t('routines.ownNeverChip') }}</button>
          <button class="chip-btn" :class="{ on: kindOf(comesOn) === 'sun' }" :aria-pressed="kindOf(comesOn) === 'sun'" @click="setOn('sun')">{{ t('routines.pickSunset') }}</button>
          <button class="chip-btn" :class="{ on: kindOf(comesOn) === 'time' }" :aria-pressed="kindOf(comesOn) === 'time'" @click="setOn('time')">{{ t('routines.pickTime') }}</button>
          <span class="rcard-step small" v-if="kindOf(comesOn) === 'time'">
            <button class="rcard-step-b" :aria-label="t('routines.earlier')" @click="step('on', -15)"><Icon name="minus" :size="14" /></button>
            <span class="rcard-step-v">{{ timeWord(comesOn!.time) }}</span>
            <button class="rcard-step-b" :aria-label="t('routines.later')" @click="step('on', 15)"><Icon name="plus" :size="14" /></button>
          </span>
        </div>
      </div>
      <div class="own-row">
        <span class="own-what">{{ t('routines.ownGoesOff') }}<small v-if="kindOf(goesOff) === 'bedtime'">{{ t('routines.ownBedtimeIs', { time: timeWord(store.bedtime.at) }) }}</small></span>
        <div class="own-chips">
          <button class="chip-btn" :class="{ on: kindOf(goesOff) === 'never' }" :aria-pressed="kindOf(goesOff) === 'never'" @click="setOff('never')">{{ t('routines.ownNeverChip') }}</button>
          <button class="chip-btn" :class="{ on: kindOf(goesOff) === 'bedtime' }" :aria-pressed="kindOf(goesOff) === 'bedtime'" @click="setOff('bedtime')">{{ t('routines.pickBedtime') }}</button>
          <button class="chip-btn" :class="{ on: kindOf(goesOff) === 'time' }" :aria-pressed="kindOf(goesOff) === 'time'" @click="setOff('time')">{{ t('routines.pickTime') }}</button>
          <span class="rcard-step small" v-if="kindOf(goesOff) === 'time'">
            <button class="rcard-step-b" :aria-label="t('routines.earlier')" @click="step('off', -15)"><Icon name="minus" :size="14" /></button>
            <span class="rcard-step-v">{{ timeWord(goesOff!.time) }}</span>
            <button class="rcard-step-b" :aria-label="t('routines.later')" @click="step('off', 15)"><Icon name="plus" :size="14" /></button>
          </span>
        </div>
      </div>
      <div class="own-row" v-if="comesOn || goesOff">
        <span class="own-what">{{ t('routines.ownDays') }}</span>
        <div class="own-chips">
          <button class="chip-btn" :class="{ on: days === 'every' }" :aria-pressed="days === 'every'" @click="setDays('every')">{{ t('routines.pickEvery') }}</button>
          <button class="chip-btn" :class="{ on: days === 'weekdays' }" :aria-pressed="days === 'weekdays'" @click="setDays('weekdays')">{{ t('routines.pickWeekdays') }}</button>
          <button class="chip-btn" :class="{ on: days === 'weekends' }" :aria-pressed="days === 'weekends'" @click="setDays('weekends')">{{ t('routines.pickWeekends') }}</button>
        </div>
      </div>
      <p class="own-more">{{ t('routines.ownMore') }} <button class="linkish" @click="more">{{ t('routines.ownMakeOne', { thing: device.name }) }}</button></p>
  </section>
</template>
