<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* Invite someone, from People (design/account-signin/, B, the third board): their email, what they can do, and where.
   They sign in to the Houses app with that email and the house is in their list. The same sheet changes what somebody
   already on the house can do, or takes them off it, which takes every phone they signed in on with them. */
import { computed, ref } from 'vue'
import { invite, changeMember, removeMember, EMAIL, type Member, type Place } from './elyir'
import { store, notify } from './store'
import Icon from './Icon.vue'

const props = defineProps<{ member?: Member | null }>()
const emit = defineEmits<{ close: [] }>()

const editing = computed(() => !!props.member)
const email = ref(props.member?.email ?? '')
const role = ref<'use' | 'change'>(props.member?.role === 'use' ? 'use' : props.member ? 'change' : 'use')
const place = ref<Place>(props.member?.place ?? 'home')
const busy = ref(false), error = ref(''), sure = ref(false)
const house = computed(() => store.status?.home || 'the house')
const owner = computed(() => props.member?.role === 'owner')
const ready = computed(() => EMAIL.test(email.value.trim()) && !busy.value)
const hasAddress = computed(() => !!store.me?.address)

async function send() {
  if (!ready.value) return
  busy.value = true; error.value = ''
  try {
    if (editing.value) {
      store.elyir = await changeMember(email.value, owner.value ? { place: place.value } : { role: role.value, place: place.value })
      notify('Saved.')
    } else {
      store.elyir = await invite(email.value.trim(), role.value, place.value)
      notify(`Invited ${email.value.trim()}. They sign in with that email to open ${house.value}.`)
    }
    emit('close')
  } catch (e: any) { if (!e?.canceled) error.value = e.message }
  busy.value = false
}

async function takeOff() {
  if (!props.member) return
  if (!sure.value) { sure.value = true; return }
  busy.value = true; error.value = ''
  try {
    store.elyir = await removeMember(props.member.email)
    notify(props.member.state === 'invited' ? 'The invite is canceled.' : `${props.member.email} is off the house, with their phones.`)
    emit('close')
  } catch (e: any) { if (!e?.canceled) error.value = e.message }
  busy.value = false; sure.value = false
}
</script>

<template>
  <div class="sheet-back" @click.self="busy || emit('close')">
    <div class="sheet" role="dialog" :aria-label="editing ? 'Change what they can do' : 'Invite someone'">
      <div class="sheet-head">
        <h2 class="display">{{ editing ? member!.email : 'Invite someone' }}</h2>
        <button class="round sheet-close" @click="emit('close')" aria-label="Close"><Icon name="close" :size="20" /></button>
      </div>
      <div class="sheet-body">
        <template v-if="!editing">
          <label class="inv-cap" for="inv-email">Their email</label>
          <input id="inv-email" class="inv-field" type="email" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false"
                 placeholder="name@example.com" v-model="email" @keyup.enter="send" />
        </template>

        <template v-if="!owner">
          <p class="inv-cap">What they can do</p>
          <div class="inv-choice" role="radiogroup" aria-label="What they can do">
            <button role="radio" :aria-checked="role === 'use'" @click="role = 'use'"><span class="inv-radio"></span><span><span class="inv-t">Use the house</span><span class="inv-s">Lights, music, locks: everything this phone can do.</span></span></button>
            <button role="radio" :aria-checked="role === 'change'" @click="role = 'change'"><span class="inv-radio"></span><span><span class="inv-t">Change things too</span><span class="inv-s">Add and rename, set up routines, invite others.</span></span></button>
          </div>
        </template>

        <p class="inv-cap">Where</p>
        <div class="inv-choice" role="radiogroup" aria-label="Where">
          <button role="radio" :aria-checked="place === 'home'" @click="place = 'home'"><span class="inv-radio"></span><span><span class="inv-t">At home only</span><span class="inv-s">On the house’s Wi‑Fi.</span></span></button>
          <button role="radio" :aria-checked="place === 'anywhere'" :disabled="!hasAddress" @click="place = 'anywhere'"><span class="inv-radio"></span><span><span class="inv-t">Anywhere</span><span class="inv-s">{{ hasAddress ? 'Through the house’s web address.' : 'Once the house has a web address, on The hub.' }}</span></span></button>
        </div>

        <p class="inv-say" v-if="!editing">They sign in to the Houses app with that email, and {{ house }} is on their phone. Every screen here says when they come in, and you can take them off on People.</p>
        <p class="error" v-if="error">{{ error }}</p>
        <button class="button inv-go" :class="{ busy }" :disabled="!ready" @click="send">{{ editing ? 'Save' : 'Send the invite' }}</button>
        <button class="button ghost inv-off" v-if="editing && !owner" :class="{ warn: sure }" @click="takeOff">
          {{ member!.state === 'invited' ? (sure ? 'Cancel the invite?' : 'Cancel the invite') : (sure ? 'Take them and their phones off?' : 'Take them off the house') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.inv-cap { display: block; margin: 18px 0 8px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.inv-field { width: 100%; height: 52px; border-radius: var(--r-md); border: 1px solid var(--edge-hi); background: var(--surface); color: var(--ink);
  font: inherit; font-size: 17px; padding: 0 16px; }
.inv-field:focus { outline: none; border-color: rgba(var(--lamp-rgb), .6); }
.inv-choice { border-radius: 20px; border: 1px solid var(--edge); background: var(--surface); overflow: hidden; }
.inv-choice button { display: grid; grid-template-columns: 24px 1fr; gap: 12px; width: 100%; padding: 13px 16px; text-align: left; align-items: start;
  background: none; border: 0; color: inherit; font: inherit; cursor: pointer; }
.inv-choice button + button { border-top: 1px solid var(--edge); }
.inv-choice button:disabled { cursor: default; opacity: .55; }
.inv-radio { width: 22px; height: 22px; margin-top: 1px; border-radius: 50%; border: 1.5px solid var(--edge-hi); }
.inv-choice button[aria-checked="true"] .inv-radio { border: 6px solid var(--ink); }
.inv-t { display: block; font-size: 16px; line-height: 22px; }
.inv-s { display: block; font-size: 13px; line-height: 18px; color: var(--muted); margin-top: 1px; }
.inv-say { margin: 16px 0 0; font-size: 14px; line-height: 1.45; color: var(--ink-2); }
.inv-go { width: 100%; margin-top: 18px; }
.inv-off { width: 100%; margin-top: 8px; }
</style>
