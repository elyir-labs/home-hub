<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { failed } from '../code'
/*
 * The dial, which is the one instrument in the house that is a number you SET rather than a level
 * you drag — so it is the one place a ring earns its keep: the white handle is what was asked for,
 * the colored arc is the gap the box is closing, and the number in the middle is the answer to
 * "what did I set it to", which the old pane could not tell you at all.
 *
 * Every control here already existed in the brain (set, mode, the fan timer, sensing from another
 * room's thermometer). None of them could be reached from the panel until this pane.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { Device } from '../api'
import { setFan, setOwnSensor, setSense } from '../api'
import { isDead, notify, perform, store, fanFor } from '../store'
import { keepRows, ownRows } from '../pane'
import { useNarrow } from './slide'
import { weatherParts } from '../store'
import Icon from '../Icon.vue'
import { t } from '../words'

const props = defineProps<{ device: Device }>()
const a = computed(() => props.device.attrs)
const dead = computed(() => isDead(props.device))
const unit = computed(() => (store.tempUnit || '°').replace(/[^°CF]/g, '') || '°')
const step = computed(() => unit.value.includes('F') ? 1 : 0.5)
const mode = computed(() => props.device.state)
const off = computed(() => mode.value === 'off')
const fmt = (v: number | null | undefined) => v == null ? '–' : String(step.value === 1 ? Math.round(v) : Math.round(v * 2) / 2)

const MODES: Record<string, string> = { heat: t('tiles.climateModeHeat'), cool: t('tiles.climateModeCool'), heat_cool: t('tiles.climateModeAuto'), auto: t('tiles.climateModeAuto'), off: t('common.off'), fan_only: t('tiles.climateModeFan'), dry: t('tiles.climateModeDry') }   // the thermostat's own words (design/words-rooms/, C)
const ACTION: Record<string, string> = { heating: t('tiles.climateHeating'), cooling: t('tiles.climateCooling'), idle: t('tiles.climateIdle'), fan: t('tiles.climateFanRunning'), drying: t('tiles.climateDrying'), preheating: t('tiles.climatePreheating'), defrosting: t('tiles.climateDefrosting') }
const modes = computed(() => ((a.value.hvac_modes ?? []) as string[]).filter(m => m in MODES).sort((x, y) => Number(y === 'off') - Number(x === 'off')))
const sensing = computed(() => !!a.value.sense_from)
const target = computed(() => sensing.value ? a.value.wanted ?? a.value.temperature : a.value.temperature)
const current = computed(() => sensing.value ? a.value.sense_temp ?? a.value.current_temperature : a.value.current_temperature)
const doingWord = computed(() => ACTION[a.value.hvac_action] ?? MODES[mode.value] ?? mode.value)
const doing = computed(() => dead.value ? t('devices.notAnswering') : off.value ? t('devices.dialOff') : t('devices.doingNow', { doing: doingWord.value, temp: `${fmt(current.value)}${unit.value}` }))

/* The ring: 270 degrees from the bottom left, over the span a house thermostat is actually set
   across. Where the dial cannot say (no target yet) nothing is drawn rather than a guess. */
const LOW = computed(() => a.value.min_temp ?? (unit.value.includes('F') ? 50 : 10))
const HIGH = computed(() => a.value.max_temp ?? (unit.value.includes('F') ? 90 : 32))
const R = 132, SWEEP = 0.75, C = 2 * Math.PI * R
const along = (v: number | null | undefined) => v == null ? null
  : Math.min(1, Math.max(0, (v - LOW.value) / (HIGH.value - LOW.value))) * SWEEP * C
const arc = computed(() => {
  const v = along(showing.value), c = along(current.value)
  if (v == null || c == null) return null
  return { from: Math.min(v, c), len: Math.max(2, Math.abs(v - c)), warm: (target.value ?? 0) > (current.value ?? 0) }
})
const handle = computed(() => along(showing.value))

const clamp = (v: number) => Math.min(HIGH.value, Math.max(LOW.value, v))
const round = (v: number) => step.value === 1 ? Math.round(v) : Math.round(v * 2) / 2

/* Dragging the ring.
 *
 * The two buttons are for a degree at a time; the ring is for crossing four of them, and it is what
 * a hand reaches for first -- which is the whole reason a dial was drawn rather than a row of
 * numbers. What the finger is doing shows in the middle of the dial while it is down, and the house
 * is told once, on the way up: a drag across the arc is fifty pointermoves and a thermostat that is
 * told fifty times will queue them and arrive somewhere else entirely.
 *
 * The angles are the ring's own: the track starts at 135 degrees (bottom left) and sweeps 270 of
 * them clockwise, so the 90 degrees at the bottom are a gap. A finger that lands in the gap gets
 * the end it is nearer rather than nothing, because a thumb aiming for "all the way down" lands
 * there every time.
 */
const dial = ref<HTMLElement | null>(null)
const held = ref<number | null>(null)          // what the finger is asking for, while it is down
const showing = computed(() => held.value ?? pending.value.temperature ?? target.value)

function tempAt(e: PointerEvent): number | null {
  const el = dial.value
  if (!el) return null
  const r = el.getBoundingClientRect()
  const a = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI + 360) % 360
  let f = ((a - 135 + 360) % 360) / 270
  if (f > 1) f = a < 90 ? 1 : 0                // in the gap at the bottom: the nearer end
  return clamp(round(LOW.value + f * (HIGH.value - LOW.value)))
}
function grab(e: PointerEvent) {
  if (off.value || dead.value || (e.target as HTMLElement).closest('button')) return
  try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* a mouse in a test has no capture */ }
  held.value = tempAt(e)
}
function turn(e: PointerEvent) { if (held.value != null) held.value = tempAt(e) }
function letGo() {
  const v = held.value
  held.value = null
  if (v == null || v === target.value) return
  perform(props.device, 'set', { temperature: v }, { attrs: sensing.value ? { wanted: v } : { temperature: v } })
}
function key(e: KeyboardEvent) {
  const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0
  if (!d) return
  e.preventDefault()
  nudge(d as 1 | -1)
}

/* A tap on minus or plus moves the number at once and tells the thermostat once, a moment after the last
   tap: five taps are one change, not five the thermostat has to queue (design/thermostat-phone/). */
const pending = ref<Record<string, number>>({})
let sendLater: number | undefined
function nudge(dir: 1 | -1, which: 'temperature' | 'target_temp_low' | 'target_temp_high' = 'temperature') {
  if (dead.value || off.value) return
  const from = pending.value[which] ?? (which === 'temperature' ? target.value : a.value[which]) ?? current.value ?? 20
  let v = clamp(round(from + step.value * dir))
  if (which === 'target_temp_low') v = Math.min(v, (pending.value.target_temp_high ?? a.value.target_temp_high) - gap.value)
  if (which === 'target_temp_high') v = Math.max(v, (pending.value.target_temp_low ?? a.value.target_temp_low) + gap.value)
  pending.value = { ...pending.value, [which]: v }
  clearTimeout(sendLater)
  sendLater = window.setTimeout(send, 700)
}
function send() {
  const p = pending.value
  if (!Object.keys(p).length) return
  if (p.temperature != null) perform(props.device, 'set', { temperature: p.temperature }, { attrs: sensing.value ? { wanted: p.temperature } : { temperature: p.temperature } })
  else {
    const both = { target_temp_low: p.target_temp_low ?? a.value.target_temp_low, target_temp_high: p.target_temp_high ?? a.value.target_temp_high }
    perform(props.device, 'set', both, { attrs: both })
  }
  pending.value = {}
}
onUnmounted(() => { clearTimeout(sendLater); send() })

/* Auto, with a number each way: warm to the lower, cool to the higher, never closer than the thermostat allows. */
const dual = computed(() => (mode.value === 'heat_cool' || mode.value === 'auto') && a.value.target_temp_low != null && a.value.target_temp_high != null)
const gap = computed(() => unit.value.includes('F') ? 3 : 1.5)
const low = computed(() => pending.value.target_temp_low ?? a.value.target_temp_low)
const high = computed(() => pending.value.target_temp_high ?? a.value.target_temp_high)
const halves = computed(() => [
  { which: 'target_temp_low' as const, v: low.value, tone: 'warm', word: t('devices.warmTo'), less: t('devices.lowerWarm'), more: t('devices.raiseWarm') },
  { which: 'target_temp_high' as const, v: high.value, tone: 'cool', word: t('devices.coolTo'), less: t('devices.lowerCool'), more: t('devices.raiseCool') },
])
const setMode = (m: string) => { if (!dead.value && m !== mode.value) perform(props.device, 'mode', { hvac_mode: m }, { state: m }) }

/* The fan, and the timer the hub keeps for it because Home Assistant's "on" means hours. Three
   lengths rather than the tile's four: the row is a card here, and a quarter of an hour of fan is
   the one nobody picks. */
const FAN = [30, 60, 120]
const hasFan = computed(() => Array.isArray(a.value.fan_modes) && a.value.fan_modes.includes('on'))
const now = ref(Date.now())
let tick: number | undefined
onMounted(() => { tick = window.setInterval(() => (now.value = Date.now()), 15000) })
onUnmounted(() => clearInterval(tick))
const fanOn = computed(() => a.value.fan_mode === 'on' || (a.value.fan_until != null && a.value.fan_until * 1000 > now.value))
const fanLeft = computed(() => a.value.fan_until ? Math.max(0, Math.round((a.value.fan_until * 1000 - now.value) / 60000)) : null)
const busy = ref(false)
async function fan(minutes: number) {
  if (dead.value || busy.value) return
  busy.value = true
  try { await setFan(props.device.id, minutes); notify(minutes ? t('devices.fanOnFor', { time: fanFor(minutes) }) : t('devices.fanOffToast')) }
  catch (e: any) { notify(failed(t('devices.fanFailed'), e), 'error') }
  busy.value = false
}

/* THE PHONE (design/thermostat-phone/, B with one row, chosen 28 December 2026): the number first, with minus
   and plus where a thumb rests, a slim bar for a big change, one row for the room it keeps that opens the list,
   and nothing said twice. The wall keeps its dial. */
const narrow = useNarrow()
const span = computed(() => {
  const f = unit.value.includes('F'), vals = [showing.value, current.value, low.value, high.value].filter((v): v is number => v != null)
  return { lo: Math.max(LOW.value, Math.min(f ? 60 : 15, ...vals.map(v => Math.floor(v - 2)))), hi: Math.min(HIGH.value, Math.max(f ? 80 : 27, ...vals.map(v => Math.ceil(v + 2)))) }
})
const at = (v: number | null | undefined) => v == null ? null : Math.min(100, Math.max(0, (v - span.value.lo) / (span.value.hi - span.value.lo) * 100))
const bar = ref<HTMLElement | null>(null)
function tempOnBar(e: PointerEvent) {
  const r = bar.value?.getBoundingClientRect()
  if (!r) return null
  return clamp(round(span.value.lo + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (span.value.hi - span.value.lo)))
}
function grabBar(e: PointerEvent) {
  if (off.value || dead.value || dual.value) return
  try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* a mouse in a test has no capture */ }
  held.value = tempOnBar(e)
}
function slideBar(e: PointerEvent) { if (held.value != null) held.value = tempOnBar(e) }
const outside = computed(() => weatherParts().temp)
const foot = computed(() => {
  const h = a.value.current_humidity
  if (h != null && outside.value) return t('devices.humidityOutside', { humidity: Math.round(h), outside: outside.value })
  if (h != null) return t('devices.humidityOnly', { humidity: Math.round(h) })
  return outside.value ? t('devices.outsideOnly', { outside: outside.value }) : ''
})

/* The sensors to choose between: the thermostat's own, chosen on the thermostat so it keeps them with the hub
   off, where it has them; the house's rooms, steered by the hub, where it has none. */
const own = computed(() => ownRows(props.device, unit.value))
const choices = computed(() => own.value.length > 1 ? own.value : keep.value.length > 1 ? keep.value.map(r => ({ ...r, key: r.id ?? '', on: (a.value.sense_from ?? null) === r.id })) : [])
const kept = computed(() => choices.value.find(c => c.on) ?? null)
const placeNow = computed(() => kept.value && kept.value.key !== '' && kept.value.key !== own.value.find(o => o.mine)?.key ? kept.value.label : null)
const listing = ref(false)
const said = computed(() => dead.value || off.value || !placeNow.value ? doing.value : t('devices.doingIn', { doing: doingWord.value, temp: `${fmt(current.value)}${unit.value}`, place: placeNow.value }))
async function choose(c: { key: string; label: string; on: boolean }) {
  listing.value = false
  if (c.on || busy.value) return
  if (own.value.length > 1) {
    busy.value = true
    try { await setOwnSensor(props.device.id, c.key); notify(t('devices.keeping', { room: c.label })) }
    catch (e: any) { notify(failed(t('devices.senseFailed'), e), 'error') }
    busy.value = false
  } else await sense(c.key || null)
}

/* which room it keeps right: the pane where that decision belongs, since it is this box that acts on
   it. Only rooms with a sensible reading are offered, exactly as the tile does (pane.ts, keepRows). */
const keep = computed(() => keepRows(props.device, store.rooms, unit.value))
async function sense(id: string | null) {
  if (busy.value || (id ?? null) === (a.value.sense_from ?? null)) return
  busy.value = true
  try { await setSense(props.device.id, id); notify(id ? t('devices.keeping', { room: keep.value.find(s => s.id === id)?.label ?? t('devices.thatRoom') }) : a.value.own_sensors ? t('devices.backToOwnSensors') : t('devices.backToOwnSensor')) }
  catch (e: any) { notify(failed(t('devices.senseFailed'), e), 'error') }
  busy.value = false
}
</script>

<template>
  <div class="rig thermo" v-if="narrow" :class="{ still: off || dead }">
    <p class="thermo-said">{{ held != null ? t('devices.letGo') : said }}</p>

    <div class="thermo-two" v-if="dual && !off">
      <div class="thermo-half" v-for="h in halves" :key="h.which">
        <span class="rig-lbl" :class="h.tone">{{ h.word }}</span>
        <span class="display thermo-n half">{{ fmt(h.v) }}<i>°</i></span>
        <span class="thermo-pair">
          <button class="ctl thermo-btn small" :disabled="dead" @click="nudge(-1, h.which)" :aria-label="h.less"><Icon name="minus" :size="22" /></button>
          <button class="ctl thermo-btn small" :disabled="dead" @click="nudge(1, h.which)" :aria-label="h.more"><Icon name="plus" :size="22" /></button>
        </span>
      </div>
    </div>
    <div class="thermo-one" v-else>
      <button class="ctl thermo-btn" :disabled="off || dead" @click="nudge(-1)" :aria-label="t('devices.lower')"><Icon name="minus" :size="26" /></button>
      <span class="thermo-num">
        <span class="display thermo-n">{{ off ? fmt(current) : fmt(showing) }}<i>°</i></span>
        <span class="rig-lbl">{{ off ? t('devices.inHereNow') : t('devices.dialSetTo') }}</span>
      </span>
      <button class="ctl thermo-btn" :disabled="off || dead" @click="nudge(1)" :aria-label="t('devices.raise')"><Icon name="plus" :size="26" /></button>
    </div>

    <div class="thermo-bar" ref="bar" role="slider" :aria-label="t('devices.dialLabel', { name: device.name })" :aria-valuemin="span.lo" :aria-valuemax="span.hi"
         :aria-valuenow="showing ?? current" tabindex="0" @keydown="key"
         @pointerdown="grabBar" @pointermove="slideBar" @pointerup="letGo" @pointercancel="letGo">
      <span class="thermo-track">
        <template v-if="dual && !off">
          <i class="thermo-wash warm" :style="{ left: 0, width: `${at(low)}%` }"></i>
          <i class="thermo-wash cool" :style="{ left: `${at(high)}%`, right: 0 }"></i>
          <i class="thermo-mark warm" :style="{ left: `${at(low)}%` }"></i>
          <i class="thermo-mark cool" :style="{ left: `${at(high)}%` }"></i>
        </template>
        <template v-else-if="!off && showing != null && current != null">
          <i class="thermo-fill" :class="{ cool: showing < current }" :style="{ left: `${Math.min(at(showing)!, at(current)!)}%`, width: `${Math.abs(at(showing)! - at(current)!)}%` }"></i>
          <i class="thermo-mark" :style="{ left: `${at(showing)}%` }"></i>
        </template>
        <i class="thermo-now" v-if="current != null" :style="{ left: `${at(current)}%` }"></i>
      </span>
      <span class="thermo-ends"><span>{{ span.lo }}°</span><span>{{ span.hi }}°</span></span>
    </div>

    <div class="thermo-modes" v-if="modes.length > 1" role="group" :aria-label="t('devices.whatItShouldDo')">
      <button v-for="m in modes" :key="m" :class="{ on: m === mode }" :aria-pressed="m === mode" :disabled="dead" @click="setMode(m)">{{ MODES[m] }}</button>
    </div>

    <button class="thermo-keep" v-if="kept" :disabled="busy" @click="listing = true" :aria-label="t('devices.keepChoose', { name: kept.label })">
      <span class="thermo-keep-words">
        <span class="rig-lbl">{{ t('devices.keepRightIn') }}</span>
        <span class="thermo-keep-name"><i class="clim-keep-here" :class="{ in: kept.here }"></i>{{ kept.label }}</span>
      </span>
      <span class="thermo-keep-t" v-if="kept.temp != null">{{ kept.temp }}°</span>
      <Icon name="chevron" :size="18" />
    </button>

    <div class="thermo-fan" v-if="hasFan">
      <span class="rig-row-head"><Icon name="fan" :size="20" :class="{ spin: fanOn }" />
        {{ fanOn ? (fanLeft ? t('devices.fanLeft', { n: fanLeft }) : t('tiles.climateFanRunning')) : t('devices.fanFor') }}</span>
      <div class="rig-row-acts">
        <button v-if="fanOn" class="clim-chip stop" :disabled="busy" @click="fan(0)">{{ t('devices.stop') }}</button>
        <button v-else v-for="m in FAN" :key="m" class="clim-chip" :disabled="busy" @click="fan(m)">{{ m < 60 ? t('devices.fanChipMin', { n: m }) : t('devices.fanChipHour', { n: m / 60 }) }}</button>
      </div>
    </div>
    <p class="thermo-foot" v-if="foot">{{ foot }}</p>

    <Teleport to="body">
      <div class="thermo-list-scrim" v-if="listing" @click.self="listing = false">
        <div class="thermo-list" role="dialog" :aria-label="t('devices.keepRightIn')">
          <b>{{ t('devices.keepRightIn') }}</b>
          <p>{{ t('devices.keepWhy') }}</p>
          <button v-for="c in choices" :key="c.key" class="thermo-list-row" :aria-pressed="c.on" @click="choose(c)"
                  :aria-label="`${c.label}${c.temp != null ? `, ${c.temp}°` : ''}${c.here ? `, ${t('devices.somebodyIn')}` : ''}`">
            <i class="clim-keep-here" :class="{ in: c.here }"></i>
            <span class="clim-keep-name">{{ c.label }}</span>
            <span class="clim-keep-t" v-if="c.temp != null">{{ c.temp }}°</span>
            <span class="thermo-tick"><Icon v-if="c.on" name="check" :size="20" /></span>
          </button>
        </div>
      </div>
    </Teleport>
  </div>

  <div class="rig rig-climate" v-else>
    <div class="rig-dial" ref="dial" :class="{ turning: held != null, still: off || dead }"
         role="slider" tabindex="0" :aria-label="t('devices.dialLabel', { name: device.name })"
         :aria-valuemin="LOW" :aria-valuemax="HIGH" :aria-valuenow="showing ?? current"
         @pointerdown="grab" @pointermove="turn" @pointerup="letGo" @pointercancel="letGo" @keydown="key">
      <svg viewBox="0 0 330 330" class="rig-ring" aria-hidden="true">
        <circle cx="165" cy="165" :r="R" fill="none" stroke="rgba(var(--wash-rgb), .10)" stroke-width="17" stroke-linecap="round"
                :stroke-dasharray="`${SWEEP * C} ${C}`" transform="rotate(135 165 165)" />
        <circle v-if="arc && !off" cx="165" cy="165" :r="R" fill="none" :stroke="arc.warm ? 'var(--lamp)' : '#7ab0e8'" stroke-width="17" stroke-linecap="round"
                :stroke-dasharray="`${arc.len} ${C}`" :stroke-dashoffset="-arc.from" transform="rotate(135 165 165)" />
        <circle v-if="handle != null && !off" cx="165" cy="165" :r="R" fill="none" stroke="var(--ink)" stroke-width="25" stroke-linecap="round"
                :stroke-dasharray="`6 ${C}`" :stroke-dashoffset="-handle" transform="rotate(135 165 165)" />
      </svg>
      <div class="rig-dial-face">
        <span class="display rig-dial-n">{{ off ? fmt(current) : fmt(showing) }}<i>{{ unit }}</i></span>
        <span class="rig-lbl">{{ off ? t('devices.inHereNow') : t('devices.dialSetTo') }}</span>
        <span class="rig-dial-doing">{{ held != null ? t('devices.letGo') : doing }}</span>
      </div>
      <button class="ctl rig-dial-btn low" :disabled="off || dead" @click="nudge(-1)" :aria-label="t('devices.lower')"><Icon name="minus" :size="26" /></button>
      <button class="ctl rig-dial-btn high" :disabled="off || dead" @click="nudge(1)" :aria-label="t('devices.raise')"><Icon name="plus" :size="26" /></button>
    </div>

    <div class="rig-side">
      <div v-if="modes.length > 1">
        <span class="rig-lbl">{{ t('devices.whatItShouldDo') }}</span>
        <div class="rig-modes">
          <button v-for="m in modes" :key="m" class="rig-mode" :class="{ on: m === mode }" :disabled="dead" @click="setMode(m)">{{ MODES[m] }}</button>
        </div>
      </div>

      <div class="clim-keep" v-if="choices.length">
        <span class="clim-keep-head"><Icon name="sensor" :size="19" />{{ t('devices.keepRightIn') }}</span>
        <button v-for="r in choices" :key="r.key" class="clim-keep-row" :class="{ on: r.on }" :disabled="busy" @click="choose(r)"
                :aria-label="`${r.label}${r.temp != null ? `, ${r.temp}°` : ''}${r.here ? `, ${t('devices.somebodyIn')}` : ''}`" :aria-pressed="r.on">
          <i class="clim-keep-here" :class="{ in: r.here }"></i>
          <span class="clim-keep-name">{{ r.label }}</span>
          <span class="clim-keep-t" v-if="r.temp != null">{{ r.temp }}°</span>
        </button>
      </div>

      <div class="rig-row" v-if="hasFan">
        <span class="rig-row-head"><Icon name="fan" :size="20" :class="{ spin: fanOn }" />
          {{ fanOn ? (fanLeft ? t('devices.fanLeft', { n: fanLeft }) : t('tiles.climateFanRunning')) : t('devices.fanFor') }}</span>
        <div class="rig-row-acts">
          <button v-if="fanOn" class="clim-chip stop" :disabled="busy" @click="fan(0)">{{ t('devices.stop') }}</button>
          <button v-else v-for="m in FAN" :key="m" class="clim-chip" :disabled="busy" @click="fan(m)">{{ m < 60 ? t('devices.fanChipMin', { n: m }) : t('devices.fanChipHour', { n: m / 60 }) }}</button>
        </div>
      </div>

    </div>
  </div>
</template>

<style scoped>
/* ClimatePane's own insides. Every rule here matches something this template draws, so `scoped`
   narrows it to the elements it already applied to, and these names can no longer collide with
   another screen's by accident.

   What stayed in panel.css, deliberately: anything on the component's outermost element, because
   that is where the rest of the sheet does its cross-cutting work and scoping would make a moved
   rule outrank the ones it used to tie with; any class another component also draws, which is
   shared vocabulary rather than ours; and any rule reaching in from a container (`.bento`,
   `.wall-stage`), which belongs to the arrangement rather than to this. */

.rig-dial-doing {
  margin-top: 16px;
  font-size: 15px;
  color: var(--ink-2);
}
.rig-dial-btn {
  position: absolute;
  bottom: 0;
  width: 68px;
  height: 68px;
}
.rig-dial-btn.low {
  left: 0;
}
.rig-dial-btn.high {
  right: 0;
}
.rig-side {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
  justify-content: center;
}
/* Stacked under the dial, the column is as wide as the pane. The dial is centered, and a centered column
   would otherwise size itself to its longest line, a sensor's name, and overflow the pane on both sides. */
@media (max-width: 639px), (max-width: 860px) and (orientation: landscape) {
  .rig-side {
    align-self: stretch;
  }
}
.rig-modes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}
.rig-mode {
  height: 48px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--surface-hi);
  color: var(--ink-2);
  font: inherit;
  font-size: 15.5px;
  /* a chip, not a row: `button { text-align: left }` at the top of this file governs every button in
     the panel, and these are the artboard's centered pills */
  text-align: center;
  cursor: pointer;
  transition: background 0.15s var(--ease);
}
.rig-mode:hover {
  background: var(--surface-press);
}
.rig-mode.on {
  border-color: rgba(122, 176, 232, 0.45);
}
.rig-mode.on {
  background: rgba(122, 176, 232, 0.22);
  color: #d6e8fb;
}
:root[data-shade='light'] .rig-mode.on {
  color: color-mix(in srgb, rgb(122, 176, 232) 35%, var(--ink));
}
.rig-row {
  /* one surface with the choice inside it, the way the board drew the fan and the sensor: a loose
     label above loose chips read as a settings list rather than as part of the dial */
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 62px;
  padding: 10px 16px;
  border-radius: 20px;
  border: 1px solid var(--edge);
  background: rgba(var(--wash-rgb), 0.05);
}
.rig-row-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  font-size: 15.5px;
  color: var(--ink-2);
  white-space: nowrap;
}
/* which room it keeps right (design/thermostat/RoomsB.dc.html): one surface like the fan's, a row a room */
.clim-keep {
  display: flex;
  flex-direction: column;
  padding: 8px;
  border-radius: 20px;
  border: 1px solid var(--edge);
  background: rgba(var(--wash-rgb), 0.05);
}
.clim-keep-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px 8px;
  font-size: 15.5px;
  color: var(--ink-2);
}
.clim-keep-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 6px 12px;
  border: 0;
  border-radius: 14px;
  background: none;
  color: var(--ink-2);
  font: inherit;
  font-size: 15px;
  cursor: pointer;
  transition: background 0.18s, color 0.18s;
}
.clim-keep-row.on {
  background: var(--ink);
  color: var(--bg);
}
.clim-keep-row:disabled {
  opacity: 0.5;
}
.clim-keep-here {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
.clim-keep-here.in {
  background: var(--live);
}
.clim-keep-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  text-align: left;
}
.clim-keep-t {
  font-variant-numeric: tabular-nums;
}
/* THE PHONE (design/thermostat-phone/NumberB-Row.dc.html): one surface, no box inside the sheet */
.thermo {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.thermo-said {
  margin: 0;
  font-size: 15px;
  color: var(--ink-2);
}
.thermo-one {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.thermo-num {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.thermo-n {
  font-size: 96px;
  line-height: 1;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.thermo-n i {
  font-style: normal;
  font-size: 0.35em;
  vertical-align: super;
}
.thermo-n.half {
  font-size: 64px;
}
.thermo-btn {
  width: 64px;
  height: 64px;
  flex: none;
}
.thermo-btn.small {
  width: 48px;
  height: 48px;
}
.thermo-two {
  display: flex;
}
.thermo-half {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.thermo-half + .thermo-half {
  border-left: 1px solid var(--edge);
}
.thermo-pair {
  display: flex;
  gap: 12px;
}
.rig-lbl.warm {
  color: var(--lamp);
}
.rig-lbl.cool {
  color: #7ab0e8;
}
.thermo-bar {
  padding: 8px 6px 0;
  touch-action: none;
  cursor: pointer;
}
.thermo-track {
  position: relative;
  display: block;
  height: 6px;
  border-radius: 3px;
  background: rgba(var(--wash-rgb), 0.1);
}
.thermo-track i {
  position: absolute;
  top: 0;
  bottom: 0;
}
.thermo-fill {
  border-radius: 3px;
  background: var(--lamp);
}
.thermo-fill.cool {
  background: #7ab0e8;
}
.thermo-wash.warm {
  border-radius: 3px 0 0 3px;
  background: rgba(var(--lamp-rgb), 0.45);
}
.thermo-wash.cool {
  border-radius: 0 3px 3px 0;
  background: rgba(122, 176, 232, 0.45);
}
.thermo-track .thermo-mark {
  top: -9px;
  bottom: -9px;
  width: 6px;
  margin-left: -3px;
  border-radius: 3px;
  background: var(--ink);
}
.thermo-track .thermo-mark.warm {
  background: var(--lamp);
}
.thermo-track .thermo-mark.cool {
  background: #7ab0e8;
}
.thermo-track .thermo-now {
  top: -3px;
  bottom: -3px;
  width: 12px;
  margin-left: -6px;
  border-radius: 50%;
  border: 2px solid var(--ink-2);
  background: var(--bg);
}
.thermo-ends {
  display: flex;
  justify-content: space-between;
  margin-top: 10px;
  font-size: 12.5px;
  color: var(--ink-2);
  font-variant-numeric: tabular-nums;
}
.thermo-modes {
  display: flex;
  padding: 4px;
  border-radius: 999px;
  background: rgba(var(--wash-rgb), 0.07);
}
.thermo-modes button {
  flex: 1;
  height: 42px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--ink-2);
  font: inherit;
  font-size: 15.5px;
  text-align: center;
  cursor: pointer;
  transition: background 0.15s var(--ease), color 0.15s var(--ease);
}
.thermo-modes button.on {
  background: var(--ink);
  color: var(--bg);
}
.thermo-keep {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 60px;
  padding: 8px 14px 8px 16px;
  border: 0;
  border-radius: var(--r-md);
  background: rgba(var(--wash-rgb), 0.07);
  color: var(--ink);
  font: inherit;
  cursor: pointer;
}
.thermo-keep > :deep(svg) {
  color: var(--ink-2);
  flex: none;
}
.thermo-keep-words {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.thermo-keep-words .rig-lbl {
  font-size: 11px;
}
.thermo-keep-name {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 16px;
  overflow-wrap: anywhere;
}
.thermo-keep-name .clim-keep-here:not(.in) {
  display: none;
}
.thermo-keep-t {
  font-size: 19px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.thermo-fan {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-top: 14px;
  border-top: 1px solid var(--edge);
}
.thermo-fan .rig-row-head {
  flex: 1;
}
.thermo-foot {
  margin: -4px 0 0;
  font-size: 14px;
  color: var(--ink-2);
}
.thermo.still .thermo-bar {
  cursor: default;
}
.thermo-list-scrim {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  align-items: flex-end;
  padding: 10px 10px calc(110px + env(safe-area-inset-bottom));
  background: rgba(6, 8, 12, 0.55);
}
.thermo-list {
  width: 100%;
  border-radius: 24px;
  border: 1px solid var(--edge-hi);
  padding: 16px 0 10px;
  background: var(--bg);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
  color: var(--ink);
}
.thermo-list b {
  display: block;
  padding: 0 18px 4px;
  font-size: 17px;
  font-weight: 500;
}
.thermo-list p {
  margin: 0;
  padding: 0 18px 10px;
  font-size: 13.5px;
  color: var(--ink-2);
}
.thermo-list-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 56px;
  padding: 8px 18px;
  border: 0;
  border-top: 1px solid var(--edge);
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: 16px;
  cursor: pointer;
}
.thermo-list-row .clim-keep-t {
  color: var(--ink-2);
  font-size: 17px;
}
.thermo-tick {
  width: 22px;
  display: flex;
  color: var(--lamp);
}
</style>
