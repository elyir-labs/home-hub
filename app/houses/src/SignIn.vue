<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* The three ways to sign in with the Elyir account (design/account-signin/, B, the first board). Each goes to
   account.elyir.com, which goes straight on with the one tapped here and comes back with a code. */
import { ref } from 'vue'
import { signInUrl, type Way } from './account'
import { t } from './words'

const busy = ref<Way | null>(null)
async function go(way: Way) {
  busy.value = way
  const back = `${location.origin}${location.pathname}`
  location.href = await signInUrl(back, way)
}
</script>

<template>
  <div class="hs-signin">
    <button class="hs-btn wide" :disabled="!!busy" @click="go('apple')">
      <svg width="18" height="20" viewBox="0 0 18 20" fill="currentColor" aria-hidden="true"><path d="M14.9 10.6c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8C5 5.1 3.5 6 2.7 7.4 1 10.4 2.3 14.8 3.9 17.1c.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.6-.1 0-2.5-1-2.5-3.9zM12.6 3.5c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.7-1.3z" /></svg>
      {{ t('account.apple') }}
    </button>
    <button class="hs-btn ghost wide" :disabled="!!busy" @click="go('google')">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 01-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4z" /><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0012 22z" /><path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 000 9.2L6.4 14z" /><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 003.1 7.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z" /></svg>
      {{ t('account.google') }}
    </button>
    <button class="hs-btn ghost wide" :disabled="!!busy" @click="go('email')">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6.5L12 13l8.5-6.5" /></svg>
      {{ t('account.email') }}
    </button>
  </div>
</template>
