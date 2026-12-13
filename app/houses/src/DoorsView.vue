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
const emit = defineEmits<{ add: []; pretend: [] }>()
defineProps<{ error?: string }>()
</script>

<template>
  <div class="hs-field"></div>
  <main class="hs-page">
    <div class="hs-doors">
      <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-6 8 6v8a1 1 0 01-1 1H5a1 1 0 01-1-1z" /></svg>
      <h1 class="hs-title">Your houses, on any phone.</h1>
      <p class="hs-lede">Sign in with your Elyir account, the same one as Elyir Bench. Every house you set up or were invited to is waiting.</p>
      <p class="hs-error" v-if="error">{{ error }}</p>
    </div>
    <SignIn />
    <p class="hs-small hs-signin-else">No account? <button class="hs-under" @click="emit('add')">Add a house with its code</button> · <button class="hs-under" @click="emit('pretend')">Try a pretend house</button></p>
  </main>
</template>
