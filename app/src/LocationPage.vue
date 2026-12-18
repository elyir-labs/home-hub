<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { store } from './store'
import LocationPicker from './LocationPicker.vue'
import { t } from './words'

function close() { store.sheet = null }
</script>

<template>
  <div class="page">
    <p class="page-lede">{{ t('location.lede') }}</p>
    <LocationPicker @saved="close" />
  </div>
</template>
