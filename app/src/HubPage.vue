<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { store, notify, installUpdate, restartHub, loadDeveloper } from './store'
import { askRestart, askUpdate, checkForUpdate, downloadBackup, getNetwork, getUpdateNotes, listBridges, getSwitchReach, markNotesRead, setAutoUpdate, setLanguage, type BridgeRow, type NetState, type Owed, type RestartAsk, type Rung, type UpdateAsk, type UpdateNotes } from './api'
import Restore from './Restore.vue'
import AdvancedLink from './AdvancedLink.vue'
import Drivers from './Drivers.vue'
import NetworkSheet from './NetworkSheet.vue'
import DriveSheet from './DriveSheet.vue'
import StartOverSheet from './StartOverSheet.vue'
import { hubCanHear } from './ear'
import { getDrive, type DriveState } from './api'
import { rowLine } from './drive'
import { getAddress, turnAddress, type AddressState } from './api'
import { awayRow } from './address'
import type { Reach } from './switchReach'
import BridgeCard from './BridgeCard.vue'
import SwitchReach from './SwitchReach.vue'
import RecordingSheet from './RecordingSheet.vue'
import { getRecording, type RecordOffer } from './api'
import { hubRow } from './recordOn'
import Icon from './Icon.vue'
import { locale, languageName, LANGUAGES } from './lang'
import { showDeveloper } from './api'
import { tapper, versionLabel } from './developer'
import { t } from './words'

/* This hub: which build it is, whether a newer one exists, a backup to take away and a way to put one back.
   The phones that belong to the house are on the People page: they are about who, not about this computer. */
const update = computed(() => store.status?.update ?? null)
/* Running from the USB stick, by choice (design/move-to-drive/): the first row until the hub is on its drive. */
const drive = ref<DriveState | null>(null)
const driveOpen = ref(false)
const startOverOpen = ref(false)
getDrive().then(s => (drive.value = s)).catch(() => {})
/* Camera recordings (design/recording-on/, A, HubOn): on a hub that can record, what it is doing and Change; off, Set up
   opens the Cameras tab, where the offer is. */
const recording = ref<RecordOffer | null>(null)
const recordingOpen = ref(false)
getRecording().then(o => (recording.value = o)).catch(() => {})
const recordingRow = computed(() => recording.value?.can ? hubRow(recording.value) : null)
function recordingButton() {
  if (recording.value?.on) recordingOpen.value = true
  else { store.recordAsk = true; store.goCameras = 'today' }
}
const busy = ref(false)
async function backup() {
  if (busy.value) return
  busy.value = true
  try { await downloadBackup(); notify(t('drive.backupSent')) }
  catch (e: any) { notify(e.message, 'error') }
  busy.value = false
}
/* Installing, and the question in front of it.
 *
 * The same shape as the restart below, and deliberately so: an update is a restart with a download
 * in front of it, and half the sheet is the same brain's answer to the same question. What it adds
 * is the half a restart has no use for -- why this update exists, in the release's own words, and
 * the fact that the download is not a blackout. Home keeps its one-tap nudge; this is the page
 * somebody came to in order to find out more, so this is where the more lives.
 */
const uask = ref<UpdateAsk | null>(null)
const installBusy = ref(false)
async function openInstall() {
  try { uask.value = await askUpdate() } catch (e: any) { notify(e.message, 'error') }
}
async function goInstall() {
  if (installBusy.value) return
  installBusy.value = true
  /* Nothing is closed until the hub has taken it: a refusal -- a restore that started a second ago,
     a release pulled since this page loaded -- leaves the question up with the reason under it. */
  if (await installUpdate()) uask.value = null
  else await openInstall()
  installBusy.value = false
}
/* Where the host has got to. The brain is up for nearly all of an update, so this is a real answer
   for most of the wait rather than three dots. */
const phase = computed(() => update.value?.progress ?? null)
const busyUpdating = computed(() => !!store.updating || !!update.value?.requested || update.value?.state?.state === 'running')
/* A version that was installed, would not start, and was put back by the host (docs/updates.md,
   piece 1). Home stops nudging for it; here it is still one tap, because this page is where a person
   is the one choosing, and trying it a second time is often what fixes it. */
const rolledBack = computed(() => update.value?.state?.state === 'reverted' ? (update.value?.state?.bad || update.value?.rejected || t('hub.thatUpdate')) : '')
/* One the installer couldn't finish, or that came back on the brain it already had, and was put back. Said, because
   otherwise the row reads exactly as it did before the tap, and a hub flashed from a branch was tapped five times. */
const unfinished = computed(() => update.value?.state?.state === 'failed' ? (update.value?.state?.bad || t('hub.theUpdate')) : '')
/* A release the hub would not vouch for: no signed record of what it is, or one signed by a key this
   hub does not know (docs/updates.md, piece 2). Nothing was installed and nothing is broken, and no
   button appears -- the same tap would refuse the same release, and this one is not the household's
   to fix. */
const refused = computed(() => update.value?.state?.state === 'refused' ? (update.value?.state?.bad || t('hub.thatUpdate')) : '')
/* The people who make the hub have pulled this release since signing it (docs/updates.md, piece 5).
   No button, and not because this hub failed at anything: it is the one case where somebody tapping
   Install would be overruled on purpose, and saying so is better than a tap that goes nowhere. */
const held = computed(() => !!update.value?.held)
/* Installing in the night without being asked. On by default where the hub can check what it is
   installing, because the alternative is what actually happens otherwise: nobody walks to the wall,
   and the house sits a year behind on the release that had the bug. A hub that cannot check waits
   to be asked, and says so here rather than leaving a switch that means something different. */
const autoBusy = ref(false)
async function flipAuto() {
  if (autoBusy.value) return
  autoBusy.value = true
  try { await setAutoUpdate(!update.value?.auto) }
  catch (e: any) { notify(e.message, 'error') }
  autoBusy.value = false
}
/* The bridges running older software than the house ships.
 *
 * Said here and nowhere louder, deliberately. A bridge a version behind is doing its whole job, so
 * this is not a fault and must not be drawn as one -- but a household told nothing has no way to
 * find out, and the COUNT is the thing that matters the day a fix has to reach every one of them
 * (docs/puck-updates.md). Named by the room each one serves, because that is the only word a
 * household has for a puck; where the hub cannot honestly say which room, it does not guess.
 */
const behind = computed(() => store.bridge?.behind ?? [])

/* THE BRIDGES THEMSELVES, and not only the ones something is wrong with.
 *
 * The row above this one has always been a count of the bridges running older software -- which is
 * to say a puck appeared on this page only when it was a problem. A household had nowhere to look at
 * one that is fine, and so nowhere to turn its nightlight on (docs/puck-light.md). The list is read
 * when the page opens rather than polled: a bridge is a standing fact, not a moving one. */
const bridges = ref<BridgeRow[]>([])
/* The switches those bridges bring in, as one sentence; the picture is behind Look (design/switch-reach/). */
const reach = ref<Reach | null>(null)
const reachOpen = ref(false)
async function loadReach() {
  try { reach.value = await getSwitchReach() } catch { /* a hub that cannot say leaves the row out */ }
}
const open = ref<string | null>(null)
const opened = computed(() => bridges.value.find(b => b.chip === open.value) ?? null)
async function loadBridges() {
  try { bridges.value = (await listBridges()).bridges } catch { /* the page is worth drawing without it */ }
}
function changed(rows: BridgeRow[]) { bridges.value = rows }
const line = (b: BridgeRow) =>
  !b.online ? t('hub.bridgeQuiet') : b.signal === 'weak' ? t('hub.bridgeFaint') : b.night ? t('hub.bridgeLightOn') : t('hub.bridgeWorking')
const behindLine = computed(() => {
  const named = behind.value.map(b => b.room).filter(Boolean) as string[]
  const n = behind.value.length
  if (named.length === n) return t('hub.behindNamed', { n, rooms: n === 1 ? named[0] : named.slice(0, -1).join(', '), last: named[named.length - 1] })
  return n === 1 ? t('hub.behindOne') : n === 2 ? t('hub.behindTwo') : t('hub.behindMany', { n })
})

/* What changed. Opening this page is what marks the morning-after card read: nothing vanishes under
   a tap on Home, and somebody who came here to look has, by definition, looked. */
const notes = ref<UpdateNotes | null>(null)
const earlier = ref(false)
const earlierReleases = computed(() => (notes.value?.history ?? []).filter(r => r.version !== notes.value?.notes?.version && r.what.length))
onMounted(async () => {
  loadNet()     // not awaited: the Network row is a fact the hub already holds, and nothing below needs it
  loadAddress()
  loadBridges()
  loadReach()
  loadOwed()
  try { notes.value = await getUpdateNotes() } catch { /* an older hub, or no notes in this build */ }
  if (store.status?.update?.whats_new) { try { await markNotesRead() } catch { /* it will come back tomorrow */ } }
  /* Opening this page is also the check for an update: no button to explain, "checked just now" under
     the version is the answer, and Install appears by itself if there is one. Last, because it can
     take the brain a few seconds to hear back, and the notes should not wait on it. */
  try { const u = await checkForUpdate(); if (store.status) store.status.update = u } catch { /* offline, or an older hub: the row already says so */ }
})
/* Turning it off and on again.
 *
 * One button and no rung picker. A person at the wall cannot tell "restart the brain" from "restart
 * the machine" -- that is the whole reason they are at the wall -- so the hub picks: the smallest rung,
 * unless somebody restarted it in the past half hour and is back, when the next one up comes first with the
 * smaller one beside it (design/restart/, A). A change the machine is waiting to start again for is the
 * one restart the hub can see coming, so the row says so in place of its own line.
 *
 * The first tap asks the hub what it would cost and turns the button into the question, the way
 * Needs a look does: every word of it is the brain's, because what stops, what keeps working and how
 * long it takes are facts about THIS house that a panel would only be guessing at. docs/restart.md.
 */
const ask = ref<RestartAsk | null>(null)
const rung = ref<Rung>('hub')
const restartBusy = ref(false)
const owed = ref<Owed | null>(null)
async function loadOwed() { try { owed.value = (await askRestart()).owed ?? null } catch { /* an older hub: the row stays as it was */ } }
async function openRestart(which?: Rung) {
  try { ask.value = await askRestart(which); rung.value = ask.value.rung } catch (e: any) { notify(e.message, 'error') }
}
async function goSmaller() {
  if (!ask.value?.smaller) return
  rung.value = ask.value.smaller.rung
  await goRestart()
}
async function goRestart(understood = false) {
  if (restartBusy.value) return
  restartBusy.value = true
  /* Nothing is closed until the hub has taken it: a refusal (an update started a second ago, or this
     phone may not) leaves the question on the screen with the reason under it. */
  if (await restartHub(rung.value, understood)) ask.value = null
  else await openRestart(rung.value)
  restartBusy.value = false
}
/* The network the house runs on.
 *
 * One row, because that is what the rest of this page is, and because a household does not have two
 * questions here. The hub's own connection and the Wi-Fi its bridges are given are different facts
 * on most hubs -- the hub is on a cable and the bridges cannot be -- and the row says both in one
 * sentence rather than making somebody choose which of two settings they meant. docs/network.md.
 *
 * The sub-line is where the honesty lives. A hub on Wi-Fi READ that name off its own connection; a
 * hub on a cable was TOLD it and cannot check it. Those are not the same kind of sentence and this
 * row must not write them as though they were -- everything that went wrong here went wrong because
 * something the hub had been told once was treated as a fact for ever.
 */
const net = ref<NetState | null>(null)
const netOpen = ref(false)
const netLine = computed(() => {
  const n = net.value
  if (!n) return ''
  if (n.moving) return t('hub.netMoving', { ssid: n.moving.ssid })
  if (n.how === 'cable') return t('hub.netCable')
  if (n.how === 'wifi') return t(n.signal === 'strong' ? 'hub.netWifiStrong' : n.signal === 'faint' ? 'hub.netWifiFaint' : 'hub.netWifi', { ssid: n.ssid ?? '' })
  if (n.how === 'none') return t('hub.netNone')
  return t('hub.netElsewhere')
})
const netSub = computed(() => {
  const n = net.value
  if (!n) return ''
  if (n.reverted) return t('hub.netReverted', { ssid: n.reverted })
  const b = n.bridges
  if (!b.count && !b.ssid) return t('hub.netNoBridges')
  /* `bridges.ssid` is the network the hub WOULD GIVE a bridge -- which is not the same claim as
     where the bridges are, and the hub cannot honestly make the second one about a puck it has not
     heard from. So the past tense: they were given this. */
  const count = b.count || 0
  if (n.how === 'wifi' && b.known) return t('hub.netAlsoOn', { n: count })
  if (!b.known) return t('hub.netNoPassword', { ssid: n.ssid ?? '' })
  // Why it cannot check is not always the cable: a hub whose machine has no network script cannot
  // check anything, and telling that household about a cable they may not have is a small nonsense.
  if (!b.checked) return t(n.how === 'cable' ? 'hub.netGivenCable' : 'hub.netGivenUnchecked', { n: count, ssid: b.ssid ?? '' })
  return t('hub.netGiven', { n: count, ssid: b.ssid ?? '' })
})
/* Away from home (design/one-address/, B): on or off once the house has it, and before then how it turns on, with no
   button -- it is asked for on People, the first time somebody picks Anywhere. */
const address = ref<AddressState | null>(null)
const outside = computed(() => awayRow(address.value))
const turning = ref(false)
async function loadAddress() { try { address.value = await getAddress() } catch { /* an older hub, or no service: the row stays away */ } }
async function turnOutside() {
  if (!address.value || turning.value) return
  turning.value = true
  try { address.value = await turnAddress(address.value.want === 'off') } catch (e: any) { notify(e.message, 'error') }
  turning.value = false
}

async function loadNet() { try { net.value = await getNetwork() } catch { /* an older hub: the row stays away */ } }

/*
 * The house's language. Not what the panel's own words are in -- those are English -- but what
 * everything the house did not write is asked for in: what your devices' makers call themselves on
 * the Add screen, the place search, the dates, and the voice. The row says exactly that, because a
 * row called "Language" on a screen still speaking English is a promise nobody meant to make.
 *
 * Set from the browser at first run and almost never touched again, so it is a row that shows and
 * offers Change, like Network -- not a picker sitting open on a settings page.
 */
const langOpen = ref(false), langBusy = ref(false)
const lang = computed(() => store.status?.language || 'en')
async function pickLanguage(code: string) {
  if (langBusy.value || code === lang.value) { langOpen.value = false; return }
  langBusy.value = true
  try {
    const r = await setLanguage(code)
    if (store.status) store.status = { ...store.status, language: r.language }
    langOpen.value = false
    notify(t('hub.languageSet', { language: languageName(r.language) }))
  } catch (e: any) { notify(e.message, 'error') }
  langBusy.value = false
}
function closeNet() { netOpen.value = false; loadNet() }

/* Seven taps on the version put For working on the hub on This house's list, behind the passcode
   (design/developer/, B). A hub not on releases has it there already; a hub too old for it has none. */
const taps = tapper()
async function tapVersion() {
  const d = store.developer
  if (!d || d.shown || !taps()) return
  try { await showDeveloper(); await loadDeveloper(); store.sheet = 'developer' }
  catch (e: any) { if (!e?.canceled) notify(e.message, 'error') }
}

const when = (ts?: number | null) => ts ? new Date(ts * 1000).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : ''
</script>

<template>
  <div class="page">
    <p class="page-lede">{{ t('hub.lede') }}</p>

    <ul class="hub-rows">
      <li v-if="drive?.from === 'stick' && drive.drive">
        <span class="hub-k">{{ t('drive.runsFrom') }}</span>
        <span class="hub-v">{{ t('drive.theStick') }}<span class="hub-sub line">{{ rowLine(drive.drive) }}</span></span>
        <button class="button small" @click="driveOpen = true">{{ t('drive.move') }}</button>
      </li>
      <li :class="{ asking: !!uask }">
        <span class="hub-k">{{ t('hub.softwareRow') }}</span>
        <template v-if="uask">
          <span class="hub-v">
            <b>{{ uask.title }}</b>
            <!-- Why this one, in the release's own words. The wait is the one moment somebody is
                 both captive and curious, and these were fetched and drawn nowhere until now. One
                 line, like the What's new row: split into a list they stop reading as the reason and
                 start reading as another column of costs. -->
            <span class="hub-sub line" v-if="uask.what.length">{{ uask.what.join(' ') }}</span>
            <span class="hub-sub line">{{ t('hub.updateTakes', { keeps: uask.keeps, howLong: uask.how_long, dark: uask.dark_how_long }) }}</span>
            <span class="hub-sub line" v-for="(l, i) in uask.stops" :key="'s' + i">{{ l }}</span>
            <span class="hub-sub line warn" v-for="(l, i) in uask.flight" :key="'f' + i">{{ l }}</span>
            <span class="hub-sub line warn" v-if="uask.warn">{{ uask.warn }}</span>
            <span class="hub-sub line warn" v-if="uask.blocked">{{ uask.blocked }}</span>
          </span>
          <span class="note-ask">
            <button class="button small" v-if="!uask.blocked" :class="{ busy: installBusy }" @click="goInstall">{{ uask.yes }}</button>
            <button class="button small ghost" @click="uask = null">{{ t('common.notNow') }}</button>
          </span>
        </template>
        <template v-else>
        <span class="hub-v"><span class="hub-version" @click="tapVersion">{{ versionLabel(store.status?.version) }}</span><span class="hub-sub" v-if="held"> · {{ t('hub.paused', { version: update?.latest?.version ?? '' }) }}</span><span class="hub-sub" v-else-if="refused"> · {{ t('hub.refused', { name: refused }) }}</span><span class="hub-sub" v-else-if="rolledBack"> · {{ t('hub.rolledBack', { name: rolledBack }) }}</span><span class="hub-sub" v-else-if="unfinished"> · {{ t('hub.unfinished', { name: unfinished }) }}</span><span class="hub-sub" v-else-if="update?.checked"> · {{ t('hub.checked', { when: when(update.checked) }) }}</span>
          <!-- What the hub is doing right now, said in its own words rather than three dots. It is a
               line here and not a screen over the panel because the house still works: for all of
               this but the last stretch the brain is up and every light still answers. -->
          <span class="hub-sub line" v-if="busyUpdating">{{ phase?.says || t('hub.starting') }} {{ (phase?.notices ?? []).join(' ') }}</span></span>
        <button class="button small" v-if="update?.available && !refused && !held && !busyUpdating" @click="openInstall">{{ rolledBack || unfinished ? t('common.tryAgain') : t('hub.install') }}</button>
        <span class="hub-sub" v-else-if="busyUpdating">{{ phase?.step ? t('hub.step', { step: phase.step, steps: phase.steps ?? '' }) : t('hub.updating') }}</span>
        <span class="hub-sub" v-else-if="update?.available === false">{{ t('hub.upToDate') }}</span>
        <span class="hub-sub" v-else-if="update?.error">{{ t('hub.couldntCheck') }}</span>
        <span v-else></span>
        </template>
      </li>
      <li v-if="notes?.notes?.what?.length || earlierReleases.length">
        <span class="hub-k">{{ t('hub.whatsNew') }}</span>
        <span class="hub-v">{{ notes?.notes?.what?.length ? notes.notes.what.join(' ') : t('hub.noNotes') }}
          <template v-if="earlier">
            <span class="was" v-for="r in earlierReleases" :key="r.version"><b>{{ r.version }}</b> {{ r.what.join(' ') }}</span>
          </template>
        </span>
        <button class="button small" v-if="earlierReleases.length" @click="earlier = !earlier">{{ earlier ? t('hub.hide') : t('hub.earlier') }}</button>
        <span v-else></span>
      </li>
      <li v-if="net">
        <span class="hub-k">{{ t('hub.networkRow') }}</span>
        <span class="hub-v">{{ netLine }}<span class="hub-sub line">{{ netSub }}</span></span>
        <button class="button small" v-if="!net.moving" @click="netOpen = true">{{ t('common.change') }}</button>
        <span class="hub-sub" v-else>{{ t('hub.netMovingButton') }}</span>
      </li>
      <li v-if="outside">
        <span class="hub-k">{{ t('hub.addressRow') }}</span>
        <span class="hub-v">{{ outside.value }}<span class="hub-sub line">{{ outside.sub }}</span></span>
        <button class="button small ghost" v-if="outside.action" :class="{ busy: turning }" @click="turnOutside">{{ outside.action }}</button>
        <span v-else></span>
      </li>
      <li :class="{ asking: langOpen }">
        <span class="hub-k">{{ t('hub.languageRow') }}</span>
        <span class="hub-v">{{ languageName(lang) }}
          <span class="hub-sub line">{{ t('hub.languageSub') }}</span>
          <span class="hub-langs" v-if="langOpen">
            <button v-for="l in LANGUAGES" :key="l.code" class="chip-btn" :class="{ on: l.code === lang }"
                    :disabled="langBusy" @click="pickLanguage(l.code)">
              <Icon v-if="l.code === lang" name="check" :size="14" />{{ l.name }}
            </button>
          </span>
        </span>
        <button class="button small" :class="{ ghost: langOpen }" @click="langOpen = !langOpen">{{ langOpen ? t('common.cancel') : t('common.change') }}</button>
      </li>
      <li>
        <span class="hub-k">{{ t('hub.updatesRow') }}</span>
        <span class="hub-v">{{ update?.auto ? t('hub.autoOn') : t('hub.autoOff') }}<span class="hub-sub line">{{ update?.verified ? t('hub.verified') : t('hub.unverified') }}</span></span>
        <button class="toggle" role="switch" :aria-checked="!!update?.auto" :aria-label="t('hub.autoLabel')" :class="{ on: update?.auto, busy: autoBusy }" @click="flipAuto"><span class="knob"></span></button>
      </li>
      <li v-if="recordingRow" class="hub-recording">
        <span class="hub-k">{{ t('recordOn.hubRow') }}</span>
        <span class="hub-v">{{ recordingRow.value }}<span class="hub-sub line">{{ recordingRow.sub }}</span></span>
        <button class="button small" @click="recordingButton">{{ recordingRow.button }}</button>
      </li>
      <li v-if="reach?.switches.length" class="hub-switches">
        <span class="hub-k">{{ t('hub.switchesRow') }}</span>
        <span class="hub-v">{{ reach.say }}</span>
        <button class="button small" @click="reachOpen = true">{{ t('hub.look') }}</button>
      </li>
      <li v-if="bridges.length || behind.length">
        <span class="hub-k">{{ t('hub.bridgesRow') }}</span>
        <span class="hub-v">
          <span v-if="behind.length">{{ behindLine }}<span class="hub-sub line">{{ t('hub.behindSub') }}</span></span>
          <span v-else>{{ t('hub.bridgesAbout') }}</span>
          <span class="hub-bridges" v-if="bridges.length">
            <button v-for="b in bridges" :key="b.chip" class="hub-bridge" @click="open = b.chip">
              <span class="hub-bridge-name">{{ b.where }}</span>
              <span class="hub-bridge-state" :class="{ quiet: !b.online }">{{ line(b) }}</span>
            </button>
          </span>
        </span>
        <span></span>
      </li>
      <li>
        <span class="hub-k">{{ t('drive.backupRow') }}</span>
        <span class="hub-v">{{ t('drive.backupValue') }}<span class="hub-sub line">{{ t('drive.backupSub') }}</span></span>
        <button class="button small" :class="{ busy }" @click="backup">{{ busy ? t('drive.packing') : t('drive.backUp') }}</button>
      </li>
      <li>
        <span class="hub-k">{{ t('drive.restoreRow') }}</span>
        <span class="hub-v">{{ t('drive.restoreValue') }}<span class="hub-sub line">{{ t('drive.restoreSub') }}</span></span>
        <Restore small />
      </li>
      <li :class="{ asking: !!ask, 'restart-owed': !!owed && !ask }">
        <span class="hub-k">{{ t('hub.restartRow') }}</span>
        <template v-if="!ask && owed">
          <span class="hub-v">{{ owed.text }}<span class="hub-sub line">{{ owed.more }}</span></span>
          <button class="button small" v-if="!store.restarting" @click="openRestart('machine')">{{ t('hub.restartNow') }}</button>
          <span class="hub-sub" v-else>{{ t('hub.restarting') }}</span>
        </template>
        <template v-else-if="!ask">
          <span class="hub-v">{{ t('hub.restartLede') }}<span class="hub-sub line">{{ t('hub.restartSub') }}</span></span>
          <button class="button small" v-if="!store.restarting" @click="openRestart()">{{ t('hub.restartButton') }}</button>
          <span class="hub-sub" v-else>{{ t('hub.restarting') }}</span>
        </template>
        <template v-else>
          <span class="hub-v">
            <b>{{ ask.title }}</b>
            <!-- Why the button is bigger than last time: the last restart was minutes ago and they are back. -->
            <span class="hub-sub line" v-if="ask.again">{{ ask.again }}</span>
            <!-- What is still true while it is away, first: it is the thing people are actually asking. -->
            <span class="hub-sub line">{{ t('hub.restartDark', { keeps: ask.keeps, howLong: ask.how_long }) }}</span>
            <span class="hub-sub line" v-for="(line, i) in ask.stops" :key="i">{{ line }}</span>
            <!-- Half-done things, named before they are lost. Nothing vanishes under a tap unsaid. -->
            <span class="hub-sub line warn" v-for="(line, i) in ask.flight" :key="'f' + i">{{ line }}</span>
            <span class="hub-sub line warn" v-if="ask.weary">{{ ask.weary }}</span>
            <span class="hub-sub line warn" v-if="ask.warn">{{ ask.warn }}</span>
            <span class="hub-sub line warn" v-if="ask.blocked">{{ ask.blocked }}</span>
            <span class="hub-sub line warn" v-else-if="!ask.may">{{ t('hub.restartNeedsCode') }}</span>
          </span>
          <span class="note-ask">
            <button class="button small" v-if="ask.may && !ask.blocked" :class="{ busy: restartBusy }" @click="goRestart(!!ask.warn)">{{ ask.yes }}</button>
            <button class="button small ghost" v-if="ask.smaller && ask.may && !ask.blocked" @click="goSmaller">{{ ask.smaller.yes }}</button>
            <!-- The next rung up, and only once the hub says this one has stopped being the answer.
                 A ladder drawn as a menu is the diagnosis handed back to the household. -->
            <button class="button small ghost" v-if="ask.harder" @click="openRestart(ask.harder)">{{ ask.harder === 'machine' ? t('hub.powerCycle') : t('hub.fullRestart') }}</button>
            <button class="button small ghost" @click="ask = null">{{ t('common.notNow') }}</button>
          </span>
        </template>
      </li>
      <!-- Only where the hub can hear: whether it hears this household well, sentence by sentence. -->
      <li v-if="hubCanHear">
        <span class="hub-k">{{ t('hub.talking') }}</span>
        <span class="hub-v">{{ t('hub.talkingValue') }}<span class="hub-sub line">{{ t('hub.talkingSub') }}</span></span>
        <button class="button small ghost" @click="store.sheet = 'heard'">{{ t('hub.talkingButton') }}</button>
      </li>
      <li>
        <span class="hub-k">{{ t('leaving.startOver') }}</span>
        <span class="hub-v">{{ t('leaving.rowValue') }}<span class="hub-sub line">{{ t('leaving.rowSub') }}</span></span>
        <button class="button small ghost start-over" @click="startOverOpen = true">{{ t('leaving.rowButton') }}</button>
      </li>
    </ul>

    <!-- The hub's own wiring, which is where wiring belongs. It used to sit on the Add page under
         the four doors, where it answered a question nobody adding a lamp had asked, and where it
         went on listing itself underneath a half-finished one. design/adding/Under.dc.html. -->
    <div class="add-block">
      <h3 class="label">{{ t('hub.connections') }}</h3>
      <Drivers />
    </div>

    <AdvancedLink />
    <NetworkSheet v-if="netOpen" @close="closeNet" />
    <DriveSheet v-if="driveOpen && drive" :state="drive" @close="driveOpen = false" />
    <StartOverSheet v-if="startOverOpen" @close="startOverOpen = false" />
    <RecordingSheet v-if="recordingOpen && recording" :offer="recording" @close="recordingOpen = false" @changed="o => (recording = o)" />
    <SwitchReach v-if="reachOpen" @close="reachOpen = false; loadReach()" />
    <BridgeCard v-if="opened" :bridge="opened" @close="open = null; loadBridges()" @changed="changed" />
  </div>
</template>

<style scoped>
/* The restart row while its question is up: the question needs the width, so the row gives up its
   three columns and stacks. `warn` is the attention color the rest of the panel already uses. */
.hub-rows li.asking { align-items: flex-start; }
.hub-sub.warn { color: var(--lamp); opacity: 0.95; }
/* A change waiting for the machine to start again: news, not a fault, so the lamp rather than danger. */
.restart-owed .hub-k { color: var(--lamp-text); }
.restart-owed .hub-k::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--lamp); margin: 0 8px 1px 0; }
/* One earlier release per line, quieter than the one this hub is on. Kept here rather than in
   panel.css: it is three declarations and only this page has them. */
.was { display: block; margin-top: 0.45em; font-size: 0.92em; opacity: 0.55; }
.was b { font-weight: 600; margin-right: 0.35em; }
/* The language list while it is open. Scoped here rather than in panel.css, which is one flat
   global sheet: a `.langs` in there would be one name away from restyling somebody else. */
.hub-langs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.start-over { color: var(--danger-text); }
</style>
