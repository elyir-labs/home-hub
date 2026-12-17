<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * What the house heard (design/listening/, with any of the directions). Reached from The hub, and only on a
 * hub that can hear. It answers whether the house hears this household well, over a day or two rather than
 * one sentence: what was said to a screen, as the hub heard it, and what came of it. A phrase it keeps
 * mishearing is one the grammar can learn to accept, which is how docs/voice.md says mishearings are
 * absorbed. The sentences are the house's own log; nothing new is kept for this page.
 */
import { computed, onMounted, ref } from 'vue'
import { getHeard, type HeardRow } from './api'
import { heardDays } from './heard'

const rows = ref<HeardRow[] | null>(null)
const failed = ref('')
const days = computed(() => heardDays(rows.value ?? []))

onMounted(async () => {
  try { rows.value = await getHeard() } catch (e) { failed.value = (e as Error).message }
})
</script>

<template>
  <div class="page">
    <p class="page-lede">Everything said to a screen today and yesterday, as the hub heard it. This list is kept on the hub.</p>
    <p class="page-lede" v-if="failed">{{ failed }}</p>
    <p class="page-lede heard-none" v-else-if="rows && !days.length">Nothing has been said to the house today or yesterday.</p>
    <template v-for="day in days" :key="day.name">
      <h3 class="label">{{ day.name }}</h3>
      <ul class="recent heard-list">
        <li v-for="(l, i) in day.lines" :key="i">
          <span class="recent-text">
            <span class="heard-said">“{{ l.said }}”</span>
            <span class="heard-result"><span class="heard-dot" :class="{ miss: !l.ok }"></span><span :class="{ 'heard-miss': !l.ok }">{{ l.result }}</span><template v-if="l.where"> · {{ l.where }}</template></span>
          </span>
          <span class="recent-when">{{ l.when }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
/* Scoped: four small pieces only this page has, kept out of panel.css's one flat sheet. */
.heard-list li { grid-template-columns: 1fr auto; align-items: start; }
.heard-said { display: block; font-size: 16.5px; color: var(--ink); }
.heard-result { display: flex; align-items: center; gap: 7px; margin-top: 3px; font-size: 14px; color: var(--ink-2); }
.heard-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--live); }
.heard-dot.miss { background: var(--lamp); }
.heard-miss { color: var(--lamp-text); }
</style>
