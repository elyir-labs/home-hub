<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * Setting up a new hub from the phone beside it (design/app-setup/, A, decided 18 December 2026): found by itself,
 * the code on its label read (LabelA), the house's Wi-Fi chosen from what the hub hears (WifiList, WifiPassword) and
 * tried while the phone stays on its own (WifiWrong, WifiOn). A hub on a cable skips the Wi-Fi (OnCable); one that
 * isn't found is reached through its own Wi-Fi instead, joined from here (NotFound). The talking is nearby.ts's.
 */
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { HubLink, four, looker, newHubs, plain, readLabel, type Bridge, type Found, type Label, type Looking, type Said } from './nearby'
import { codeReader } from '../../src/scan'
import { t } from './words'

const props = defineProps<{ bridge: Bridge; looking: Looking; hub?: Found | null }>()
const emit = defineEmits<{ done: []; whole: [] }>()

type Step = 'looking' | 'found' | 'cable' | 'label' | 'type' | 'proving' | 'wifi' | 'other' | 'password' | 'trying' | 'failed' | 'on' | 'notfound'
const step = ref<Step>('looking')
const hub = ref<Found | null>(props.hub ?? null)
const own = ref(false)
const error = ref('')
const typed = ref('')
const networks = ref<{ ssid: string; signal?: string; secure?: boolean }[] | null>(null)
const ssid = ref(''), password = ref(''), shown = ref(false)
const failed = reactive({ why: '', said: '' })
const at = ref('')
let link: HubLink | null = null
const look = looker(props.bridge, props.looking)

const bars = (s?: string) => ({ strong: 4, ok: 3, faint: 1 } as Record<string, number>)[s ?? ''] ?? 2

let waitFor: number | undefined
watch(step, s => { if (s !== 'found' && s !== 'cable') emit('whole') })
onMounted(() => {
  if (hub.value) { step.value = hub.value.via === 'wifi' ? 'cable' : 'found'; return }
  look.start()
  waitFor = window.setInterval(() => {
    if (step.value !== 'looking') return
    const first = newHubs(props.looking.found)[0]
    if (first) { hub.value = first; step.value = first.via === 'wifi' ? 'cable' : 'found' }
    else if (props.looking.denied || props.looking.off || Date.now() - props.looking.since > 20000) step.value = 'notfound'
  }, 400)
})
onUnmounted(() => { clearInterval(waitFor); stopCamera(); link?.close(); look.stop() })

/* ---- the label ---- */
const video = ref<HTMLVideoElement | null>(null)
const camera = ref<'on' | 'none' | 'off'>('off')
let stream: MediaStream | null = null, reading = 0

async function startCamera() {
  const read = await codeReader()
  if (!read) { camera.value = 'none'; return }
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }) }
  catch { camera.value = 'none'; return }
  camera.value = 'on'
  await nextTick()
  if (!video.value) return
  video.value.srcObject = stream
  await video.value.play().catch(() => {})
  const tick = async () => {
    if (step.value !== 'label' || !video.value) return
    const text = await read(video.value).catch(() => null)
    const label = text ? readLabel(text) : null
    if (label) return took(label)
    reading = window.setTimeout(tick, 250)
  }
  tick()
}
function stopCamera() { clearTimeout(reading); stream?.getTracks().forEach(t => t.stop()); stream = null; camera.value = 'off' }

function toLabel(viaOwnWifi = false) {
  own.value = viaOwnWifi; error.value = ''
  step.value = 'label'
  startCamera()
}

function typedLabel() {
  const label = readLabel(typed.value)
  if (label) took(label)
}

async function took(label: Label) {
  stopCamera()
  if (own.value) return joinOwn(label)
  if (label.name && hub.value && four(label.name) !== four(hub.value.name)) {
    error.value = t('setup.otherHub', { name: label.name }); step.value = 'label'; return startCamera()
  }
  await prove(label.code)
}

async function prove(code: string) {
  if (!hub.value) return
  step.value = 'proving'; error.value = ''
  try {
    if (!link) {
      link = new HubLink(props.bridge, hub.value.id)
      link.said = heard
      link.closed = () => { if (step.value !== 'on') { error.value = t('setup.lost'); link = null } }
      await link.open()
    }
    const said = await link.prove(code)
    if (said === 'ready') return scan()
    error.value = said === 'code' ? t('setup.wrongCode') : said === 'rest' ? t('setup.resting') : t('setup.lost')
  } catch { error.value = t('setup.lost'); link?.close(); link = null }
  step.value = 'type'
}

/* ---- the Wi-Fi ---- */
async function scan() {
  step.value = 'wifi'; networks.value = null
  try {
    const r = await link!.ask({ t: 'scan' }, 40000)
    networks.value = (r.list ?? []).filter((n: any) => n?.ssid)
  } catch { error.value = t('setup.lost'); networks.value = [] }
}

function choose(name: string, secure = true) {
  ssid.value = name; password.value = ''; shown.value = false; error.value = ''
  if (secure) step.value = 'password'
  else join()
}

async function join() {
  step.value = 'trying'; error.value = ''
  try {
    const r = await link!.ask({ t: 'join', ssid: ssid.value, password: password.value })
    if (r.t !== 'trying') heard(r)
  } catch { error.value = t('setup.lost'); step.value = 'failed'; failed.why = 'lost' }
}

function heard(m: Said) {
  if (m.t === 'on') { at.value = m.name || 'hub'; step.value = 'on'; return }
  if (m.t === 'no-join') { failed.why = m.why; failed.said = m.said ?? ''; step.value = 'failed' }
}

const failedSays = computed(() => {
  if (failed.why === 'password') return t('setup.wrongPassword', { ssid: ssid.value })
  if (failed.why === 'refused') return t('setup.refused', { said: failed.said })
  if (failed.why === 'lost') return t('setup.lost')
  return t('setup.unreachable', { ssid: ssid.value })
})

/* ---- the last step, and the other ways in ---- */
function carryOn() {
  window.open(hub.value?.via === 'wifi' ? `http://${hub.value.host}:${hub.value.port}/` : `http://${at.value}.local/`, '_blank')
  emit('done')
}

function joinOwn(label: Label) {
  if (!label.name) { error.value = t('setup.ownWifiNoName'); step.value = 'notfound'; return }
  const off = props.bridge.on<{ joined?: boolean; denied?: boolean; error?: string }>('houses:nearby-wifi', r => {
    off()
    if (r.joined) { window.open('http://10.42.0.1/', '_blank'); emit('done') }
    else { error.value = t('setup.ownWifiRefused'); step.value = 'notfound' }
  })
  props.bridge.post({ type: 'nearby:join-wifi', ssid: label.name, password: label.code })
}

function lookAgain() {
  error.value = ''; hub.value = null; step.value = 'looking'
  look.stop(); look.start()
}

function back() {
  error.value = ''
  stopCamera()
  if (['label', 'type', 'notfound', 'found', 'cable', 'looking'].includes(step.value)) return emit('done')
  if (step.value === 'password' || step.value === 'other') { step.value = 'wifi'; return }
  if (step.value === 'failed') { step.value = 'password'; return }
}

const typedCells = computed(() => [...plain(typed.value).slice(0, 8).padEnd(8, ' ')])
</script>

<template>
  <div class="hs-field" v-if="step !== 'found' && step !== 'cable'"></div>

  <!-- Found / OnCable: a sheet over the app, so what was behind it is still where it was -->
  <div class="hs-tray-back" v-if="step === 'found' || step === 'cable'" @click.self="emit('done')">
    <section class="hs-tray" role="dialog" :aria-label="step === 'found' ? t('setup.foundTitle') : t('setup.cableTitle')">
      <span class="hs-glow"><svg width="50" height="50" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M4 11l8-6 8 6v8a1 1 0 01-1 1H5a1 1 0 01-1-1z" /><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none" /></svg></span>
      <h1 class="hs-title hs-center">{{ step === 'found' ? t('setup.foundTitle') : t('setup.cableTitle') }}</h1>
      <p class="hs-lede hs-center">{{ step === 'found' ? t('setup.foundLede') : t('setup.cableLede') }}</p>
      <p class="hs-small hs-center" v-if="step === 'found' && hub"><i class="hs-pulse"></i>{{ t('setup.foundName', { name: 'Elyir ' + hub.name }) }}</p>
      <div class="hs-actions hs-stack">
        <button class="hs-btn wide" @click="step === 'found' ? toLabel() : carryOn()">{{ t('setup.setUp') }}</button>
        <button class="hs-btn wide bare" @click="emit('done')">{{ t('setup.notNow') }}</button>
      </div>
    </section>
  </div>

  <!-- LabelA: the camera reads the code on the hub -->
  <main class="hs-page hs-camera" v-else-if="step === 'label'">
    <video ref="video" class="hs-video" playsinline muted v-show="camera === 'on'"></video>
    <button class="hs-back on-camera" @click="back"><svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2L2 8l6 6" /></svg> {{ t('setup.back') }}</button>
    <h1 class="hs-title hs-center">{{ t('setup.labelTitle') }}</h1>
    <p class="hs-lede hs-center">{{ t('setup.labelLede') }}</p>
    <div class="hs-aim" aria-hidden="true"></div>
    <section class="hs-tray low">
      <p class="hs-error" v-if="error">{{ error }}</p>
      <p class="hs-small hs-center" v-else-if="camera === 'none'">{{ t('setup.noCamera') }}</p>
      <p class="hs-small hs-center" v-else>{{ t('setup.labelWhy') }}</p>
      <button class="hs-btn ghost wide" @click="stopCamera(); step = 'type'">{{ t('setup.labelType') }}</button>
    </section>
  </main>

  <main class="hs-page" v-else>
    <button class="hs-back" @click="back" v-if="!['proving', 'trying', 'on'].includes(step)"><svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2L2 8l6 6" /></svg> {{ t('setup.back') }}</button>

    <template v-if="step === 'looking'">
      <div class="hs-doors"><p class="hs-asking"><i></i>{{ t('setup.looking') }}</p></div>
    </template>

    <template v-else-if="step === 'type' || step === 'proving'">
      <h1 class="hs-title">{{ t('setup.typeTitle') }}</h1>
      <p class="hs-lede">{{ t('setup.typeLede') }}</p>
      <label class="hs-code">
        <template v-for="(c, i) in typedCells" :key="i"><i :class="{ next: i === plain(typed).length }">{{ c }}</i><i class="gap" v-if="i === 3"></i></template>
        <input v-model="typed" maxlength="11" autocapitalize="characters" spellcheck="false" autocomplete="off" :aria-label="t('setup.typeLabel')" @keyup.enter="typedLabel" />
      </label>
      <p class="hs-asking" v-if="step === 'proving'"><i></i>{{ t('setup.proving') }}</p>
      <p class="hs-error" v-if="error">{{ error }}</p>
      <div class="hs-actions"><button class="hs-btn wide" :disabled="step === 'proving' || plain(typed).length !== 8" @click="typedLabel">{{ t('setup.carryOn') }}</button></div>
    </template>

    <template v-else-if="step === 'wifi'">
      <h1 class="hs-title">{{ t('setup.wifiTitle') }}</h1>
      <p class="hs-lede">{{ t('setup.wifiLede') }}</p>
      <p class="hs-asking" v-if="!networks"><i></i>{{ t('setup.wifiListening') }}</p>
      <ul class="hs-nets" v-else>
        <li v-for="n in networks" :key="n.ssid"><button @click="choose(n.ssid, n.secure !== false)">
          <span>{{ n.ssid }}</span>
          <span class="hs-bars" aria-hidden="true"><i v-for="b in 4" :key="b" :class="{ off: b > bars(n.signal) }" :style="{ height: 4 + 3 * b + 'px' }"></i></span>
          <span class="hs-chev">›</span></button></li>
        <li><button @click="ssid = ''; step = 'other'"><span class="hs-quiet">{{ t('setup.wifiOther') }}</span><span></span><span class="hs-chev">›</span></button></li>
      </ul>
      <p class="hs-error" v-if="error">{{ error }}</p>
      <p class="hs-small">{{ t('setup.wifiFar') }}</p>
    </template>

    <template v-else-if="step === 'other'">
      <h1 class="hs-title">{{ t('setup.wifiTitle') }}</h1>
      <input class="hs-field-input hs-gap" v-model="ssid" maxlength="32" :aria-label="t('setup.wifiOtherLabel')" :placeholder="t('setup.wifiOtherLabel')" autocapitalize="off" spellcheck="false" @keyup.enter="ssid.trim() && choose(ssid.trim())" />
      <div class="hs-actions"><button class="hs-btn wide" :disabled="!ssid.trim()" @click="choose(ssid.trim())">{{ t('setup.carryOn') }}</button></div>
    </template>

    <template v-else-if="step === 'password' || step === 'failed'">
      <h1 class="hs-title">{{ t('setup.wifiTitle') }}</h1>
      <div class="hs-chosen"><span>{{ ssid }}</span><span class="hs-on"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span></div>
      <p class="hs-said" v-if="step === 'failed'">{{ failedSays }}</p>
      <p class="hs-cap">{{ t('setup.passwordCap', { ssid }) }}</p>
      <div class="hs-secret">
        <input class="hs-field-input" v-model="password" :type="shown ? 'text' : 'password'" autocomplete="off" autocapitalize="off" spellcheck="false" :aria-label="t('setup.passwordCap', { ssid })" @keyup.enter="password && join()" />
        <button class="hs-reveal" @click="shown = !shown">{{ shown ? t('setup.hide') : t('setup.show') }}</button>
      </div>
      <button class="hs-btn wide hs-gap" :disabled="!password" @click="join">{{ step === 'failed' ? t('setup.tryAgain') : t('setup.join') }}</button>
      <p class="hs-small">{{ step === 'failed' ? t('setup.holding') : t('setup.passwordNote') }}</p>
    </template>

    <template v-else-if="step === 'trying'">
      <div class="hs-doors"><p class="hs-asking"><i></i>{{ t('setup.trying', { ssid }) }}</p></div>
    </template>

    <template v-else-if="step === 'on'">
      <div class="hs-doors">
        <span class="hs-mark done hs-round"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
        <h1 class="hs-title">{{ t('setup.onTitle', { ssid }) }}</h1>
        <p class="hs-lede">{{ t('setup.onLede') }}</p>
      </div>
      <div class="hs-actions hs-stack">
        <button class="hs-btn wide" @click="carryOn">{{ t('setup.carryOn') }}</button>
        <p class="hs-small hs-center">{{ t('setup.onNote') }}</p>
      </div>
    </template>

    <template v-else-if="step === 'notfound'">
      <h1 class="hs-title">{{ t('setup.notFoundTitle') }}</h1>
      <p class="hs-lede" v-if="looking.off">{{ t('setup.bluetoothOff') }}</p>
      <p class="hs-lede" v-else-if="looking.denied">{{ t('setup.bluetoothDenied') }}</p>
      <ol class="hs-steps">
        <li><span class="n">1</span><span><b>{{ t('setup.plugged') }}</b><span class="s">{{ t('setup.pluggedSub') }}</span></span></li>
        <li><span class="n">2</span><span><b>{{ t('setup.near') }}</b><span class="s">{{ t('setup.nearSub') }}</span></span></li>
        <li><span class="n">3</span><span><b>{{ t('setup.bluetooth') }}</b><span class="s">{{ t('setup.bluetoothSub') }}</span></span></li>
      </ol>
      <p class="hs-cap">{{ t('setup.or') }}</p>
      <button class="hs-near hs-near-row" @click="toLabel(true)">
        <span class="hs-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 9a14 14 0 0119 0M5.5 12.5a9.5 9.5 0 0113 0M8.6 16a5 5 0 016.8 0" /><circle cx="12" cy="19.3" r="1.1" fill="currentColor" stroke="none" /></svg></span>
        <span class="hs-near-words"><span class="hs-near-t">{{ t('setup.ownWifi') }}</span><span class="hs-near-s">{{ t('setup.ownWifiSub') }}</span></span>
        <span class="hs-chev">›</span>
      </button>
      <p class="hs-error" v-if="error">{{ error }}</p>
      <div class="hs-actions"><button class="hs-btn ghost wide" @click="lookAgain">{{ t('setup.lookAgain') }}</button></div>
    </template>
  </main>
</template>
