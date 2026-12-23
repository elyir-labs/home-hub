<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * A phone with no house yet, signed out (design/account-signin/, B, the first board, decided 12 December 2026): sign
 * in with the Elyir account and every house you set up or were invited to is waiting. A code still adds a house
 * for anybody without an account, and anybody, App Review included, can look around a pretend one first
 * (design/pretend-in-app/, B).
 */
import SignIn from './SignIn.vue'
import { t } from './words'

const emit = defineEmits<{ add: []; pretend: []; setUp: [] }>()
defineProps<{ error?: string; canSetUp?: boolean }>()
</script>

<template>
  <div class="hs-field"></div>
  <main class="hs-page">
    <div class="hs-doors">
      <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-6 8 6v8a1 1 0 01-1 1H5a1 1 0 01-1-1z" /></svg>
      <h1 class="hs-title">{{ t('account.doorsTitle') }}</h1>
      <p class="hs-lede">{{ t('account.doorsLede') }}</p>
      <p class="hs-error" v-if="error">{{ error }}</p>
    </div>
    <button class="hs-near hs-near-row hs-setup-row" v-if="canSetUp" @click="emit('setUp')">
      <span class="hs-icon lit"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M4 11l8-6 8 6v8a1 1 0 01-1 1H5a1 1 0 01-1-1z" /><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none" /></svg></span>
      <span class="hs-near-words"><span class="hs-near-t">{{ t('setup.startRow') }}</span><span class="hs-near-s">{{ t('setup.startRowSub') }}</span></span>
      <span class="hs-chev">›</span>
    </button>
    <SignIn />
    <p class="hs-small hs-signin-else">{{ t('account.noAccount') }} <button class="hs-under" @click="emit('add')">{{ t('account.addWithCode') }}</button> · <button class="hs-under" @click="emit('pretend')">{{ t('houses.doorsPretend') }}</button></p>
  </main>
</template>
