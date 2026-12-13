<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* The houses on the Elyir account that aren't on this phone yet, and the invites (design/account-signin/, B, the
   second board). A tap opens one with no code: the account gives a pass, the house checks it and lets this phone in. */
import { ref } from 'vue'
import { accountLine, type AccountHouse } from './account'
import { mine, notHere, notNow, openFromAccount } from './mine'

const emit = defineEmits<{ opened: [id: string] }>()
const busy = ref(''), error = ref('')

async function open(h: AccountHouse) {
  if (busy.value) return
  busy.value = h.id; error.value = ''
  try { emit('opened', await openFromAccount(h)) }
  catch (e: any) { error.value = e.message }
  busy.value = ''
}
</script>

<template>
  <template v-if="mine.session && notHere().length">
    <p class="hs-cap hs-acct-cap" v-if="notHere().some(h => h.state === 'invited') && notHere().every(h => h.state === 'invited')">Invited</p>
    <ul class="hs-rows hs-acct">
      <li v-for="h in notHere()" :key="h.id">
        <div class="hs-row hs-acct-row" :class="{ invited: h.state === 'invited' }">
          <span class="hs-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 11l8-6 8 6v8a1 1 0 01-1 1H5a1 1 0 01-1-1z" /></svg></span>
          <span style="min-width: 0">
            <span class="hs-row-t">{{ h.name }}</span>
            <span class="hs-acct-s"><span :class="{ new: h.state === 'invited' }">{{ accountLine(h) }}</span></span>
          </span>
          <span class="hs-acct-go">
            <button v-if="h.state === 'invited'" class="hs-under hs-acct-no" @click="notNow(h)">Not now</button>
            <button class="hs-pill" :class="{ lit: h.state === 'invited' }" :aria-busy="busy === h.id" :disabled="!!busy" @click="open(h)">{{ busy === h.id ? 'Opening…' : h.state === 'invited' ? 'Add it' : 'Open' }}</button>
          </span>
        </div>
      </li>
    </ul>
    <p class="hs-error hs-acct-error" v-if="error">{{ error }}</p>
  </template>
</template>
