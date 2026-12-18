<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* Signed in, with no house on this phone yet (design/account-signin/, B, the second board): every house the account
   belongs to, each opened with one tap and no code, and the invites waiting for a yes. */
import { ACCOUNT_URL } from './account'
import { mine, notHere, signOut } from './mine'
import AccountHouses from './AccountHouses.vue'
import { t } from './words'

defineProps<{ canSetUp?: boolean }>()
const emit = defineEmits<{ opened: [id: string]; add: []; out: []; setUp: [] }>()
function out() { signOut(); emit('out') }
</script>

<template>
  <div class="hs-field"></div>
  <main class="hs-page hs-mine">
    <h1 class="hs-title">{{ t('account.mineTitle') }}</h1>
    <p class="hs-small">{{ mine.session?.email }}</p>
    <AccountHouses @opened="id => emit('opened', id)" />
    <p class="hs-small hs-acct-none" v-if="mine.loaded && !notHere().length && !mine.error">{{ t('account.mineNone') }}</p>
    <p class="hs-error" v-if="mine.error">{{ mine.error }}</p>
    <p class="hs-small" v-if="notHere().length">{{ t('account.mineFoot') }}</p>
    <div class="hs-actions hs-stack">
      <button class="hs-btn wide" v-if="canSetUp" @click="emit('setUp')">{{ t('setup.startRow') }}</button>
      <button class="hs-btn ghost wide" @click="emit('add')">{{ t('account.mineAdd') }}</button>
    </div>
    <p class="hs-small hs-signin-else"><button class="hs-under" @click="out">{{ t('account.signOut') }}</button> · <a class="hs-under" :href="ACCOUNT_URL">{{ t('account.yourAccount') }}</a></p>
  </main>
</template>
