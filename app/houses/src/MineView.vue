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

const emit = defineEmits<{ opened: [id: string]; add: []; out: [] }>()
function out() { signOut(); emit('out') }
</script>

<template>
  <div class="hs-field"></div>
  <main class="hs-page hs-mine">
    <h1 class="hs-title">Your houses</h1>
    <p class="hs-small">{{ mine.session?.email }}</p>
    <AccountHouses @opened="id => emit('opened', id)" />
    <p class="hs-small hs-acct-none" v-if="mine.loaded && !notHere().length && !mine.error">No houses on this account yet. When somebody invites you, the house shows up here. A house you set up is put on your account from its People page, inside this app.</p>
    <p class="hs-error" v-if="mine.error">{{ mine.error }}</p>
    <p class="hs-small" v-if="notHere().length">A house opens on any phone you sign in on. Each house shows this phone on its People page, and anybody who can change things there can take it away.</p>
    <div class="hs-actions">
      <button class="hs-btn ghost wide" @click="emit('add')">Add a house with a code</button>
    </div>
    <p class="hs-small hs-signin-else"><button class="hs-under" @click="out">Sign out</button> · <a class="hs-under" :href="ACCOUNT_URL">Your account</a></p>
  </main>
</template>
