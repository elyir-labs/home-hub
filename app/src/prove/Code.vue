<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { addSwitch, startPair, getPair, stopPair, qrUrl } from '../api'
import { codeReader, phoneOpens, readPicture, type Reader } from '../scan'
import { store } from '../store'
import Icon from '../Icon.vue'
import { asThing, codeKind, everyDevice, whatArrived, BY_CODE, type Act, type Caught, type Shared, type Stopped, type Working } from '../adding'
import { switchStopped, switchWaiting } from '../addingSwitch'
import { t } from '../words'
import Words from '../words/Words.vue'

/*
 * READ ITS CODE. Beat two for anything whose proof is printed on it.
 *
 * Two things arrive that way and they are not the same job. A MATTER thing has its code where you can
 * read it, in the box or on the case, and the code is short enough to type. A SWITCH has 32 characters
 * of hex on its back, which nobody can type and a camera must read -- so that half is a camera, and
 * a wall panel has not got one.
 *
 * THE WALL SHOWS, THE PHONE SCANS. Which face this wears takes two answers, not one: a browser saying
 * it has a camera is not enough, because a panel on a Pi will happily claim one and then draw a
 * viewfinder nobody can lift off the wall. So it must ALSO be something you can pick up -- a
 * hand-sized screen, or a phone that got here by scanning the wall's code, which is proof on its own.
 *
 * What it must never do is offer to type the switch's code. A fallback nobody can complete is not one.
 *
 * A PHONE WHOSE CAMERA SAYS NO TAKES ONE PICTURE. Refused, switched off for the app, or a page a
 * browser gives no camera to: the phone still lets a page ask for a single photograph, so the code
 * is read from that. It is never shown the wall's face (design/camera-refused/, C with A's line).
 *
 * A CODE FROM GOOGLE HOME is the Matter half again, for something already set up there: Google Home's own
 * menu makes the code, and these steps say where it is (design/nest/, B with C's row).
 *
 * design/adding/Proving.dc.html, and design/puck/Scan.dc.html before it.
 */
const props = defineProps<{ on?: string | null }>()
const emit = defineEmits<{ working: [Working], caught: [Caught], wrong: [string, boolean?, Stopped?], acts: [Act[]], proof: [string, string?], head: [string] }>()
const shared = props.on === 'nest' || props.on === 'google' ? props.on as Shared : null
const matter = props.on === 'matter' || !!shared

/* ---- the Matter half: a code short enough to be read out and typed ---- */
const typed = ref(''), error = ref(''), joining = ref(false)
const before = everyDevice()
let poll: number | undefined
async function addTyped() {
  if (!typed.value.trim()) { error.value = shared ? t('adding.sharedCodeNeeded') : t('adding.codeNeeded'); return }
  error.value = ''
  emit('working', { text: t('adding.addingIt'), how_long: t('adding.upToMinuteWifi') })
  try {
    const p = await startPair('matter', typed.value.trim(), !!shared)
    joining.value = true
    if (p.state === 'failed') return emit('wrong', p.text ?? t('adding.codeNotUsable'), true)
    watchIt()
  } catch (e: any) { emit('wrong', e.message, true) }
}
function watchIt() { clearTimeout(poll); poll = window.setTimeout(async () => {
  let p; try { p = await getPair() } catch { return watchIt() }
  if (p.state === 'done') return void arrived()
  if (p.state === 'later') { joining.value = false; return emit('wrong', p.text ?? '', false, { later: true }) }
  if (p.state === 'failed' || p.state === 'closed') { joining.value = false; return emit('wrong', p.text ?? t('adding.notAdded'), true) }
  watchIt()
}, 1500) }
async function arrived() { clearTimeout(poll); joining.value = false; emit('caught', await whatArrived(before)) }

/* ---- the switch half: a camera, or the phone that has one ---- */
const canScan = ref(false), live = ref(false), missed = ref(false), reading = ref(false)
let read: Reader | null = null
const handheld = matchMedia('(max-width: 860px)').matches || new URLSearchParams(location.search).get('add') === 'switch'
async function ableToScan() {
  if (matter || !handheld) return false
  read = await codeReader()
  live.value = !!read
  return live.value
}
function again() { missed.value = false; canScan.value = true; look() }
async function pictured(e: Event) {
  const input = e.target as HTMLInputElement, picture = input.files?.[0]
  input.value = ''
  if (!picture) return
  reading.value = true
  const code = await readPicture(picture)
  reading.value = false
  if (code) return void letIn(code)
  missed.value = true
}
const handoff = computed(() => phoneOpens(store.me?.address))

const video = ref<HTMLVideoElement | null>(null)
let stream: MediaStream | null = null
let hunting = 0
async function look() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
    if (video.value) { video.value.srcObject = stream; await video.value.play() }
    hunt()
  } catch {
    /* a refused camera is not a failure of the house: it is a choice, and the way through it is the
       other half of this screen -- somebody else's phone, or the switch blinking on the wall. */
    canScan.value = false
  }
}
function hunt() {
  hunting = window.setTimeout(async () => {
    if (!video.value || !read) return
    try {
      const code = await read(video.value)
      if (code) return void letIn(code)
    } catch {}
    hunt()
  }, 250)
}
/* What was read decides where it goes (adding.ts, codeKind). A switch that joins by itself is not
   waited on the way a bridge's is: the house is told to expect it, and the switch comes when it has
   power. One with an older code cannot do that, and goes back to being tapped. */
async function byItself(code: string) {
  try {
    const p = await startPair('zwave', code)
    if (p.state === 'tap') return emit('proof', 'tap')
    if (p.state === 'failed') return emit('wrong', p.text ?? t('adding.codeNotUsable'), true)
    emit('working', { text: t('adding.addingIt'), how_long: BY_CODE.wait })
    joining.value = true
    watchIt()
  } catch (e: any) { emit('wrong', e.message, true) }
}
async function overWifi(code: string) {
  emit('working', { text: t('adding.addingIt'), how_long: t('adding.upToMinuteWifi') })
  try {
    const p = await startPair('matter', code)
    joining.value = true
    if (p.state === 'failed') return emit('wrong', p.text ?? t('adding.codeNotUsable'), true)
    watchIt()
  } catch (e: any) { emit('wrong', e.message, true) }
}
async function letIn(code: string) {
  stop()
  const kind = codeKind(code)
  if (kind === 'itself') return void byItself(code)
  if (kind === 'wifi') return void overWifi(code)
  emit('working', switchWaiting())
  try {
    const r = await addSwitch(code)
    if (r.state === 'failed') return emit('wrong', r.text ?? t('adding.codeNotUsable'), true, switchStopped(r))
    emit('caught', { device_id: r.device_id, name: r.name, switch: r.setup ? r.switch : undefined, what: asThing(r.text) || t('adding.switchWhat') })
  } catch (e: any) { emit('wrong', e.message, true) }
}
function stop() { clearTimeout(hunting); stream?.getTracks().forEach(t => t.stop()); stream = null }

const noCode = { label: t('adding.noCodeOnIt'), run: () => { stop(); emit('proof', 'tap') } }
watch([canScan, typed], () => {
  if (matter) emit('acts', [{ label: t('adding.addIt'), primary: true, run: addTyped }])
  else emit('acts', [noCode])
}, { immediate: true })

onMounted(async () => { if (shared) emit('head', t('adding.sharedHead')); canScan.value = await ableToScan(); if (canScan.value) look() })
/* Walking out on a Matter thing half way in shuts the door behind you: the hub is left listening
   otherwise, and the next person to add something finds a door they did not open. */
onUnmounted(() => { stop(); clearTimeout(poll); if (joining.value) stopPair().catch(() => {}) })
</script>

<template>
  <!-- a code from Google Home, for something already set up there -->
  <template v-if="shared">
    <p class="flow-desc">{{ shared === 'nest' ? t('adding.sharedStaysNest') : t('adding.sharedStays') }}</p>
    <div class="flow-desc"><ol>
      <li>{{ shared === 'nest' ? t('adding.sharedStepOpenNest') : t('adding.sharedStepOpen') }}</li>
      <li><Words k="adding.sharedStepSettings"><template #settings><b>{{ t('adding.googleSettings') }}</b></template><template #linked><b>{{ t('adding.googleLinked') }}</b></template></Words></li>
      <li><Words k="adding.sharedStepCode"><template #link><b>{{ t('adding.googleLinkApps') }}</b></template><template #pairing><b>{{ t('adding.googleUseCode') }}</b></template></Words></li>
      <li>{{ t('adding.sharedStepType') }}</li>
    </ol></div>
    <label class="field">
      <span class="field-label">{{ t('adding.sharedLabel') }}</span>
      <input class="input" v-model="typed" :placeholder="t('adding.matterPlaceholder')" autocomplete="off" inputmode="numeric" spellcheck="false" @keydown.enter="addTyped" />
    </label>
    <p class="error" v-if="error">{{ error }}</p>
    <p class="shared-else" v-if="shared === 'nest'"><b>{{ t('adding.sharedNotOffered') }}</b> {{ t('adding.sharedNotOfferedNest') }} <button type="button" class="linkish" @click="emit('proof', 'signin', 'brand:nest')">{{ t('adding.sharedUseAccount') }}</button></p>
    <p class="field-hint" v-else>{{ t('adding.sharedNotThere') }}</p>
  </template>

  <!-- Matter: the code is on the box, and it is short -->
  <template v-else-if="matter">
    <p class="flow-desc">{{ t('adding.matterLede') }}</p>
    <label class="field">
      <span class="field-label">{{ t('adding.matterLabel') }}</span>
      <input class="input" v-model="typed" :placeholder="t('adding.matterPlaceholder')" autocomplete="off" autocapitalize="characters" spellcheck="false" @keydown.enter="addTyped" />
    </label>
    <p class="error" v-if="error">{{ error }}</p>
    <p class="shared-else"><b>{{ t('adding.thermostatCode') }}</b> {{ t('adding.thermostatCodeSub') }}</p>
  </template>

  <!-- a switch, on something you can hold -->
  <template v-else-if="canScan">
    <p class="flow-desc">{{ BY_CODE.point }}</p>
    <div class="finder">
      <video ref="video" class="finder-feed" playsinline muted></video>
      <svg class="finder-frame" viewBox="0 0 100 100" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
        <path d="M22 34v-8a4 4 0 0 1 4-4h8" /><path d="M66 22h8a4 4 0 0 1 4 4v8" />
        <path d="M22 66v8a4 4 0 0 0 4 4h8" /><path d="M78 66v8a4 4 0 0 1-4 4h-8" />
      </svg>
    </div>
    <p class="sheet-status"><span class="pulse-dot"></span> {{ t('adding.codeLooking') }}</p>
  </template>

  <!-- a switch, on a phone whose camera says no: one picture will do -->
  <template v-else-if="handheld">
    <p class="flow-desc">{{ t('adding.pictureLede') }}</p>
    <div class="handoff code-picture">
      <span class="bridge-icon"><Icon name="camera" :size="20" /></span>
      <template v-if="missed">
        <div class="code-picture-missed">{{ t('adding.pictureMissed') }}</div>
        <p class="bridge-sub">{{ t('adding.pictureMissedSub') }}</p>
      </template>
      <template v-else>
        <div class="bridge-name">{{ t('adding.pictureTake') }}</div>
        <p class="bridge-sub">{{ t('adding.pictureTakeSub') }}</p>
      </template>
      <label class="button" :class="{ busy: reading }">
        {{ missed ? t('adding.pictureAgain') : t('adding.pictureButton') }}
        <input type="file" accept="image/*" capture="environment" hidden @change="pictured" />
      </label>
      <p class="code-picture-quiet" v-if="live"><Words k="adding.pictureAllow"><template #retry><button type="button" @click="again">{{ t('adding.pictureAllowRetry') }}</button></template></Words></p>
    </div>
  </template>

  <!-- a switch, on the wall: it cannot hold a camera, so it hands the job over -->
  <template v-else>
    <p class="flow-desc">{{ t('adding.wallLede') }}</p>
    <div class="handoff">
      <div class="handoff-qr"><img :src="qrUrl(handoff)" :alt="t('adding.handoffAlt')" width="168" height="168" /></div>
      <div class="handoff-text">
        <div class="bridge-name">{{ t('adding.handoffHead') }}</div>
        <p class="bridge-sub">{{ t('adding.handoffSub') }}</p>
        <p class="bridge-sub"><Words k="adding.handoffAlready"><template #path><b>{{ t('adding.handoffPath') }}</b></template></Words></p>
      </div>
    </div>
  </template>
</template>
