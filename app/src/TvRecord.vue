<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* The TV's home while its room plays music (design/tv-music/, B, and design/tv-playing/, A): the record fills the screen
   and the time keeps a corner. OK raises the sheet under it (TvBand), and the record steps up and in above the sheet rather
   than being covered; Back puts it away. Behind it is its own cover, blurred and dimmed, rather than the sky
   (design/readable-rest/, D). */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { imageUrl, type Device, type Room } from './api'
import { t } from './words'

const props = defineProps<{ d: Device; room: Room; time: string; period: string; day: string; temp: string | null; under: boolean }>()
const scale = ref(1)
const fit = () => (scale.value = Math.min(innerWidth / 1920, innerHeight / 1080))
onMounted(() => { fit(); window.addEventListener('resize', fit) })
onUnmounted(() => window.removeEventListener('resize', fit))
/* Which speakers and which room is not said: this is the TV in that room, playing what that room plays. Only a pause
   is, since the record stays up a while after one. */
const cover = computed(() => props.d.attrs.entity_picture ? imageUrl(props.d.id) : '')
const pos = computed(() => {
  const at = Number(props.d.attrs.media_position), of = Number(props.d.attrs.media_duration)
  return at >= 0 && of > 0 ? Math.min(100, (at / of) * 100) : null
})
</script>

<template>
  <div class="rec-wrap">
    <div class="rec-blur" v-if="cover" :style="{ backgroundImage: `url(${cover})` }"></div>
    <div class="rec" :class="{ up: under }" :style="{ zoom: scale }">
      <div class="rec-corner"><div class="rec-time">{{ time }}<small v-if="period"> {{ period }}</small></div><div class="rec-day">{{ day }}<template v-if="temp"> · {{ temp }}</template></div></div>
      <div class="rec-main">
        <div class="rec-art"><img v-if="cover" :src="cover" alt="" /></div>
        <div class="rec-words">
          <div class="rec-t">{{ d.attrs.media_title || t('rest.music') }}</div>
          <div class="rec-a" v-if="d.attrs.media_artist">{{ d.attrs.media_artist }}</div>
          <div class="rec-w" v-if="d.state === 'paused'">{{ t('rest.paused') }}</div>
          <div class="rec-bar" v-if="pos != null"><i :style="{ width: `${pos}%` }"></i></div>
        </div>
      </div>
      <div class="rec-keys" v-if="!under"><kbd>OK</kbd>{{ d.state === 'paused' ? t('rest.recKeysPlay') : t('rest.recKeysPause') }}</div>
    </div>
  </div>
</template>

<style scoped>
.rec-wrap { position: fixed; inset: 0; overflow: hidden; }
.rec-blur { position: absolute; inset: -10%; background-size: cover; background-position: center; filter: blur(70px) saturate(1.25) brightness(0.42); }
.rec { position: relative; width: 1920px; height: 1080px; color: var(--ink); }
.rec-corner { position: absolute; right: 96px; top: 54px; text-align: right; }
.rec-time { font-size: 56px; font-weight: 300; }
.rec-time small { font-size: 0.6em; }
.rec-day { font-size: 22px; color: var(--ink); }
.rec-main { position: absolute; left: 240px; top: 240px; display: flex; gap: 70px; align-items: center; }

.rec-art { width: 560px; height: 560px; flex: none; border-radius: var(--r-lg); overflow: hidden; box-shadow: 0 40px 100px rgba(0, 0, 0, 0.6);
  background: radial-gradient(60% 60% at 30% 30%, rgba(var(--lamp-rgb), 0.55), transparent 70%), linear-gradient(160deg, #2a3142, #151a24); }
.rec-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.rec-words { max-width: 900px; }
.rec-t { font-size: 84px; font-weight: 400; letter-spacing: -0.03em; line-height: 1.02; }
.rec-a { font-size: 34px; color: var(--ink); margin-top: 18px; }
.rec-w { font-size: 26px; color: var(--ink); margin-top: 40px; }
.rec-bar { width: 560px; height: 5px; margin-top: 40px; border-radius: 3px; background: rgba(255, 255, 255, 0.14); }
.rec-bar i { display: block; height: 100%; border-radius: 3px; background: var(--ink); }
.rec-main, .rec-art, .rec-t { transition: left 0.35s ease, top 0.35s ease, gap 0.35s ease, width 0.35s ease, height 0.35s ease, font-size 0.35s ease; }
.rec.up .rec-main { left: 96px; top: 70px; gap: 48px; }
.rec.up .rec-art { width: 300px; height: 300px; }
.rec.up .rec-t { font-size: 64px; }
.rec.up .rec-bar { width: 480px; margin-top: 28px; }
.rec-keys { position: absolute; right: 96px; bottom: 54px; display: inline-flex; gap: 10px; align-items: center; font-size: 22px; color: var(--ink); }
.rec-keys kbd { font-family: inherit; font-size: 17px; font-weight: 600; line-height: 1; min-width: 40px; height: 36px; padding: 0 10px; display: inline-grid; place-items: center;
  border-radius: 18px; color: var(--ink); background: rgba(0, 0, 0, 0.3); border: 1px solid var(--edge-hi); }
</style>
