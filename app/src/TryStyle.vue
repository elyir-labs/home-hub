<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* A style shown on this screen for a minute before anybody keeps it (design/polish/, Trying-Clay).
   Keeping it asks who it is for (A style for just this screen, AskA): Every screen writes it for the
   house, Just this screen keeps it here alone. Go back, or nobody answering, leaves it as it was. The
   house's own style needs no question: keeping it here is this screen following the house again. */
import { computed, onUnmounted, ref, watch } from 'vue'
import { setLook } from './api'
import { store } from './store'
import { t } from './words'
import Words from './words/Words.vue'
import { holdTrying, keepHere, stopTrying, tryStyle, styleFrom, styleOf, trying } from './style'

const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 1000)
onUnmounted(() => clearInterval(tick))
const left = computed(() => {
  const s = Math.max(0, Math.ceil(((trying.value?.until ?? 0) - now.value) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})
const busy = ref(false), error = ref('')
watch(() => trying.value?.id, () => { error.value = '' })

const houses = computed(() => !!trying.value && trying.value.id === styleFrom(store.ambient.look).id)

async function keep() {
  if (!trying.value || busy.value) return
  busy.value = true; error.value = ''
  holdTrying()
  const id = trying.value.id
  try { store.ambient.look = await setLook({ style: id } as any); keepHere(null); stopTrying() }
  catch (e: any) { tryStyle(id); error.value = t('look.keepFailed', { reason: e.message }) }
  busy.value = false
}

function keepJustHere() {
  if (!trying.value) return
  keepHere(houses.value ? null : trying.value.id)
  stopTrying()
}
</script>

<template>
  <div v-if="trying" class="try-style" :class="{ asks: !houses }" role="status">
    <span class="try-style-what"><Words k="look.trying"><template #style><b>{{ styleOf(trying.id).label }}</b></template></Words><span v-if="!houses" class="try-style-for narrow">. {{ t('look.keepFor') }}</span></span>
    <span class="try-style-left">{{ busy ? t('look.saving') : left }}</span>
    <span class="try-style-answers">
      <span v-if="!houses" class="try-style-for wide">{{ t('look.keepFor') }}</span>
      <button v-if="houses" class="try-style-keep" :disabled="busy" @click="keepJustHere">{{ t('common.keepIt') }}</button>
      <template v-else>
        <button class="try-style-keep" :disabled="busy" @click="keep">{{ t('look.everyScreen') }}</button>
        <button class="try-style-keep" :disabled="busy" @click="keepJustHere">{{ t('look.justThisScreen') }}</button>
      </template>
      <button class="try-style-back" :disabled="busy" @click="stopTrying">{{ t('common.goBack') }}</button>
    </span>
    <span v-if="error" class="try-style-error" role="alert">{{ error }} {{ t('look.keepFailedHint') }}</span>
  </div>
</template>
