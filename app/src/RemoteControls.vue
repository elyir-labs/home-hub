<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * A streaming box's remote: the swipe pad and the keys, drawn two ways from one set of rules.
 *
 * `page` is the phone's (design/phone-remote/PadAOn): the pad fills the middle and the keys run in rows under it.
 * `panel` is the wall's (design/wall-remote/RigBOn): the pad and a column of keys beside it, in the pane's
 * right-hand panel, with the TV still saying what it is doing on the left. A panel narrower than the board's (a tablet's
 * pane) stacks as the phone's does, because a column of keys beside the pad would leave no pad.
 *
 * Off, the pad is one Turn on and the keys wait, drained, where they will be. On, a swipe moves, and keeps moving a
 * step for every STEP it travels, so a long row of shows is one stroke; a tap is OK; a tap near an edge steps once,
 * for anybody who would rather press than swipe. A key is not logged and holds nothing (hub/api.py press), so
 * nothing here waits on the house to say it heard.
 */
import { computed, ref } from 'vue'
import { pressKey, type Device } from './api'
import { isDead, notify, perform } from './store'
import { axis, isOff, keysOf, steps, tapKey, type Arrow, type RemoteKey } from './remote'
import Icon from './Icon.vue'
import { t } from './words'

const props = defineProps<{ device: Device; layout: 'page' | 'panel' }>()
const keys = computed(() => new Set(keysOf(props.device)))
const off = computed(() => isOff(props.device))
const dead = computed(() => isDead(props.device))
const has = (k: RemoteKey) => keys.value.has(k)
const asleep = computed(() => off.value || dead.value)

const arrowWord = (a: Arrow) => ({ up: t('remote.up'), down: t('remote.down'), left: t('remote.left'), right: t('remote.right') })[a]
const lit = ref<string | null>(null)
let litFor: number | undefined

function send(k: RemoteKey) {
  if (asleep.value) return
  lit.value = k; clearTimeout(litFor); litFor = window.setTimeout(() => (lit.value = null), 180)
  navigator.vibrate?.(6)
  pressKey(props.device.id, k).catch((e: any) => notify(e.message, 'error'))
}

async function turnOn() {
  try { await perform(props.device, 'on', undefined, { state: 'idle' }) }
  catch (e: any) { notify(e.message, 'error') }
}

/* the pad: where the finger went down, which way it is going, and how many steps that way it has sent */
const pad = ref<HTMLElement>()
const touch = ref<{ x: number; y: number } | null>(null)
let from: { x: number; y: number } | null = null, going: Arrow | null = null, sent = 0

function at(e: PointerEvent) {
  const r = pad.value!.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }
}
function down(e: PointerEvent) {
  if (asleep.value) return
  pad.value?.setPointerCapture?.(e.pointerId)
  const p = at(e); from = { x: p.x, y: p.y }; going = null; sent = 0; touch.value = from
}
function move(e: PointerEvent) {
  if (!from) return
  const p = at(e); touch.value = { x: p.x, y: p.y }
  const dx = p.x - from.x, dy = p.y - from.y, a = axis(dx, dy)
  if (!a) return
  if (going && a !== going) { from = { x: p.x, y: p.y }; going = null; sent = 0; return }   // turned a corner: start counting again from here
  going = a
  const n = steps(dx, dy)
  while (sent < n) { send(a); sent++ }
}
function up(e: PointerEvent) {
  if (!from) return
  const p = at(e)
  if (!going) send(tapKey(p.x, p.y, p.w, p.h))
  from = null; going = null; touch.value = null
}
function cancel() { from = null; going = null; touch.value = null }
</script>

<template>
  <div class="remote-controls" :class="layout">
  <div class="remote-body">
    <div class="remote-pad" ref="pad" :class="{ off: asleep }" :aria-label="asleep ? undefined : t('remote.pad')"
         @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel">
      <div class="remote-wake" v-if="off">
        <button class="remote-go" :disabled="dead" @click="turnOn"><Icon name="power" :size="40" /></button>
        <b>{{ t('remote.turnOn') }}</b>
        <small>{{ t('remote.turnOnWhy') }}</small>
      </div>
      <template v-else>
        <button v-for="a in (['up', 'down', 'left', 'right'] as const)" :key="a" class="remote-edge" :class="[a, { lit: lit === a }]"
                :aria-label="arrowWord(a)" @pointerdown.stop @click.stop="send(a)"><Icon name="back" :size="18" /></button>
        <span class="remote-touch" v-if="touch" :style="{ left: touch.x + 'px', top: touch.y + 'px' }"></span>
        <span class="remote-hint">{{ t('remote.padHint') }}</span>
      </template>
    </div>

    <div class="remote-side">
      <div class="remote-heading" v-if="layout === 'panel'">{{ t('remote.heading') }}</div>
      <div class="remote-keys main" :class="{ drained: asleep }">
        <button class="remote-key" v-if="has('back')" :class="{ lit: lit === 'back' }" @click="send('back')"><Icon name="back" :size="18" />{{ t('remote.back') }}</button>
        <button class="remote-key" v-if="has('home')" :class="{ lit: lit === 'home' }" @click="send('home')"><Icon name="home" :size="18" />{{ t('remote.home') }}</button>
        <button class="remote-key round" v-if="has('play_pause')" :class="{ lit: lit === 'play_pause' }" :aria-label="t('remote.playPause')" @click="send('play_pause')"><Icon name="playpause" :size="20" /></button>
      </div>
      <div class="remote-keys volume" :class="{ drained: asleep }" v-if="(layout === 'panel' || !off) && (has('louder') || has('mute'))">
        <div class="remote-vol" v-if="has('louder') && has('quieter')">
          <button :class="{ lit: lit === 'quieter' }" :aria-label="t('remote.quieter')" @click="send('quieter')"><Icon name="minus" :size="20" /></button>
          <button :class="{ lit: lit === 'louder' }" :aria-label="t('remote.louder')" @click="send('louder')"><Icon name="plus" :size="20" /></button>
        </div>
        <button class="remote-key round" v-if="has('mute')" :class="{ lit: lit === 'mute' }" :aria-label="t('remote.mute')" @click="send('mute')"><Icon name="mute" :size="20" /></button>
      </div>
    </div>
  </div>
  </div>
</template>
