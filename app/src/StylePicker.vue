<!-- SPDX-FileCopyrightText: 2026 Temitope Adeyeri
SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup lang="ts">
/* One catalog during setup and later on Look. Pictures illustrate a look, never house state.
   Source drawings/captures: design/home-experience/. */
import { STYLES, type StyleName } from './style'
import Icon from './Icon.vue'
import { t } from './words'
defineProps<{ current: StyleName; house: StyleName; own: boolean }>()
defineEmits<{ pick: [id: StyleName] }>()
</script>
<template>
  <div class="look-styles">
    <button v-for="st in STYLES" :key="st.id" class="look-style" :class="{ on: current === st.id, featured: st.id === 'warm' }" :aria-pressed="current === st.id" @click="$emit('pick', st.id)">
      <img class="look-style-picture" :src="`/looks/${st.id}.png`" alt="" width="720" height="450" />
      <span class="look-style-caption">
        <span v-if="st.id === 'warm'" class="look-recommended">{{ t('look.recommended') }}</span>
        <span class="look-feel-name">{{ st.label }}<span v-if="current === st.id" class="look-tick"><Icon name="check" :size="11" /></span></span>
        <span class="look-whose" v-if="own && st.id === current">{{ t('look.whoseThisScreen') }}</span>
        <span class="look-whose" v-else-if="own && st.id === house">{{ t('look.whoseHouse') }}</span>
        <span class="look-hint">{{ st.hint }}</span>
      </span>
    </button>
  </div>
</template>
