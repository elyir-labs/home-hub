<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { ref } from 'vue'
defineProps<{ small?: boolean }>()
import { restoreBackup } from './api'
import { store, notify } from './store'
import { t } from './words'

/* Put a backup back: pick the file, the hub stops, unpacks and comes back as the house it was. */
const busy = ref(false), note = ref('')
async function pick(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f || busy.value) return
  busy.value = true; note.value = ''
  try {
    const r = await restoreBackup(f)
    store.restoring = true
    note.value = r.manifest?.home ? t('drive.restoringNamed', { home: r.manifest.home }) : t('drive.restoring')
  } catch (err: any) { note.value = err.message; notify(err.message, 'error') }
  busy.value = false
}
</script>

<template>
  <div class="restore">
    <label class="button ghost" :class="{ busy, small }">
      {{ busy ? t('drive.sending') : t('drive.restore') }}
      <input type="file" accept=".gz,.tgz,application/gzip,application/x-gzip" hidden :disabled="busy || store.restoring" @change="pick" />
    </label>
    <p class="field-hint" v-if="note">{{ note }}</p>
  </div>
</template>
