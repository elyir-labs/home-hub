<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* Start over, from This hub (design/leaving/, B): what is erased, said before anything is, and a hold rather than a
   tap, as the drive move asks (DriveSheet.vue). The hub does the erasing (host/reset.sh) and comes back on Welcome,
   so once it has said yes this sheet only waits for a hub that answers as new, and opens on it. */
import { onUnmounted, ref } from 'vue'
import { downloadBackup, getStatus, startOver } from './api'
import { notify } from './store'
import HoldButton from './HoldButton.vue'
import Icon from './Icon.vue'
import { t } from './words'
import Words from './words/Words.vue'
const emit = defineEmits<{ close: [] }>()
const going = ref(false), error = ref('')
let poll = 0
async function go() {
  if (going.value) return
  going.value = true; error.value = ''
  try { await startOver() }
  catch (e: any) { going.value = false; if (!e?.canceled) error.value = e.message; return }
  poll = window.setInterval(async () => {
    try { if ((await getStatus()).setup_done === false) { clearInterval(poll); location.replace('/') } } catch {}
  }, 3000)
}
const backingUp = ref(false)
async function backUp() {
  if (backingUp.value) return
  backingUp.value = true
  try { await downloadBackup(); notify(t('drive.backupSent')) }
  catch (e: any) { if (!e?.canceled) notify(e.message, 'error') }
  backingUp.value = false
}
onUnmounted(() => clearInterval(poll))
</script>

<template>
  <div class="sheet-back" @click.self="going || emit('close')">
    <div class="sheet" role="dialog" :aria-label="t('leaving.startOver')">
      <template v-if="!going">
        <div class="sheet-head">
          <h2 class="display">{{ t('leaving.startOver') }}</h2>
          <button class="round sheet-close" @click="emit('close')" :aria-label="t('common.close')"><Icon name="close" :size="20" /></button>
        </div>
        <div class="sheet-body">
          <p class="sheet-lede">{{ t('leaving.startLede') }}</p>
          <ul class="sov-means">
            <li class="hard"><Words k="leaving.startErased"><template #label><b>{{ t('leaving.erasedLabel') }}</b></template></Words></li>
            <li class="hard">{{ t('leaving.startLights') }}</li>
            <li class="hard">{{ t('leaving.wifiGoes') }}</li>
            <li>{{ t('leaving.addressGoes') }}</li>
            <li>{{ t('leaving.startAfter') }}</li>
          </ul>
          <p class="error" v-if="error">{{ error }}</p>
          <HoldButton :label="t('leaving.holdToErase')" :busy="going" @done="go" />
          <p class="sov-foot">{{ t('leaving.needsPasscode') }}</p>
          <p class="sov-foot"><Words k="leaving.backUpFirst"><template #button><button class="sov-link" :class="{ busy: backingUp }" @click="backUp">{{ t('leaving.backUpFirstButton') }}</button></template></Words></p>
        </div>
      </template>
      <div class="sheet-body sov-going" v-else>
        <h2 class="display">{{ t('leaving.starting') }}</h2>
        <p class="sheet-lede">{{ t('leaving.startingLede') }}</p>
        <div class="sov-bar"><i></i></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sov-means { list-style: none; margin: 12px 0 14px; padding: 0; }
.sov-means li { font-size: 15px; line-height: 1.45; color: var(--ink-2); padding: 9px 0 9px 22px; position: relative; }
.sov-means li + li { border-top: 1px solid var(--edge); }
.sov-means li::before { content: ''; position: absolute; left: 2px; top: 16px; width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
.sov-means li.hard { color: var(--ink); }
.sov-means li.hard::before { background: var(--danger); }
.sov-foot { text-align: center; margin: 10px 0 0; font-size: 13.5px; color: var(--muted); }
.sov-link { background: none; border: 0; padding: 0; font: inherit; font-weight: 500; color: var(--lamp-text); cursor: pointer; }
.sov-going { padding-top: 8px; }
.sov-bar { height: 6px; border-radius: 999px; background: var(--surface-hi); overflow: hidden; margin-top: 18px; }
.sov-bar i { display: block; width: 30%; height: 100%; border-radius: 999px; background: var(--lamp); animation: sov-slide 1.6s ease-in-out infinite; }
@keyframes sov-slide { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) { .sov-bar i { animation: none; margin-left: 35%; } }
</style>
