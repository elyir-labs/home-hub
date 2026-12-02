<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { startPair, getPair, pairPin, stopPair, freePair, nearbySwitches, type Pair } from '../api'
import { bridged, everyDevice, pressRadios, matterUp, tapTurns, whatArrived, FIRST_TRY, TAP, TAP_SAID, type Act, type Caught, type Working } from '../adding'
import Icon from '../Icon.vue'

/*
 * TAP IT. Beat two for a switch on the wall, whoever made it (design/other-switch/, A on both pages).
 *
 * Somebody looking at a switch cannot say how it talks to the hub, so the house tries every way it
 * has. A switch a bridge reaches is already waiting, and is offered as a row that hands over to the
 * blinking piece. Any other is tapped, and the hub listens on each of its radios in turn.
 *
 * THE SECOND SCREEN IS A DIFFERENT KIND OF LISTENING. A switch that was set up with another hub
 * ignores the first taps, and no screen can tell that apart from a switch nobody tapped. So when the
 * first try hears nothing the hub listens to free one instead, and says so before anybody taps: while
 * that sentence is up, three taps on any switch make it let go of its hub. One of this house's that
 * answers by mistake is put back by the brain when it joins again (hub/pairing.py).
 *
 * Draws its middle and nothing else.
 */
const emit = defineEmits<{ working: [Working], caught: [Caught], wrong: [string, boolean?], acts: [Act[]], proof: [string, string?], head: [string, boolean?] }>()

const turns = tapTurns(pressRadios())
const step = ref<'first' | 'again' | 'freed'>('first')
const pair = ref<Pair>({ state: 'idle' })
const pin = ref(''), error = ref('')
const freedSaid = ref('')         // the brain's own sentence when the one freed was this house's
const waiting = ref(0)            // switches a bridge can already hear
const looked = ref(false)         // ...once the bridge has been asked, so "none yet" is an answer and not a guess
const moving = ref(false)
const before = everyDevice()
let poll: number | undefined, at = 0, turned = 0, holding = false

const live = computed(() => ['listening', 'found', 'pin', 'working', 'freeing'].includes(pair.value.state))
const words = computed(() => TAP[step.value])

async function take(i: number) {
  at = i; moving.value = true; turned = Date.now()
  const t = turns[i]
  try {
    if ('free' in t) { pair.value = await freePair(); step.value = 'again' }
    else pair.value = await startPair(t.radio)
  } catch (e: any) { return emit('wrong', e.message, true) }
  moving.value = false
  watchIt()
}
function watchIt() { clearTimeout(poll); poll = window.setTimeout(refresh, 1500) }
async function refresh() {
  if (moving.value) return watchIt()
  try { pair.value = await getPair() } catch { return watchIt() }
  const s = pair.value.state
  if (s === 'done') return void arrived()
  if (s === 'found' && !holding) { holding = true; emit('working', { text: 'Adding it…', how_long: 'A few seconds while the house works out what it is.' }) }
  if (s === 'failed') return emit('wrong', pair.value.text ?? 'That did not work.', true)
  if (s === 'freed') {
    /* It let go. The same taps add it now, and nothing but the radio that freed it could hear them. */
    freedSaid.value = pair.value.ours ? pair.value.text ?? '' : ''
    step.value = 'freed'; moving.value = true
    try { pair.value = await startPair('zwave') } catch (e: any) { return emit('wrong', e.message, true) }
    moving.value = false
    return watchIt()
  }
  const next = step.value === 'first' && at + 1 < turns.length
  if (s === 'closed') return next ? void take(at + 1) : emit('wrong', pair.value.text ?? 'The house did not hear it.', true)
  if (s === 'listening' && next && Date.now() - turned > FIRST_TRY) return void take(at + 1)
  watchIt()
}

async function arrived() {
  clearTimeout(poll)
  if (!holding) emit('working', { text: 'Adding it…', how_long: 'A few seconds while the house works out what it is.' })
  const c = await whatArrived(before)
  emit('caught', c.device_id ? c : { ...c, name: pair.value.device?.name ?? undefined })
}

async function sendPin() {
  error.value = ''
  try { pair.value = await pairPin(pin.value.trim()); pin.value = '' } catch (e: any) { error.value = e.message }
}

/* One code button, never two. Where a switch can carry a code the house reads with a camera -- a
   bridge's own, or one that joins by itself -- it is that; anywhere else it is the code some things
   that talk over the Wi-Fi come with, which is short enough to type. */
const code = bridged() || pressRadios().includes('zwave') ? { label: 'I can reach the code', run: () => emit('proof', 'code', 'switch') }
  : matterUp() ? { label: 'It came with a QR code', run: () => emit('proof', 'code', 'matter') } : null
watch([pair, step], ([p]) => {
  if (p.needs === 'pin') emit('acts', [{ label: 'Continue', primary: true, run: sendPin }])
  else emit('acts', code && step.value === 'first' ? [code] : [])
}, { immediate: true, deep: true })
watch(step, s => emit('head', TAP[s].head, s === 'freed'), { immediate: true })

onMounted(async () => {
  /* a house whose only way to a switch is a bridge has nothing to tap for */
  if (!turns.length) return emit('proof', 'blink')
  take(0)
  lookNearby()
})
async function lookNearby() {
  if (!bridged()) return
  try { waiting.value = (await nearbySwitches()).waiting?.length ?? 0; looked.value = true } catch { /* the row is an extra; the taps still work */ }
}
onUnmounted(() => { clearTimeout(poll); if (live.value) stopPair().catch(() => {}) })
</script>

<template>
  <p class="flow-desc">{{ freedSaid || words.desc }}</p>

  <div class="tap-stage" aria-hidden="true">
    <svg width="130" viewBox="0 0 200 130" fill="none">
      <rect x="62" y="6" width="76" height="118" rx="10" class="tap-plate" />
      <rect x="80" y="22" width="40" height="86" rx="5" class="tap-paddle" />
      <path d="M80 65h40" class="tap-seam" />
      <circle cx="100" cy="42" r="15" class="tap-ring" /><circle cx="100" cy="42" r="23" class="tap-ring far" />
    </svg>
  </div>

  <div class="tap-said">
    <span class="press-said"><span class="pulse-dot"></span>{{ pair.state === 'found' ? pair.text : TAP_SAID }}</span>
  </div>

  <template v-if="pair.needs === 'pin'">
    <label class="field">
      <span class="field-label">The 5&#8209;digit code on its sticker</span>
      <input class="input code-input" v-model="pin" inputmode="numeric" pattern="[0-9]*" maxlength="5" autocomplete="off" @keydown.enter="sendPin" />
    </label>
    <p class="error" v-if="error">{{ error }}</p>
  </template>
  <p class="sheet-status" v-else-if="words.note">{{ words.note }}</p>

  <!-- a house with a bridge and nothing waiting: what the blinking piece has always said about a switch
       that was set up before, so the row that used to say it has not gone quiet -->
  <ul class="found tap-waiting" v-if="looked && !waiting && step === 'first'">
    <li>
      <span class="found-icon"><Icon name="switch" :size="18" /></span>
      <span class="found-text">
        <span class="found-title">No switch is waiting yet</span>
        <span class="found-kind">One that has been set up before needs its tab pulled out and pushed back</span>
      </span>
      <button class="button small" @click="lookNearby">Look again</button>
    </li>
  </ul>
  <ul class="found tap-waiting" v-else-if="waiting && step === 'first'">
    <li>
      <span class="found-icon"><Icon name="switch" :size="18" /></span>
      <span class="found-text">
        <span class="found-title">{{ waiting === 1 ? 'One switch is waiting' : `${waiting} switches are waiting` }}</span>
        <span class="found-kind">It blinks, so you can see which one</span>
      </span>
      <button class="button small" @click="emit('proof', 'blink')">Set up</button>
    </li>
  </ul>
</template>
