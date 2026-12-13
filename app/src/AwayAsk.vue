<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * The first time somebody picks Anywhere for a phone, away from home isn't on yet: this says so under that phone,
 * with the price, and finishes on a phone (design/one-address/, B). The house takes its hidden name as this opens,
 * so the code can carry a payment page for it; Not now gives the name back. Once our service carries the house,
 * the phone that was picked is set to Anywhere and this goes.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { claimAddress, forgetAddress, getAddress, payLink, qrUrl, type AddressState } from './api'
import { browserFor, finishBy, price } from './address'
import { shell } from './inapp'

const props = defineProps<{ state: AddressState; name: string }>()
const emit = defineEmits<{ on: []; cancel: [] }>()

const how = computed(() => finishBy(props.state.offer, shell))
const cost = computed(() => price(props.state.offer))
const pay = ref<string | null>(null)
const error = ref('')
let poll: number | undefined

function openPay() { if (pay.value) window.open(pay.value, '_blank', 'noopener') }

onMounted(async () => {
  try {
    const a = props.state.house ? props.state : await claimAddress()
    pay.value = a.pay ?? (how.value === 'hand' ? null : await payLink())
    if (how.value === 'browser') openPay()
  } catch (e: any) { error.value = e.message }
  poll = window.setInterval(async () => {
    try { if ((await getAddress()).carried) { clearInterval(poll); emit('on') } } catch { /* asked again in a moment */ }
  }, 3000)
})
onUnmounted(() => clearInterval(poll))

async function notNow() {
  clearInterval(poll)
  try { const a = await getAddress(); if (a.house && !a.carried) await forgetAddress() } catch { /* the service lets an unpaid name go by itself */ }
  emit('cancel')
}
</script>

<template>
  <div class="away-ask" role="group" aria-label="Away from home">
    <div class="away-ask-text">
      <p class="away-ask-t">Away from home isn&rsquo;t on for this house yet.</p>
      <p class="away-ask-s" v-if="how === 'hand'">We are turning it on for this house. Until then, {{ name }} works at home.</p>
      <p class="away-ask-s" v-else-if="how === 'browser' && shell">{{ cost ? `${cost.amount} ${cost.rest}` : 'It' }}, from an Elyir account, stop any time. Paying opens in {{ browserFor(shell) }}. Until then, {{ name }} works at home.</p>
      <p class="away-ask-s" v-else>{{ cost ? `${cost.amount} ${cost.rest}` : 'It' }}, from an Elyir account, stop any time. Point a phone&rsquo;s camera here to turn it on: paying happens there, never on this screen. Until then, {{ name }} works at home.</p>
      <p class="away-ask-s error" v-if="error">{{ error }}</p>
      <div class="away-ask-acts">
        <button class="button small" v-if="how === 'browser' && shell" @click="openPay">Continue in {{ browserFor(shell) }}</button>
        <button class="button small ghost" @click="notNow">Not now</button>
      </div>
    </div>
    <div class="away-ask-qr" v-if="how === 'code' && pay"><img :src="qrUrl(pay)" alt="A code a phone's camera opens the payment page from" width="132" height="132" /></div>
  </div>
</template>

<style scoped>
.away-ask { display: grid; grid-template-columns: 1fr auto; gap: 20px; align-items: start; margin: 4px 0 6px; padding: 18px 20px;
  border-radius: var(--r-md); background: rgba(var(--lamp-rgb), .08); border: 1px solid rgba(var(--lamp-rgb), .3); }
.away-ask-t { margin: 0; font-size: 17px; line-height: 24px; }
.away-ask-s { margin: 6px 0 0; font-size: 14px; line-height: 20px; color: var(--ink-2); }
.away-ask-acts { display: flex; gap: 10px; margin-top: 14px; flex-wrap: wrap; }
.away-ask-qr { padding: 10px; border-radius: 14px; background: #fff; line-height: 0; }
@media (max-width: 560px) { .away-ask { grid-template-columns: 1fr; } .away-ask-qr { justify-self: start; } }
</style>
