<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { imageUrl, type Device } from '../api'
import { perform, shortName, roomOf, store, isDead, keepLeft, forgetLeft, leftOf, notify } from '../store'
import { cardFor, groupOf, namesOf, pairOf, type MusicItem } from '../music'
import { joinMusic, leaveMusic, playMusic } from '../api'
import Icon from '../Icon.vue'
import DeviceArt from '../DeviceArt.vue'
import { useSlide } from '../panes/slide'
import { asleepLines, isBox } from '../boxes'
import { t } from '../words'

const props = defineProps<{ device: Device; always?: boolean }>()
const s = computed(() => props.device.state)
const off = computed(() => s.value === 'off' || s.value === 'standby')
const dead = computed(() => isDead(props.device))
const playing = computed(() => s.value === 'playing')
const pending = computed(() => !!store.pending[props.device.id])
const isTv = computed(() => /\b(tv|television|roku|apple tv|chromecast)\b/i.test(props.device.name))
/* a pair the household said yes to is one card named for both, and its buttons work the whole group (design/speaker-pair/, B) */
const room_ = computed(() => roomOf(props.device))
const group = computed(() => room_.value ? groupOf(props.device, room_.value) : [props.device])
const name = computed(() => {
  const r = room_.value, mate = r && pairOf(props.device, r)
  return mate ? namesOf([props.device, mate], d => shortName(d, r)) : shortName(props.device, r)
})
/* a speaker the hub can play on is never just Off: it is somewhere music can start (design/music/RoomA) */
/* a streaming box asleep is somewhere to watch from, not a thing to switch on (design/box-card/, B) */
const box = computed(() => isBox(props.device))
const asleep = computed(() => box.value && off.value && !dead.value)
const watchFrom = () => { store.opened = props.device }
const title = computed(() => asleep.value ? asleepLines(props.device).title : props.device.attrs.media_title || (playing.value ? t('music.playing') : s.value === 'paused' ? t('music.paused') : dead.value ? t('music.notAnswering') : off.value && props.device.attrs.music !== true ? t('common.off') : t('music.nothingPlaying')))
const sub = computed(() => asleep.value ? asleepLines(props.device).sub : [props.device.attrs.media_artist, props.device.attrs.app_name].filter(Boolean).join(' · '))
const volume = computed(() => Math.round((props.device.attrs.volume_level ?? 0) * 100))
/* How far through it is, for the bar the board draws beside the play button on a
   tile that has the room for one. Absent on plenty of players -- a radio stream
   has no end -- and then there is no bar rather than an empty one. */
const progress = computed(() => {
  const pos = Number(props.device.attrs.media_position), dur = Number(props.device.attrs.media_duration)
  return Number.isFinite(pos) && Number.isFinite(dur) && dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : null
})
/* the one word beside the button on a small tile: what it is doing, not what is on it */
const when = computed(() => dead.value ? t('music.notAnswering') : playing.value ? t('music.playing') : s.value === 'paused' ? t('music.paused') : off.value ? t('common.off') : t('music.nothingPlaying'))

const art = ref('')
watch(() => props.device.attrs.entity_picture, (p) => { art.value = p ? imageUrl(props.device.id) : '' }, { immediate: true })
/* A song on a speaker (design/speaker-card/, A): the card is the song -- its cover beside the words, on the same cover
   blurred, with back, pause, next and the volume. The sounds belong to a quiet speaker and come back when it stops. */
const song = computed(() => !isTv.value && (playing.value || s.value === 'paused') && !!props.device.attrs.media_title && !props.device.attrs.sound)
const record = computed(() => song.value && !!art.value)

const d = () => props.device
const toggle = () => {
  const [act, now] = playing.value ? ['pause', 'paused'] : ['play', 'playing']   // decided once: the first guess flips playing
  for (const x of [...group.value]) perform(x, act, undefined, { state: now })
}
const power = () => off.value ? perform(d(), 'on', undefined, { state: 'idle' }) : perform(d(), 'off', undefined, { state: 'off' })
const setVolume = (pct: number) => { const v = pct / 100; for (const x of group.value) perform(x, 'volume', { volume_level: v }, { attrs: { volume_level: v } }) }
/* The finger drives the slider rather than the browser, the same as the pane's: a native range
   inside a card that rides a scrolling row did not follow a drag at all. What moves while it is
   held is the drawing, and the speaker hears the level once, on release. */
const shown = ref(volume.value)
const vol = useSlide({ vertical: false, live: v => (shown.value = v), settle: v => { shown.value = v; setVolume(v) } })
watch(volume, v => { if (!vol.held.value) shown.value = v })
const keyed = (e: Event) => setVolume(Number((e.target as HTMLInputElement).value))

/* sounds: noise and rain from the hub, looped by the brain, with a sleep timer */
const sound = computed(() => (props.device.attrs.sound as string | undefined) || '')
const minutes = ref(45)
const left = computed(() => { const u = props.device.attrs.sound_until as number | undefined; if (!u) return ''; const m = Math.max(0, Math.round((u * 1000 - Date.now()) / 60000)); return m >= 60 ? (m % 60 ? t('music.soundHoursMinutes', { h: Math.floor(m / 60), m: m % 60 }) : t('music.soundHours', { h: Math.floor(m / 60) })) : t('music.soundMinutes', { m }) })
const playSound = (id: string) => perform(d(), 'sound', { sound: id, minutes: minutes.value || undefined }, { state: 'playing', attrs: { sound: id } })
const stopSound = () => perform(d(), 'sound_off', undefined, { state: 'idle', attrs: { sound: null, sound_until: null } })

/* Music (design/music/RoomA): a quiet speaker the hub can play on offers Play something and the last two things again;
   music shared with other rooms is a row of rooms along the foot, and a tap takes a room out or puts it back. */
const card = computed(() => cardFor(props.device, store.rooms, store.musicAgain[props.device.room_id] ?? [], leftOf(props.device.room_id)))
const together = computed(() => card.value.rooms.filter(r => r.on).length)
const choose = () => { store.musicPane = props.device.room_id }
async function again(item: MusicItem) {
  try { await playMusic(item, [props.device.room_id]) } catch (e) { notify((e as Error).message, 'error') }
}
async function room(r: { id: string; on: boolean }) {
  const here = props.device.room_id
  if (r.id === here) return
  try {
    if (r.on) { keepLeft(here, r.id); await leaveMusic(r.id) }
    else { await joinMusic(r.id, here); forgetLeft(here, r.id) }
  } catch (e) { notify((e as Error).message, 'error') }
}
</script>

<template>
  <div class="tile media wide" :class="{ on: playing, off, dead, pending, record, asleep }">
    <div class="media-blur" v-if="record" :style="{ backgroundImage: `url(${art})` }" aria-hidden="true"></div>
    <div class="media-art" :class="{ has: !!art }">
      <img v-if="art" :src="art" alt="" @error="art = ''" />
      <!-- rung two, in the slot rung one would have filled: a speaker or a screen,
           drawn, rather than a 28px icon floating in an empty square -->
      <DeviceArt v-else :kind="isTv ? 'tv' : 'speaker'" :state="{ playing }" fit="slot" />
    </div>
    <!-- laid over the artwork at full height, where the words sit on it -->
    <div class="media-veil" aria-hidden="true"></div>
    <!-- which player, because a house has several. Only the wall draws it; everywhere else the
         name is the line above the title, as it was -->
    <span class="media-which" aria-hidden="true">{{ name }}</span>
    <span class="tile-maker tile-always" v-if="always" :title="t('tiles.alwaysOnHome')"><Icon name="keep" :size="13" /></span>
    <!-- the pane of glass the wall lays over the cover's foot. Nothing to any other arrangement:
         it is display: contents there, so the words and the buttons are the grid's own children -->
    <div class="media-foot">
    <div class="media-text">
      <span class="tile-name">{{ name }}</span>
      <span class="media-title">{{ title }}</span>
      <span class="media-sub" v-if="sub">{{ sub }}</span>
    </div>
    <div class="music-start" v-if="card.moment === 'quiet' && !dead">
      <button class="button music-play" @click.stop="choose"><Icon name="play" :size="16" />{{ t('music.playSomething') }}</button>
      <div class="music-again-row" v-if="card.again.length">
        <span class="music-again-label">{{ t('music.again') }}</span>
        <button v-for="i in card.again" :key="i.uri" class="clim-chip music-again" @click.stop="again(i)" :title="t('music.playAgain', { name: i.name })">
          <img v-if="i.art" :src="i.art" alt="" @error="($event.target as HTMLImageElement).remove()" /><span>{{ i.name }}</span>
        </button>
      </div>
    </div>
    <div class="media-controls" v-else-if="!off && !dead">
      <button v-if="!isTv" class="ctl" @click="perform(device, 'previous')" :aria-label="t('music.previous')"><Icon name="prev" :size="20" /></button>
      <button class="ctl primary" @click="toggle" :aria-label="playing ? t('music.pause') : t('music.play')"><Icon :name="playing ? 'pause' : 'play'" :size="22" /></button>
      <span class="media-when">{{ when }}</span>
      <div class="media-bar" v-if="progress != null" aria-hidden="true"><i :style="{ width: progress + '%' }"></i></div>
      <button v-if="!isTv" class="ctl" @click="perform(device, 'next')" :aria-label="t('music.next')"><Icon name="next" :size="20" /></button>
      <label class="vol" :class="{ 'vol-held': vol.held.value }" :style="{ '--v': shown + '%' }">
        <Icon name="volume" :size="18" class="vol-ic" />
        <Icon name="volume-low" :size="16" class="vol-lo" />
        <input type="range" min="0" max="100" :value="shown" :aria-label="t('music.volume')"
               @pointerdown.prevent="vol.down" @pointermove="vol.move" @pointerup="vol.up" @pointercancel="vol.cancel"
               @change="keyed" />
        <Icon name="volume" :size="16" class="vol-hi" />
      </label>
      <button class="ctl power" @click="power" :aria-label="t('music.turnOff')"><Icon name="power" :size="20" /></button>
    </div>
    <div class="media-controls" v-else-if="asleep">
      <button class="ctl primary watch" :style="{ background: 'var(--lamp)', color: 'var(--lamp-ink)' }" @click.stop="watchFrom" :aria-label="t('music.watch')"><Icon name="play" :size="20" /></button>
      <span class="media-hint">{{ t('music.watch') }}</span>
    </div>
    <div class="media-controls" v-else-if="!dead">
      <button class="ctl primary" @click="power" :aria-label="t('music.turnOn')"><Icon name="power" :size="22" /></button>
      <span class="media-hint">{{ t('music.tapToTurnOn') }}</span>
    </div>
    </div>
    <div class="music-rooms" v-if="card.rooms.length">
      <button v-for="r in card.rooms" :key="r.id" class="clim-chip" :class="{ on: r.on }" :disabled="r.id === device.room_id" @click.stop="room(r)">{{ r.name }}</button>
      <span class="music-together" v-if="together > 1">{{ together === 2 ? t('music.togetherTwo') : t('music.togetherMany', { n: together }) }}</span>
    </div>
    <div class="sounds" v-else-if="!isTv && !dead && !song && store.sounds.length">
      <button v-for="s in store.sounds" :key="s.id" class="clim-chip" :class="{ on: sound === s.id }" @click="sound === s.id ? stopSound() : playSound(s.id)">{{ s.name }}</button>
      <select class="snd-for" v-model.number="minutes" :aria-label="t('music.soundForHowLong')" :disabled="!!sound">
        <option :value="0">{{ t('music.soundUntilStopped') }}</option><option :value="30">{{ t('music.soundFor30') }}</option><option :value="45">{{ t('music.soundFor45') }}</option><option :value="60">{{ t('music.soundFor60') }}</option><option :value="90">{{ t('music.soundFor90') }}</option><option :value="480">{{ t('music.soundFor480') }}</option>
      </select>
      <span class="snd-left" v-if="sound && left">{{ t('music.soundLeft', { left }) }}</span>
      <button v-if="sound" class="clim-chip stop" @click="stopSound">{{ t('music.soundStop') }}</button>
    </div>
  </div>
</template>

<style scoped>
/* MediaTile's own insides. Every rule here matches something this template draws, so `scoped`
   narrows it to the elements it already applied to, and these names can no longer collide with
   another screen's by accident.

   What stayed in panel.css, deliberately: anything on the component's outermost element, because
   that is where the rest of the sheet does its cross-cutting work and scoping would make a moved
   rule outrank the ones it used to tie with; any class another component also draws, which is
   shared vocabulary rather than ours; and any rule reaching in from a container (`.bento`,
   `.wall-stage`), which belongs to the arrangement rather than to this. */

.media-sub {
  color: var(--muted);
  font-size: 14px;
}
.media-when {
  display: none;
  font-size: 13.5px;
  color: var(--muted);
}
.media-veil {
  display: none;
}
.tile.media.asleep { grid-template-columns: minmax(0, 1fr); }
.tile.media.asleep .media-art { display: none; }
.tile.media.asleep .media-title { color: var(--ink); }
.media-hint {
  color: var(--muted);
  font-size: 14px;
  margin-left: 4px;
}
.snd-for {
  height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--surface-hi);
  border: 1px solid var(--edge);
  color: var(--ink-2);
  font: inherit;
  font-size: 13px;
  -webkit-appearance: none;
  appearance: none;
}
.snd-for:disabled {
  opacity: 0.5;
}
/* the wall's card only: panel.css draws these under .wall-stage, and nowhere else has them */
.media-foot {
  display: contents;
}
.music-start {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
}
/* What it played before goes onto a second line rather than being cut at the card's edge (27 December 2026) */
.music-again-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  min-width: 0;
}
.music-play {
  height: 40px;
  gap: 8px;
  white-space: nowrap;
  flex: none;
}
.music-again-label {
  font-size: 13px;
  color: var(--muted);
  margin-right: 2px;
}
.music-again {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  text-align: left;
}
.music-again img {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  object-fit: cover;
  flex: none;
}
.music-rooms {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.music-rooms .clim-chip:disabled {
  opacity: 1;
}
.music-together {
  margin-left: auto;
  font-size: 13px;
  color: var(--ink-2);
}
.media-which,
.vol-lo,
.vol-hi {
  display: none;
}</style>
