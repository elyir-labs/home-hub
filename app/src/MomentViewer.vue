<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * One moment the cameras saw, playing in the viewer's own frame (design/camera-recording/MomentB). What it was and
 * when are the head; along the foot are play and pause, how far in, Earlier (the one before it), Keep it (past the
 * two weeks) and Watch live (this camera now). Opening it takes its New away on every screen.
 *
 * Keep it stays where it was pressed and says Kept, which is also the way to let it go again.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { keepMoment, momentClip, momentPicture, sawMoment } from './api'
import { deviceById, notify, store } from './store'
import { length, viewerLine } from './moments'
import { t } from './words'
import Icon from './Icon.vue'

const open = computed(() => store.moment)
const m = computed(() => open.value ? open.value.list[open.value.i] : null)
const camera = computed(() => m.value ? deviceById(m.value.camera) : undefined)
const sub = computed(() => m.value ? viewerLine(m.value, camera.value?.name ?? '', Date.now() / 1000) : '')
const earlier = computed(() => !!open.value && open.value.i < open.value.list.length - 1)

const video = ref<HTMLVideoElement>()
const playing = ref(false)
const at = ref(0)
const total = ref(0)
const kept = ref(false)
const keeping = ref(false)

watch(m, x => {
  if (!x) return
  kept.value = x.kept; at.value = 0; total.value = x.seconds; playing.value = false
  if (x.new) { x.new = false; sawMoment(x).catch(() => {}) }
}, { immediate: true })

function close() { store.moment = null }
function back() { if (open.value && earlier.value) store.moment = { ...open.value, i: open.value.i + 1 } }
function toggle() { const v = video.value; if (!v) return; v.paused ? v.play() : v.pause() }
function live() { const d = camera.value; close(); if (d) store.viewer = d }
function seek(e: MouseEvent) {
  const v = video.value, el = e.currentTarget as HTMLElement
  if (!v || !total.value) return
  const r = el.getBoundingClientRect()
  v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total.value
}
async function keep() {
  const x = m.value; if (!x || keeping.value) return
  keeping.value = true
  const want = !kept.value
  kept.value = want
  try { await keepMoment(x, want); x.kept = want }
  catch { kept.value = !want; notify(t('cameras.keepFailed')) }
  finally { keeping.value = false }
}
function key(e: KeyboardEvent) { if (!open.value) return; if (e.key === 'Escape') close(); if (e.key === ' ') { e.preventDefault(); toggle() } }
onMounted(() => window.addEventListener('keydown', key))
onUnmounted(() => window.removeEventListener('keydown', key))
</script>

<template>
  <div class="viewer moment-viewer" v-if="m" @click.self="close">
    <div class="viewer-frame playing">
      <video
        ref="video" class="viewer-video" :key="m.id" :src="momentClip(m.id)" :poster="momentPicture(m.id)" autoplay muted playsinline
        @play="playing = true" @pause="playing = false" @ended="playing = false"
        @timeupdate="at = video?.currentTime ?? 0" @loadedmetadata="total = video?.duration || m.seconds"
      ></video>
      <div class="viewer-veil"></div>
      <header class="viewer-head">
        <div>
          <div class="viewer-name">{{ m.what }}</div>
          <div class="viewer-sub">{{ sub }}</div>
        </div>
        <div class="viewer-actions">
          <button class="round" @click="close" :aria-label="t('common.close')"><Icon name="close" :size="22" /></button>
        </div>
      </header>
      <div class="moment-bar">
        <button class="moment-play" @click="toggle" :aria-label="playing ? t('music.pause') : t('music.play')"><Icon :name="playing ? 'pause' : 'play'" :size="22" /></button>
        <span class="moment-time">{{ length(at) }}</span>
        <span class="moment-track" @click="seek"><i :style="{ width: total ? `${Math.min(100, at / total * 100)}%` : '0%' }"></i></span>
        <span class="moment-time">{{ length(total) }}</span>
        <button class="moment-pill" v-if="earlier" @click="back"><Icon name="prev" :size="18" />{{ t('cameras.earlier') }}</button>
        <button class="moment-pill" :class="{ on: kept }" :aria-pressed="kept" @click="keep"><Icon name="keep" :size="18" />{{ kept ? t('cameras.kept') : t('cameras.keep') }}</button>
        <button class="moment-pill" v-if="camera" @click="live"><span class="moment-dot"></span>{{ t('cameras.watchLive') }}</button>
      </div>
    </div>
  </div>
</template>
