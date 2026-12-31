<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * One house: its own panel, framed from its own name -- at home its name on the Wi-Fi, out of the house its
 * name on the internet -- and handed this phone's pass once it says it is ready (app/src/inapp.ts is the other
 * half). The pass goes only to the frame this page loaded, and only at that house's origin.
 *
 * A tap on the house's name in its panel opens Houses over it (HereB-sheet): every house this phone has, how
 * each one is, and the way to add another. Under them, the phone's own part (design/notify/, B): one switch that
 * lets every house tell this phone what needs it. In the iOS app, whose web view has no web push, the switch asks
 * the app instead and the houses go through the sealed sender (docs/apps.md, Decided); hidden on Android until FCM.
 * On, it has two kinds under it, each with a switch of its own (TellsPart.vue).
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { baseOf, channelFor, glance, reach, save, state, type House } from './houses'
import { fineFor, lineFor, look, pushShown, pushing, tellNew, turnOff, turnOn } from './push'
import { osOf, postToShell, shell, sideColumn } from './shell'
import { linkCode } from './account'
import { mine, signOut } from './mine'
import AccountHouses from './AccountHouses.vue'
import SignIn from './SignIn.vue'
import TellsPart from './TellsPart.vue'
import { t } from './words'

const props = defineProps<{ id: string; base: string }>()
const emit = defineEmits<{ switch: [id: string]; add: []; reached: [id: string, base: string] }>()

const house = computed(() => state.houses.find(h => h.id === props.id) as House)
const base = ref(props.base)
const frame = ref<HTMLIFrameElement | null>(null)
const sheet = ref(false)
const connected = ref(false)
const src = computed(() => (base.value ? `${base.value}/?app=1${shell}` : ''))
const others = computed(() => state.houses.some(h => h.id !== props.id && (h.glance?.notes ?? 0) > 0))

function tellHouse(type: string, data: Record<string, unknown>) {
  if (!frame.value?.contentWindow || !base.value) return
  frame.value.contentWindow.postMessage({ type, ...data }, new URL(base.value).origin)
}

function onMessage(ev: MessageEvent) {
  if (!frame.value || ev.source !== frame.value.contentWindow) return
  if (!base.value || ev.origin !== new URL(base.value).origin) return      // only the house we loaded
  const m = ev.data
  if (m?.type === 'houses:ready') {
    tellHouse('houses:token', { token: house.value.token, lan: house.value.lan || null, name: house.value.name, others: others.value, channel: channelFor(house.value) })
    tellHouse('houses:column', { column: sideColumn.value })
  } else if (m?.type === 'houses:pinned') {
    // Only a house with no certificate kept takes the one its panel was first shown; the house's own word wins (reach).
    if (!house.value.door && typeof m.fingerprint === 'string') { house.value.door = m.fingerprint; save(house.value) }
  } else if (m?.type === 'houses:pass') {
    // Let in again from the house's own join screen: the pass kept here is one the house no longer knows.
    if (typeof m.token !== 'string' || !m.token) return
    house.value.token = m.token
    if (typeof m.lan === 'string' && m.lan) house.value.lan = m.lan
    save(house.value).then(() => tellNew(house.value.id))
  } else if (m?.type === 'houses:status') {
    connected.value = !!m.connected
  } else if (m?.type === 'houses:link') {
    // People asked to put this house on the account signed in here (design/account-signin/, B).
    if (!mine.session) tellHouse('houses:link-code', { error: t('account.signInFirst') })
    else linkCode(mine.session).then(code => tellHouse('houses:link-code', { code }), (e: any) => tellHouse('houses:link-code', { error: e.message }))
  } else if (m?.type === 'houses:open') {
    sheet.value = true
    look()
    glanceAll().then(() => look(true))
  }
}
watch(others, v => tellHouse('houses:house', { name: house.value.name, others: v }))
watch(sideColumn, v => tellHouse('houses:column', { column: v }))

/* At home a house's Wi-Fi name can answer /alive and still not carry the live link (a network that lets one
   through and not the other). Eight seconds without it, and the page goes the long way round, through the
   house's own name -- only if that name answers: swapped onto one that doesn't, the frame is a blank page and
   stays one, which is worse than a house that is slow to say it is live. */
let fallback: number | undefined
watch(src, () => {
  connected.value = false
  clearTimeout(fallback)
  fallback = window.setTimeout(async () => {
    const from = base.value, origin = house.value.origin
    if (connected.value || !from || from === origin) return
    const answers = await fetch(`${origin}/alive`, { signal: AbortSignal.timeout(4000), cache: 'no-store' }).then(r => r.ok, () => false)
    if (answers && !connected.value && base.value === from) base.value = origin
  }, 8000)
}, { immediate: true })

async function glanceAll() {
  await Promise.all(state.houses.map(async h => {
    if (h.reach === 'checking') { const got = await reach(h); h.reach = got.reach; emit('reached', h.id, got.base) }
    if (h.reach === 'here' || h.reach === 'away') h.glance = await glance(h, baseOf(h))
  }))
}

onMounted(async () => {
  window.addEventListener('message', onMessage)
  house.value.opened = Date.now(); save(house.value)
  postToShell({ type: 'houses:opened', id: props.id })
  if (!base.value) { const got = await reach(house.value); house.value.reach = got.reach; base.value = got.base; emit('reached', props.id, got.base) }
  glanceAll()
})
onUnmounted(() => { window.removeEventListener('message', onMessage); clearTimeout(fallback) })

const ua = navigator.userAgent, touch = navigator.maxTouchPoints || 0, os = osOf(shell)
const pushOn = computed(() => pushing.state === 'on' || pushing.state === 'partial')
const switchable = computed(() => pushOn.value || pushing.state === 'off' || pushing.state === 'failed')
const flip = () => (pushing.busy ? undefined : pushOn.value ? turnOff() : turnOn())

function line(h: House): { here: boolean; text: string; needs: boolean } {
  if (h.glance?.notes) return { here: h.reach === 'here', needs: true, text: h.glance.notes === 1 ? (h.glance.first || t('houses.needsLookOne')) : t('houses.needsLookMany', { n: h.glance.notes }) }
  const where = { here: '', away: t('houses.away'), 'home-only': t('houses.homeOnly'), offline: t('houses.offline'), checking: t('houses.checking') }[h.reach]
  return { here: h.reach === 'here', needs: false, text: where }
}
</script>

<template>
  <div class="hs-house">
    <iframe v-if="src" ref="frame" class="hs-frame" :src="src" :key="src" :title="t('houses.houseFrame')" allow="local-network-access; microphone; camera; geolocation; fullscreen" referrerpolicy="no-referrer"></iframe>
    <p class="hs-wait" v-else>{{ t('houses.finding', { name: house.name }) }}</p>

    <section class="hs-sheet" v-if="sheet" role="dialog" :aria-label="t('houses.sheetTitle')">
      <div class="hs-sheet-head">
        <h1 class="hs-sheet-title">{{ t('houses.sheetTitle') }}</h1>
        <button class="hs-close" @click="sheet = false" :aria-label="t('houses.close')">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <ul class="hs-rows">
        <li v-for="h in state.houses" :key="h.id">
          <button class="hs-row" :class="{ here: line(h).here, needs: line(h).needs }" @click="h.id === id ? (sheet = false) : emit('switch', h.id)">
            <span class="hs-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 11l8-6 8 6v8a1 1 0 01-1 1H5a1 1 0 01-1-1z"/></svg></span>
            <span style="min-width: 0">
              <span class="hs-row-t">{{ h.name }}<span class="hs-row-temp" v-if="h.glance?.temp">{{ h.glance.temp }}</span></span>
              <span class="hs-row-s"><span class="here" v-if="line(h).here">{{ t('houses.youreHere') }}</span><template v-if="line(h).here && line(h).text"> · </template><span :class="{ needs: line(h).needs }">{{ line(h).text }}</span></span>
            </span>
            <svg v-if="h.id !== id" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="color: var(--muted)"><path d="M9.5 6l6 6-6 6"/></svg>
            <span v-else></span>
          </button>
        </li>
      </ul>
      <AccountHouses @opened="id => { sheet = false; emit('switch', id) }" />
      <div class="hs-rule"></div>
      <ul class="hs-rows" style="margin-top: 0">
        <li>
          <button class="hs-row" @click="emit('add')">
            <span class="hs-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span>
            <span><span class="hs-row-t">{{ t('houses.addRow') }}</span><span class="hs-row-s">{{ t('houses.addRowSub') }}</span></span>
            <span></span>
          </button>
        </li>
      </ul>
      <section class="hs-acct-in" v-if="!mine.session" :aria-label="t('account.sheetLabel')">
        <span class="hs-row-t">{{ t('account.sheetTitle') }}</span>
        <span class="hs-acct-s">{{ t('account.sheetSub') }}</span>
        <SignIn />
      </section>
      <p class="hs-small hs-signin-else" v-else>{{ mine.session.email }} · <button class="hs-under" @click="signOut">{{ t('account.signOut') }}</button></p>
      <section class="hs-phone" v-if="pushShown(os)" :aria-label="t('notifications.phoneCap')">
        <p class="hs-phone-cap">{{ t('notifications.phoneCap') }}</p>
        <div class="hs-phone-row">
          <span class="hs-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/></svg></span>
          <span><span class="hs-phone-t">{{ t('notifications.title') }}</span><span class="hs-phone-s">{{ lineFor(pushing.state, pushing.missing, ua, touch) }}</span></span>
          <button v-if="switchable" class="hs-toggle" :class="{ on: pushOn }" role="switch" :aria-checked="pushOn" :aria-label="t('notifications.title')" :aria-busy="pushing.busy" @click="flip"><i></i></button>
        </div>
        <TellsPart v-if="pushOn" :in-app="os === 'ios'" />
        <p class="hs-phone-fine">{{ fineFor(ua, touch, os) }}</p>
      </section>
    </section>
  </div>
</template>
