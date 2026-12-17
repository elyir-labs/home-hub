<!-- SPDX-FileCopyrightText: 2026 Temitope Adeyeri
SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup lang="ts">
/* Optional room pictures, chosen on the phone and kept on the hub. The row stays
   when its photo goes, with Undo under the same finger (glass-background/, A).
   Without a photo a row shows its built-in picture, and Other pictures opens the set
   under that row; a tap changes it at once (design/room-pictures/, RowsB-Choose). */
import { computed, reactive, ref } from 'vue'
import { choosePicture, readBackground, removeBackground, sendBackground } from './api'
import { done, doneLine, keptBackgrounds, markDone, store, visibleRooms } from './store'
import { prepare } from './photos'
import BackgroundImage from './BackgroundImage.vue'
import { t } from './words'
import { KINDS, NAMES, choiceFor, pictureLine, pictureOf, pictureThumb, type Kind } from './roomPictures'
defineEmits<{ back: [] }>()
const rows = computed(() => [{ id: 'home', name: t('look.homeRow') }, ...visibleRooms().filter(r => r.id !== 'unassigned').map(r => ({ id: `room:${r.id}`, name: r.name }))])
const busy = ref('')
const errors = reactive<Record<string, string>>({})
const retries = new Map<string, () => Promise<void>>()
const photo = (id: string) => store.ambient.backgrounds?.[id]
const picture = (row: { id: string; name: string }) => pictureOf(store.ambient.pictures, row.id, row.name)
const plain = (row: { id: string; name: string }) => !picture(row) && store.ambient.pictures?.[row.id] === 'plain'
const choosing = ref('')
const removed = (id: string) => !photo(id) && !!done[`background:${id}`] && keptBackgrounds.has(id)
const clear = (id: string) => { delete done[`background:${id}`]; keptBackgrounds.delete(id) }

async function act(id: string, run: () => Promise<void>) {
  if (busy.value) return
  busy.value = id
  delete errors[id]
  try { await run(); retries.delete(id) }
  catch (e: any) { errors[id] = e.message || t('look.saveFailed'); retries.set(id, run) }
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
    if (image) { keptBackgrounds.set(id, image); markDone(`background:${id}`, t('look.photoRemoved')) }
    else clear(id)
  })
}
function undo(id: string) {
  const image = keptBackgrounds.get(id)
  if (!image || !removed(id)) return
  return act(id, async () => { store.ambient.backgrounds = await sendBackground(id, image); clear(id) })
}
function choose(row: { id: string; name: string }, kind: Kind | 'plain') {
  return act(row.id, async () => { store.ambient.pictures = await choosePicture(row.id, choiceFor(row.id, row.name, kind)) })
}
function retry(id: string) { const run = retries.get(id); if (run) return act(id, run) }
</script>

<template>
  <div class="page background-photos">
    <button class="linkish background-photo-back" @click="$emit('back')">{{ t('look.photosBack') }}</button>
    <h2 class="background-photo-heading">{{ t('look.photosDoor') }}</h2>
    <p class="background-photo-intro">{{ t('look.photosIntro') }}</p>
    <div class="background-photo-list">
      <div v-for="row in rows" :key="row.id" class="background-photo-row" :aria-busy="busy === row.id">
        <BackgroundImage :id="photo(row.id)" :picture="picture(row) && pictureThumb(picture(row)!)" />
        <span class="background-photo-copy">
          <b>{{ row.name }}</b>
          <small v-if="removed(row.id)">{{ doneLine(`background:${row.id}`) }}</small>
          <small v-else>{{ photo(row.id) ? (row.id === 'home' ? t('look.yourHomePhoto') : t('look.yourRoomPhoto')) : pictureLine(store.ambient.pictures, row.id, row.name) }}</small>
        </span>
        <span class="background-photo-actions">
          <button class="button small" :disabled="!!busy" @click="($event.currentTarget as HTMLElement).parentElement!.querySelector('input')!.click()">{{ busy === row.id ? t('look.saving') : photo(row.id) ? t('look.changePhoto') : t('look.addPhoto') }}</button>
          <input type="file" accept="image/*" :aria-label="t('look.photoFor', { room: row.name })" hidden @change="picked(row.id, $event)">
          <button v-if="photo(row.id)" class="linkish" :disabled="!!busy" @click="remove(row.id)">{{ t('common.remove') }}</button>
          <button v-else-if="removed(row.id)" class="linkish" :disabled="!!busy" @click="undo(row.id)">{{ t('common.undo') }}</button>
          <button v-if="!photo(row.id) && choosing !== row.id" class="linkish" :disabled="!!busy" @click="choosing = row.id">{{ picture(row) ? t('look.otherPictures') : t('look.choosePicture') }}</button>
        </span>
        <div v-if="choosing === row.id && !photo(row.id)" class="picture-pick">
          <p class="picture-pick-head">{{ t('look.pickHead', { room: row.name }) }}</p>
          <div class="picture-pick-grid">
            <button v-for="kind in KINDS" :key="kind" class="picture-pick-item" :aria-pressed="picture(row) === kind" :disabled="!!busy" @click="choose(row, kind)">
              <img :src="pictureThumb(kind)" alt=""><span>{{ NAMES[kind] }}</span>
            </button>
          </div>
          <div class="picture-pick-foot">
            <button class="linkish" :aria-pressed="plain(row)" :disabled="!!busy" @click="choose(row, 'plain')">{{ t('look.plainBackground') }}</button>
            <button class="button small" @click="choosing = ''">{{ t('common.done') }}</button>
          </div>
        </div>
        <div v-if="errors[row.id]" class="background-photo-error" role="alert">{{ errors[row.id] }} <button class="linkish" :disabled="!!busy" @click="retry(row.id)">{{ t('look.retry') }}</button></div>
      </div>
    </div>
    <p class="background-photo-foot">{{ t('look.photosFoot') }}<br>{{ t('look.photosFootWall') }}</p>
  </div>
</template>
