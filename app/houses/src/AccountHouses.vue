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
import { t } from './words'

const emit = defineEmits<{ opened: [id: string] }>()
const busy = ref(''), error = ref('')
const groups = () => {
  const all = notHere(), mineNow = all.filter(h => h.state !== 'invited'), invited = all.filter(h => h.state === 'invited')
  return [{ cap: '', houses: mineNow }, { cap: t('account.invitedCap'), houses: invited }].filter(g => g.houses.length)
}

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
    <template v-for="group in groups()" :key="group.cap">
      <p class="hs-cap hs-acct-cap" v-if="group.cap">{{ group.cap }}</p>
      <ul class="hs-rows hs-acct">
        <li v-for="h in group.houses" :key="h.id">
          <div class="hs-row hs-acct-row">
            <span class="hs-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 11l8-6 8 6v8a1 1 0 01-1 1H5a1 1 0 01-1-1z" /></svg></span>
            <span style="min-width: 0">
              <span class="hs-row-t">{{ h.name }}</span>
              <span class="hs-acct-s"><span :class="{ new: h.state === 'invited' }">{{ accountLine(h) }}</span><template v-if="h.state === 'invited'"> · <button class="hs-under hs-acct-no" @click="notNow(h)">{{ t('account.notNow') }}</button></template></span>
            </span>
            <button class="hs-pill" :class="{ lit: h.state === 'invited' }" :aria-busy="busy === h.id" :disabled="!!busy" @click="open(h)">{{ busy === h.id ? t('account.opening') : h.state === 'invited' ? t('account.addIt') : t('account.open') }}</button>
          </div>
        </li>
      </ul>
    </template>
    <p class="hs-error hs-acct-error" v-if="error">{{ error }}</p>
  </template>
</template>
