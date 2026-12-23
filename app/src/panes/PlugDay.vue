<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* Under a plug's large On: what it draws now, today hour by hour, then the totals (design/plug-power/PaneC). */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { getPlugDay, type Device } from '../api'
import { dayBars, paneUsing, totals } from '../plugs'
import { clock } from '../why'
import { t } from '../words'

const props = defineProps<{ device: Device }>()
const hours = ref<(number | null)[] | null>(null)
const hourNow = ref(new Date().getHours())
async function look() {
  hourNow.value = new Date().getHours()
  try { hours.value = (await getPlugDay(props.device.id)).hours } catch { hours.value = null }
}
let every: number | undefined
onMounted(() => { look(); every = window.setInterval(look, 300000) })
onUnmounted(() => clearInterval(every))

const using = computed(() => paneUsing(props.device))
const sums = computed(() => totals(props.device))
const W = 560, H = 100, SLOT = W / 24
const bars = computed(() => hours.value && hours.value.some(h => h != null) ? dayBars(hours.value, hourNow.value) : null)
const axis = [clock('00:00'), clock('06:00'), t('devices.noon'), clock('18:00'), clock('00:00')]
</script>

<template>
  <p class="plug-now" v-if="using">{{ using.before }}<b>{{ using.amount }}</b>{{ using.after }}</p>
  <div class="plug-day" v-if="bars" role="img" :aria-label="t('devices.plugDay')">
    <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
      <rect v-for="b in bars" :key="b.hour" :class="b.when" :x="b.hour * SLOT + 2" :width="SLOT - 4"
            :y="H - Math.max(2, b.height * (H - 8))" :height="Math.max(2, b.height * (H - 8))" rx="2.5" />
    </svg>
    <div class="plug-day-axis"><span v-for="(a, i) in axis" :key="i">{{ a }}</span></div>
  </div>
  <p class="plug-sums" v-if="sums.length">
    <template v-for="(s, i) in sums" :key="i"><template v-if="i"> · </template>{{ s.before }}<b>{{ s.amount }}</b>{{ s.after }}</template>
  </p>
</template>
