<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * Which screen the app is on. /add: adding a house (AppSafari, AppFirst, AppName). No houses yet: the two doors,
 * adding one or trying a pretend one (design/pretend-in-app/, B). Otherwise a
 * house -- the one whose Wi-Fi this phone is on, else the one opened last (design/houses/, B) -- with Houses
 * over it when somebody taps the house's name. A notification tapped opens the house that sent it (public/sw.js):
 * as /?open=<label> when the app was closed, as a message from the worker when it was open. The store app opens one
 * its widget was tapped on the same way, /?shell=ios&store=US&open=<label>; only `open` comes off the address.
 *
 * Signed in with the Elyir account and no house on this phone yet: the account's houses, each opened with a tap
 * (design/account-signin/, B). Back from signing in, the account's code is on the address once: ?elyir_code=.
 */
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { chooseChannel, claim, houseToOpen, load, reach, standalone, state, type House } from './houses'
import { arriving, carriedFrom, leaving, moves } from './moving'
import { askedFor } from './push'
import { codeFromAddress, finishSignIn } from './account'
import { mine, refresh, signedIn } from './mine'
import MineView from './MineView.vue'
import AddView from './AddView.vue'
import DoorsView from './DoorsView.vue'
import PretendView from './PretendView.vue'
import HouseView from './HouseView.vue'
import SetupView from './SetupView.vue'
import { canLook, looker, newHubs, shellBridge, type Found, type Looking } from './nearby'
import { osOf, shell } from './shell'

const view = ref<'loading' | 'doors' | 'mine' | 'pretend' | 'add' | 'house' | 'setup'>('loading')

/* Setting up a new hub (design/app-setup/, A): in the store app, the screens with no house look for one by
   themselves, and a hub that turns up is offered in a sheet over them; Set up a new hub looks on purpose. */
const os = osOf(shell)
const bridge = shellBridge(os)
const looking = reactive<Looking>({ found: [], denied: false, off: false, since: 0 })
const quietly = looker(bridge, looking)
const offered = ref<Found | null>(null)
const waved = new Set<string>()
watch(view, v => {
  if (v === 'setup') return
  if (canLook(os) && (v === 'doors' || v === 'mine')) quietly.start(); else quietly.stop()
})
watch(() => looking.found, f => {
  if (view.value !== 'doors' && view.value !== 'mine') return
  offered.value = newHubs(f).find(h => !waved.has(h.id)) ?? null
})
function settingUp() { quietly.stop(); offered.value = null; view.value = 'setup' }
function setUpDone() {
  if (offered.value) waved.add(offered.value.id)
  offered.value = null
  view.value = state.houses.length ? 'house' : mine.session ? 'mine' : 'doors'
}
const signInError = ref('')
const current = ref<string | null>(null)
const bases = ref<Record<string, string>>({})

async function reachAll() {
  await Promise.all(state.houses.map(async (h: House) => {
    const got = await reach(h)
    h.reach = got.reach; bases.value[h.id] = got.base
  }))
}

function fromWorker(ev: MessageEvent) {
  if (ev.data?.type !== 'houses:open-house') return
  const id = askedFor(ev.data.label, state.houses)
  if (id) open(id)
}
onUnmounted(() => navigator.serviceWorker?.removeEventListener('message', fromWorker))

onMounted(async () => {
  navigator.serviceWorker?.addEventListener('message', fromWorker)
  await load()
  const trying = new URLSearchParams(location.search)
  if (trying.has('channel')) {
    chooseChannel(trying.get('channel'))
    trying.delete('channel'); history.replaceState(null, '', location.pathname + (trying.size ? `?${trying}` : ''))
  }
  // Elyir Home's own address (design/home-move/, A): a browser tab at the old one goes there, houses and all.
  if (moves(location.hostname, standalone(), !!shell)) {
    const to = await leaving(state.houses, location)
    if (to) { location.replace(to); return }
  }
  const carried = carriedFrom(location.hash)
  if (carried) { history.replaceState(null, '', location.pathname + location.search); await arriving(carried, location, claim) }
  const code = codeFromAddress()
  if (code) { try { await signedIn(await finishSignIn(code)) } catch (e: any) { signInError.value = e.message } }
  else refresh()
  if (location.pathname.startsWith('/add')) { view.value = 'add'; return }
  if (!state.houses.length) { view.value = mine.session ? 'mine' : 'doors'; return }
  const q = new URLSearchParams(location.search)
  const asked = askedFor(q.get('open'), state.houses)
  if (q.has('open')) { q.delete('open'); history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '')) }
  if (asked) { reachAll(); open(asked); return }
  // A house answering at home opens at once; otherwise the one opened last, once everybody has been asked.
  const all = reachAll()
  await Promise.race([all, new Promise(r => setTimeout(r, 1700))])
  current.value = houseToOpen(state.houses)
  view.value = 'house'
  all.then(() => { if (!current.value) current.value = houseToOpen(state.houses) })
})

function open(id: string) {
  current.value = id
  view.value = 'house'
  if (location.pathname !== '/') history.replaceState(null, '', '/')
}
function adding() { view.value = 'add'; history.pushState(null, '', '/add') }
function backToDoors() { view.value = mine.session ? 'mine' : 'doors'; history.replaceState(null, '', '/') }
</script>

<template>
  <DoorsView v-if="view === 'doors'" :error="signInError" :can-set-up="canLook(os)" @add="adding" @pretend="view = 'pretend'" @set-up="settingUp()" />
  <MineView v-else-if="view === 'mine'" :can-set-up="canLook(os)" @opened="open" @add="adding" @set-up="settingUp()" @out="view = state.houses.length ? 'house' : 'doors'" />
  <PretendView v-else-if="view === 'pretend'" @leave="view = 'doors'" />
  <AddView v-else-if="view === 'add'" :back="!state.houses.length" @added="open" @cancel="state.houses.length ? open(houseToOpen(state.houses)!) : backToDoors()" />
  <HouseView v-else-if="view === 'house' && current" :key="current" :id="current" :base="bases[current] ?? ''" @switch="open" @add="adding" @reached="(id, b) => (bases[id] = b)" />
  <SetupView v-if="view === 'setup' || (offered && (view === 'doors' || view === 'mine'))" :key="offered?.id ?? 'look'" :bridge="bridge" :looking="looking" :hub="offered" @whole="view = 'setup'" @done="setUpDone" />
</template>
