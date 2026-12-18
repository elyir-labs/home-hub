<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* Camera recordings, opened from the Cameras row on The hub (design/recording-on/, A). The same three answers the offer
   asked, now changed one at a time, then Stop recording and Delete all clips. The boards drew the row, not this page, so
   it is the offer's columns as rows. Every change asks for the passcode on the way; what was just done stays, drained. */
import { computed, ref } from 'vue'
import { changeRecording, clearRecordings, stopRecording, type RecordOffer } from './api'
import { notify } from './store'
import { daysWord, driveName, keepSay, size, why } from './recordOn'
import HoldButton from './HoldButton.vue'
import Icon from './Icon.vue'
import { t } from './words'

const props = defineProps<{ offer: RecordOffer }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'changed', o: RecordOffer): void }>()
const o = ref(props.offer)
const busy = ref<string | null>(null)
const stopped = ref(false), cleared = ref(false)
const recorded = computed(() => o.value.cameras.filter(c => c.on).length)

async function act(what: string, call: () => Promise<RecordOffer>) {
  if (busy.value) return
  busy.value = what
  try { o.value = await call(); emit('changed', o.value); return true }
  catch (e: any) { notify(e.message, 'error'); return false }
  finally { busy.value = null }
}
const setDays = (d: number) => d !== o.value.days && act('days', () => changeRecording({ days: d }))
const flip = (id: string, on: boolean) => act(id, () => changeRecording({ cameras: { [id]: !on } }))
async function stop() { if (await act('stop', stopRecording)) stopped.value = true }
async function clear() { if (await act('clear', clearRecordings)) cleared.value = true }
</script>

<template>
  <div class="sheet-back" @click.self="emit('close')">
    <div class="sheet" role="dialog" :aria-label="t('recordOn.page')">
      <div class="sheet-head">
        <h2 class="display">{{ t('recordOn.page') }}</h2>
        <button class="round sheet-close" @click="emit('close')" :aria-label="t('common.close')"><Icon name="close" :size="20" /></button>
      </div>
      <div class="sheet-body">
        <section class="rs-block" v-if="o.drive">
          <span class="rs-k">{{ t('recordOn.drive') }}</span>
          <div class="rs-drive">
            <span class="rs-di"><Icon name="usb" :size="22" /></span>
            <span>
              <span class="rs-dn">{{ driveName(o.drive) }}</span>
              <span class="rs-ds">{{ o.plugged ? t('recordOn.freeShort', { free: size(o.drive.free) }) : t('recordOn.hubUnpluggedSub', { model: o.drive.model || t('recordOn.noModel') }) }}</span>
            </span>
          </div>
        </section>
        <section class="rs-block">
          <span class="rs-k">{{ t('recordOn.keepFor') }}</span>
          <div class="rs-seg" role="radiogroup" :aria-label="t('recordOn.keepFor')">
            <button v-for="d in o.offered" :key="d" role="radio" :aria-checked="o.days === d" :class="{ on: o.days === d }" :disabled="!!busy || stopped" @click="setDays(d)">{{ daysWord(d) }}</button>
          </div>
          <p class="rs-note">{{ keepSay(o.days, recorded) }}</p>
        </section>
        <section class="rs-block">
          <span class="rs-k">{{ t('recordOn.cameras') }}</span>
          <ul class="rs-cams">
            <li v-for="c in o.cameras" :key="c.id">
              <span class="rs-cam"><span class="rs-nm">{{ c.name }}</span><span class="rs-why" v-if="!c.can">{{ why(c) }}</span></span>
              <button v-if="c.can" class="toggle" role="switch" :aria-checked="c.on" :aria-label="c.name" :class="{ on: c.on, busy: busy === c.id }" :disabled="stopped" @click="flip(c.id, c.on)"><span class="knob"></span></button>
            </li>
          </ul>
        </section>
        <section class="rs-block rs-end">
          <button class="rs-stop" :class="{ drained: stopped }" :disabled="!!busy || stopped" @click="stop">{{ stopped ? t('recordOn.stopped') : t('recordOn.stop') }}</button>
          <p class="rs-note">{{ t('recordOn.stopSay') }}</p>
          <p class="rs-done" v-if="cleared">{{ t('recordOn.cleared') }}</p>
          <HoldButton v-else :label="t('recordOn.clear')" :busy="!!busy || !o.plugged" @done="clear" />
          <p class="rs-note center">{{ t('recordOn.clearSay') }}</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rs-block { padding: 16px 0; border-bottom: 1px solid var(--edge); }
.rs-block:last-child { border-bottom: 0; }
.rs-k { display: block; margin-bottom: 12px; font-size: 11.5px; letter-spacing: 1.4px; text-transform: uppercase; color: var(--ink-2); }
.rs-drive { display: flex; gap: 14px; align-items: center; }
.rs-di { width: 44px; height: 44px; border-radius: 14px; background: rgba(var(--wash-rgb), 0.1); display: grid; place-items: center; flex: none; color: var(--ink); }
.rs-dn { display: block; font-size: 16px; font-weight: 500; color: var(--ink); }
.rs-ds { display: block; margin-top: 3px; font-size: 13.5px; line-height: 1.4; color: var(--ink-2); }
.rs-seg { display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: rgba(var(--wash-rgb), 0.08); }
.rs-seg button { font: inherit; font-size: 14px; padding: 7px 14px; border: 0; border-radius: 999px; background: none; color: var(--ink-2); cursor: pointer; }
.rs-seg button.on { background: rgba(var(--wash-rgb), 0.16); color: var(--ink); }
.rs-note { margin: 12px 0 0; font-size: 13.5px; line-height: 1.45; color: var(--ink-2); }
.rs-note.center { text-align: center; }
.rs-cams { list-style: none; margin: 0; padding: 0; }
.rs-cams li { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-bottom: 1px solid var(--edge); }
.rs-cams li:last-child { border-bottom: 0; }
.rs-cam { flex: 1; min-width: 0; }
.rs-nm { display: block; font-size: 15px; color: var(--ink); }
.rs-why { display: block; margin-top: 2px; font-size: 12.5px; line-height: 1.35; color: var(--ink-2); }
.rs-end { display: flex; flex-direction: column; }
.rs-stop { width: 100%; text-align: center; height: 48px; border-radius: 999px; border: 1px solid var(--edge-hi); background: none; color: var(--ink); font: inherit; font-size: 16px; font-weight: 500; }
.rs-stop.drained { opacity: 0.55; }
.rs-end :deep(.hold-button) { margin-top: 18px; }
.rs-done { margin: 18px 0 0; height: 54px; display: grid; place-items: center; border-radius: 999px; border: 1px solid var(--edge); color: var(--ink-2); font-size: 16px; }
</style>
