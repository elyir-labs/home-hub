<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * From outside, too? The last step of setup, and the only optional one (design/address/, C, worded
 * Plain). The house is complete without it; this is the one place it is offered, because a house that
 * has its address before the first phone joins never has to move a phone to it later.
 *
 * Three moments on one page. Asking: the address, filled in from what the house was just called, checked
 * as it is typed, with the price in the open and what stopping does. Then, once it is taken, either
 * the wall shows a code and a phone pays -- never the wall, which is shared and no place to type a card --
 * or, on the maker's own hub before payments exist, the house simply waits to be turned on. Either way
 * the step moves on by itself, and Not now is the same size as the button beside it at every moment.
 */
import { computed, onUnmounted, ref, watch } from 'vue'
import { claimAddress, getAddress, lookAddress, payLink, qrUrl, type AddressState, type NameLook } from './api'
import { browserFor, cleanName, price, takeWords, verdict, ZONE } from './address'
import { shell } from './inapp'
import Icon from './Icon.vue'
import { t } from './words'
import Words from './words/Words.vue'

const props = defineProps<{ state: AddressState }>()
const emit = defineEmits<{ done: [] }>()

const typed = ref(props.state.guess)
const look = ref<NameLook | null>(null)
const suggestions = ref<string[]>([])
const moment = ref<'ask' | 'phone' | 'browser' | 'waiting'>('ask')
const house = ref('')
const busy = ref(false), error = ref('')
const said = computed(() => verdict(look.value, typed.value))
const cost = computed(() => price(props.state.offer))
const free = computed(() => said.value.tone === 'ok')
const pay = ref<string | null>(null)

let timer: number | undefined
watch(typed, t => {
  clearTimeout(timer)
  const name = cleanName(t)
  if (!name) { look.value = null; suggestions.value = []; return }
  timer = window.setTimeout(async () => {
    try {
      const l = await lookAddress(name)
      if (cleanName(typed.value) !== name) return       // they kept typing; this answer is for a name nobody wants now
      look.value = l; suggestions.value = l.free ? [] : (l.suggestions ?? [])
    } catch (e: any) { error.value = e.message }
  }, 350)
}, { immediate: true })

let poll: number | undefined
async function take() {
  if (!free.value || busy.value) return
  busy.value = true; error.value = ''
  try {
    const a = await claimAddress(cleanName(typed.value))
    house.value = a.house ?? ''
    pay.value = a.pay ?? null
    moment.value = !props.state.offer.pay ? 'waiting' : shell ? 'browser' : 'phone'
    if (moment.value === 'browser') openPay()
    poll = window.setInterval(async () => {
      if (props.state.offer.pay && !pay.value) { try { pay.value = await payLink(); if (moment.value === 'browser') openPay() } catch {} }
      try { if ((await getAddress()).carried) { clearInterval(poll); emit('done') } } catch {}
    }, 3000)
  } catch (e: any) {
    if (e.suggestions) { look.value = { name: cleanName(typed.value), free: false, why: 'taken', suggestions: e.suggestions }; suggestions.value = e.suggestions }
    else error.value = e.message
  }
  busy.value = false
}
function pick(s: string) { typed.value = s }
// The store app opens this in the system browser (docs/apps.md): paying never happens inside it.
function openPay() { if (pay.value) window.open(pay.value, '_blank', 'noopener') }
onUnmounted(() => { clearTimeout(timer); clearInterval(poll) })
</script>

<template>
  <section class="setup-page address-step" v-if="moment === 'ask'">
    <p class="setup-step">{{ t('address.optional') }}</p>
    <h1 class="display">{{ t('address.askHead') }}</h1>
    <p class="setup-lede">{{ t('address.askLede') }}</p>
    <div class="address-form">
      <span class="field-label">{{ t('address.fieldLabel') }}</span>
      <div class="address-row">
        <label class="address-name">
          <input class="input" v-model="typed" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="40" :aria-label="t('address.fieldAria')" @keydown.enter="take" />
          <span class="address-zone">.{{ ZONE }}</span>
        </label>
        <span class="address-said" :class="said.tone" role="status"><Icon v-if="said.tone === 'ok'" name="check" :size="16" />{{ said.text }}</span>
      </div>
      <div class="address-picks" v-if="suggestions.length">
        <button v-for="s in suggestions" :key="s" class="chip-btn" @click="pick(s)"><b>{{ s }}</b><span>.{{ ZONE }}</span></button>
      </div>
      <p class="address-cost" v-if="cost"><span class="address-amount display">{{ cost.amount }}</span> {{ t('address.costRest', { rest: cost.rest }) }}</p>
      <p class="address-cost" v-else>{{ t('address.costFree') }}</p>
      <p class="address-stop">{{ t('address.stop') }}</p>
      <p class="error" v-if="error">{{ error }}</p>
      <div class="setup-actions">
        <button class="button big" :class="{ busy }" :disabled="!free" @click="take">{{ takeWords(state.offer, shell) }}<Icon v-if="shell && state.offer.pay" name="opens" :size="17" /></button>
        <button class="button ghost" @click="emit('done')">{{ t('common.notNow') }}</button>
      </div>
      <p class="address-out" v-if="shell && state.offer.pay">{{ t('address.opensPayment', { address: `${cleanName(typed)}.${ZONE}` }) }}</p>
    </div>
    <p class="setup-foot"><Words k="address.ownServer"><template #link><a href="https://github.com/elyir-labs/home-hub/blob/main/relay/README.md" target="_blank" rel="noopener">{{ t('address.useInstead') }}</a></template></Words></p>
  </section>

  <section class="setup-page address-step" v-else-if="moment === 'phone'">
    <p class="setup-step">{{ t('address.optional') }}</p>
    <h1 class="display">{{ t('address.phoneHead') }}</h1>
    <p class="setup-lede"><Words k="address.phoneLede"><template #address><b>{{ house }}.{{ ZONE }}</b></template></Words></p>
    <div class="address-pay">
      <div class="phone-qr" v-if="pay"><img :src="qrUrl(pay)" :alt="t('address.payCodeAlt')" width="132" height="132" /></div>
      <div class="address-wait">
        <p class="setup-status"><span class="pulse-dot"></span> {{ t('address.waitingPhone') }}</p>
        <button class="button ghost" @click="emit('done')">{{ t('common.notNow') }}</button>
      </div>
    </div>
  </section>

  <section class="setup-page address-step" v-else-if="moment === 'browser' && shell">
    <p class="setup-step">{{ t('address.optional') }}</p>
    <h1 class="display">{{ t('address.browserHead', { browser: browserFor(shell) }) }}</h1>
    <p class="setup-lede"><Words k="address.browserLede" :vars="{ browser: browserFor(shell) }"><template #address><b>{{ house }}.{{ ZONE }}</b></template></Words></p>
    <p class="setup-status"><span class="pulse-dot"></span> {{ t('address.waitingPayment') }}</p>
    <div class="setup-actions">
      <button class="button big" @click="openPay">{{ t('address.openAgain') }}</button>
      <button class="button ghost" @click="emit('done')">{{ t('common.notNow') }}</button>
    </div>
  </section>

  <section class="setup-page address-step" v-else>
    <p class="setup-step">{{ t('address.optional') }}</p>
    <h1 class="display">{{ t('address.nearlyHead') }}</h1>
    <p class="setup-lede"><Words k="address.nearlyLede"><template #address><b>{{ house }}.{{ ZONE }}</b></template></Words></p>
    <p class="setup-status"><span class="pulse-dot"></span> {{ t('address.turningOn') }}</p>
    <div class="setup-actions"><button class="button ghost" @click="emit('done')">{{ t('common.notNow') }}</button></div>
  </section>
</template>
