<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* What this phone is told, under its Notifications switch: two kinds, each with a switch, and the list behind Urgent
   (design/urgent/, A with B's list). Only the store app can get through a Focus, so only there does it say so. */
import { computed, onMounted, ref } from 'vue'
import { state } from './houses'
import { listed } from './push'
import { choose, KINDS, settleTells, tells, type Kind } from './tells'
import { t } from './words'

const props = defineProps<{ inApp: boolean }>()
const list = ref(false)
onMounted(settleTells)

const NAMES: Record<Kind, string> = {
  door_open: t('notifications.doorOpen'), door_unlocked: t('notifications.doorUnlocked'), garage_open: t('notifications.garageOpen'),
  doorbell: t('notifications.doorbell'), smoke: t('notifications.smoke'), water: t('notifications.water'),
}
const WHEN: Record<Kind, string> = {
  door_open: t('notifications.whenLeft'), door_unlocked: t('notifications.whenLeft'), garage_open: t('notifications.whenLeft'),
  doorbell: t('notifications.whenRung'), smoke: t('notifications.whenFound'), water: t('notifications.whenFound'),
}
const none = (k: Kind) => tells.reported[k] === false
const nothing = computed(() => t(state.houses.length > 1 ? 'notifications.nothingReportsMany' : 'notifications.nothingReportsOne'))
const missed = computed(() => tells.missed.length ? t(tells.missed.length > 1 ? 'notifications.missedMany' : 'notifications.missedOne', { names: listed(tells.missed) }) : '')
const urgentSub = computed(() => t(props.inApp ? 'notifications.urgentSubApp' : 'notifications.urgentSub'))
</script>

<template>
  <ul class="hs-set">
    <li>
      <button v-if="tells.urgent" class="hs-set-open" @click="list = true">
        <span><span class="hs-set-t">{{ t('notifications.urgent') }}</span><span class="hs-set-s">{{ urgentSub }}</span></span>
        <svg class="hs-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 6l6 6-6 6"/></svg>
      </button>
      <span v-else><span class="hs-set-t">{{ t('notifications.urgent') }}</span><span class="hs-set-s">{{ urgentSub }}</span></span>
      <button class="hs-toggle" :class="{ on: tells.urgent }" role="switch" :aria-checked="tells.urgent" :aria-label="t('notifications.urgent')" @click="choose({ urgent: !tells.urgent })"><i></i></button>
    </li>
    <li>
      <span><span class="hs-set-t">{{ t('notifications.look') }}</span><span class="hs-set-s">{{ t('notifications.lookSub') }}</span></span>
      <button class="hs-toggle" :class="{ on: tells.look }" role="switch" :aria-checked="tells.look" :aria-label="t('notifications.look')" @click="choose({ look: !tells.look })"><i></i></button>
    </li>
  </ul>
  <p class="hs-phone-fine" v-if="missed && !list" role="status">{{ missed }}</p>

  <section class="hs-sheet hs-urgent" v-if="list" role="dialog" :aria-label="t('notifications.urgent')">
    <button class="hs-back" @click="list = false">{{ t('notifications.back') }}</button>
    <h1 class="hs-sheet-title">{{ t('notifications.urgent') }}</h1>
    <p class="hs-lede">{{ t(inApp ? 'notifications.listLedeApp' : 'notifications.listLede') }}</p>
    <ul class="hs-set">
      <li v-for="k in KINDS" :key="k" :class="{ none: none(k) }">
        <span><span class="hs-set-t">{{ NAMES[k] }}</span><span class="hs-set-s">{{ none(k) ? nothing : WHEN[k] }}</span></span>
        <button class="hs-toggle" :class="{ on: tells.kinds[k] && !none(k) }" role="switch" :aria-checked="tells.kinds[k] && !none(k)" :disabled="none(k)" :aria-label="NAMES[k]" @click="choose({ kind: [k, !tells.kinds[k]] })"><i></i></button>
      </li>
    </ul>
    <p class="hs-phone-fine">{{ t('notifications.nightIs') }}</p>
    <p class="hs-phone-fine" v-if="missed" role="status">{{ missed }}</p>
  </section>
</template>
