<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { searchPlaces, autoLocate, placeName, saveLocation, type Place } from './api'
import { store, notify, updateSky } from './store'
import Icon from './Icon.vue'
import { t } from './words'

/* Picks where home is. Used inside the location sheet and on the setup screen. */
const emit = defineEmits<{ saved: [place: Place] }>()
const q = ref(''), results = ref<Place[]>([]), pick = ref<Place | null>(store.ambient.location), status = ref(''), busy = ref('')
const canDevice = computed(() => window.isSecureContext && 'geolocation' in navigator)
const COORD = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/
let timer: number | undefined
function onInput() {
  clearTimeout(timer)
  const m = q.value.match(COORD)
  if (m) { results.value = [{ name: t('location.theseCoords'), lat: Number(m[1]), lon: Number(m[2]) }]; return }
  if (q.value.trim().length < 2) { results.value = []; return }
  timer = window.setTimeout(async () => {
    status.value = t('location.searching')
    try { results.value = await searchPlaces(q.value.trim()); status.value = results.value.length ? '' : t('location.noPlaces') }
    catch { status.value = t('location.searchDown') }
  }, 350)
}
async function choose(p: Place) {
  pick.value = p; results.value = []; q.value = ''
  if (p.name === t('location.theseCoords')) try { pick.value = await placeName(p.lat, p.lon) } catch {}
}
async function useAuto() {
  busy.value = 'auto'; status.value = t('location.askingInternet')
  try { pick.value = await autoLocate(); status.value = t('location.autoFound') }
  catch { status.value = t('location.autoFailed') }
  busy.value = ''
}
function useDevice() {
  busy.value = 'device'; status.value = t('location.askingDevice')
  navigator.geolocation.getCurrentPosition(async pos => {
    const { latitude: lat, longitude: lon } = pos.coords
    try { pick.value = await placeName(lat, lon) } catch { pick.value = { name: t('location.thisDevice'), lat, lon } }
    status.value = ''; busy.value = ''
  }, () => { status.value = t('location.deviceRefused'); busy.value = '' }, { timeout: 12000 })
}
async function save() {
  if (!pick.value) return
  busy.value = 'save'
  try {
    const r = await saveLocation(pick.value)
    store.ambient.location = pick.value; updateSky()
    if (store.status) store.status.location = true
    notify(t(r.weather ? 'location.savedWeather' : 'location.saved', { place: pick.value.name }))
    emit('saved', pick.value)
  } catch (e: any) { status.value = t('location.saveFailed', { reason: e.message }) }
  busy.value = ''
}
const coords = (p: Place) => `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`
</script>

<template>
  <div class="loc">
    <div class="loc-actions">
      <button v-if="canDevice" class="button" :class="{ busy: busy === 'device' }" @click="useDevice"><Icon name="target" :size="18" /> {{ t('location.useDevice') }}</button>
      <button class="button ghost" :class="{ busy: busy === 'auto' }" @click="useAuto"><Icon name="refresh" :size="18" /> {{ t('location.findAuto') }}</button>
    </div>

    <label class="search">
      <Icon name="search" :size="18" />
      <input v-model="q" @input="onInput" type="search" enterkeyhint="search" data-keys-keep=".results, .chosen" :placeholder="t('location.searchPlaceholder')" autocomplete="off" spellcheck="false" />
    </label>
    <ul class="results" v-if="results.length">
      <li v-for="r in results" :key="r.name + r.lat"><button @click="choose(r)"><span class="r-name">{{ r.name }}</span><span class="r-sub">{{ coords(r) }}</span></button></li>
    </ul>
    <p class="sheet-status" v-if="status">{{ status }}</p>

    <div class="chosen" v-if="pick">
      <Icon name="pin" :size="20" />
      <span class="chosen-text"><span class="r-name">{{ pick.name }}</span><span class="r-sub">{{ coords(pick) }}</span></span>
      <button class="button" :class="{ busy: busy === 'save' }" @click="save">{{ store.ambient.location ? t('common.save') : t('location.useThis') }}</button>
    </div>
  </div>
</template>
