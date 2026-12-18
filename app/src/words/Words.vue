<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* A sentence with something live inside it, a link or a bold name, kept whole in the catalog so it can be
   rewritten as a sentence: `{link}` in the words is filled by the slot named link, any other hole by `vars`. */
import { computed, useSlots } from 'vue'
import { entry, type WordKey } from '.'
import { fill, pick, type Vars } from './make'

const props = defineProps<{ k: WordKey; vars?: Vars }>()
const slots = useSlots()
const parts = computed(() => pick(entry(props.k), props.vars).split(/(\{\w+\})/).filter(Boolean)
  .map((p) => {
    const hole = /^\{(\w+)\}$/.exec(p)?.[1]
    return hole && slots[hole] ? { slot: hole } : { text: fill(p, props.vars) }
  }))
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"><slot v-if="p.slot" :name="p.slot" />{{ p.text }}</template>
</template>
