<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed } from 'vue'
import type { Device } from '../api'
import { cap, iconFor, isActive, isDead, perform, shortName, roomOf, store } from '../store'
import { readingLabel } from '../readings'
import { chargerWords, isCharging } from '../chargers'
import Icon from '../Icon.vue'
import DeviceArt from '../DeviceArt.vue'
import { kindFor, type ArtState } from '../art'
import { useArm } from '../twice'
import { leadsFixture, partnerOf, seeing } from '../units'
import { makerWord } from '../telling'
import { reach, stillLine } from '../reach'
import { isGarage, moving, nextFor, raised, tileWords, watched } from '../garage'
import { t } from '../words'
import { cutHeld, tileUsing } from '../plugs'

const props = defineProps<{ device: Device; always?: boolean }>()
const kind = computed(() => cap(props.device))
const on = computed(() => kind.value === 'charger' ? isCharging(props.device) : isActive(props.device))
const still = computed(() => reach.unreached[props.device.id] ? stillLine(on.value) : null)
const dead = computed(() => isDead(props.device))
const pending = computed(() => !!store.pending[props.device.id])
const passive = computed(() => ['sensor', 'motion', 'contact', 'charger'].includes(kind.value))
const name = computed(() => shortName(props.device, roomOf(props.device)))

/* null for the passive ones -- a sensor, a motion detector, a door contact. They
   keep the oversized faint icon, which is rung four of the ladder and where most
   of a real house will always sit. */
const door = computed(() => isGarage(props.device))   // a cover that is a way into the house (garage.ts)
const shape = computed(() => kindFor(door.value ? 'garage' : kind.value, props.device.name || name.value))
const artState = computed<ArtState>(() => {
  const d = props.device
  if (kind.value === 'lock') return { locked: d.state !== 'unlocked' }
  if (door.value) return { position: raised(d) }
  if (kind.value === 'cover') {
    const pos = d.attrs.current_position
    return { position: pos != null ? pos / 100 : d.state === 'open' ? 1 : 0 }
  }
  return { on: on.value }
})

const label = computed(() => {
  const d = props.device, k = kind.value
  if (dead.value) return t('tiles.notAnswering')
  if (k === 'charger') return chargerWords(d)
  if (passive.value) return readingLabel(d)
  if (armed.value) return armed.value
  if (k === 'lock') return d.state === 'locked' ? t('tiles.locked') : d.state === 'unlocked' ? t('tiles.unlocked') : d.state
  if (k === 'alarm') return d.state === 'on' ? t('tiles.alarmSounding') : t('tiles.alarmSilent')
  if (door.value) return tileWords(d)
  if (k === 'cover') return d.attrs.current_position != null && d.state === 'open' ? t('tiles.coverOpenBy', { pct: d.attrs.current_position }) : d.state === 'open' ? t('tiles.coverOpen') : t('tiles.coverClosed')
  if (k === 'fan') return d.state === 'on' ? (d.attrs.percentage ? `${d.attrs.percentage}%` : t('common.on')) : t('common.off')
  if (k === 'vacuum') return d.state === 'cleaning' ? t('tiles.vacuumCleaning') : d.state === 'docked' ? t('tiles.vacuumDocked') : d.state
  const base = d.state === 'on' ? t('common.on') : t('common.off')
  return eye.value ? t('tiles.withMotion', { state: base }) : base       // a switch with its own motion sensor (units.ts) says so on its one line
})
const eye = computed(() => seeing(props.device))
const cut = computed(() => dead.value ? null : cutHeld(props.device))   // design/plug-cutout/: held, in amber, until its own button is pressed
const using = computed(() => dead.value ? null : tileUsing(props.device))   // a plug while what is in it is working (plugs.ts)
/* a fan with a light in it, when the fan is the tile: the light is a row on it (units.ts) */
const carried = computed(() => leadsFixture(props.device) ? partnerOf(props.device) : undefined)
function tapCarried() {
  const c = carried.value; if (!c || isDead(c)) return
  perform(c, c.state === 'on' ? 'off' : 'on', undefined, { state: c.state === 'on' ? 'off' : 'on' })
}
const next = computed<[string, string] | null>(() => {
  const d = props.device, k = kind.value
  if (door.value) { const n = nextFor(d); return n ? [n.action, n.state] : null }
  if (k === 'cover') return d.state === 'open' ? ['close', 'closed'] : ['open', 'open']
  if (k === 'lock') return d.state === 'locked' ? ['unlock', 'unlocked'] : ['lock', 'locked']
  return d.state === 'on' ? ['off', 'off'] : ['on', 'on']
})
/* The two that are not one tap -- unlocking a door, sounding an alarm -- and the words
   they wear while they wait. twice.ts says which, and is the only place that says it. */
const { armed, tap: armedTap } = useArm()
const seen = computed(() => watched(props.device))   // a door the house can see and can't move: the tap opens its pane (garage.ts)
const arming = computed(() => !!armed.value || door.value && !seen.value && moving(props.device))   // a door on its way wears the same edge: the next tap stops it
function tap() {
  if (passive.value || dead.value) return
  if (cut.value) { store.opened = props.device; return }
  /* a door the house can see and not move, or not move the way it is, opens its pane: never a tap that does nothing */
  if (seen.value || !next.value) { store.opened = props.device; return }
  const [action, state] = next.value
  armedTap(door.value ? 'garage' : kind.value, action, () => perform(props.device, action, undefined, { state }))
}
</script>

<template>
  <button class="tile plain" :class="[kind, { on, dead, passive, pending, arming, garage: door, seeing: eye, unreached: !!still, cut: !!cut }]" :disabled="passive || dead" @click="tap" :aria-pressed="passive || seen || cut ? undefined : on">
    <!-- no artwork of its own, so the icon, oversized and faint, is the art: a shelf of no-name plugs reads composed rather than empty -->
    <DeviceArt v-if="shape" :kind="shape" :state="artState" />
    <!-- rung four: nothing drawn for this one, so the icon goes oversized and faint and becomes the art -->
    <span class="tile-art" v-else aria-hidden="true"><Icon :name="iconFor(device)" :size="150" /></span>
    <span class="tile-maker tile-always" v-if="always" :title="t('tiles.alwaysOnHome')"><Icon name="keep" :size="13" /></span>
    <span class="tile-maker" v-else-if="makerWord(device.maker)">{{ makerWord(device.maker) }}</span>
    <div class="tile-body">
      <span class="tile-icon"><Icon :name="iconFor(device)" /></span>
      <span class="tile-name">{{ name }}</span>
      <span class="tile-state" v-if="cut"><span class="held-state">{{ cut.state }}</span><span class="held-why">{{ cut.next }}</span></span>
      <span class="tile-state" v-else-if="still"><span class="tile-said">{{ still.said }}</span><span class="tile-why">{{ still.why }}</span></span>
      <span class="tile-state" v-else-if="using">{{ using.before }}<b>{{ using.amount }}</b>{{ using.after }}</span>
      <span class="tile-state" v-else :class="{ big: kind === 'sensor' }">{{ label }}</span>
      <!-- a cover says how far in a bar as well as in words: "70% open" is the
           number, the bar is the picture of it, and the board draws both -->
      <span class="tile-bar" v-if="kind === 'cover' && device.attrs.current_position != null" aria-hidden="true"><i :style="{ width: device.attrs.current_position + '%' }"></i></span>
      <span class="machine-rows tile-carry" v-if="carried">
        <span class="machine-row" role="button" tabindex="0" :class="{ on: carried.state === 'on', dead: isDead(carried), pending: !!store.pending[carried.id] }"
              :aria-pressed="carried.state === 'on'" :title="t('tiles.holdToOpen', { name: carried.name })"
              @click.stop="tapCarried" @pointerdown.stop @pointerup.stop @keydown.enter.space.prevent.stop="tapCarried" v-hold="() => (store.opened = carried!)">
          <Icon name="light" :size="15" /><span class="machine-row-name">{{ t('tiles.carriedLight') }}</span><span class="machine-row-state">{{ isDead(carried) ? t('tiles.notAnswering') : carried.state === 'on' ? t('common.on') : t('common.off') }}</span>
        </span>
      </span>
    </div>
  </button>
</template>
