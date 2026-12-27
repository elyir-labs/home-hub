<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * The remote for a streaming box, as a page of its own over everything, on a phone
 * (design/phone-remote/PadAOn.dc.html): the box's name and state at the top with power and the way out, and the
 * pad and keys under them (RemoteControls.vue, which the wall's pane uses too).
 */
import { computed } from 'vue'
import { deviceById, notify, perform, store, isDead } from './store'
import { isOff, stateLine } from './remote'
import RemoteControls from './RemoteControls.vue'
import Icon from './Icon.vue'
import { t } from './words'

const dev = computed(() => (store.remote ? deviceById(store.remote) ?? null : null))
const off = computed(() => !!dev.value && isOff(dev.value))
const dead = computed(() => !!dev.value && isDead(dev.value))
const line = computed(() => (dev.value ? stateLine(dev.value) : ''))
const close = () => (store.remote = null)

async function turnOff() {
  const d = dev.value; if (!d) return
  try { await perform(d, 'off', undefined, { state: 'off' }) }
  catch (e: any) { notify(e.message, 'error') }
}
</script>

<template>
  <div class="remote" v-if="dev" role="dialog" :aria-label="t('remote.open')">
    <div class="remote-top">
      <div class="remote-title">
        <div class="remote-where">{{ store.rooms.find(r => r.id === dev!.room_id)?.name }}</div>
        <h1 class="remote-name">{{ dev.name }}</h1>
        <div class="remote-line" :class="{ lit: !off && !dead }">{{ line }}</div>
      </div>
      <button class="remote-power" v-if="!off && !dead" :aria-label="t('remote.turnOff')" @click="turnOff"><Icon name="power" :size="20" /></button>
      <button class="remote-x" :aria-label="t('remote.close')" @click="close"><Icon name="close" :size="20" /></button>
    </div>
    <RemoteControls :device="dev" layout="page" />
  </div>
</template>
