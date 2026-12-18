<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * For working on the hub (design/developer/, B, shown by default on a hub not on releases). Four cards: what
 * the hub follows, SSH, the wall screens in the house, and restarting it at whichever depth (design/restart/, C). Nothing here is needed to run a house, and the page
 * says so first. A key is added from a phone or computer and never typed on a shared screen: there the SSH card
 * offers a code for this page on a phone instead (the phone board).
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { store, notify, loadDeveloper, restartHub } from './store'
import { allowKeys, askRestart, followChannel, githubKeys, hideDeveloper, qrUrl, removeKey, turnSsh, updateScreen, updateScreens, type DevKey, type DevScreen, type GithubKey, type RestartAsk, type Rung } from './api'
import { RESTARTS, behindScreens, choices, keySource, keyUrl, readKey, restartLine, restartSay, screenBuild, screenState, screenWhere, shortPrint, type Choice } from './developer'
import { isScreen } from './screen'
import { onWall } from './keys'
import { locale } from './lang'
import Icon from './Icon.vue'
import { t } from './words'
import Words from './words/Words.vue'

const d = computed(() => store.developer)
const shared = isScreen() || onWall()
const now = ref(Date.now() / 1000)
let poll: number | undefined
onMounted(() => {
  if (shared) store.devKey = false
  loadDeveloper()
  poll = window.setInterval(() => { now.value = Date.now() / 1000; loadDeveloper() }, 20_000)
})
onUnmounted(() => { window.clearInterval(poll); store.devKey = false })

const busy = ref('')
async function act(what: string, run: () => Promise<unknown>, done = '') {
  if (busy.value) return false
  busy.value = what
  try { await run(); await loadDeveloper(); if (done) notify(done); return true }
  catch (e: any) { if (!e?.canceled) notify(e.message, 'error'); return false }
  finally { busy.value = '' }
}

/* What it follows. Choosing another asks first, in the row: moving is a reinstall and a restart. */
const opts = computed(() => d.value ? choices(d.value) : [])
const moving = computed(() => d.value?.requested.channel ?? null)
const asking = ref<string | null>(null)
const branch = ref('')
function pick(c: Choice) {
  if (c.on || moving.value) return
  asking.value = c.other ? '' : c.id
  branch.value = ''
}
const target = computed(() => asking.value === '' ? branch.value.trim() : asking.value ?? '')
async function move() {
  const to = target.value
  if (!to) return
  if (await act('channel', () => followChannel(to))) asking.value = null
}

/* SSH. The command is the thing to copy; a shared screen has nothing to paste it into, so it only shows it. */
const ssh = computed(() => d.value?.ssh)
const command = computed(() => ssh.value ? `ssh ${ssh.value.user}@${ssh.value.host}` : '')
const canCopy = !shared && !!navigator.clipboard
async function copy() {
  try { await navigator.clipboard.writeText(command.value); notify(t('developer.copied')) } catch { notify(t('developer.copyFailed'), 'error') }
}
const keyLine = (k: DevKey) => [k.type, shortPrint(k.fingerprint),
  k.source === 'pasted' && k.added ? t('developer.pastedOn', { date: new Date(k.added * 1000).toLocaleDateString(locale(), { month: 'long', day: 'numeric' }) }) : keySource(k.source)].join(' · ')
const qrBroken = ref(false)

/* Adding a key, on a phone or computer: from GitHub, ticking which by name, or one pasted line. */
const how = ref<'github' | 'paste'>('github')
const user = ref(''), found = ref<GithubKey[]>([]), looked = ref(''), ticked = ref<Set<string>>(new Set())
let lookTimer: number | undefined
watch(user, u => { window.clearTimeout(lookTimer); lookTimer = window.setTimeout(() => look(u), 500) })
async function look(u: string) {
  const name = u.trim()
  if (!name || name === looked.value) return
  try { found.value = await githubKeys(name); looked.value = name; ticked.value = new Set() }
  catch (e: any) { found.value = []; looked.value = ''; if (!e?.canceled) notify(e.message, 'error') }
}
function tick(k: GithubKey) {
  const s = new Set(ticked.value)
  s.has(k.line) ? s.delete(k.line) : s.add(k.line)
  ticked.value = s
}
const pasted = ref('')
const read = computed(() => readKey(pasted.value))
const allowing = computed(() => how.value === 'github' ? found.value.filter(k => ticked.value.has(k.line)).map(k => k.line) : read.value ? [read.value.line] : [])
const allowWords = computed(() => how.value === 'paste' ? t('developer.allowThis') : t('developer.allowKeys', { n: allowing.value.length }))
async function allow() {
  if (!allowing.value.length) return
  const source = how.value === 'github' ? `github:${looked.value}` : 'pasted'
  if (await act('keys', () => allowKeys(allowing.value, source), t('developer.sshIsOn', { command: command.value }))) {
    store.devKey = false; pasted.value = ''; ticked.value = new Set()
  }
}

/* The screens, each with what it is on and whether it is behind this hub. */
const screens = computed(() => d.value?.screens ?? [])
const behind = computed(() => behindScreens(d.value, now.value))
const state = (s: DevScreen) => screenState(s, now.value)

/* Restarting, at the depth named: the household's row picks for them, this card does not. Each asks once, in its
   row, with the hub's own words for what stops, as everywhere else a restart is asked. */
const restartAsk = ref<RestartAsk | null>(null)
async function askFor(rung: Rung) {
  try { restartAsk.value = await askRestart(rung) } catch (e: any) { notify(e.message, 'error') }
}
async function restartNow() {
  const a = restartAsk.value
  if (!a || busy.value) return
  busy.value = 'restart'
  if (await restartHub(a.rung, !!a.warn)) restartAsk.value = null
  busy.value = ''
}

async function takeAway() {
  if (await act('hide', hideDeveloper)) store.sheet = 'house'
}
</script>

<template>
  <div class="page" v-if="d && store.devKey && !shared">
    <button class="dev-back" @click="store.devKey = false"><Icon name="back" :size="16" />{{ t('house.pageDeveloper') }}</button>
    <p class="page-lede"><Words k="developer.keyLede"><template #user><span class="dev-mono">{{ d.ssh.user }}</span></template></Words></p>
    <div class="dev-seg" role="tablist">
      <button role="tab" :aria-selected="how === 'github'" :class="{ on: how === 'github' }" @click="how = 'github'">{{ t('developer.fromGithubTab') }}</button>
      <button role="tab" :aria-selected="how === 'paste'" :class="{ on: how === 'paste' }" @click="how = 'paste'">{{ t('developer.pasteTab') }}</button>
    </div>
    <div v-if="how === 'github'" class="dev-form">
      <label class="dev-flabel" for="dev-user">{{ t('developer.githubUser') }}</label>
      <input id="dev-user" class="input" v-model="user" autocapitalize="off" autocomplete="off" spellcheck="false" enterkeyhint="search" @keydown.enter="look(user)" />
      <template v-if="looked">
        <p class="dev-flabel dev-found">{{ found.length ? t('developer.githubHas', { user: looked, n: found.length }) : t('developer.githubNone', { user: looked }) }}</p>
        <button v-for="k in found" :key="k.line" class="dev-pk" role="checkbox" :aria-checked="ticked.has(k.line)" :class="{ on: ticked.has(k.line) }" @click="tick(k)">
          <span class="dev-box"><Icon v-if="ticked.has(k.line)" name="check" :size="13" /></span>
          <span><b>{{ k.name }}</b><span class="dev-mono">{{ k.type }} · {{ shortPrint(k.fingerprint) }}</span></span>
        </button>
      </template>
    </div>
    <div v-else class="dev-form">
      <label class="dev-flabel" for="dev-paste">{{ t('developer.pasteLabel') }}</label>
      <textarea id="dev-paste" class="input dev-paste dev-mono" v-model="pasted" rows="4" autocapitalize="off" autocomplete="off" spellcheck="false" :placeholder="t('developer.pastePlaceholder')"></textarea>
      <div class="dev-pk on" v-if="read">
        <span class="dev-box"><Icon name="check" :size="13" /></span>
        <span><b>{{ read.name }}</b><span class="dev-mono">{{ read.type }} · {{ shortPrint(read.fingerprint) }}</span></span>
      </div>
      <p class="dev-flabel dev-warn" v-else-if="pasted.trim()">{{ t('developer.notAKey') }}</p>
    </div>
    <button class="button big dev-cta" :class="{ busy: busy === 'keys' }" :disabled="!allowing.length" @click="allow">{{ allowWords }}</button>
    <p class="dev-foot">{{ t('developer.keyFoot') }}<br><span class="dev-mono">{{ command }}</span></p>
  </div>

  <div class="page" v-else-if="d">
    <div class="dev-head">
      <p class="page-lede">{{ t('developer.lede') }}</p>
      <button class="button small ghost" :class="{ busy: busy === 'hide' }" @click="takeAway">{{ t('developer.takeAway') }}</button>
    </div>
    <div class="dev-cards">
      <div class="dev-col">
        <section class="dev-card" :aria-label="t('developer.follows')">
          <h3>{{ t('developer.follows') }}</h3>
          <template v-for="c in opts" :key="c.id || 'other'">
            <button class="dev-opt" :class="{ on: moving ? c.id === moving : c.on }" :disabled="!!moving && c.id !== moving" @click="pick(c)">
              <span class="dev-dot"></span>
              <span><b>{{ c.title }}</b><span :class="{ 'dev-warn': c.warn }">{{ moving === c.id ? t('developer.movingHere') : c.say }}</span></span>
            </button>
            <div class="dev-ask" v-if="asking !== null && (c.other ? asking === '' : asking === c.id)">
              <input v-if="c.other" class="input" v-model="branch" :placeholder="t('developer.branchPlaceholder')" autocapitalize="off" autocomplete="off" spellcheck="false" @keydown.enter="move" />
              <p>{{ t('developer.moveAsk', { target: c.other ? (branch.trim() || t('developer.thatBranch')) : c.title }) }}</p>
              <span class="dev-acts">
                <button class="button small" :disabled="!target" :class="{ busy: busy === 'channel' }" @click="move">{{ t('developer.moveIt') }}</button>
                <button class="button small ghost" @click="asking = null">{{ t('common.notNow') }}</button>
              </span>
            </div>
          </template>
        </section>

        <section class="dev-card" :aria-label="t('developer.ssh')">
          <h3>{{ t('developer.ssh') }}</h3>
          <template v-if="ssh?.on">
            <div class="dev-cmd"><span class="dev-mono">{{ command }}</span><span class="dev-sub">{{ ssh.ip }}<button v-if="canCopy" class="dev-copy" :aria-label="t('developer.copyLabel')" @click="copy"><Icon name="copy" :size="15" /></button></span></div>
            <div class="dev-key" v-for="k in ssh.keys" :key="k.fingerprint">
              <span>{{ k.name }}<span>{{ keyLine(k) }}</span></span>
              <button class="button small ghost" :class="{ busy: busy === k.fingerprint }" @click="act(k.fingerprint, () => removeKey(k.fingerprint))">{{ t('common.remove') }}</button>
            </div>
            <p class="dev-sub dev-none" v-if="!ssh.keys.length">{{ t('developer.noKeys') }}</p>
            <div class="dev-row">
              <span class="dev-sub" v-if="shared">{{ t('developer.addFromPhone') }}</span>
              <button class="button small ghost" v-else @click="store.devKey = true">{{ t('developer.addKey') }}</button>
              <button class="button small ghost" :class="{ busy: busy === 'ssh' }" :disabled="ssh.pending" @click="act('ssh', () => turnSsh(false))">{{ t('developer.turnOff') }}</button>
            </div>
          </template>
          <template v-else-if="ssh">
            <p class="dev-say">{{ ssh.pending ? t('developer.turningOn') : t('developer.off') }}</p>
            <div class="dev-off" v-if="shared">
              <img v-if="!qrBroken" class="dev-qr" :src="qrUrl(keyUrl(ssh.host))" :alt="t('developer.qrAlt')" width="92" height="92" @error="qrBroken = true" />
              <span class="dev-sub"><Words k="developer.offWall"><template #host><span class="dev-ink">{{ ssh.host }}</span></template></Words></span>
            </div>
            <div class="dev-row" v-else>
              <span class="dev-sub">{{ t('developer.offHere') }}</span>
              <button class="button small" @click="store.devKey = true">{{ t('developer.addKey') }}</button>
            </div>
          </template>
        </section>
      </div>

      <div class="dev-col">
      <section class="dev-card" :aria-label="t('developer.screens')">
        <h3>{{ t('developer.screens') }}</h3>
        <p class="dev-say">{{ screens.length ? t('developer.screensSay') : t('developer.noScreens') }}</p>
        <table class="dev-table" v-if="screens.length">
          <thead><tr><th>{{ t('developer.screenCol') }}</th><th>{{ t('developer.followsCol') }}</th><th></th></tr></thead>
          <tbody>
            <tr v-for="s in screens" :key="s.id">
              <td>{{ s.name }}<span class="dev-m dev-mono">{{ screenWhere(s, now) }}</span></td>
              <td>{{ s.channel }}<span class="dev-m dev-mono">{{ screenBuild(s) }}</span></td>
              <td class="dev-end">
                <span class="dev-ok" v-if="state(s) === 'current'"><Icon name="check" :size="14" /> {{ t('developer.screenUpToDate') }}</span>
                <button class="button small" v-else-if="state(s) === 'behind'" :class="{ busy: busy === s.id }" @click="act(s.id, () => updateScreen(s.id))">{{ t('developer.updateNow') }}</button>
                <span class="dev-sub" v-else-if="state(s) === 'updating'">{{ t('developer.screenUpdating') }}</span>
                <span class="dev-sub" v-else-if="state(s) === 'quiet'">{{ t('developer.notAnswering') }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <div class="dev-row" v-if="screens.length">
          <span class="dev-sub">{{ t('developer.updateRestarts') }}</span>
          <button class="button small ghost" v-if="behind.length" :class="{ busy: busy === 'all' }" @click="act('all', updateScreens)">{{ t('developer.updateAll') }}</button>
        </div>
      </section>

      <section class="dev-card" :aria-label="t('developer.restart')" v-if="d.restart">
        <h3>{{ t('developer.restart') }}</h3>
        <p class="dev-say">{{ restartSay(d.restart, now) }}</p>
        <template v-for="r in RESTARTS" :key="r.rung">
          <div class="dev-step">
            <span>{{ r.name }}<span>{{ restartLine(d.restart, r.rung, r.what) }}</span></span>
            <button class="button small ghost" :disabled="!!store.restarting" @click="askFor(r.rung)">{{ t('developer.restart') }}</button>
          </div>
          <div class="dev-ask" v-if="restartAsk?.rung === r.rung">
            <p>{{ t('developer.restartDark', { keeps: restartAsk.keeps, howLong: restartAsk.how_long }) }}</p>
            <p v-for="(line, i) in [...restartAsk.flight, restartAsk.warn, restartAsk.blocked].filter(Boolean)" :key="i" class="dev-warn">{{ line }}</p>
            <p v-if="!restartAsk.may" class="dev-warn">{{ t('developer.needsCode') }}</p>
            <span class="dev-acts">
              <button class="button small" v-if="restartAsk.may && !restartAsk.blocked" :class="{ busy: busy === 'restart' }" @click="restartNow">{{ restartAsk.yes }}</button>
              <button class="button small ghost" @click="restartAsk = null">{{ t('common.notNow') }}</button>
            </span>
          </div>
        </template>
      </section>
      </div>
    </div>
  </div>
</template>
