<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* A style shown on this screen for a minute before anybody keeps it (design/polish/, Trying-Clay).
   Keep it writes it for the whole house; Go back, or nobody answering, leaves the house as it was. */
import { computed, onUnmounted, ref } from 'vue'
import { setLook } from './api'
import { notify, store } from './store'
import { stopTrying, styleOf, trying } from './style'

const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 1000)
onUnmounted(() => clearInterval(tick))
const left = computed(() => {
  const s = Math.max(0, Math.ceil(((trying.value?.until ?? 0) - now.value) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})
const busy = ref(false)

async function keep() {
  if (!trying.value || busy.value) return
  busy.value = true
  const id = trying.value.id
  try { store.ambient.look = await setLook({ style: id } as any); stopTrying() }
  catch (e: any) { notify(e.message, 'error') }
  busy.value = false
}
</script>

<template>
  <div v-if="trying" class="try-style" role="status">
    <span>Trying <b>{{ styleOf(trying.id).label }}</b></span>
    <span class="try-style-left">{{ left }}</span>
    <button class="try-style-keep" :disabled="busy" @click="keep">Keep it</button>
    <button class="try-style-back" @click="stopTrying">Go back</button>
  </div>
</template>
