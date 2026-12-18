<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* One routine, read back (design/routines/, all three together). Said in the command box, started under New
   routine, or opened from its row: every way in ends here. Each word that can change is a word to tap, the evening
   is drawn under it, and nothing is kept until Keep it. */
import { computed, ref, watch } from 'vue'
import { addRoutine, changeRoutine, removeRoutine, outcomesOf, roomsOf, type Routine } from './api'
import { store, deviceById, loadRoutines, notify } from './store'
import { sentence, type Part, line, place, timeWord, asHHMM, minuteOf, withStart, withEnd, withDays, toggleOnly, hasOnly, flipDoes, canEnd,
  alsoChoices, withAlso, withoutAlso, daysOf, isClock, type Only } from './routine'
import { nextRun } from './upcoming'
import Icon from './Icon.vue'
import { locale } from './lang'
import { t } from './words'

const props = defineProps<{ routine: Routine; fresh?: boolean }>()
const emit = defineEmits<{ kept: [r: Routine]; close: []; removed: [r: Routine] }>()

const r = ref<Routine>({ ...props.routine })
watch(() => props.routine, v => { r.value = { ...v }; open.value = null })
const open = ref<null | 'does' | 'start' | 'end' | 'days' | 'only' | 'also'>(null)
const changed = computed(() => JSON.stringify(r.value) !== JSON.stringify(props.routine))
const now = new Date()

const roomName = computed(() => { const id = roomsOf(r.value)[0]; return id === 'home' ? t('routines.wholeHouse') : store.rooms.find(x => x.id === id)?.name ?? id })
const parts = computed(() => sentence(r.value, now))
/* a word to tap keeps the comma or stop after it, so a narrow card never starts a line with ", on weekdays" */
const bits = computed(() => {
  const out: { text: string; pick?: Part['pick']; tail?: string }[] = []
  for (const p of parts.value) {
    const last = out[out.length - 1]
    const punct = p.text.match(/^([,.])(\s*)$/)
    if (!p.pick && punct && last?.pick) { last.tail = punct[1]; if (punct[2]) out.push({ text: punct[2] }) }
    else out.push({ ...p })
  }
  return out
})
const drawn = computed(() => line(r.value, now))
const also = computed(() => outcomesOf(r.value).slice(1).filter(o => o.device).map(o => ({ id: o.device as string, name: deviceById(o.device)?.name ?? o.device })))
const alsoOffer = computed(() => outcomesOf(r.value)[0]?.device ? alsoChoices(r.value) : [])
const usesBedtime = computed(() => 'bedtime' in (r.value.when ?? {}) || 'bedtime' in (r.value.until ?? {}))
const bed = ref(store.bedtime.at)
const askBedtime = computed(() => usesBedtime.value && !store.bedtime.set)

/* the start and end at a specific time are stepped, never typed: the wall has no keyboard of its own for a time */
const startAt = computed(() => 'time' in (r.value.when ?? {}) ? minuteOf(r.value.when, now) : null)
const endAt = computed(() => 'time' in (r.value.until ?? {}) ? minuteOf(r.value.until, now) : null)
function step(which: 'start' | 'end' | 'bed', by: number) {
  if (which === 'bed') { bed.value = asHHMM(minuteOf({ time: bed.value }, now)! + by); return }
  if (which === 'start' && startAt.value != null) r.value = withStart(r.value, { time: asHHMM(startAt.value + by) })
  if (which === 'end' && endAt.value != null) r.value = withEnd(r.value, { time: asHHMM(endAt.value + by) })
}

function pickStart(w: Record<string, any>) { r.value = withStart(r.value, w); if (!('time' in w)) open.value = null }
function pickEnd(u: Record<string, any> | null) { r.value = withEnd(r.value, u); if (!u || !('time' in u)) open.value = null }
function pickDays(d: 'every' | 'weekdays' | 'weekends' | 'once') { r.value = withDays(r.value, d, now); open.value = null }
function pickOnly(k: Only) { r.value = toggleOnly(r.value, k) }
function pickDoes() { r.value = flipDoes(r.value); open.value = null }
const toggle = (k: NonNullable<typeof open.value>) => { open.value = open.value === k ? null : k }

const START = computed(() => [
  { k: 'time', label: t('routines.pickTime'), w: { time: startAt.value != null ? asHHMM(startAt.value) : '18:00' } },
  { k: 'set', label: t('routines.pickSunset'), w: { sun: 'set' } },
  { k: 'rise', label: t('routines.pickSunrise'), w: { sun: 'rise' } },
  { k: 'bed', label: t('routines.pickBedtime'), w: { bedtime: true } },
  { k: 'somebody', label: t('routines.pickSomebody'), w: { presence: 'somebody' } },
  { k: 'nobody', label: t('routines.pickNobody'), w: { presence: 'nobody' } },
])
const startIs = (w: Record<string, any>) => {
  const c = r.value.when ?? {}
  if ('time' in w) return 'time' in c
  if ('sun' in w) return c.sun === w.sun && !Number(c.offset)
  if ('bedtime' in w) return 'bedtime' in c
  if ('presence' in w) return c.presence === w.presence
  return false
}
const END = computed(() => [
  { k: 'none', label: t('routines.pickEndNone'), u: null },
  { k: 'bed', label: t('routines.pickBedtime'), u: { bedtime: true } },
  { k: 'rise', label: t('routines.pickSunrise'), u: { sun: 'rise' } },
  { k: 'time', label: t('routines.pickTime'), u: { time: endAt.value != null ? asHHMM(endAt.value) : '23:00' } },
  { k: 'hour', label: t('routines.pickEndHour'), u: { for: 3600 } },
])
const endIs = (u: Record<string, any> | null) => {
  const c = r.value.until
  if (!u) return !c
  if (!c) return false
  if ('time' in u) return 'time' in c
  if ('sun' in u) return c.sun === u.sun
  if ('bedtime' in u) return 'bedtime' in c
  return c.for === u.for
}
const DAYS = [
  { k: 'every' as const, label: t('routines.pickEvery') },
  { k: 'weekdays' as const, label: t('routines.pickWeekdays') },
  { k: 'weekends' as const, label: t('routines.pickWeekends') },
  { k: 'once' as const, label: t('routines.pickOnce') },
]
const ONLYS = [
  { k: 'dark' as const, label: t('routines.onlyDark') },
  { k: 'somebody' as const, label: t('routines.onlySomebody') },
  { k: 'nobody' as const, label: t('routines.onlyNobody') },
]

/** When it first runs, said under the card, so a new routine is plainly not something happening now. */
const starts = computed(() => {
  if (!isClock(r.value.when)) return t('routines.nothingNow')
  const at = nextRun({ ...r.value, enabled: true }, now)
  if (!at) return t('routines.nothingNow')
  const tom = new Date(now); tom.setDate(tom.getDate() + 1)
  if (at.toDateString() === now.toDateString()) return at.getHours() >= 17 ? t('routines.startsTonight') : t('routines.startsToday')
  if (at.toDateString() === tom.toDateString()) return t('routines.startsTomorrow')
  return t('routines.startsOn', { day: at.toLocaleDateString(locale(), { weekday: 'long' }) })
})

const busy = ref(false), err = ref('')
async function keep() {
  if (busy.value) return
  busy.value = true; err.value = ''
  const { id, ...rest } = r.value
  const k = { routine: rest, ...(askBedtime.value ? { bedtime: bed.value } : {}) }
  try {
    const saved = props.fresh ? await addRoutine(k) : await changeRoutine(id, k)
    await loadRoutines()
    emit('kept', saved)
  } catch (e: any) { err.value = e.message }
  busy.value = false
}
const ending = ref(false)
async function remove() {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { const { removed } = await removeRoutine(props.routine.id); await loadRoutines(); emit('removed', removed) }
  catch (e: any) { err.value = e.message; notify(e.message, 'error') }
  busy.value = false
}
</script>

<template>
  <div class="rcard" role="group" :aria-label="r.name">
    <div class="rcard-head">
      <span class="rcard-icon"><Icon :name="isClock(r.when) ? (('sun' in r.when) ? 'sun' : 'clock') : 'sparkle'" :size="20" /></span>
      <span class="rcard-title">
        <span class="rcard-name">{{ r.name }}</span>
        <span class="rcard-room">{{ fresh ? t('routines.cardNew', { room: roomName }) : t('routines.cardOld', { room: roomName }) }}</span>
      </span>
    </div>

    <p class="rcard-say" :aria-label="parts.map(p => p.text).join('')">
      <template v-for="(p, i) in bits" :key="i">
        <span v-if="p.pick" class="rcard-bit"><button class="rcard-word" :class="{ on: open === p.pick || p.pick === 'start' || p.pick === 'end' }" :aria-expanded="open === p.pick" @click="p.pick === 'does' ? pickDoes() : toggle(p.pick)">{{ p.text }}</button>{{ p.tail }}</span>
        <span v-else>{{ p.text }}</span>
      </template>
    </p>

    <!-- the choices for the word that was tapped, under the sentence -->
    <div class="rcard-pick" v-if="open === 'start'">
      <button v-for="o in START" :key="o.k" class="chip-btn" :class="{ on: startIs(o.w) }" :aria-pressed="startIs(o.w)" @click="pickStart(o.w)">{{ o.label }}</button>
      <span class="rcard-step" v-if="startAt != null">
        <button class="rcard-step-b" :aria-label="t('routines.earlierHour')" @click="step('start', -60)"><Icon name="minus" :size="14" />{{ t('routines.stepHour') }}</button>
        <button class="rcard-step-b" :aria-label="t('routines.earlier')" @click="step('start', -15)"><Icon name="minus" :size="14" />{{ t('routines.stepQuarter') }}</button>
        <span class="rcard-step-v">{{ timeWord(startAt) }}</span>
        <button class="rcard-step-b" :aria-label="t('routines.later')" @click="step('start', 15)"><Icon name="plus" :size="14" />{{ t('routines.stepQuarter') }}</button>
        <button class="rcard-step-b" :aria-label="t('routines.laterHour')" @click="step('start', 60)"><Icon name="plus" :size="14" />{{ t('routines.stepHour') }}</button>
      </span>
    </div>
    <div class="rcard-pick" v-if="open === 'end'">
      <button v-for="o in END" :key="o.k" class="chip-btn" :class="{ on: endIs(o.u) }" :aria-pressed="endIs(o.u)" @click="pickEnd(o.u)">{{ o.label }}</button>
      <span class="rcard-step" v-if="endAt != null">
        <button class="rcard-step-b" :aria-label="t('routines.earlierHour')" @click="step('end', -60)"><Icon name="minus" :size="14" />{{ t('routines.stepHour') }}</button>
        <button class="rcard-step-b" :aria-label="t('routines.earlier')" @click="step('end', -15)"><Icon name="minus" :size="14" />{{ t('routines.stepQuarter') }}</button>
        <span class="rcard-step-v">{{ timeWord(endAt) }}</span>
        <button class="rcard-step-b" :aria-label="t('routines.later')" @click="step('end', 15)"><Icon name="plus" :size="14" />{{ t('routines.stepQuarter') }}</button>
        <button class="rcard-step-b" :aria-label="t('routines.laterHour')" @click="step('end', 60)"><Icon name="plus" :size="14" />{{ t('routines.stepHour') }}</button>
      </span>
    </div>
    <div class="rcard-pick" v-if="open === 'days'">
      <button v-for="o in DAYS" :key="o.k" class="chip-btn" :class="{ on: daysOf(r) === o.k }" :aria-pressed="daysOf(r) === o.k" @click="pickDays(o.k)">{{ o.label }}</button>
    </div>
    <div class="rcard-pick" v-if="open === 'only'">
      <button v-for="o in ONLYS" :key="o.k" class="chip-btn" :class="{ on: hasOnly(r, o.k) }" :aria-pressed="hasOnly(r, o.k)" @click="pickOnly(o.k)">
        <Icon v-if="hasOnly(r, o.k)" name="check" :size="15" />{{ o.label }}</button>
    </div>
    <div class="rcard-pick" v-if="open === 'also'">
      <button v-for="d in alsoOffer" :key="d.id" class="chip-btn" @click="r = withAlso(r, d.id); open = null">{{ d.name }}</button>
    </div>

    <!-- the evening, drawn: the routine's span in lamp, sunset and bedtime where they fall -->
    <div class="rcard-line" v-if="drawn" aria-hidden="true">
      <span class="rcard-axis"></span>
      <span class="rcard-on" v-if="drawn.on && drawn.on.to > drawn.on.from" :style="{ left: place(drawn, drawn.on.from) + '%', width: (place(drawn, drawn.on.to) - place(drawn, drawn.on.from)) + '%' }"></span>
      <span class="rcard-dot" v-else :style="{ left: place(drawn, drawn.start) + '%' }"></span>
      <span v-for="m in drawn.marks" :key="m.at" class="rcard-tick" :class="[{ named: m.named }, m.edge]" :style="{ left: place(drawn, m.at) + '%' }">{{ m.label }}</span>
    </div>

    <div class="rcard-more">
      <button class="chip-btn dash" v-if="open !== 'only' && !(r.if ?? []).some(c => c[0] !== 'weekday')" @click="toggle('only')"><Icon name="plus" :size="15" />{{ t('routines.onlyIf') }}</button>
      <button class="chip-btn dash" v-if="alsoOffer.length && open !== 'also'" @click="toggle('also')"><Icon name="plus" :size="15" />{{ t('routines.alsoTurnOn') }}</button>
      <button class="chip-btn dash" v-if="!r.until && canEnd(r) && isClock(r.when) && open !== 'end'" @click="toggle('end')"><Icon name="plus" :size="15" />{{ t('routines.addEnd') }}</button>
      <span class="chip-btn picked" v-for="a in also" :key="a.id">{{ a.name }}
        <button class="rcard-x" :aria-label="t('routines.alsoTakeOut', { name: a.name })" @click="r = withoutAlso(r, a.id)"><Icon name="close" :size="13" /></button></span>
    </div>

    <div class="rcard-bed" v-if="askBedtime">
      <span class="rcard-icon"><Icon name="moon" :size="18" /></span>
      <span class="rcard-bed-text">
        <span>{{ t('routines.bedtimeHere') }}
          <span class="rcard-step small">
            <button class="rcard-step-b" :aria-label="t('routines.earlier')" @click="step('bed', -15)"><Icon name="minus" :size="14" /></button>
            <span class="rcard-step-v">{{ timeWord(bed) }}</span>
            <button class="rcard-step-b" :aria-label="t('routines.later')" @click="step('bed', 15)"><Icon name="plus" :size="14" /></button>
          </span></span>
        <span class="rcard-bed-why">{{ t('routines.bedtimeWhy') }}</span>
      </span>
    </div>

    <p class="field-err" v-if="err">{{ err }}</p>
    <div class="rcard-foot">
      <template v-if="!ending">
        <button class="button small" :class="{ busy }" :disabled="!fresh && !changed" @click="keep">{{ fresh ? t('common.keepIt') : t('routines.keepChanges') }}</button>
        <button class="button small ghost" @click="emit('close')">{{ fresh ? t('common.notNow') : t('common.cancel') }}</button>
        <span class="rcard-starts" v-if="fresh">{{ starts }}</span>
        <button class="linkish rcard-remove" v-else @click="ending = true">{{ t('routines.removeRoutine') }}</button>
      </template>
      <template v-else>
        <button class="button small danger" :class="{ busy }" @click="remove">{{ t('routines.removeNamed', { name: r.name }) }}</button>
        <button class="button small ghost" @click="ending = false">{{ t('common.keepIt') }}</button>
      </template>
    </div>
  </div>
</template>
