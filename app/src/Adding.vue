<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { finishSwitch, getSuggestions, keepBoth, moveDevice, renameDevice, takeOver, type Device } from './api'
import { store, cap, notify, refreshFound, loadHealth, keepLooking, foundCount, deviceById } from './store'
import { doors, FITS, SLOW_AFTER, SLOW_HOW_LONG, stagesOf, stripWaiting, unitKind, type Act, type Caught, type Door, type Proof, type Stopped, type Working, BY_CODE } from './adding'
import { isGarageKnock, isThermostatKnock, knockWords } from './knock'
import { switchStopped, switchWaiting } from './addingSwitch'
import { partWord, unitsOf, type UnitRow } from './units'
import { candidateSub, noteKept, noteReplaced, ticks, tookSentence, type Candidate, type TookOver } from './replaced'
import { failed as failedWith } from './code'
import Icon from './Icon.vue'
import Blink from './prove/Blink.vue'
import Tap from './prove/Tap.vue'
import Press from './prove/Press.vue'
import Code from './prove/Code.vue'
import SignIn from './prove/SignIn.vue'
import House from './prove/House.vue'
import AddPrinters from './AddPrinters.vue'
import SwitchSetup from './SwitchSetup.vue'
import { t } from './words'
import Words from './words/Words.vue'

/*
 * THE SHELL. It owns the four beats and every button on them, and it knows nothing about radios.
 *
 * 1 choose   what have you got -- four doors, and whatever is already waiting
 * 2 prove    which one is yours -- one of the pieces in prove/, which draws its middle and nothing else
 * 3 working  letting it in -- one bar, one sentence, one honest how-long
 * 4 in       it's in, which room -- the same ending for every route
 *
 * A piece never draws a title, a button or a progress bar of its own: it says what it needs from the
 * person, and hands back `working`, `caught` or `wrong`. Which is why every route ends up saying the
 * same words -- there is only one place left that says them. design/adding/Shell.dc.html.
 *
 * The piece STAYS MOUNTED through beat three, hidden, because it is the thing doing the work and
 * unmounting it would cancel what it is waiting on.
 */
const emit = defineEmits<{ busy: [boolean] }>()
/* A conversation the house already has open, handed over by whatever offered it (signing an account
   in again from Home). It is the same machinery as adding by brand, so it opens that piece directly. */
const props = defineProps<{ resume?: string | null }>()

const PIECE = { tap: Tap, blink: Blink, press: Press, code: Code, signin: SignIn, house: House }
type Beat = 'choose' | 'prove' | 'working' | 'in' | 'wrong' | 'switch'

const beat = ref<Beat>('choose')
/* What the conversation is about, in the door's own words. It is a string and not the door itself
   because nothing past beat one needs the rest of a door -- and because the things that turn up on
   their own have a name but never had a door. */
const where = ref('')
/* The proof is the door's to begin with, and the piece's to change: a switch whose code can be
   reached swaps blink for code without leaving the conversation, and the heading stays put. */
const proof = ref<Proof | null>(null)
const hint = ref<string | null>(null)      // a flow id or a code mode the piece is opened on
const work = ref<Working | null>(null)
const got = ref<Caught | null>(null)
const wrong = ref<{ text: string; retry: boolean } & Stopped | null>(null)
/* The stage the house is on while beat three runs, asked for each second, and since when: a stage that
   runs long says so on its own line (design/adding-wait/, B). */
const at = ref(0), atSince = ref(0), now = ref(0)
let watching = 0
function unwatch() { clearInterval(watching); watching = 0 }
function follow(w: Working) {
  unwatch()
  at.value = w.at ?? 0; atSince.value = now.value = Date.now()
  if (!w.stages) return
  const mine = watching = window.setInterval(async () => {
    now.value = Date.now()
    const where = await w.watch?.().catch(() => null)
    if (watching === mine && where != null && where > at.value) { at.value = where; atSince.value = Date.now() }
  }, 1000)
}
const slow = computed(() => now.value - atSince.value > SLOW_AFTER)
const stages = computed(() =>
  beat.value === 'working' && work.value?.stages ? stagesOf(work.value.stages, at.value, { slow: slow.value })
  : beat.value === 'wrong' && wrong.value?.stages ? stagesOf(wrong.value.stages, wrong.value.at ?? 0, { stopped: wrong.value.text })
  : null)
onUnmounted(unwatch)
const attempt = ref(0)                     // bumping this remounts the piece, which is what Try again means
/* What the piece wants offering besides leaving. It says what it needs; this screen says it in the
   house's words, in the house's order, with "Not now" after it. */
const acts = ref<Act[]>([])
/* A piece may rename the screen it is on -- a maker's form has its own title, and a flow that gave up
   says so in the heading. It never gets to draw that heading itself. */
const said = ref('')
const saidDone = ref(false)                // ...and say that the screen it renamed is good news, which gets the tick

const open = computed(() => beat.value !== 'choose')
watch(open, v => emit('busy', v), { immediate: true })

/* The heading is the door's, for the whole conversation. What you touched stays put: choosing a door
   does not make it vanish, it becomes the name of the screen it opened. */
const switchDone = computed(() => beat.value === 'switch' && !!said.value)
const heading = computed(() => {
  if (beat.value === 'prove' && said.value) return said.value
  if (beat.value === 'in') return t('adding.added')
  if (beat.value === 'switch') return said.value || where.value
  if (beat.value === 'wrong') return wrong.value?.joined ? t('adding.joinedNotSet') : wrong.value?.later ? BY_CODE.later : t('adding.notAdded')
  if (beat.value === 'working') return work.value?.text ?? t('adding.addingIt')
  return where.value || t('adding.whatAdding')
})

/* Everything a conversation carried, put down. Called on the way into one and on the way out of it,
   so no answer from the last one can be left lying on the screen of the next. */
function clear() {
  wrong.value = null; got.value = null; work.value = null; acts.value = []; said.value = ''; saidDone.value = false
}
function knock(d: Door) {
  clear(); where.value = d.title; proof.value = d.proof; hint.value = null
  beat.value = 'prove'
}
/* Something already waiting is beat one already answered: it opens the piece that can finish it. */
function open_(p: Proof, on: string | null, title: string) {
  clear(); where.value = title; proof.value = p; hint.value = on
  beat.value = 'prove'
}

/* ---- what the pieces hand back ---- */
/* Beat three has nothing to tap but the way out. Whatever the piece was offering while it asked --
   "That's the one", "Try the next one" -- is answered and gone the moment it starts working. */
const working = (w: Working) => { acts.value = []; work.value = w; beat.value = 'working'; follow(w) }
function caught(c: Caught) {
  acts.value = []
  got.value = c; name.value = c.name ?? ''; placed.value = ''
  took.value = null; asking.value = null; keptName.value = ''
  guessed.value = {}; changing.value = {}; chosen.value = {}
  // A wall switch is not finished by a room and a name: it is set up on its light (design/switch-setup/, C).
  if (c.switch) { said.value = ''; beat.value = 'switch'; return }
  beat.value = 'in'
  refreshFound(); loadHealth()
  if (several.value.length) guess()
  lookForOld(c)
}
const failed = (text: string, retry = true, stopped: Stopped = {}) => { unwatch(); acts.value = []; wrong.value = { text, retry, ...stopped }; beat.value = 'wrong' }

/* ---- leaving, which is the same word and the same place on every screen ---- */
function notNow() {
  if (props.resume) return void (store.sheet = null)   // a handed-over conversation is the house's; walking away leaves it open
  clear(); where.value = ''; proof.value = null; hint.value = null
  beat.value = 'choose'
  refreshFound()
}
/* A switch that joined and was not finished has stopped blinking and answers no search, so looking for
   it again finds nothing. Try again picks up that same switch where it stopped. */
async function again() {
  const joined = wrong.value?.joined
  if (!joined) { attempt.value++; clear(); beat.value = 'prove'; return }
  working(switchWaiting(2))
  try {
    const r = await finishSwitch(joined)
    if (r.state === 'failed') return failed(r.text ?? t('adding.switchUnfinished'), true, switchStopped({ ...r, switch: joined }))
    caught({ device_id: r.device_id, name: r.name, switch: joined })
  } catch (e: any) { failed(e.message, true, { joined }) }
}

/* ---- beat four ---- */
const rooms = computed(() => store.rooms.filter(r => r.id !== 'unassigned'))
const placed = ref('')
const name = ref('')
const busy = ref(false)
/* A tapped room is placed at once and STAYS ON SCREEN as the chosen one -- it is the undo, and the
   screen it is on is not finished with. Nothing here vanishes under the finger that touched it. */
async function place(id: string) {
  if (!got.value?.device_id || busy.value) return
  busy.value = true
  const was = placed.value
  placed.value = id
  try { await moveDevice(got.value.device_id, id) }
  catch (e: any) { placed.value = was; notify(e.message, 'error') }
  busy.value = false
}
/* ---- beat four, for a thermostat put up in place of the old one (design/matter-thermostat/, C) ----
   The brain takes over from a thermostat that stopped answering when it came off the wall, and says so
   here; with the old one still answering it asks instead. Keep both is the undo, and stays on the room. */
const took = ref<(TookOver & { id: string }) | null>(null)
const asking = ref<Candidate[] | null>(null)
const keptName = ref('')
function thermostatOf(id?: string): Device | null {
  const d = id ? deviceById(id) : undefined
  if (!d) return null
  if (cap(d) === 'climate') return d
  return store.rooms.flatMap(r => r.devices).find(x => !!d.hw && x.hw === d.hw && cap(x) === 'climate') ?? null
}
async function lookForOld(c: Caught) {
  const stat = thermostatOf(c.device_id) ?? (c.ids ?? []).map(id => deviceById(id)).find((d): d is Device => !!d && cap(d) === 'climate') ?? null
  if (!stat) return
  const mine = got.value       // the reactive copy: a later add replaces it, and this answer is then for nobody
  try {
    const r = await takeOver(stat.id)
    if (got.value !== mine) return
    if (r.took) tookOver(stat.id, r.took)
    else if (r.ask?.length) asking.value = r.ask
  } catch { /* the house said nothing it could act on: Added. stays as it always was */ }
}
function tookOver(id: string, k: TookOver) {
  took.value = { ...k, id }; asking.value = null; placed.value = k.room_id ?? ''
  noteReplaced(id, k)
}
async function instead(from: string) {
  const stat = thermostatOf(got.value?.device_id) ?? thermostatOf(got.value?.ids?.find(id => thermostatOf(id)))
  if (!stat || busy.value) return
  busy.value = true
  try { const r = await takeOver(stat.id, from); if (r.took) tookOver(stat.id, r.took) }
  catch (e: any) { notify(failedWith(t('adding.takeOverFailed'), e), 'error') }
  busy.value = false
}
async function bothStay() {
  const k = took.value
  if (!k || busy.value) return
  busy.value = true
  try {
    await keepBoth(k.id)
    noteKept(k.id); keptName.value = k.name; took.value = null
  } catch (e: any) { notify(failedWith(t('adding.keepBothFailed'), e), 'error') }
  busy.value = false
}
const tickList = computed(() => took.value ? ticks(took.value) : [])
const tookSaid = computed(() => took.value ? tookSentence(took.value) : null)
function openRoutines() { store.sheet = 'routines' }

async function done() {
  if (took.value) return notNow()
  const g = got.value
  if (g?.device_id && name.value.trim() && name.value.trim() !== g.name) {
    try { await renameDevice(g.device_id, name.value.trim(), g.unit) } catch (e: any) { notify(e.message, 'error') }
  }
  if (placed.value) notify(t('adding.placedToast', { name: name.value.trim() || g?.name || t('adding.it'), room: rooms.value.find(r => r.id === placed.value)?.name ?? t('adding.room') }))
  notNow()
}
/* An account that brought in six things at once has no one room to be put in. The house does not
   pretend otherwise: it offers the screen that places them, rather than a paragraph about it. */
function intoRooms() {
  store.justAdded = { from: got.value?.from, ids: got.value?.ids ?? [], at: Date.now() }
  store.goRoom = 'unassigned'; store.sheet = null
}

/* ---- beat four, for a few things at once (design/arrived/, C) ----
   What one add brought, a row a thing. Anything the house's own reasoning can place from its name -- an
   Ecobee sensor somebody called Bedroom -- is placed the moment this appears, and says so with Change
   beside it as its undo. Only what nothing places is asked. Never the assistant's guesses: this is a
   move made before anybody taps, and it has to be one a person would make from the name alone. */
const several = computed<UnitRow[]>(() => {
  const ids = got.value?.ids ?? []
  if (!ids.length) return []
  const rows = unitsOf(ids.map(deviceById).filter((d): d is Device => !!d))
  return rows.length > 1 && rows.length <= FITS ? rows : []
})
const guessed = ref<Record<string, string>>({})     // row key -> the room the house put it in
const changing = ref<Record<string, boolean>>({})
const chosen = ref<Record<string, string>>({})      // what was picked here, shown at once rather than when the house echoes it
const roomOfRow = (u: UnitRow) => chosen.value[u.key] ?? deviceById(u.lead.id)?.room_id ?? ''
const roomName = (id: string) => store.rooms.find(r => r.id === id)?.name ?? t('adding.room')
const partsLine = (u: UnitRow) => u.parts.length > 1 ? u.parts.map(d => partWord(d, u.name)).join(' · ') : ''
const iconOf = (d: Device) => cap(d)
const broughtLine = computed(() => several.value.map(unitKind).join(t('adding.kindsJoin')))
async function guess() {
  let items: { id: string; room: string; source: string }[]
  try { items = (await getSuggestions()).items } catch { return }
  for (const u of several.value) {
    const s = items.find(i => i.source === 'house' && i.room && u.parts.some(p => p.id === i.id))
    if (!s || roomOfRow(u) !== 'unassigned') continue
    try {
      await moveDevice(u.lead.id, s.room)
      guessed.value = { ...guessed.value, [u.key]: s.room }; chosen.value = { ...chosen.value, [u.key]: s.room }
    } catch {}
  }
}
async function placeRow(u: UnitRow, id: string) {
  const was = chosen.value[u.key]
  chosen.value = { ...chosen.value, [u.key]: id }
  try { await moveDevice(u.lead.id, id) }
  catch (e: any) { chosen.value = { ...chosen.value, [u.key]: was }; notify(e.message, 'error'); return }
  if (guessed.value[u.key]) guessed.value = { ...guessed.value, [u.key]: id }
}

/* A strip still asking, while something else has the screen. The predicate is in adding.ts with
   the rest of this screen's vocabulary, and is pinned by a test. */
const waitingStrip = computed(() => stripWaiting(store.strip?.state))
/* One arrival at a time, the way App.vue orders them: a bridge on the cable outranks a strip
   knocking over the air, because somebody is holding the bridge. While that is true the row has
   nothing to offer, so it says where it is in the queue instead of a button that would do nothing. */
const heldUp = computed(() => !!store.bridge && store.bridge.state !== 'none')

/* WHILE THIS PAGE IS OPEN, THE HUB LOOKS PROPERLY.
   Everywhere else in the house a scan is the radio going quiet for every other device, to catch an
   event that happens when somebody plugs a thing in and is standing right there -- which is here.
   So this is the one place it is worth spending, and it is what lets the background loop be the
   quiet one. It stops the moment the page goes: keepLooking is a hold the brain lets lapse, so a
   wall left at rest cannot leave a hub scanning. design/knock/Look.dc.html. */
const since = ref(0)
let ears: number | undefined
/* How long it has been listening, in the house's words rather than a clock's. It matters because a
   page that says it is listening and shows nothing moving is a page nobody believes. */
const listening = computed(() => since.value < 1 ? t('adding.listeningStart')
  : since.value < 60 ? t('adding.listeningSeconds', { n: since.value })
  : t('adding.listeningMinutes', { n: Math.round(since.value / 60) }))
onMounted(() => {
  keepLooking(true)
  const from = Date.now()
  ears = window.setInterval(() => { since.value = Math.round((Date.now() - from) / 1000) }, 1000)
})
onUnmounted(() => { keepLooking(false); clearInterval(ears) })

/* What is already waiting is the whole job most of the time, so it is asked for on the way in
   rather than whenever the house next gets round to it. */
onMounted(refreshFound)

/* ?add=switch is the wall handing this job to a phone: the code on the wall opens the house here,
   already at the camera, because the wall has not got one. It arrives mid-conversation on purpose --
   beat one was answered by the person who picked up the phone. */
if (new URLSearchParams(location.search).get('add') === 'switch')
  open_('code', 'switch', t('adding.wallTitle'))

if (props.resume) open_('signin', props.resume, store.resumeName || t('adding.signInAgain'))
</script>

<template>
  <div class="add adding">
    <!-- ===== beat one: what have you got ===== -->
    <template v-if="beat === 'choose'">
      <!-- WHILE THIS PAGE IS OPEN, THE HUB IS LISTENING, AND IT SAYS SO. Everywhere else a scan is
           the radio going quiet for every other device in the house; here somebody asked, so it is
           worth spending and worth admitting. No progress bar: this has no end -- it runs until the
           page goes -- and a bar that cannot say how far along it is is a picture of progress
           rather than progress (StripSheet.vue says the same thing about its one step). -->
      <div class="ears" v-if="store.looking">
        <div class="ears-head">
          <span class="pulse-dot"></span>
          <span class="ears-what">{{ t('adding.looking') }}</span>
          <span class="ears-since">{{ listening }}</span>
        </div>
        <p class="ears-sub">{{ t('adding.looksWhileOpen') }}</p>
      </div>

      <!-- 3D printers ask at the printer, so they are a section of their own (design/printers/AddList) -->
      <AddPrinters />

      <div class="add-block" v-if="store.found.length || (store.bridge?.waiting ?? 0) > 0 || waitingStrip">
        <h3 class="label">{{ t('adding.foundNearby') }}</h3>
        <ul class="found">
          <li v-for="f in store.found" :key="f.flow_id">
            <span class="found-icon"><Icon name="sparkle" :size="18" /></span>
            <span class="found-text"><span class="found-title">{{ f.title }}</span><span class="found-kind">{{ f.kind }}</span></span>
            <button class="button small" @click="open_('signin', f.flow_id, f.title)">{{ t('adding.setUp') }}</button>
          </li>
          <li v-if="(store.bridge?.waiting ?? 0) > 0">
            <span class="found-icon"><Icon name="switch" :size="18" /></span>
            <span class="found-text">
              <span class="found-title">{{ t('adding.switchesWaiting', { n: store.bridge!.waiting ?? 0 }) }}</span>
              <span class="found-kind">{{ t('adding.switchesWaitingSub') }}</span>
            </span>
            <button class="button small" @click="open_('blink', null, t('adding.wallTitle'))">{{ t('adding.setUp') }}</button>
          </li>
          <!-- A KNOCKING STRIP, AND IT IS AN ORDINARY ROW NOW (design/knock/). It used to have no
               button on it: the strip's sheet covered the whole screen the moment one knocked, so
               the only way to be looking at this page with a strip waiting was for a bridge to have
               outranked it, and nothing tappable could have brought the sheet forward. The sheet
               waits to be asked now, and this row is one of the two ways of asking. The other is
               the line in the band. -->
          <li v-if="waitingStrip">
            <span class="found-icon"><Icon :name="isGarageKnock(store.strip?.kind) ? 'garage' : isThermostatKnock(store.strip?.kind) ? 'climate' : 'light'" :size="18" /></span>
            <span class="found-text">
              <span class="found-title">{{ knockWords(store.strip?.kind).row }}</span>
              <span class="found-kind">{{ heldUp ? t('adding.heldUp') : knockWords(store.strip?.kind).rowSub }}</span>
            </span>
            <button class="button small" v-if="!heldUp" @click="store.stripAsked = true">{{ t('adding.setUp') }}</button>
          </li>
        </ul>
      </div>

      <div class="add-block">
        <h3 class="label">{{ foundCount() ? t('adding.chooseOr') : t('adding.whatAdding') }}</h3>
        <div class="ways">
          <button v-for="d in doors()" :key="d.id" class="way" @click="knock(d)">
            <span class="way-icon"><Icon :name="d.icon" :size="21" /></span>
            <span class="way-text"><span class="way-title">{{ d.title }}</span><span class="way-sub">{{ d.sub }}</span></span>
          </button>
        </div>
      </div>
    </template>

    <!-- ===== beats two, three and four: one shell, and the piece inside it ===== -->
    <div class="flow" v-else>
      <h3 class="flow-title" :class="{ landed: beat === 'in' || switchDone || (beat === 'prove' && saidDone) }">
        <span class="done-icon" v-if="beat === 'in' || switchDone || (beat === 'prove' && saidDone)"><Icon name="check" :size="20" /></span>{{ heading }}
      </h3>

      <!-- the piece draws beat two's middle. It stays mounted while beat three runs: it is the one
           doing the work, and taking it off the screen would cancel what it is waiting on. -->
      <div v-show="beat === 'prove'">
        <component :is="PIECE[proof!]" :key="`${proof}-${attempt}`" :on="hint"
                   @working="working" @caught="caught" @wrong="failed" @acts="(a: Act[]) => acts = a" @head="(h: string, ok = false) => { said = h; saidDone = ok }"
                   @proof="(p: Proof, h: string | null = null) => { proof = p; hint = h; acts = []; said = ''; saidDone = false }" />
      </div>

      <SwitchSetup v-if="beat === 'switch' && got?.switch" :addr="got.switch" :device-id="got.device_id" :name="got.name"
                   @acts="(a: Act[]) => acts = a" @head="(h: string) => said = h"
                   @done="notNow" @another="() => { notNow(); knock(doors().find(d => d.id === 'wall')!) }" />

      <!-- beat three -->
      <template v-if="beat === 'working'">
        <ul class="bridge-steps add-steps" v-if="stages">
          <li v-for="g in stages" :key="g.text" :class="g.state">
            <span class="bridge-tick"><Icon v-if="g.state === 'done'" name="check" :size="13" /><span v-else-if="g.state === 'live'" class="pulse-dot"></span></span>
            <span>{{ g.text }}<small v-if="g.sub">{{ g.sub }}</small></span>
          </li>
        </ul>
        <div class="bridge-bar" v-else><i style="width: 52%"></i></div>
        <p class="sheet-status" v-if="work?.how_long">{{ stages && slow ? SLOW_HOW_LONG : work.how_long }}</p>
      </template>

      <!-- beat four -->
      <template v-else-if="beat === 'in'">
        <template v-if="took && tookSaid">
          <p class="flow-desc">
            <Words v-if="tookSaid.time" k="adding.tookOverQuiet" :vars="{ time: tookSaid.time }"><template #name><b>{{ took.name }}</b></template></Words>
            <Words v-else k="adding.tookOver"><template #name><b>{{ took.name }}</b></template></Words>
          </p>
          <ul class="bridge-steps add-steps">
            <li v-for="k in tickList" :key="k.text" :class="k.missing ? 'waiting' : 'done'">
              <span class="bridge-tick"><Icon v-if="!k.missing" name="check" :size="13" /></span>
              <span>{{ k.text }} <button v-if="k.missing" type="button" class="linkish" @click="openRoutines">{{ t('common.change') }}</button></span>
            </li>
          </ul>
        </template>
        <p class="flow-desc" v-else>
          <template v-if="keptName">{{ t('adding.keptBoth', { name: keptName }) }}</template>
          <template v-else-if="several.length"><Words k="adding.brought"><template #things><b>{{ broughtLine }}</b></template></Words></template>
          <template v-else-if="got?.what"><Words k="adding.turnedOut"><template #what><b>{{ got.what }}</b></template></Words></template>
          <template v-else>{{ t('adding.partOfHouse', { name: got?.name || t('adding.it') }) }}</template>
        </p>
        <template v-if="asking && !took">
          <h3 class="label">{{ asking.length === 1 ? t('adding.askOne', { name: asking[0].name }) : t('adding.askMany') }}</h3>
          <div class="ways">
            <template v-if="asking.length === 1">
              <button class="way" :disabled="busy" @click="instead(asking[0].id)">
                <span class="way-icon"><Icon name="climate" :size="21" /></span>
                <span class="way-text"><span class="way-title">{{ t('adding.askInstead') }}</span><span class="way-sub">{{ t('adding.askInsteadSub') }}</span></span>
              </button>
            </template>
            <button v-else v-for="c in asking" :key="c.id" class="way" :disabled="busy" @click="instead(c.id)">
              <span class="way-icon"><Icon name="climate" :size="21" /></span>
              <span class="way-text"><span class="way-title">{{ c.name }}</span><span class="way-sub">{{ candidateSub(c) }}</span></span>
            </button>
            <button class="way" :disabled="busy" @click="asking = null">
              <span class="way-icon"><Icon name="plus" :size="21" /></span>
              <span class="way-text"><span class="way-title">{{ asking.length === 1 ? t('adding.askAsWell') : t('adding.askAsWellMany') }}</span><span class="way-sub">{{ t('adding.askAsWellSub') }}</span></span>
            </button>
          </div>
        </template>
        <template v-else-if="got?.device_id && !took">
          <h3 class="label">{{ t('adding.whichRoom') }}</h3>
          <div class="press-rooms">
            <button v-for="r in rooms" :key="r.id" class="chip-btn" :class="{ on: placed === r.id }" @click="place(r.id)">
              <Icon v-if="placed === r.id" name="check" :size="14" />{{ r.name }}
            </button>
          </div>
          <h3 class="label">{{ t('adding.whatCall') }}</h3>
          <label class="field">
            <input class="input" v-model="name" autocapitalize="words" spellcheck="false" @keydown.enter="done" />
            <span class="field-hint">{{ t('adding.nameHint') }}</span>
          </label>
        </template>
        <template v-else-if="several.length">
          <p class="arrived-from" v-if="got?.from"><Icon name="plus" :size="13" />{{ t('adding.cameWith', { from: got.from }) }}</p>
          <div class="arrived-row" v-for="u in several" :key="u.key">
            <div class="arrived-top">
              <span class="arrived-icon"><Icon :name="iconOf(u.lead)" :size="20" /></span>
              <span class="arrived-name"><b>{{ u.name }}</b>
                <small>{{ partsLine(u) }}{{ partsLine(u) && (guessed[u.key] && !changing[u.key] || roomOfRow(u) === 'unassigned') ? ' — ' : '' }}{{ guessed[u.key] && !changing[u.key] ? t('adding.guessedRoom', { room: roomName(guessed[u.key]) }) : roomOfRow(u) === 'unassigned' ? t('adding.nowhere') : '' }}</small></span>
              <template v-if="guessed[u.key] && !changing[u.key]">
                <span class="chip-btn on"><Icon name="check" :size="14" />{{ roomName(roomOfRow(u)) }}</span>
                <button class="button small ghost" @click="changing = { ...changing, [u.key]: true }">{{ t('common.change') }}</button>
              </template>
            </div>
            <template v-if="!guessed[u.key] || changing[u.key]">
              <h3 class="label">{{ t('adding.whichRoom') }}</h3>
              <div class="press-rooms">
                <button v-for="r in rooms" :key="r.id" class="chip-btn" :class="{ on: roomOfRow(u) === r.id }" @click="placeRow(u, r.id)">
                  <Icon v-if="roomOfRow(u) === r.id" name="check" :size="14" />{{ r.name }}
                </button>
              </div>
            </template>
          </div>
        </template>
        <p class="flow-desc" v-else-if="got?.many">{{ t('adding.manyLater') }}</p>
      </template>

      <!-- it did not work: one reason, one thing to try, and the way out -->
      <template v-else-if="beat === 'wrong'">
        <template v-if="stages">
          <ul class="bridge-steps add-steps">
            <li v-for="g in stages" :key="g.text" :class="g.state">
              <span class="bridge-tick"><Icon v-if="g.state === 'done'" name="check" :size="13" /><template v-else-if="g.state === 'stopped'">!</template></span>
              <span>{{ g.text }}<small v-if="g.sub">{{ g.sub }}</small></span>
            </li>
          </ul>
          <p class="sheet-status" v-if="wrong?.joined && wrong.retry">{{ t('adding.nothingLost') }}</p>
        </template>
        <p class="flow-desc" v-else>{{ wrong?.text }}</p>
      </template>

      <div class="flow-actions">
        <template v-if="beat === 'in'">
          <button class="button" :class="{ busy }" @click="done">{{ t('common.done') }}</button>
          <button class="button ghost" v-if="took" :disabled="busy" @click="bothStay">{{ t('adding.keepBoth') }}</button>
          <button class="button ghost" v-else-if="got?.many && !several.length" @click="intoRooms">{{ t('adding.putInRooms') }}</button>
          <button class="button ghost" v-else @click="notNow">{{ t('adding.addAnother') }}</button>
        </template>
        <template v-else-if="beat === 'wrong'">
          <button class="button" v-if="wrong?.retry" @click="again">{{ t('common.tryAgain') }}</button>
          <button class="button ghost" @click="notNow">{{ t('common.notNow') }}</button>
        </template>
        <template v-else>
          <button v-for="a in acts" :key="a.label" class="button" :class="{ ghost: !a.primary }" @click="a.run()">{{ a.label }}</button>
          <button class="button ghost" v-if="!switchDone" @click="notNow">{{ t('common.notNow') }}</button>
        </template>
      </div>
    </div>
  </div>
</template>
