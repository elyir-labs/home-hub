<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { failed } from './code'
import { computed, onMounted, ref } from 'vue'
import { store, notify, loadRoutines, loadAssistant, visibleRooms } from './store'
import { enableRoutine, draftRoutine, approveDraft, discardDraft, setAssistantKey, setEntry, act, roomsOf, type Routine, type Proposal } from './api'
import { routineWords } from './why'
import Icon from './Icon.vue'
import { t } from './words'

/* The routines sheet: every rule by room with a switch; the assistant's drafts waiting for an OK; and a box to ask for one
   in plain words. The panel never edits a rule by hand. */
const busy = ref('')
const groups = computed(() => {
  const order = ['home', ...visibleRooms().map(r => r.id)]
  const by = new Map<string, Routine[]>()
  // A rule naming several rooms is listed under each of them -- one rule, so its switch is the same switch
  // wherever you find it, and the line underneath says which rooms it moves.
  for (const r of store.routines) for (const id of roomsOf(r)) by.set(id, [...(by.get(id) ?? []), r])
  const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? 999 : i }
  return [...by.keys()].sort((a, b) => rank(a) - rank(b))
    .map(id => ({ id, name: roomName(id), rules: by.get(id)! }))
})
const roomName = (id: string) => id === 'home' ? t('routines.wholeHouse') : id === 'entry' ? t('routines.entranceHead') : store.rooms.find(r => r.id === id)?.name ?? id
const roomNames = (r: Routine) => roomsOf(r).map(roomName).join(' · ')
const hasEntryRules = computed(() => store.routines.some(r => roomsOf(r).includes('entry')))

/* where you come in: the rooms an "entry" routine runs in */
const pickable = computed(() => visibleRooms().filter(r => r.id !== 'unassigned'))
const saving = ref(false)
async function toggleEntry(id: string) {
  if (saving.value) return
  const was = store.entry
  store.entry = was.includes(id) ? was.filter(x => x !== id) : [...was, id]
  saving.value = true
  try { store.entry = (await setEntry(store.entry)).entry } catch (e: any) { store.entry = was; notify(e.message, 'error') }
  saving.value = false
}
const on = (r: Routine) => r.enabled !== false

async function flip(r: Routine) {
  if (busy.value) return
  const want = !on(r)
  busy.value = r.id; r.enabled = want
  try { await enableRoutine(r.id, want) } catch (e: any) { r.enabled = !want; notify(failed(t('common.didntStick'), e), 'error') }
  busy.value = ''
}

/* asking for one */
const text = ref(''), asking = ref(false), note = ref(''), proposal = ref<Proposal | null>(null), doing = ref(false)
async function ask() {
  const said = text.value.trim()
  if (!said || asking.value) return
  asking.value = true; note.value = ''; proposal.value = null
  try {
    const d = await draftRoutine(said)
    text.value = ''
    if ('kind' in d && d.kind === 'action') { proposal.value = d; note.value = t('routines.proposalReady') }
    else {
      if (!store.drafts.some(x => x.id === (d as Routine).id)) store.drafts = [...store.drafts, d as Routine]   // the stream usually beats us to it
      note.value = t('routines.draftReady')
    }
  } catch (e: any) { note.value = e.message }
  asking.value = false
}
async function doIt() {
  const p = proposal.value; if (!p || doing.value) return
  doing.value = true
  try { await act(p.device, p.action, Object.keys(p.data).length ? p.data : undefined); notify(p.name); proposal.value = null; note.value = '' }
  catch (e: any) { notify(failed(t('common.didntWork'), e), 'error') }
  doing.value = false
}
async function approve(d: Routine) {
  if (busy.value) return
  busy.value = d.id
  try { await approveDraft(d.id); store.drafts = store.drafts.filter(x => x.id !== d.id); notify(t('routines.approved', { name: d.name })); loadRoutines() }
  catch (e: any) { notify(e.message, 'error') }
  busy.value = ''
}
async function discard(d: Routine) {
  if (busy.value) return
  busy.value = d.id
  try { await discardDraft(d.id); store.drafts = store.drafts.filter(x => x.id !== d.id) } catch (e: any) { notify(e.message, 'error') }
  busy.value = ''
}

/* connecting the assistant, when nobody put a key on the hub */
const key = ref(''), connecting = ref(false), keyNote = ref('')
async function connect() {
  if (!key.value.trim() || connecting.value) return
  connecting.value = true; keyNote.value = ''
  try { store.assistant = await setAssistantKey(key.value.trim()); key.value = ''; notify(t('routines.connected')) }
  catch (e: any) { keyNote.value = e.message }
  connecting.value = false
}

onMounted(() => { loadRoutines(); loadAssistant() })
</script>

<template>
  <div class="page">
    <p class="page-lede">{{ t('routines.lede') }}</p>

    <div class="ask" v-if="store.assistant?.configured">
      <form class="search" @submit.prevent="ask">
        <Icon name="sparkle" :size="18" />
        <input v-model="text" :disabled="asking" :placeholder="t('routines.askPlaceholder')" :aria-label="t('routines.askLabel')" />
        <button class="button small" type="submit" :class="{ busy: asking }" :disabled="!text.trim()">{{ asking ? t('routines.thinking') : t('routines.ask') }}</button>
      </form>
      <p class="page-status" v-if="note">{{ note }}</p>
      <ul class="drafts" v-if="proposal">
        <li>
          <span class="routine-text">
            <span class="routine-name">{{ proposal.name }}</span>
            <span class="routine-sub">{{ t('routines.proposalWhen', { device: proposal.device_name }) }}</span>
            <span class="draft-said">{{ t('routines.youSaid', { said: proposal.said }) }}</span>
          </span>
          <span class="draft-actions">
            <button class="button small" :class="{ busy: doing }" @click="doIt">{{ t('routines.doIt') }}</button>
            <button class="button small ghost" @click="proposal = null; note = ''">{{ t('common.notNow') }}</button>
          </span>
        </li>
      </ul>
    </div>
    <details class="section" v-else-if="store.assistant?.available">
      <summary>{{ t('routines.connectSummary') }}</summary>
      <p class="field-hint">{{ t('routines.connectHint') }}</p>
      <form class="search" @submit.prevent="connect">
        <input v-model="key" type="password" :disabled="connecting" :placeholder="t('routines.keyPlaceholder')" :aria-label="t('routines.keyLabel')" />
        <button class="button small" type="submit" :class="{ busy: connecting }" :disabled="!key.trim()">{{ connecting ? t('routines.checking') : t('routines.connect') }}</button>
      </form>
      <p class="field-err" v-if="keyNote">{{ keyNote }}</p>
    </details>

    <template v-if="store.drafts.length">
      <h3 class="label routines-head">{{ t('routines.waitingHead') }}</h3>
      <ul class="drafts">
        <li v-for="d in store.drafts" :key="d.id">
          <span class="routine-text">
            <span class="routine-name">{{ d.name }}</span>
            <span class="routine-sub">{{ roomNames(d) }} · {{ routineWords(d) }}</span>
            <span class="draft-said" v-if="d.said">{{ t('routines.youSaid', { said: d.said }) }}</span>
            <span class="draft-said" v-else-if="d.why">{{ t('routines.noticed', { why: d.why }) }}</span>
          </span>
          <span class="draft-actions">
            <button class="button small" :class="{ busy: busy === d.id }" @click="approve(d)">{{ t('routines.approve') }}</button>
            <button class="button small ghost" :class="{ busy: busy === d.id }" @click="discard(d)">{{ t('routines.discard') }}</button>
          </span>
        </li>
      </ul>
    </template>

    <template v-if="hasEntryRules || store.entry.length">
      <h3 class="label routines-head">{{ t('routines.entranceHead') }}</h3>
      <p class="page-status entry-hint">{{ t('routines.entranceHint') }}</p>
      <div class="chips">
        <button v-for="r in pickable" :key="r.id" class="chip-btn" :class="{ on: store.entry.includes(r.id) }" :aria-pressed="store.entry.includes(r.id)" @click="toggleEntry(r.id)">
          <Icon v-if="store.entry.includes(r.id)" name="check" :size="15" />{{ r.name }}
        </button>
      </div>
    </template>

    <template v-for="g in groups" :key="g.id">
      <h3 class="label routines-head">{{ g.name }}<span class="routines-note" v-if="g.id === 'entry' && !store.entry.length">{{ t('routines.pickRoomsFirst') }}</span></h3>
      <ul class="routines">
        <li v-for="r in g.rules" :key="r.id" :class="{ off: !on(r) }">
          <span class="routine-text"><span class="routine-name">{{ r.name }}</span><span class="routine-sub">{{ routineWords(r) }}</span></span>
          <button class="toggle" role="switch" :aria-checked="on(r)" :aria-label="t(on(r) ? 'routines.switchOn' : 'routines.switchOff', { name: r.name })" :class="{ on: on(r), busy: busy === r.id }" @click="flip(r)"><span class="knob"></span></button>
        </li>
      </ul>
    </template>
    <p class="page-status" v-if="!store.routines.length && !store.routineErrors.length && !store.drafts.length">{{ t('routines.none') }}</p>
    <div class="add-block" v-if="store.routineErrors.length">
      <h3 class="label routines-head">{{ t('routines.errorsHead') }}</h3>
      <p class="page-status">{{ t('routines.errorsLede') }}</p>
      <ul class="routine-errors"><li v-for="e in store.routineErrors" :key="e">{{ e }}</li></ul>
    </div>
    <p class="page-foot" v-if="store.assistant?.configured">{{ t('routines.footAssistant') }}</p>
    <p class="page-foot" v-else>{{ t('routines.footNoAssistant') }}</p>
  </div>
</template>
