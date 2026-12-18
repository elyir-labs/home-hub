<!-- SPDX-FileCopyrightText: 2026 Temitope Adeyeri
SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup lang="ts">
import { toRef } from 'vue'
import { useBackgroundPhoto } from './backgrounds'
const props = defineProps<{ id?: string; picture?: string | null }>()
const src = useBackgroundPhoto(toRef(props, 'id'))
</script>
<template><img :src="src ?? picture ?? '/looks/glass-light.svg'" alt=""></template>
