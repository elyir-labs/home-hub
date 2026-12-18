<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { store, roomOf, deviceById, perform } from './store'
import { webrtc, mjpeg, type Live } from './live'
import { ageLabel, fromLive, useStill } from './still'
import Icon from './Icon.vue'
import { t } from './words'
import Words from './words/Words.vue'

/* Full screen for one camera. A still comes up at once; behind it the viewer tries WebRTC, then motion
   JPEG. Whichever plays covers the still and the chip says Live; if neither can, the still keeps
   refreshing and the chip says how old the frame is -- its own age, not the age of our last fetch,
   which for a camera that hands out one frame a night is the whole difference. Nothing here says Live
   unless a picture is moving.
   Sound comes with WebRTC and starts muted, as browsers insist; a speaker button turns it on. A camera
   with a lamp built in (Ring's floodlight and spotlight cams) gets a light button beside it.

   Away from home (design/away-video/, B with A's line) motion JPEG is never tried: through the relay it is the
   dearest picture there is. If WebRTC can't get through, a line under the still says so. A camera with a smaller
   stream starts on it, said under the picture, and Sharper gives the full one until the viewer closes.

   While it plays, a frame is copied out of the video every few seconds and left where the cards can
   find it. A cloud camera's still route only ever returns the last thing it recorded, so this is the
   one current picture of the house there is: glance at the doorbell and the card behind you stops
   showing last night. */
const LIVE_EVERY = 5000        // how often a frame is copied out of the moving picture for the cards
const dev = computed(() => store.viewer)
const video = ref<HTMLVideoElement>(), moving = ref<HTMLImageElement>()
const loading = ref(true)
const playing = ref(false), trying = ref(false), audio = ref(false), sound = ref(false)
/* Which of the two ways is being tried. It is only ever read to say so out loud -- `live.ts` gives an
   attempt 12 seconds before it gives up on it, and the viewer runs them one after the other, so a
   camera that is simply off leaves somebody looking at a photograph for up to 24 seconds. Saying
   "Connecting" for all of that is true and useless: it reads the same at second 2 and at second 23,
   which is exactly how a screen that is working comes to look like a screen that is stuck. */
const second = ref(false)
const away = computed(() => !!store.me?.away)
const blocked = ref(false), sharper = ref(false)
const smaller = computed(() => away.value && !!dev.value?.attrs?.smaller && !sharper.value)
const sizeRow = computed(() => away.value && !!dev.value?.attrs?.smaller && !blocked.value && !dead.value)
let live: Live | null = null

/* The still is asked for more often here than on a card -- this is the screen somebody is standing in
   front of -- and only while nothing is moving. It backs off on its own while the frame does not change. */
const still = useStill(() => playing.value ? undefined : dev.value?.id, 4000)
const src = computed(() => still.value.url)
watch(src, () => { if (src.value) loading.value = false })
const dead = computed(() => dev.value?.state === 'unavailable')
const label = computed(() => {
  if (!dev.value) return ''
  if (dead.value) return t('home.cameraNotAnswering')
  if (playing.value) return t('home.cameraLive')
  const age = src.value ? ageLabel(still.value.at) : t('home.cameraLoading')
  if (!trying.value) return age
  return second.value ? t('home.cameraStillTrying', { age }) : t('home.cameraConnecting', { age })
})
const place = computed(() => roomOf(dev.value!)?.name ?? '')
const lamp = computed(() => { const l = dev.value?.attrs?.light ? deviceById(dev.value.attrs.light) : undefined; return l && l.state !== 'unavailable' ? l : undefined })
const lampOn = computed(() => lamp.value?.state === 'on')
const lampBusy = computed(() => !!lamp.value && !!store.pending[lamp.value.id])
function toggleLamp() { if (lamp.value && !lampBusy.value) perform(lamp.value, lampOn.value ? 'off' : 'on', undefined, { state: lampOn.value ? 'off' : 'on' }) }
function close() { store.viewer = null }
function key(e: KeyboardEvent) { if (e.key === 'Escape') close() }

function drop() { live?.stop(); live = null; playing.value = false; trying.value = false; second.value = false; blocked.value = false; audio.value = false; hush() }
function sharpen() { if (sharper.value) return; sharper.value = true; start() }
function hush() { sound.value = false; if (video.value) video.value.muted = true }
function toggleSound() { if (!video.value) return; sound.value = !sound.value; video.value.muted = !sound.value }
async function start() {
  drop()
  if (!dev.value || dead.value) return
  const id = dev.value.id
  await nextTick()
  if (!video.value || !moving.value) return
  trying.value = true
  const on = (next: () => void) => ({
    playing: () => { if (store.viewer?.id === id) { playing.value = true; trying.value = false } },
    failed: () => { if (store.viewer?.id === id) { playing.value = false; trying.value = true; audio.value = false; hush(); next() } },   // a picture that stops falls to the next way
    audio: () => { if (store.viewer?.id === id) audio.value = true },
  })
  // Neither moving picture could be had: the still is already being watched underneath, so stop trying.
  const stills = () => { live = null; trying.value = false; blocked.value = away.value }
  const fallback = () => { if (away.value) return stills(); second.value = true; live = mjpeg(id, moving.value!, on(stills)) }
  if ('RTCPeerConnection' in window) live = webrtc(id, video.value, on(fallback), smaller.value)
  else if (away.value) stills()
  else live = mjpeg(id, moving.value, on(stills))
}

/* One frame out of the live picture, kept where every card showing this camera can find it. Every few
   seconds rather than every frame: it costs a canvas draw and a JPEG, and a card is a glance. */
let grab: number | undefined
function keepLive() { if (playing.value && dev.value && video.value) fromLive(dev.value.id, video.value) }
watch(playing, (on) => {
  clearInterval(grab); grab = undefined
  if (on) { keepLive(); grab = window.setInterval(keepLive, LIVE_EVERY) }
})

onMounted(() => {
  start()
  window.addEventListener('keydown', key)
})
onUnmounted(() => { drop(); clearInterval(grab); window.removeEventListener('keydown', key) })
watch(dev, (d, was) => { loading.value = true; if (d?.id !== was?.id) sharper.value = false; start() })
watch(dead, (d) => { if (d) drop(); else start() })
</script>

<template>
  <div class="viewer" v-if="dev" @click.self="close">
    <div class="viewer-frame" :class="{ loading: loading && !playing, playing, connecting: trying && !playing }">
      <img v-if="src" class="viewer-still" :src="src" alt="" />
      <img ref="moving" class="viewer-moving" alt="" />
      <video ref="video" class="viewer-video" autoplay muted playsinline></video>
      <div class="viewer-veil"></div>
      <header class="viewer-head">
        <div>
          <div class="viewer-name">{{ dev.name }}</div>
          <div class="viewer-sub">{{ place }}<span v-if="place"> · </span>{{ label }}</div>
        </div>
        <div class="viewer-actions">
          <button v-if="lamp" class="round" :class="{ on: lampOn, busy: lampBusy }" @click="toggleLamp" :aria-label="lampOn ? t('home.cameraLightOff') : t('home.cameraLightOn')" :aria-pressed="lampOn"><Icon name="light" :size="22" /></button>
          <button v-if="playing && audio" class="round" :class="{ on: sound }" @click="toggleSound" :aria-label="sound ? t('home.cameraMute') : t('home.cameraSoundOn')" :aria-pressed="sound"><Icon :name="sound ? 'volume' : 'mute'" :size="22" /></button>
          <button class="round" @click="close" :aria-label="t('common.close')"><Icon name="close" :size="22" /></button>
        </div>
      </header>
      <span class="chip viewer-live" :class="{ live: playing }">{{ label }}</span>
    </div>
    <p v-if="blocked" class="viewer-under viewer-say"><Words k="home.awayBlocked"><template #headline><b>{{ t('home.awayBlockedHead') }}</b></template></Words></p>
    <div v-else-if="sizeRow" class="viewer-under viewer-size">
      <p class="viewer-say">{{ sharper ? t('home.awaySharperSaid') : t('home.awaySmaller') }}</p>
      <button class="chip-btn" :class="{ on: sharper }" :aria-pressed="sharper" @click="sharpen">{{ t('home.awaySharper') }}</button>
    </div>
  </div>
</template>
