<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { failed } from './code'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { store, notify, loadRoutines, loadAssistant, visibleRooms, deviceById, done, keepDone } from './store'
import { enableRoutine, say, addRoutine, approveDraft, discardDraft, setAssistantKey, setEntry, act, roomsOf, type Device, type Routine, type Proposal } from './api'
import { routineWords } from './why'
import { tonight as tonightOf, sentenceText, isClock, marksBetween, place, timeWord, fromShape, needs, thingChoices, removedRoutines, type Shape } from './routine'
import RoutineCard from './RoutineCard.vue'
import Icon from './Icon.vue'
import { t } from './words'

/* The routines sheet (design/routines/, all three together): where every routine lives however it was made. Say
   one at the top or start one with New routine; Tonight draws the evening; each row opens the same card the
   command box reads a routine back on. The assistant's drafts still wait here for an OK. */
const busy = ref('')
const groups = computed(() => {
  const order = ['home', ...visibleRooms().map(r => r.id)]
  const by = new Map<string, Routine[]>()
  // A rule naming several rooms is listed under each of them -- one rule, so its switch is the same switch
  // wherever you find it, and the line underneath says which rooms it moves.
  for (const r of [...store.routines, ...drained.value]) for (const id of roomsOf(r)) by.set(id, [...(by.get(id) ?? []), r])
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

/* saying one: the command box's own grammar, so a sentence with a time comes back as a routine on the card */
const text = ref(''), asking = ref(false), note = ref(''), proposal = ref<(Proposal & { said: string }) | null>(null), doing = ref(false)
const composing = ref<Routine | null>(null)
async function ask() {
  const said = text.value.trim()
  if (!said || asking.value) return
  asking.value = true; note.value = ''; proposal.value = null; composing.value = null; shaping.value = null; editing.value = ''
  try {
    const r = await say(said, null, false)
    text.value = ''
    if (r.kind === 'routine') composing.value = r.routine
    else if (r.kind === 'action') { proposal.value = r; note.value = t('routines.proposalReady') }
    else if (r.kind === 'rule') { note.value = t('routines.draftReady'); loadRoutines() }
    else if (r.kind === 'done' || r.kind === 'answer') note.value = r.text
    else if (r.kind === 'explain') note.value = r.answer
  } catch (e: any) { note.value = e.message }
  asking.value = false
}

/* New routine: a common shape first, then the thing it is about, then the card */
const shaping = ref<Shape | 'choosing' | null>(null)
const SHAPES: { k: Shape; label: string; icon: string }[] = [
  { k: 'evening', label: t('routines.shapeEvening'), icon: 'sun' },
  { k: 'bedtime', label: t('routines.shapeBedtime'), icon: 'moon' },
  { k: 'home', label: t('routines.shapeHome'), icon: 'home' },
  { k: 'door', label: t('routines.shapeDoor'), icon: 'contact' },
  { k: 'blank', label: t('routines.shapeBlank'), icon: 'clock' },
]
const choices = computed(() => shaping.value && shaping.value !== 'choosing' ? thingChoices(needs(shaping.value)) : [])
function newRoutine() { composing.value = null; editing.value = ''; note.value = ''; shaping.value = shaping.value ? null : 'choosing' }
function chose(d: Device) { if (shaping.value && shaping.value !== 'choosing') { composing.value = fromShape(shaping.value, d); shaping.value = null } }
/* "Make a routine with the Christmas tree", from a lamp's own pane */
watch(() => store.routineFor, id => {
  if (!id) return
  store.routineFor = null
  const d = deviceById(id); if (!d) return
  editing.value = ''; shaping.value = null; composing.value = fromShape('blank', d)
}, { immediate: true })
function keptNew(r: Routine) { composing.value = null; notify(t('routines.keptNote', { name: r.name })) }

/* a row opens its card in its own place, and says itself the way the card does */
const rowWords = (r: Routine) => isClock(r.when) || r.until ? sentenceText(r) : routineWords(r)
const editing = ref('')
function openRow(r: Routine) { composing.value = null; shaping.value = null; editing.value = editing.value === r.id ? '' : r.id }
function removed(r: Routine) {
  editing.value = ''
  removedRoutines[r.id] = { routine: r, at: Date.now() }
  keepDone(`routine:${r.id}`, 'removed')
}
async function bringBack(id: string) {
  const was = removedRoutines[id]; if (!was || busy.value) return
  busy.value = id
  try { const { id: _, ...routine } = was.routine; await addRoutine({ routine }); delete removedRoutines[id]; delete done[`routine:${id}`]; await loadRoutines() }
  catch (e: any) { notify(e.message, 'error') }
  busy.value = ''
}
const drained = computed(() => Object.values(removedRoutines).filter(x => done[`routine:${x.routine.id}`]).map(x => x.routine))

/* tonight, on its own: 4 PM to midnight */
const tn = computed(() => tonightOf(new Date(), store.routines))
const TN = { from: 16 * 60, to: 24 * 60 }
const tnMarks = computed(() => marksBetween(TN.from, TN.to))
watch(composing, async c => { if (c) { await nextTick(); document.querySelector('.routines-new .rcard')?.scrollIntoView({ block: 'nearest' }) } })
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

    <div class="ask routines-new">
      <div class="routines-top">
        <form class="search" @submit.prevent="ask">
          <Icon name="sparkle" :size="18" />
          <input v-model="text" :disabled="asking" :placeholder="t('routines.askPlaceholder')" :aria-label="t('routines.askLabel')" data-keys="command" autocomplete="off" spellcheck="false" />
          <button class="button small" type="submit" :class="{ busy: asking }" :disabled="!text.trim()">{{ asking ? t('routines.thinking') : t('routines.ask') }}</button>
        </form>
        <button class="button small routines-add" :aria-expanded="!!shaping" @click="newRoutine"><Icon name="plus" :size="16" />{{ t('routines.newRoutine') }}</button>
      </div>
      <div class="routines-shapes" v-if="shaping === 'choosing'">
        <span class="label">{{ t('routines.startFrom') }}</span>
        <div class="chips">
          <button v-for="sh in SHAPES" :key="sh.k" class="chip-btn" @click="shaping = sh.k"><Icon :name="sh.icon" :size="15" />{{ sh.label }}</button>
        </div>
      </div>
      <div class="routines-shapes" v-else-if="shaping">
        <span class="label">{{ shaping === 'door' ? t('routines.pickDoor') : t('routines.pickThing') }}</span>
        <p class="page-status" v-if="!choices.length">{{ shaping === 'door' ? t('routines.noDoors') : t('routines.noThings') }}</p>
        <div class="routines-things" v-for="g in choices" :key="g.room">
          <span class="routines-things-room">{{ g.room }}</span>
          <div class="chips"><button v-for="d in g.things" :key="d.id" class="chip-btn" @click="chose(d)">{{ d.name }}</button></div>
        </div>
        <button class="linkish" @click="shaping = 'choosing'">{{ t('routines.backToShapes') }}</button>
      </div>
      <RoutineCard v-if="composing" :routine="composing" fresh @kept="keptNew" @close="composing = null" />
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
    <details class="section" v-if="!store.assistant?.configured && store.assistant?.available">
      <summary>{{ t('routines.connectSummary') }}</summary>
      <p class="field-hint">{{ t('routines.connectHint') }}</p>
      <form class="search" @submit.prevent="connect">
        <input v-model="key" type="password" :disabled="connecting" :placeholder="t('routines.keyPlaceholder')" :aria-label="t('routines.keyLabel')" />
        <button class="button small" type="submit" :class="{ busy: connecting }" :disabled="!key.trim()">{{ connecting ? t('routines.checking') : t('routines.connect') }}</button>
      </form>
      <p class="field-err" v-if="keyNote">{{ keyNote }}</p>
    </details>

    <section class="tonight" v-if="tn.items.length || tn.dark.length">
      <h3 class="label routines-head">{{ t('routines.tonightHead') }}<span class="routines-note" v-if="tn.dark.length">{{ t('routines.tonightDark', { names: tn.dark.join(', ') }) }}</span></h3>
      <div class="tonight-line" aria-hidden="true">
        <span class="rcard-axis"></span>
        <span class="rcard-on" v-for="sp in tn.spans" :key="sp.id" :style="{ left: place(TN, sp.from) + '%', width: (place(TN, sp.to) - place(TN, sp.from)) + '%' }"></span>
        <span class="tonight-dot" v-for="(it, i) in tn.items" :key="i" :style="{ left: place(TN, it.at) + '%' }"></span>
        <span v-for="m in tnMarks" :key="m.at" class="rcard-tick" :class="[{ named: m.named }, m.edge]" :style="{ left: place(TN, m.at) + '%' }">{{ m.label }}</span>
      </div>
      <ul class="tonight-list">
        <li v-for="(it, i) in tn.items" :key="i"><button class="tonight-item" @click="openRow(store.routines.find(r => r.id === it.id)!)"><span class="tonight-at">{{ timeWord(it.at) }}</span><span>{{ it.text }}</span></button></li>
      </ul>
    </section>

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
        <template v-for="r in g.rules" :key="r.id">
          <li class="routine-gone" v-if="done[`routine:${r.id}`] && removedRoutines[r.id]">
            <span class="routine-text"><span class="routine-name">{{ r.name }}</span><span class="routine-sub">{{ t('routines.removedLine') }}</span></span>
            <button class="button small" :class="{ busy: busy === r.id }" @click="bringBack(r.id)">{{ t('routines.bringBack') }}</button>
          </li>
          <li class="routine-editing" v-else-if="editing === r.id">
            <RoutineCard :routine="r" @kept="editing = ''" @close="editing = ''" @removed="removed" />
          </li>
          <li v-else :class="{ off: !on(r) }">
            <button class="routine-text routine-open" :aria-label="t('routines.openRoutine', { name: r.name })" @click="openRow(r)"><span class="routine-name">{{ r.name }}</span><span class="routine-sub">{{ rowWords(r) }}</span></button>
            <button class="toggle" role="switch" :aria-checked="on(r)" :aria-label="t(on(r) ? 'routines.switchOn' : 'routines.switchOff', { name: r.name })" :class="{ on: on(r), busy: busy === r.id }" @click="flip(r)"><span class="knob"></span></button>
          </li>
        </template>
      </ul>
    </template>
    <p class="page-status" v-if="!store.routines.length && !store.routineErrors.length && !store.drafts.length">{{ t('routines.none') }}</p>
    <div class="add-block" v-if="store.routineErrors.length">
      <h3 class="label routines-head">{{ t('routines.errorsHead') }}</h3>
      <p class="page-status" v-if="store.routinesUnreadable">{{ t('routines.errorsFile') }}</p>
      <template v-else>
        <p class="page-status">{{ t('routines.errorsLede', { n: store.routinesBroken.length || store.routineErrors.length }) }}</p>
        <ul class="routine-errors"><li v-for="(b, i) in store.routinesBroken" :key="i">{{ b.name ?? t('routines.errorsNumber', { n: b.n ?? i + 1 }) }}</li></ul>
      </template>
    </div>
    <p class="page-foot" v-if="store.assistant?.configured">{{ t('routines.footAssistant') }}</p>
    <p class="page-foot" v-else>{{ t('routines.footNoAssistant') }}</p>
  </div>
</template>
