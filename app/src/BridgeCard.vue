<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { setBridgeLight, forgetBridge, type BridgeRow } from './api'
import { notify } from './store'
import Icon from './Icon.vue'
import { t } from './words'

/*
 * One bridge, looked at on purpose.
 *
 * Until this existed a puck surfaced on the panel only when something was WRONG with it -- a note
 * when it went quiet, a line on This hub when it was a version behind -- so the only place a
 * household could act on one was a problem report. That is the wrong shape for an object that
 * mostly just works, and it is what left the nightlight's "lift on motion" reachable nowhere but
 * Home Assistant, which product-direction-out-of-the-box forbids. docs/puck-light.md, step 5.
 *
 * Three brightnesses rather than a slider, because this panel has no sliders: brightness everywhere
 * else in the house is a gesture on the thing itself, and the nightlight IS a light in the house --
 * so anybody who wants a level between these has its own tile to do it on. What belongs here is the
 * handful of decisions that are about the BRIDGE, and they are all named in words.
 */
const props = defineProps<{ bridge: BridgeRow }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'changed', rows: BridgeRow[]): void }>()

const b = computed(() => props.bridge)
const busy = ref('')
/* A puck the hub has never heard speak cannot have its light drawn in either position. Saying so is
   the honest thing; a switch showing "off" for a thing that has not answered is a small lie that
   costs somebody an evening. */
const heard = computed(() => b.value.night !== null && b.value.night !== undefined)

const LEVELS = [{ id: 'dim', label: t('bridge.levelDim'), to: 60 }, { id: 'soft', label: t('bridge.levelSoft'), to: 110 }, { id: 'bright', label: t('bridge.levelBright'), to: 200 }]
const nearest = computed(() => {
  const n = b.value.level ?? 110
  return LEVELS.reduce((best, l) => Math.abs(l.to - n) < Math.abs(best.to - n) ? l : best, LEVELS[1]).id
})

/* SAY ONLY WHAT THE HOUSE ACTUALLY KNOWS -- pane.ts's rule, and this line broke it twice.
 *
 * `signal: 'none'` is not a weak signal, it is NO ANSWER: the brain returns it for a puck that is
 * offline AND for one that is on the broker but has not said which node it is linked to, which is
 * every puck in the seconds after it connects and any puck that cannot find a switch at all. Falling
 * through to the last branch made that read "Strong", which is a claim the hub cannot make about a
 * link it has never seen. And "hears 0 switches" was arithmetic where a sentence was wanted. */
const state = computed(() => {
  const { online, signal, switches } = b.value
  if (!online) return t('bridge.stateOffline')
  // Nothing to bridge is the more useful thing to say than how loud the link to nothing is.
  if (!switches) return t('bridge.stateNoSwitches')
  const hears = t('bridge.stateHears', { n: switches })
  if (signal === 'weak') return t('bridge.stateWeak', { hears })
  if (signal === 'none') return t('bridge.stateUnknown', { hears })
  return t('bridge.stateStrong', { hears })
})
/* ...and the word above it. A puck on the broker that is bridging nothing is not "Working"; it is
   here, and that is all that can be said for it. */
const word = computed(() =>
  !b.value.online ? t('bridge.wordQuiet') : b.value.switches ? t('bridge.wordWorking') : t('bridge.wordNoSwitches'))
/* "Current" is a comparison, and a hub with no manifest beside its image has nothing to compare to:
   `behind` is then false for every puck in the house, including one three versions old. Saying
   "current" off the back of that is the same mistake as calling an unseen link strong. */
const software = computed(() =>
  !b.value.fw ? t('bridge.softwareUnknown')
  : b.value.behind ? t('bridge.softwareBehind', { version: b.value.fw })
  : !b.value.shipped ? t('bridge.softwareCantSay', { version: b.value.fw })
  : t('bridge.softwareCurrent', { version: b.value.fw }))

async function change(what: { night?: boolean; level?: number; lift?: boolean }, tag: string) {
  if (busy.value) return
  busy.value = tag
  try { emit('changed', (await setBridgeLight(b.value.chip, what)).bridges) }
  catch (e: any) { notify(e.message, 'error') }
  busy.value = ''
}

const asking = ref(false)
async function forget() {
  if (busy.value) return
  busy.value = 'forget'
  try {
    const r = await forgetBridge(b.value.chip)
    notify(r.forgotten === 'The bridge' ? t('bridge.removedOne') : t('bridge.removedWhere', { where: r.forgotten }))
    emit('close')
  } catch (e: any) { notify(e.message, 'error'); busy.value = '' }
}

function key(e: KeyboardEvent) { if (e.key === 'Escape') emit('close') }
onMounted(() => window.addEventListener('keydown', key))
onUnmounted(() => window.removeEventListener('keydown', key))
</script>

<template>
  <div class="sheet-back" @click.self="emit('close')">
    <div class="sheet bridge" role="dialog" :aria-label="t('bridge.cardLabel', { where: b.where })">
      <div class="sheet-head">
        <h2 class="display">{{ b.where }}</h2>
        <button class="round sheet-close" @click="emit('close')" :aria-label="t('common.close')"><Icon name="close" :size="20" /></button>
      </div>
      <div class="sheet-body">
        <div class="bridge-row" :class="{ good: b.online && b.signal === 'strong' }">
          <span class="bridge-icon" :class="{ good: b.online && b.signal === 'strong' }">
            <Icon :name="b.online ? 'check' : 'sparkle'" :size="18" />
          </span>
          <span class="bridge-text">
            <span class="bridge-name">{{ word }}</span>
            <span class="bridge-sub">{{ state }}</span>
          </span>
        </div>

        <ul class="hub-rows bridge-settings">
          <li v-if="!heard">
            <span class="hub-k">{{ t('bridge.itsLight') }}</span>
            <span class="hub-v">{{ t('bridge.noLightYet') }}<span class="hub-sub line">{{ b.online ? t('bridge.noLightOnline') : t('bridge.noLightOffline') }}</span></span>
            <span></span>
          </li>
          <template v-else>
            <li>
              <span class="hub-k">{{ t('bridge.nightlight') }}</span>
              <span class="hub-v">{{ t('bridge.nightlightV') }}<span class="hub-sub line">{{ t('bridge.nightlightSub') }}</span></span>
              <button class="toggle" role="switch" :aria-checked="!!b.night" :aria-label="t('bridge.nightlight')"
                      :class="{ on: b.night, busy: busy === 'night' }" @click="change({ night: !b.night }, 'night')"><span class="knob"></span></button>
            </li>
            <template v-if="b.night">
              <li>
                <span class="hub-k">{{ t('bridge.brightness') }}</span>
                <span class="hub-v">{{ t('bridge.brightnessV') }}<span class="hub-sub line">{{ t('bridge.brightnessSub') }}</span></span>
                <span class="bridge-levels">
                  <button v-for="l in LEVELS" :key="l.id" class="button small" :class="{ ghost: nearest !== l.id, busy: busy === l.id }"
                          @click="change({ level: l.to }, l.id)">{{ l.label }}</button>
                </span>
              </li>
              <li>
                <span class="hub-k">{{ t('bridge.asYouPass') }}</span>
                <span class="hub-v">{{ t('bridge.asYouPassV') }}<span class="hub-sub line">{{ t('bridge.asYouPassSub') }}</span></span>
                <button class="toggle" role="switch" :aria-checked="b.lift" :aria-label="t('bridge.asYouPassLabel')"
                        :class="{ on: b.lift, busy: busy === 'lift' }" @click="change({ lift: !b.lift }, 'lift')"><span class="knob"></span></button>
              </li>
            </template>
          </template>
          <li>
            <span class="hub-k">{{ t('bridge.software') }}</span>
            <span class="hub-v">{{ software }}</span>
            <span></span>
          </li>
          <li :class="{ asking }">
            <span class="hub-k">{{ t('bridge.removeHead') }}</span>
            <template v-if="!asking">
              <span class="hub-v">{{ t('bridge.removeV') }}<span class="hub-sub line">{{ t('bridge.removeSub') }}</span></span>
              <button class="button small" @click="asking = true">{{ t('common.remove') }}</button>
            </template>
            <template v-else>
              <span class="hub-v">{{ t('bridge.removeConfirm', { where: b.where.toLowerCase() }) }}<span class="hub-sub line">{{ t('bridge.removeConfirmSub') }}</span></span>
              <span class="bridge-levels">
                <button class="button small" :class="{ busy: busy === 'forget' }" @click="forget">{{ t('bridge.removeIt') }}</button>
                <button class="button small ghost" @click="asking = false">{{ t('common.keepIt') }}</button>
              </span>
            </template>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
