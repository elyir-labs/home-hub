<!-- SPDX-FileCopyrightText: 2026 Temitope Adeyeri
SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup lang="ts">
/* Optional room pictures, chosen on the phone and kept on the hub. The row stays
   when its photo goes, with Undo under the same finger (glass-background/, A). */
import { computed, reactive, ref } from 'vue'
import { readBackground, removeBackground, sendBackground } from './api'
import { done, doneLine, keptBackgrounds, markDone, store, visibleRooms } from './store'
import { prepare } from './photos'
import BackgroundImage from './BackgroundImage.vue'
defineEmits<{ back: [] }>()
const rows = computed(() => [{ id: 'home', name: 'Home' }, ...visibleRooms().filter(r => r.id !== 'unassigned').map(r => ({ id: `room:${r.id}`, name: r.name }))])
const busy = ref('')
const errors = reactive<Record<string, string>>({})
const retries = new Map<string, () => Promise<void>>()
const photo = (id: string) => store.ambient.backgrounds?.[id]
const removed = (id: string) => !photo(id) && !!done[`background:${id}`] && keptBackgrounds.has(id)
const clear = (id: string) => { delete done[`background:${id}`]; keptBackgrounds.delete(id) }

async function act(id: string, run: () => Promise<void>) {
  if (busy.value) return
  busy.value = id
  delete errors[id]
  try { await run(); retries.delete(id) }
  catch (e: any) { errors[id] = e.message || 'That photo couldn’t be saved.'; retries.set(id, run) }
  finally { busy.value = '' }
}
function picked(id: string, event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0]
  input.value = ''
  if (!file) return
  return act(id, async () => {
    const prepared = await prepare(file)
    store.ambient.backgrounds = await sendBackground(id, prepared.blob)
    clear(id)
  })
}
function remove(id: string) {
  const before = photo(id)
  if (!before) return
  return act(id, async () => {
    const image = await readBackground(before)
    store.ambient.backgrounds = await removeBackground(id)
    // A missing file can still be removed, but cannot promise an undo it cannot fulfill.
    if (image) { keptBackgrounds.set(id, image); markDone(`background:${id}`, 'Photo removed') }
    else clear(id)
  })
}
function undo(id: string) {
  const image = keptBackgrounds.get(id)
  if (!image || !removed(id)) return
  return act(id, async () => { store.ambient.backgrounds = await sendBackground(id, image); clear(id) })
}
function retry(id: string) { const run = retries.get(id); if (run) return act(id, run) }
</script>

<template>
  <div class="page background-photos">
    <button class="linkish background-photo-back" @click="$emit('back')">‹ Back to how it looks</button>
    <h2 class="background-photo-heading">Background photos</h2>
    <p class="background-photo-intro">Give Glass a view of your home. Each room can have its own photo. Without one, it keeps a soft architectural background.</p>
    <div class="background-photo-list">
      <div v-for="row in rows" :key="row.id" class="background-photo-row" :aria-busy="busy === row.id">
        <BackgroundImage :id="photo(row.id)" />
        <span class="background-photo-copy">
          <b>{{ row.name }}</b>
          <small v-if="removed(row.id)">{{ doneLine(`background:${row.id}`) }}</small>
          <small v-else>{{ photo(row.id) ? (row.id === 'home' ? 'Your home photo' : 'Your room photo') : row.id === 'home' ? 'Used when no room is selected' : 'Architectural light' }}</small>
        </span>
        <span class="background-photo-actions">
          <button class="button small" :disabled="!!busy" @click="($event.currentTarget as HTMLElement).parentElement!.querySelector('input')!.click()">{{ busy === row.id ? 'Saving…' : photo(row.id) ? 'Change photo' : 'Add photo' }}</button>
          <input type="file" accept="image/*" :aria-label="`Photo for ${row.name}`" hidden @change="picked(row.id, $event)">
          <button v-if="photo(row.id)" class="linkish" :disabled="!!busy" @click="remove(row.id)">Remove</button>
          <button v-else-if="removed(row.id)" class="linkish" :disabled="!!busy" @click="undo(row.id)">Undo</button>
        </span>
        <div v-if="errors[row.id]" class="background-photo-error" role="alert">{{ errors[row.id] }} <button class="linkish" :disabled="!!busy" @click="retry(row.id)">Retry</button></div>
      </div>
    </div>
    <p class="background-photo-foot">Photos stay on your hub and work without internet. They aren’t added to the photos shown on resting screens.<br>A wall screen uses its assigned room’s photo on Home.</p>
  </div>
</template>
