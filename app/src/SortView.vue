<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { failed } from './code'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { addRoom, moveDevice, renameDevice, renameRoom, removingRoom, removeRoom, forgetDevice, getAccounts, getSuggestions, identifyDevice, type Account, type Device, type Removing, type Room, type Suggestion } from './api'
import { store, cap, notify, keepRemoved, roomAsItIs } from './store'
import { asking, following, goneLine, goneSaid, removeLabel, theRoom } from './roomEdit'
import { partWord, renameParts, unitsOf, type UnitRow } from './units'
import Icon from './Icon.vue'
import { useBack } from './back'
import { column } from './column'
import { pressedIn, snapshot, type Seen } from './pressed'
import { blinkWord, canBlink, known, nowWord } from './telling'
import { t } from './words'
import Words from './words/Words.vue'

/* The "New devices" room: everything that has not been put in a room yet, each with a name to
   check and a room to pick. Once placed, a device leaves this list on its own. The same rows
   edit any other room (`editing`): rename a thing, or move it somewhere else.
   For new things the brain proposes a plain name and a room where it can (the house's own reasoning first,
   the assistant's after); a row shows its proposal with one Use button, and the bar above places them all.

   A ROW IS A UNIT, not a device (units.ts). A Brilliant dimmer or a Ring pathlight arrives as a light and
   a motion sensor on one piece of hardware, and this screen used to ask for their room twice with nothing
   on it to say the two were one thing. Now the unit is one row with its parts named under it; the room
   picked moves the hardware, which is what the brain did all along, and the name given is the unit's. */
const props = defineProps<{ room: Room; editing?: boolean; beside?: boolean }>()
const emit = defineEmits<{ back: [] }>()
const self = ref<HTMLElement | null>(null)
useBack({
  go: () => emit('back'),
  when: () => !props.beside,
  page: () => self.value?.closest<HTMLElement>('.stage') ?? null,
  behind: props.editing ? null : 'tab',
  rail: !props.editing,
})
const rooms = computed(() => store.rooms.filter(r => r.id !== 'unassigned'))
/* What an add just brought comes first, under what brought it, with what was already waiting below
   (design/arrived/JustAdded.dc.html). Only when this was opened from the end of an add. */
const fresh = computed(() => new Set(props.editing ? [] : store.justAdded?.ids ?? []))
const isFresh = (r: UnitRow) => r.parts.some(d => fresh.value.has(d.id))
const rows = computed(() => {
  const all = unitsOf(props.room.devices)
  return fresh.value.size ? [...all.filter(isFresh), ...all.filter(r => !isFresh(r))] : all
})
const groupOf = (i: number) => {
  if (!fresh.value.size) return ''
  const r = rows.value[i], prev = rows.value[i - 1]
  if (i === 0 && isFresh(r)) return store.justAdded?.from ? t('rooms.groupJustAddedFrom', { from: store.justAdded.from }) : t('rooms.groupJustAdded')
  if (!isFresh(r) && (i === 0 || isFresh(prev))) return t('rooms.groupBefore')
  return ''
}
const arriving = computed(() => !props.editing && !!store.justAdded && !rows.value.some(isFresh) && Date.now() - store.justAdded.at < 90_000)
const here = computed(() => props.editing ? props.room.id : '')
const names = ref<Record<string, string>>({})
const busy = ref<Record<string, string>>({})
const adding = ref<string | null>(null), newRoom = ref('')
const blinked = ref<{ key: string; text: string; at: number } | null>(null)   // the row the house was last asked to blink, and what came of it
const iconFor = (d: Device) => cap(d) === 'media' && /\b(tv|television|roku)\b/i.test(d.name) ? 'tv' : cap(d)
const roomName = (id: string) => store.rooms.find(r => r.id === id)?.name ?? t('rooms.roomFallback')
const isUnit = (r: UnitRow) => r.parts.length > 1
const partsLine = (r: UnitRow) => r.parts.map(d => partWord(d, r.name)).join(' · ')
/* the placed unit leaves the list at once; the house confirms with a rebuild, and waiting for the round trip would leave it sitting there */
function gone(r: UnitRow) {
  if (blinked.value?.key === r.key) blinked.value = null    // its answer goes with it
  const ids = new Set(r.parts.map(d => d.id))
  // eslint-disable-next-line vue/no-mutating-props
  props.room.devices = props.room.devices.filter(x => !ids.has(x.id))
}

async function renameTo(r: UnitRow, n: string) {
  if (isUnit(r)) { await renameDevice(r.lead.id, n, true); renameParts(r.parts, r.name, n) }
  else { await renameDevice(r.lead.id, n); r.lead.name = n }
}
async function rename(r: UnitRow) {
  const n = (names.value[r.key] ?? r.name).trim()
  if (!n || n === r.name) return
  busy.value[r.key] = 'name'
  try { await renameTo(r, n); notify(t('rooms.renamedTo', { name: n })) } catch (e: any) { notify(failed(t('rooms.renameFailed'), e), 'error') }
  delete busy.value[r.key]
}
async function move(r: UnitRow, roomId: string) {
  if (roomId === '__new') { adding.value = r.key; newRoom.value = ''; return }
  busy.value[r.key] = 'room'
  try {
    await moveDevice(r.lead.id, roomId)
    notify(t('rooms.movedTo', { name: r.name, room: roomName(roomId) }))
    gone(r)
  } catch (e: any) { notify(failed(t('rooms.moveFailed'), e), 'error') }
  delete busy.value[r.key]
}
/* The end of a thing's life here. One tap asks with the name in it, so what disappears is said before it
   does; the second does it. Not offered on New devices, where a thing that is forgotten is only rediscovered. */
const forgetting = ref('')
async function forget(r: UnitRow) {
  if (forgetting.value !== r.key) { forgetting.value = r.key; return }
  busy.value[r.key] = 'forget'
  try {
    await forgetDevice(r.lead.id)
    notify(t('rooms.thingRemoved', { name: r.name }))
    gone(r)
  } catch (e: any) { notify(e.message, 'error') }
  forgetting.value = ''
  delete busy.value[r.key]
}
async function createAndMove(r: UnitRow) {
  const n = newRoom.value.trim(); if (!n) { adding.value = null; return }
  busy.value[r.key] = 'room'
  try { const rm = await addRoom(n); store.rooms.push({ id: rm.id, name: rm.name, devices: [], intent: 'unknown' }); adding.value = null; await move(r, rm.id) }
  catch (e: any) { notify(failed(t('rooms.addRoomFailed'), e), 'error'); delete busy.value[r.key] }
}

/* ---------- the room itself (design/room-edit/, A) ----------

   The heading is a field here, saved when it is left like every name under it. The room's own way out is
   the last card, after its things: one tap opens the question, which asks where the things go and says
   what else follows; the button says the whole act. */
const heading = ref(props.room.name)
watch(() => props.room.name, n => (heading.value = n))
async function renameThisRoom() {
  const n = heading.value.trim()
  if (n === props.room.name) return
  if (!n) { heading.value = props.room.name; return }
  try {
    const r = await renameRoom(props.room.id, n)
    // eslint-disable-next-line vue/no-mutating-props
    props.room.name = r.name
    notify(t('rooms.renamedTo', { name: r.name }))
  } catch (e: any) { heading.value = props.room.name; notify(failed(t('rooms.renameRoomFailed'), e), 'error') }
}
const removing = ref(false), removeTo = ref<string | null | undefined>(undefined), removeBusy = ref(false)
const follows = ref<Removing | null>(null)
const others = computed(() => rooms.value.filter(r => r.id !== props.room.id))
const things = computed(() => follows.value?.things ?? props.room.devices.length)
const toName = computed(() => removeTo.value ? roomName(removeTo.value) : null)
const ready = computed(() => !things.value || removeTo.value !== undefined)
async function askRemove() {
  removing.value = true; removeTo.value = undefined; follows.value = null
  setTimeout(() => document.querySelector('.room-remove')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30)
  try { follows.value = await removingRoom(props.room.id) } catch {}
  showAsk()
}
const showAsk = () => setTimeout(() => document.querySelector('.room-remove-acts')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30)
watch(removeTo, showAsk)
async function removeThisRoom() {
  if (!ready.value || removeBusy.value) return
  removeBusy.value = true
  const was = roomAsItIs(props.room.id) ?? { room: { ...props.room, devices: [...props.room.devices] }, at: store.rooms.length }
  try {
    const r = await removeRoom(props.room.id, removeTo.value ?? null)
    keepRemoved(was, goneLine(r.things, r.to_name), goneSaid(was.room.name, r.things, r.to_name))
  } catch (e: any) { notify(failed(t('rooms.removeRoomFailed'), e), 'error') }
  removeBusy.value = false
}

/* ---------- naming by touch ----------

   Eleven identical rows called "Switch 000a" is the failure this exists to stop. A switch on a wall
   announces itself the moment a human presses it -- that is how the house reads its state at all --
   so the way to tell the rows apart is to go and press one, and the row it belongs to says so.

   In place, never at the top. A row that jumped would move under the finger of somebody already
   reaching for it, and a second tap in the same place would reach a different thing; the room grid
   learned that the hard way. It highlights where it is and scrolls itself into view.

   Nothing here is new machinery: it reads the same event log the why-sheet reads. The only events
   that count are state changes on things in THIS list, recent, and not ones this screen caused --
   a rename or a move makes no state event, so a press is the only thing left.

   The press is a device's (a state is a device's), and the row it lights is the UNIT's: a dimmer and
   the motion sensor on the same piece of hardware are one row, and a press on the switch lights that
   row, motion sensor and all. */
const PRESS_FOR = 45000
const pressed = ref<{ id: string; at: number } | null>(null)
const now = ref(Date.now())
const rowOf = (id: string) => rows.value.find(r => r.parts.some(d => d.id === id))?.key ?? id
const live = computed(() => pressed.value && now.value - pressed.value.at < PRESS_FOR ? rowOf(pressed.value.id) : null)
/* Only things that can announce themselves: a wall switch does, a bulb behind a bridge does, a camera
   does not. Saying "go and press one" over a list of things that cannot answer would be a lie. */
const CAN_PRESS = ['light', 'switch', 'cover', 'lock']
const pressable = computed(() => props.room.devices.filter(d => CAN_PRESS.includes(cap(d))))
const teach = computed(() => !props.editing && rows.value.filter(r => CAN_PRESS.includes(cap(r.lead))).length > 1)
/* A change this screen caused rather than a hand on a wall. The blink is six state changes in three
   seconds and its last one -- putting the thing back the way it was found -- lands a moment AFTER the
   request answers, so the guard outlives the busy flag or the row lights itself and says a person
   pressed it. Declared here and filled below with the blink; see pressed.ts for what it is for. */
const BLINK_TAIL = 2500
const ours = (key: string) => !!busy.value[key] || (!!blinked.value && blinked.value.key === key && Date.now() - blinked.value.at < BLINK_TAIL)
/* The press itself, in pressed.ts -- and it is the only thing this screen watches. */
let seen: Seen = {}
watch(() => props.room.devices.map(d => `${d.id}:${d.state}`).join(), () => {
  const was = seen
  seen = snapshot(props.room.devices)
  const hit = pressedIn(was, pressable.value, id => ours(rowOf(id)))
  if (!hit) return
  pressed.value = { id: hit, at: Date.now() }
  now.value = Date.now()
  setTimeout(() => document.querySelector('.sort-row.pressed')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30)
}, { immediate: true })
let tick: number | undefined
onMounted(() => { tick = window.setInterval(() => (now.value = Date.now()), 1000) })
onUnmounted(() => { clearInterval(tick); store.justAdded = null })
/* what a pressed thing turned out to be, in its own words rather than its address: the lead part says
   what it is, and a motion sensor among the parts is said with it */
function what(u: UnitRow) {
  const d = u.lead, c = cap(d), bits: string[] = []
  if (c === 'light') bits.push(d.attrs?.brightness != null ? t('rooms.whatDimmer') : t('rooms.whatLight'))
  else if (c === 'switch') bits.push(t('rooms.whatSwitch'))
  else if (c === 'lock') bits.push(t('rooms.whatLock'))
  else if (c === 'cover') bits.push(t('rooms.whatBlind'))
  if (u.parts.some(p => cap(p) === 'motion') || d.attrs?.has_motion || /motion/i.test(d.name)) bits.push(t('rooms.whatMotion'))
  return bits.join(', ') + '.'
}

/* ---------- telling one row from another ----------

   The press above is the half a wall switch can answer. This is the half the ceiling can: the house
   blinks the thing and the person watching sees which one it was, which is the only way to tell eleven
   bulbs called "Wiz RGBW Tunable ABC123" apart. Pressing and blinking are the same question asked from
   the two ends -- one starts at the hardware, one starts at the row -- and a house has both because a
   bulb cannot be pressed and a thing behind a cupboard door cannot be watched.

   Under every name, quietly, what the house already knew and was not saying: the account that brought
   it, who made it, which model, and whether it is on right now. telling.ts. */
const accounts = ref<Record<string, Account>>({})
const hint = (r: UnitRow) => known(r, accounts.value)
/* It does not time out. A line that folds itself away twenty seconds later moves every row under it
   while somebody is reading one, and what a person just touched is the last thing on this screen that
   should move on its own -- the room grid learned that. It goes when another row is blinked, when this
   one is placed, or when the screen is left. */
async function blink(r: UnitRow) {
  if (busy.value[r.key]) return
  busy.value[r.key] = 'blink'
  blinked.value = { key: r.key, text: t('rooms.blinking'), at: Date.now() }
  try {
    const out = await identifyDevice(r.lead.id)
    blinked.value = { key: r.key, text: out.text, at: Date.now() }
    // the answer is a line the row grew: on a wall showing eleven of these it can land under the fold,
    // and the least scroll that brings it up is the same one a press does
    setTimeout(() => document.querySelector('.sort-said')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30)
  } catch (e: any) {
    blinked.value = null
    notify(e.message, 'error')
  }
  delete busy.value[r.key]
}
/* the accounts are what /accounts already returns for the settings page; here they turn a device's
   entry id into the name of the thing somebody actually signed into. A house with none is a house
   whose rows say a little less, so this never blocks the screen. */
onMounted(async () => {
  try { const list = await getAccounts(); const by: Record<string, Account> = {}; for (const a of list) by[a.id] = a; accounts.value = by } catch {}
})

/* what the brain proposes for each new thing; a unit takes its lead part's proposal, and the brain's own
   reasoning already reads the parts together (suggest.py puts a unit's siblings in the words it looks at) */
const suggestions = ref<Record<string, Suggestion>>({})
const sug = (r: UnitRow) => suggestions.value[r.lead.id]
const thinking = ref(false), applying = ref(false)
const placeable = computed(() => rows.value.filter(r => sug(r)?.room).length)
async function think() {
  if (props.editing || !props.room.devices.length) return
  thinking.value = true
  try { const s = await getSuggestions(); const by: Record<string, Suggestion> = {}; for (const i of s.items) by[i.id] = i; suggestions.value = by } catch {}
  thinking.value = false
}
async function use(r: UnitRow): Promise<boolean> {
  const s = sug(r); if (!s || busy.value[r.key]) return false
  busy.value[r.key] = 'room'
  try {
    if (s.name && s.name !== r.name) { await renameTo(r, s.name); names.value[r.key] = s.name }
    if (s.room) { await moveDevice(r.lead.id, s.room); gone(r); notify(t('rooms.movedTo', { name: s.name, room: roomName(s.room) })) }
    else notify(t('rooms.renamedTo', { name: s.name }))
    delete suggestions.value[r.lead.id]
  } catch (e: any) { notify(failed(t('rooms.placeFailed'), e), 'error'); delete busy.value[r.key]; return false }
  delete busy.value[r.key]
  return true
}
async function useAll() {
  if (applying.value) return
  applying.value = true
  for (const r of [...rows.value]) if (sug(r)?.room && !(await use(r))) break   // the first refusal (a wrong code, the engine away) stops the run
  applying.value = false
}
onMounted(think)
watch(() => props.room.devices.length, (n, was) => { if (n > (was ?? 0)) think() })   // something new arrived: look again
</script>

<template>
  <section class="room" ref="self">
    <header class="stage-head room-head">
      <button v-if="editing || !column" class="back" :class="{ done: editing }" @click="$emit('back')" :aria-label="editing ? t('common.done') : t('common.back')"><Icon :name="editing ? 'check' : 'back'" :size="22" /></button>
      <div>
        <h1 class="display room-name" v-if="editing"><input class="room-name-field" v-model="heading" :size="Math.max(4, heading.length + 1)" @change="renameThisRoom" @keydown.enter="($event.target as HTMLInputElement).blur()" spellcheck="false" autocapitalize="words" :aria-label="t('rooms.roomNameLabel')" /></h1>
        <h1 class="display" v-else>{{ t('rooms.newDevices') }}</h1>
        <p class="lede">{{ editing ? t('rooms.editLede') : t('rooms.sortLede') }}</p>
      </div>
    </header>

    <!-- The scroll starts here and not at the stage: the head above it -- the way back with it --
         must never travel, while everything below it has to be reachable on a panel of any height.
         The teaching bars are inside it because they are not the way back: on a short wall they
         scroll away and give the rows the screen, rather than standing over a window too small to
         hold a single row. -->
    <div class="sort-scroll">
      <!-- how to tell them apart at all. Drawn from design/puck/Naming.dc.html. -->
      <div class="press-bar" v-if="teach">
        <span class="press-icon"><Icon name="switch" :size="20" /></span>
        <span class="press-text">
          <span class="press-name">{{ t('rooms.pressHead') }}</span>
          <span class="press-sub">{{ t('rooms.pressSub') }}</span>
        </span>
      </div>

      <div class="suggest-bar" v-if="!editing && room.devices.length && (thinking || placeable)">
        <span class="suggest-lede"><Icon name="sparkle" :size="16" /><span>{{ thinking ? t('rooms.suggestThinking') : t('rooms.suggestCount', { n: placeable }) }}</span></span>
        <button class="button small" v-if="placeable > 1" :class="{ busy: applying }" @click="useAll">{{ t('rooms.placeAll', { n: placeable }) }}</button>
      </div>

      <p class="sort-arriving" v-if="arriving"><span class="pulse-dot"></span>{{ store.justAdded?.from ? t('rooms.arrivingFrom', { from: store.justAdded.from }) : t('rooms.arriving') }}</p>
      <ul class="sort" v-if="room.devices.length">
        <template v-for="(u, i) in rows" :key="u.key">
        <li class="sort-group" v-if="groupOf(i)" :class="{ before: !isFresh(u) }">{{ groupOf(i) }}</li>
        <li class="sort-row" :class="{ busy: busy[u.key], unit: isUnit(u), pressed: live === u.key, before: fresh.size > 0 && !isFresh(u) }">
          <span class="sort-icon"><Icon :name="iconFor(u.lead)" :size="20" /></span>
          <div class="sort-main">
            <!-- on the pressed card the name is asked below, in words, so the header shows it and does not ask twice -->
            <span class="sort-name still" v-if="live === u.key && !editing">{{ names[u.key] ?? u.name }}</span>
            <input v-else class="sort-name" :value="names[u.key] ?? u.name" @input="names[u.key] = ($event.target as HTMLInputElement).value" @change="rename(u)" @keydown.enter="($event.target as HTMLInputElement).blur()" spellcheck="false" :aria-label="t('rooms.nameLabel')" />
            <!-- one thing on the wall with more than one part in it: say what the parts are, so nobody has to guess which sensor is which switch's -->
            <span class="sort-parts" v-if="isUnit(u)"><Icon name="motion" :size="13" v-if="u.parts.some(d => cap(d) === 'motion')" />{{ partsLine(u) }}</span>
            <!-- What the house knew all along and was not saying, and beside it the way to settle it for
                 good: blink the thing and go and look. A row that has just blinked says so here instead,
                 in the same place, because that answer is about this row and belongs on it. -->
            <span class="sort-hint" v-if="hint(u) || nowWord(u) || canBlink(u)">
              <span class="sort-known" v-if="hint(u)">{{ hint(u) }}</span>
              <span v-if="nowWord(u)" :class="nowWord(u)!.live ? 'sort-live' : 'sort-dead'">{{ nowWord(u)!.text }}</span>
              <button v-if="canBlink(u) && !editing" class="chip-btn tiny" :class="{ busy: busy[u.key] === 'blink' }" @click="blink(u)"><Icon name="bolt" :size="13" />{{ blinkWord(u) }}</button>
            </span>
          </div>
          <template v-if="adding === u.key">
            <input class="sort-name" v-model="newRoom" :placeholder="t('rooms.newRoomPlaceholder')" autofocus @keydown.enter="createAndMove(u)" @keydown.escape="adding = null" />
            <button class="button small" @click="createAndMove(u)">{{ t('common.add') }}</button>
          </template>
          <select v-else-if="live !== u.key || editing" class="sort-room" :value="here" @change="move(u, ($event.target as HTMLSelectElement).value)" :aria-label="t('rooms.roomPickerLabel')">
            <option value="" disabled>{{ t('rooms.whichRoom') }}</option>
            <option v-for="r in rooms" :key="r.id" :value="r.id">{{ r.name }}</option>
            <option value="__new">{{ t('rooms.newRoom') }}</option>
          </select>
          <button v-if="editing && adding !== u.key" class="button small ghost sort-forget" :class="{ warn: forgetting === u.key }" @click="forget(u)">{{ forgetting === u.key ? t('rooms.removeConfirm') : t('common.remove') }}</button>
          <!-- What came of a blink, across the row rather than under the name: in the name's own column
               the sentence wraps to three lines and drags the button that started it onto a fourth, so
               the chip a person's finger is still on moves out from under it. Here the chip does not
               move at all -- the answer appears under it, and rows below shift by the one line it is. -->
          <p class="sort-said" v-if="blinked && blinked.key === u.key"><span class="pulse-dot" v-if="busy[u.key] === 'blink'"></span>{{ blinked.text }}</p>
          <p class="sort-forget-ask" v-if="forgetting === u.key"><Words :k="isUnit(u) ? 'rooms.forgetAskUnit' : 'rooms.forgetAsk'"><template #name><b>{{ u.name }}</b></template></Words></p>
          <!-- the one that was just pressed: the rooms as chips, because the answer is one tap away
               and a dropdown would hide it behind two -->
          <div class="press-line" v-if="live === u.key && !editing">
            <!-- "you pressed" and not "it came on": the house knows the switch reported a change because a hand
                 was on it, and nothing more. A stairway's companion switch has no load wired to it at all, and
                 there is no way yet to tell one from the mesh -- so the row says what is true of both. -->
            <span class="press-said"><span class="pulse-dot"></span>{{ t('rooms.pressedThis', { what: what(u) }) }}</span>
            <!-- the name, asked in words at the one moment the person knows what the thing is. The same
                 field as the row's own (it saves when you leave it); the brain's suggestion fills it in. -->
            <label class="press-name">
              <span class="field-label">{{ t('rooms.callIt') }}</span>
              <input class="input" :value="names[u.key] ?? sug(u)?.name ?? u.name" @input="names[u.key] = ($event.target as HTMLInputElement).value" @change="rename(u)" @keydown.enter="($event.target as HTMLInputElement).blur()" spellcheck="false" autocapitalize="words" :aria-label="t('rooms.nameLabel')" />
            </label>
            <span class="field-label">{{ t('rooms.whichRoomIn') }}</span>
            <div class="press-rooms">
              <button v-for="r in rooms" :key="r.id" class="chip-btn" @click="move(u, r.id)">{{ r.name }}</button>
              <button class="chip-btn ghost" @click="move(u, '__new')">{{ t('rooms.anotherRoom') }}</button>
            </div>
          </div>
          <div class="suggest-line" v-if="!editing && sug(u)">
            <Icon name="sparkle" :size="14" />
            <span><Words :k="sug(u).room ? 'rooms.looksLikeIn' : 'rooms.looksLike'"><template #name><b>{{ sug(u).name }}</b></template><template #room><b>{{ roomName(sug(u).room) }}</b></template></Words><span class="suggest-why" v-if="sug(u).why"> · {{ sug(u).why }}</span></span>
            <button class="button small" @click="use(u)">{{ t('rooms.use') }}</button>
          </div>
        </li>
        </template>
      </ul>
      <div v-else class="empty-room">
        <p class="empty">{{ editing ? t('rooms.editEmpty') : t('rooms.sortEmpty') }}</p>
        <p class="empty-sub">{{ editing ? t('rooms.editEmptySub') : t('rooms.sortEmptySub') }}</p>
      </div>

      <div class="room-remove" v-if="editing" :class="{ open: removing }">
        <template v-if="!removing">
          <button class="room-remove-start" @click="askRemove">{{ t('rooms.removeStart', { room: theRoom(room.name) }) }}</button>
          <span class="room-remove-sub">{{ things ? t('rooms.removeSub') : t('rooms.removeSubEmpty') }}</span>
        </template>
        <template v-else>
          <h2 class="room-remove-head">{{ t('rooms.removeHead', { room: theRoom(room.name) }) }}</h2>
          <p class="room-remove-ask">{{ asking(things) }}</p>
          <div class="room-remove-to" v-if="things">
            <button v-for="r in others" :key="r.id" class="chip-btn" :class="{ picked: removeTo === r.id }" @click="removeTo = r.id">{{ r.name }}</button>
            <button class="chip-btn later" :class="{ picked: removeTo === null }" @click="removeTo = null">{{ t('rooms.leaveForLater') }}</button>
          </div>
          <ul class="room-remove-follows" v-if="follows && following(follows, toName).length">
            <li v-for="line in following(follows, toName)" :key="line">{{ line }}</li>
          </ul>
          <div class="room-remove-acts">
            <button class="button room-remove-go" :class="{ busy: removeBusy }" :disabled="!ready" @click="removeThisRoom">{{ removeTo === undefined ? removeLabel(room.name, 0, null) : removeLabel(room.name, things, toName) }}</button>
            <button class="button ghost" @click="removing = false">{{ t('common.keepIt') }}</button>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>
