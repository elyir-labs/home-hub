<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { ref } from 'vue'
import { getAdvanced } from './api'
import { notify } from './store'
import { t } from './words'
import Words from './words/Words.vue'

/* The Advanced door: Home Assistant's own UI, and its sign-in, which the hub made up and keeps behind the code. */
const props = defineProps<{ path?: string }>()
const url = `${location.protocol}//${location.hostname}:8123${props.path ?? '/'}`
const login = ref<{ username: string | null; password: string | null } | null>(null), busy = ref(false)
async function reveal() {
  busy.value = true
  try { login.value = await getAdvanced() } catch (e: any) { notify(e.message, 'error') }
  busy.value = false
}
</script>

<template>
  <p class="sheet-foot">
    <Words k="house.advanced"><template #link><a :href="url" target="_blank" rel="noopener">{{ t('house.advancedLink') }}</a></template></Words>
    <template v-if="!login"> <button class="linkish" :disabled="busy" @click="reveal">{{ t('house.showSignIn') }}</button></template>
    <template v-else> <span class="advanced-login"><Words k="house.signIn"><template #name><b>{{ login.username ?? '—' }}</b></template><template #password><b>{{ login.password ?? '—' }}</b></template></Words></span></template>
  </p>
</template>
