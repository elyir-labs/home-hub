<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * A garage door, drawn as it stands, over one button whose word is the next thing to do
 * (design/garage-door/PicturePaneA.dc.html).
 *
 * One button and not three, because of the three a blind has, two are always wrong for a door:
 * there is nothing to open on an open door and nothing to stop on a still one. Opening asks for a
 * second tap, as the tile does and for the tile's reason (twice.ts, garage.ts).
 */
import { computed } from 'vue'
import type { Device } from '../api'
import { isDead, perform } from '../store'
import { nextFor, raised } from '../garage'
import { useArm } from '../twice'
import DeviceArt from '../DeviceArt.vue'

const props = defineProps<{ device: Device }>()
const dead = computed(() => isDead(props.device))
const next = computed(() => nextFor(props.device))
const { armed, tap: armedTap } = useArm()
function tap() {
  const n = next.value
  armedTap('garage', n.action, () => perform(props.device, n.action, undefined, { state: n.state }))
}
</script>

<template>
  <div class="rig rig-garage">
    <div class="garage-stage" aria-hidden="true"><DeviceArt kind="garage" :state="{ position: raised(device) }" fit="slot" /></div>
    <button class="rig-big" :class="{ go: next.action === 'close', arming: !!armed }" :disabled="dead" @click="tap">{{ armed ?? next.word }}</button>
  </div>
</template>

<style scoped>
.rig-garage {
  flex-direction: column;
  gap: 20px;
}
.garage-stage {
  flex: 1 1 auto;
  min-height: 0;
  height: 300px;
  max-height: 46vh;
}
/* closing is the one thing here that is always safe to do, so it is the one that wears the accent */
.rig-big.go {
  background: var(--lamp);
  border-color: var(--lamp);
  color: var(--lamp-ink);
  font-weight: 500;
}
</style>
