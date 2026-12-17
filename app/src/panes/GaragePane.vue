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
 *
 * A door the house can only watch has no button at all: its place says what to use instead
 * (design/garage-door-watched/PlainPaneA.dc.html), and a door not seen to move yet is drawn faint.
 */
import { computed, ref, watch } from 'vue'
import type { Device } from '../api'
import { isDead, notify, perform } from '../store'
import { setFind } from '../api'
import { hasFind, insteadOf, nextFor, notKnown, raised, watched, WATCHED } from '../garage'
import { useArm } from '../twice'
import DeviceArt from '../DeviceArt.vue'
import { t } from '../words'

const props = defineProps<{ device: Device }>()
const dead = computed(() => isDead(props.device))
const next = computed(() => nextFor(props.device))
const seen = computed(() => watched(props.device))
const instead = computed(() => insteadOf(props.device))
/* The light its box is found by in the dark. The switch shows what was asked until the box says it back. */
const find = ref(props.device.attrs.find === true), finding = ref(false)
watch(() => props.device.attrs.find, v => { if (!finding.value) find.value = v === true })
async function flipFind() {
  if (finding.value) return
  const want = !find.value
  find.value = want; finding.value = true
  try { await setFind(props.device.id, want) }
  catch { find.value = !want; notify(t('garage.findFailed')) }
  finally { finding.value = false }
}
const { armed, tap: armedTap } = useArm()
function tap() {
  const n = next.value
  if (!n) return
  armedTap('garage', n.action, () => perform(props.device, n.action, undefined, { state: n.state }))
}
</script>

<template>
  <div class="rig rig-garage">
    <div class="garage-stage" :class="{ faint: notKnown(device) }" aria-hidden="true"><DeviceArt kind="garage" :state="{ position: raised(device) }" fit="slot" /></div>
    <div class="garage-say" v-if="seen">
      <b><span class="garage-say-wide">{{ WATCHED.use }}</span><span class="garage-say-narrow">{{ WATCHED.useShort }}</span></b>
      <span>{{ WATCHED.why }}</span>
    </div>
    <!-- where the button was, what to use instead (design/garage-door-says/, A): never a button that cannot work -->
    <div class="garage-say" v-if="instead">
      <b>{{ instead.use }}</b>
      <span>{{ instead.why }}</span>
    </div>
    <button class="garage-find" v-if="hasFind(device)" role="switch" :aria-checked="find" :disabled="dead" @click="flipFind">
      <span><b>{{ WATCHED.find }}</b><small>{{ WATCHED.findWhy }}</small></span>
      <span class="toggle" :class="{ on: find, busy: finding }"><span class="knob"></span></span>
    </button>
    <button class="rig-big" v-else-if="!seen && next" :class="{ go: next.action === 'close', arming: !!armed }" :disabled="dead" @click="tap">{{ armed ?? next.word }}</button>
  </div>
</template>

<style scoped>
.rig-garage {
  flex-direction: column;
  gap: 20px;
}
.garage-stage.faint {
  opacity: .55;
}
.garage-say {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 26px 30px;
  border-radius: 26px;
  background: var(--surface-hi);
  border: 1px solid var(--edge);
  text-align: left;
}
.garage-say b {
  font-weight: 500;
  font-size: 19px;
}
.garage-say > span {
  font-size: 15.5px;
  color: var(--ink-2);
}
.garage-say-narrow {
  display: none;
}
.garage-find {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 18px;
  border-radius: var(--r-md);
  background: var(--surface-hi);
  border: 1px solid var(--edge);
  color: var(--ink);
  text-align: left;
  font: inherit;
}
.garage-find b {
  display: block;
  font-weight: 500;
  font-size: 15.5px;
}
.garage-find small {
  font-size: 13px;
  color: var(--ink-2);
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
@media (max-width: 640px) {
  /* On a phone the door is drawn small enough that what stands under it is on the screen without a
     scroll, as the boards draw it: the button, or the words in its place. */
  .garage-stage {
    height: 150px;
  }
  .garage-say {
    padding: 14px 18px;
    gap: 4px;
  }
  .garage-say b {
    font-size: 15.5px;
    font-weight: 600;
  }
  .garage-say > span {
    font-size: 13.5px;
  }
  .garage-say-wide {
    display: none;
  }
  .garage-say-narrow {
    display: inline;
  }
}
</style>
