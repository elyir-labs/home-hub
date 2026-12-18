<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* The offer to save camera recordings, where the clips will be (design/recording-on/, A: OfferA, ReadyA, PhoneA). With
   no drive it says what it does and waits for one; with a drive in, the same place asks the rest, already answered.
   Start recording asks for the passcode on the way, like every change to the house. */
import { computed, ref, watch } from 'vue'
import { recordLater, startRecording, type RecordOffer } from './api'
import { notify, store } from './store'
import { stillFor } from './still'
import { bestDrive, daysWord, driveName, countLine, keepSay, size, why, whyShort } from './recordOn'
import Icon from './Icon.vue'
import { t } from './words'

const props = defineProps<{ offer: RecordOffer; phone: boolean }>()
const emit = defineEmits<{ (e: 'changed', o: RecordOffer): void; (e: 'later'): void }>()

const pick = ref<string | null>(null)
const drive = computed(() => props.offer.drives.find(d => d.serial === pick.value) ?? bestDrive(props.offer.drives))
watch(() => props.offer.drives.map(d => d.serial).join(), () => { if (!props.offer.drives.some(d => d.serial === pick.value)) pick.value = null })
function another() {
  const ds = props.offer.drives, i = ds.findIndex(d => d.serial === drive.value?.serial)
  pick.value = ds[(i + 1) % ds.length]?.serial ?? null
}

const days = ref(props.offer.days)
const off = ref(new Set(props.offer.cameras.filter(c => c.can && !c.on).map(c => c.id)))
function flip(id: string) { const s = new Set(off.value); if (s.has(id)) s.delete(id); else s.add(id); off.value = s }
const recordable = computed(() => props.offer.cameras.filter(c => c.can))
const recorded = computed(() => recordable.value.filter(c => !off.value.has(c.id)).length)
const cant = computed(() => props.offer.cameras.filter(c => !c.can))
const listOpen = ref(false)

const typed = ref('')
const needsErase = computed(() => !!drive.value && !drive.value.writable)
const ready = computed(() => !!drive.value && recorded.value > 0 && (!needsErase.value || typed.value.trim().toLowerCase() === 'erase'))

const starting = ref(false)
const error = ref<string | null>(null)
watch(() => props.offer.refused, r => { if (r) { starting.value = false; error.value = r } })
async function start() {
  if (!ready.value || starting.value || !drive.value) return
  starting.value = true; error.value = null
  try { emit('changed', await startRecording(drive.value.serial, days.value, [...off.value], needsErase.value)) }
  catch (e: any) { starting.value = false; error.value = e.message }
}
async function later() {
  try { await recordLater() } catch (e: any) { notify(e.message, 'error'); return }
  store.recordAsk = false
  emit('later')
}
const thumb = (id: string) => stillFor(id).url
</script>

<template>
  <section class="rec-offer" :class="{ phone, ready: !!drive }" :aria-label="t('recordOn.title')">
    <!-- No drive yet: what it does, where the clips go, and the place they will show (OfferA). -->
    <template v-if="!drive">
      <div class="rec-say">
        <h2 class="rec-title">{{ t('recordOn.title') }}</h2>
        <p class="rec-lede">{{ t('recordOn.lede') }}<template v-if="!phone"> {{ t('recordOn.ledeWhere') }}</template></p>
        <div class="rec-drive">
          <span class="rec-di"><Icon name="usb" :size="22" /></span>
          <span>
            <span class="rec-dn">{{ t('recordOn.plug') }}</span>
            <span class="rec-ds rec-looking"><i></i>{{ t('recordOn.waiting') }}</span>
          </span>
        </div>
        <button class="rec-textlink rec-later" @click="later">{{ t('common.notNow') }}</button>
      </div>
      <div class="rec-ghosts" v-if="!phone" aria-hidden="true">
        <span v-for="i in 3" :key="i" class="rec-ghost"><i></i><b></b><s></s></span>
        <p class="rec-ghost-say">{{ t('recordOn.ghost') }}</p>
      </div>
    </template>

    <!-- A drive in: the rest asked at once, already answered (ReadyA on a wall, PhoneA on a phone). -->
    <template v-else-if="!phone">
      <header class="rec-head">
        <h2 class="rec-title">{{ t('recordOn.title') }}</h2>
        <button class="rec-textlink" @click="later">{{ t('common.notNow') }}</button>
      </header>
      <div class="rec-cols">
        <div class="rec-col">
          <span class="rec-k">{{ t('recordOn.drive') }}</span>
          <div class="rec-drive">
            <span class="rec-di"><Icon name="usb" :size="22" /></span>
            <span>
              <span class="rec-dn">{{ driveName(drive) }}</span>
              <span class="rec-ds">{{ needsErase ? t('recordOn.unwritable') : t('recordOn.free', { free: size(drive.free) }) }}</span>
            </span>
          </div>
          <input v-if="needsErase" class="rec-erase" v-model="typed" :placeholder="t('recordOn.typeErase')" autocomplete="off" autocapitalize="off" spellcheck="false" />
          <button v-if="offer.drives.length > 1" class="rec-textlink rec-another" @click="another">{{ t('recordOn.another') }}</button>
        </div>
        <div class="rec-col">
          <span class="rec-k">{{ t('recordOn.keepFor') }}</span>
          <div class="rec-seg" role="radiogroup" :aria-label="t('recordOn.keepFor')">
            <button v-for="d in offer.offered" :key="d" role="radio" :aria-checked="days === d" :class="{ on: days === d }" @click="days = d">{{ daysWord(d) }}</button>
          </div>
          <p class="rec-note">{{ keepSay(days, recorded) }}</p>
        </div>
        <div class="rec-col">
          <span class="rec-k">{{ t('recordOn.cameras') }}</span>
          <ul class="rec-cams">
            <li v-for="c in offer.cameras" :key="c.id">
              <span class="rec-thumb"><img v-if="thumb(c.id)" :src="thumb(c.id)" alt="" /></span>
              <span class="rec-cam"><span class="rec-nm">{{ c.name }}</span><span class="rec-why" v-if="!c.can">{{ why(c) }}</span></span>
              <button v-if="c.can" class="toggle" role="switch" :aria-checked="!off.has(c.id)" :aria-label="c.name" :class="{ on: !off.has(c.id) }" @click="flip(c.id)"><span class="knob"></span></button>
            </li>
          </ul>
        </div>
      </div>
      <footer class="rec-foot">
        <button class="rec-start" :disabled="!ready || starting" @click="start">{{ starting ? t('recordOn.starting') : t('recordOn.start') }}</button>
        <span class="rec-quiet" v-if="!error">{{ t('recordOn.later') }}</span>
        <span class="rec-error" v-else role="alert">{{ error }}</span>
      </footer>
    </template>

    <template v-else>
      <h2 class="rec-title">{{ t('recordOn.title') }}</h2>
      <p class="rec-lede">{{ t('recordOn.lede') }}</p>
      <div class="rec-drive">
        <span class="rec-di"><Icon name="usb" :size="20" /></span>
        <span>
          <span class="rec-dn">{{ driveName(drive) }}</span>
          <span class="rec-ds">{{ needsErase ? t('recordOn.unwritable') : t('recordOn.freeShort', { free: size(drive.free) }) }}</span>
        </span>
      </div>
      <input v-if="needsErase" class="rec-erase" v-model="typed" :placeholder="t('recordOn.typeErase')" autocomplete="off" autocapitalize="off" spellcheck="false" />
      <button v-if="offer.drives.length > 1" class="rec-textlink rec-another" @click="another">{{ t('recordOn.another') }}</button>
      <div class="rec-line">
        <span>{{ t('recordOn.keepFor') }}</span>
        <span class="rec-seg small" role="radiogroup" :aria-label="t('recordOn.keepFor')">
          <button v-for="d in offer.offered" :key="d" role="radio" :aria-checked="days === d" :class="{ on: days === d }" @click="days = d">{{ daysWord(d) }}</button>
        </span>
      </div>
      <div class="rec-line top">
        <span>
          <span class="rec-count">{{ countLine(offer.cameras, off) }}</span>
          <span class="rec-why" v-for="c in cant" :key="c.id">{{ whyShort(c) }}</span>
        </span>
        <button class="rec-change" @click="listOpen = !listOpen" :aria-expanded="listOpen">{{ t('common.change') }}</button>
      </div>
      <ul class="rec-cams" v-if="listOpen">
        <li v-for="c in recordable" :key="c.id">
          <span class="rec-cam"><span class="rec-nm">{{ c.name }}</span></span>
          <button class="toggle" role="switch" :aria-checked="!off.has(c.id)" :aria-label="c.name" :class="{ on: !off.has(c.id) }" @click="flip(c.id)"><span class="knob"></span></button>
        </li>
      </ul>
      <button class="rec-start wide" :disabled="!ready || starting" @click="start">{{ starting ? t('recordOn.starting') : t('recordOn.start') }}</button>
      <p class="rec-error" v-if="error" role="alert">{{ error }}</p>
      <button class="rec-textlink rec-later-phone" @click="later">{{ t('common.notNow') }}</button>
    </template>
  </section>
</template>

<style scoped>
/* The empty half of the tab, holding the offer: the shipped glass, no new surface. Values are the board's. */
.rec-offer { position: relative; flex: 0 0 auto; margin-top: 28px; padding: 32px 40px 24px; border-radius: 28px;
  background: rgba(var(--wash-rgb), 0.06); border: 1px solid var(--edge); backdrop-filter: var(--frost);
  display: grid; grid-template-columns: 600px 1fr; column-gap: 48px; min-height: 392px; }
.rec-offer.ready { display: block; }
.rec-title { margin: 0; font-size: 26px; font-weight: 500; letter-spacing: -0.39px; color: var(--ink); }
.rec-say { display: flex; flex-direction: column; padding-top: 8px; }
.rec-lede { margin: 8px 0 0; font-size: 16px; line-height: 1.5; color: var(--ink-2); }
.rec-drive { display: flex; gap: 14px; align-items: center; margin-top: 32px; }
.rec-di { width: 44px; height: 44px; border-radius: 14px; background: rgba(var(--wash-rgb), 0.1); display: grid; place-items: center; flex: none; color: var(--ink); }
.rec-dn { display: block; font-size: 16px; font-weight: 500; color: var(--ink); }
.rec-ds { display: block; margin-top: 3px; font-size: 13.5px; line-height: 1.4; color: var(--ink-2); }
.rec-looking { display: inline-flex; align-items: center; gap: 8px; }
.rec-looking i { width: 8px; height: 8px; border-radius: 50%; background: var(--lamp); box-shadow: 0 0 0 5px rgba(var(--lamp-rgb), 0.18); animation: rec-breathe 2.4s ease-in-out infinite; }
@keyframes rec-breathe { 50% { box-shadow: 0 0 0 9px rgba(var(--lamp-rgb), 0.06); } }
.rec-textlink { padding: 0; border: 0; background: none; font: inherit; font-size: 15px; color: var(--ink-2); cursor: pointer; }
.rec-later { margin-top: auto; align-self: flex-start; }
.rec-say .rec-drive { margin-top: 86px; }
.rec-offer:not(.ready):not(.phone) { padding-bottom: 40px; }
.rec-ghosts { display: grid; grid-template-columns: repeat(3, 200px); column-gap: 16px; align-content: start; padding-top: 46px; }
.rec-ghost i { display: block; height: 112px; border-radius: var(--r-md); border: 1px dashed rgba(var(--wash-rgb), 0.22); background: rgba(var(--wash-rgb), 0.03); }
.rec-ghost b { display: block; margin-top: 10px; height: 10px; width: 150px; border-radius: 5px; background: rgba(var(--wash-rgb), 0.12); }
.rec-ghost s { display: block; margin-top: 7px; height: 8px; width: 90px; border-radius: 4px; background: rgba(var(--wash-rgb), 0.08); }
.rec-ghost-say { grid-column: 1 / -1; margin: 24px 0 0; font-size: 14px; line-height: 1.45; color: var(--muted); }

.rec-head { display: flex; justify-content: space-between; align-items: baseline; }
.rec-cols { display: grid; grid-template-columns: 380fr 370fr 410fr; column-gap: 60px; margin-top: 20px; }
.rec-k { display: block; margin-bottom: 12px; font-size: 11.5px; letter-spacing: 1.4px; text-transform: uppercase; color: var(--ink-2); }
.rec-col .rec-drive { margin-top: 0; }
.rec-seg { display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: rgba(var(--wash-rgb), 0.08); }
.rec-seg button { font: inherit; font-size: 14px; padding: 7px 14px; border: 0; border-radius: 999px; background: none; color: var(--ink-2); cursor: pointer; }
.rec-seg button.on { background: rgba(var(--wash-rgb), 0.16); color: var(--ink); }
.rec-note { margin: 14px 0 0; font-size: 13.5px; line-height: 1.45; color: var(--ink-2); }
.rec-cams { list-style: none; margin: 0; padding: 0; }
.rec-cams li { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-bottom: 1px solid var(--edge); }
.rec-cams li:last-child { border-bottom: 0; }
.rec-thumb { width: 54px; height: 30px; border-radius: 7px; overflow: hidden; flex: none; background: var(--bg-2); }
.rec-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.rec-cam { flex: 1; min-width: 0; }
.rec-nm { display: block; font-size: 15px; color: var(--ink); }
.rec-why { display: block; margin-top: 2px; font-size: 12.5px; line-height: 1.35; color: var(--ink-2); }
.rec-erase { display: block; width: 100%; margin-top: 14px; padding: 11px 14px; border-radius: var(--r-sm); border: 1px solid rgba(var(--danger-rgb), 0.55);
  background: none; color: var(--ink); font: inherit; font-size: 15px; }
.rec-another { margin-top: 12px; font-size: 14px; }
.rec-foot { display: flex; align-items: center; gap: 26px; margin-top: 12px; }
.rec-start { height: 44px; padding: 0 18px; border: 0; border-radius: 999px; background: var(--lamp); color: var(--lamp-ink); font: inherit; font-size: 15px; font-weight: 500; cursor: pointer; }
.rec-start:disabled { opacity: 0.5; cursor: default; }
.rec-start:active:not(:disabled) { transform: scale(0.97); }
.rec-quiet { font-size: 14px; color: var(--muted); }
.rec-error { font-size: 14px; color: var(--danger-text); }

/* A phone: the same offer under the cameras, one thing to a line (PhoneA). */
.rec-offer.phone { display: block; min-height: 0; margin-top: 16px; padding: 18px; border-radius: var(--r-lg);
  background: var(--surface); border-color: rgba(var(--wash-rgb), 0.1); }
.phone .rec-title { font-size: 19px; letter-spacing: -0.2px; }
.phone .rec-lede { margin-top: 6px; font-size: 14px; line-height: 1.45; }
.phone .rec-drive { margin-top: 14px; gap: 12px; }
.phone .rec-di { width: 38px; height: 38px; border-radius: var(--r-sm); }
.phone .rec-dn { font-size: 15px; }
.phone .rec-ds { margin-top: 0; font-size: 12.5px; }
.rec-line { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 14px; font-size: 14px; color: var(--ink); }
.rec-line.top { align-items: flex-start; margin-top: 12px; }
.rec-seg.small { gap: 3px; padding: 3px; }
.rec-seg.small button { font-size: 12.5px; padding: 5px 9px; }
.rec-count { display: block; }
.rec-change { padding: 0; border: 0; background: none; font: inherit; font-size: 14px; color: var(--lamp-text); white-space: nowrap; cursor: pointer; }
.phone .rec-cams { margin-top: 6px; }
.rec-start.wide { display: block; width: 100%; height: 46px; margin-top: 16px; text-align: center; }
.phone .rec-seg button.on { background: rgba(var(--surface-rgb), 0.95); }
.phone .rec-error { margin: 10px 0 0; text-align: center; }
.rec-later-phone { display: block; width: 100%; margin-top: 10px; font-size: 14px; text-align: center; }
.phone .rec-later, .phone .rec-say { padding: 0; }
.phone .rec-say .rec-drive { margin-top: 14px; }
.phone.rec-offer:not(.ready) .rec-later { margin-top: 14px; }
</style>
