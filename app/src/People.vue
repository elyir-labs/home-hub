<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * Who the house knows, and who is in. Real presence from the brain, not decoration: a person keeps their color and
 * their initial but goes quiet when they are out. The last circle is always the + that adds one more, so a house
 * with nobody set up still shows where people go. Along the foot under the old bar, and in the top bar once the
 * dock has the foot (design/every-screen/, B).
 */
import { computed } from 'vue'
import { store } from './store'
import { initials, personTone } from './people'
import Icon from './Icon.vue'
import { t } from './words'

const people = computed(() => store.presence?.people ?? [])
const line = computed(() => {
  const home = people.value.filter(p => p.home === true).map(p => p.name)
  if (!people.value.length) return ''
  if (!home.length) return t('people.nobodyHome')
  if (home.length === people.value.length) return t('people.everyoneHome')
  return home.length === 1 ? t('people.oneHome', { name: home[0] }) : t('people.someHome', { names: home.slice(0, -1).join(', '), last: home[home.length - 1] })
})
const open = () => (store.sheet = 'people')
const said = (p: { name: string; home: boolean | null }) =>
  p.home === true ? t('people.personHome', { name: p.name }) : p.home === false ? t('people.personAway', { name: p.name }) : t('people.personNotSure', { name: p.name })
</script>

<template>
  <div class="household" :aria-label="t('people.householdLabel')">
    <span class="household-line" v-if="line">{{ line }}</span>
    <span class="household-label">{{ t('people.peopleLabel') }}</span>
    <div class="household-people">
      <button v-for="(p, i) in people" :key="p.name" class="person" :class="{ out: p.home === false, unknown: p.home === null }" :style="{ background: personTone(i) }"
              :title="said(p)"
              :aria-label="said(p)" @click="open">{{ initials(p.name) }}</button>
      <button class="person add" @click="open" :aria-label="t('people.addPerson')"><Icon name="plus" :size="14" /></button>
    </div>
  </div>
</template>
