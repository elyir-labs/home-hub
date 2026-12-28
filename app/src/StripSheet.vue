<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { store, notify, refreshStrip } from './store'
import { DOOR, MOVES, TWO, isGarageKnock, isThermostatKnock, knockWords } from './knock'
import { adoptStrip, stripCounted, dismissStrip, readStripOnce, stripAgain, stripDone, stripEnds, stripEvenings, stripReach, stripRoofline, stripRoom, stripDoor, stripNoBeam, stripOpen, stripSaw, stripSecond, stripWifi, keepBoth, thermostatAsWell, thermostatInstead, type Evenings } from './api'
import Icon from './Icon.vue'
import StripArt from './StripArt.vue'
import { stripWaiting } from './adding'
import { candidateSub, noteKept, noteReplaced, ticks, tookSentence } from './replaced'
import { failed as failedWith } from './code'
import { t } from './words'
import Words from './words/Words.vue'

/*
 * Setting a light strip up, on the wall.
 *
 * AN ARRIVAL, SO IT IS A SHEET, and it is deliberately the same shell, the same beats and the same
 * words as BridgeSheet: "Add it" lets in what turned up, and the press after it is the identity check, as
 * it is there (design/adding/Words.dc.html; "That's the one" stays where a screen asks which it is). design/strip/Spine.dc.html is mostly a demonstration that a
 * strip needs no new flow at all -- four of its six beats are this sheet, unchanged.
 *
 * The two that are new are both here because NOTHING CAN BE READ BACK OFF A STRIP. The data line is
 * write-only on every one of these parts, so which order its colors come out in and how far it goes
 * are not detectable. Both are shown on the thing itself and named by the person looking at it, which
 * is the same move as pressing a switch to say which room it is in.
 *
 * The one thing this screen must never do is decide. Whether a strip is offering itself, which half
 * of the color question is live, and what the answers add up to are all the brain's (hub/strip.py);
 * the panel draws the state it is given and sends back what somebody said they could see.
 */
const b = computed(() => store.strip)
const busy = ref(false)
/* THE ONE LOCAL STEP, and the only one there should be. "No -- it's something else" does not tell the
   brain anything: it is the same question, with the yes/no swapped for the list of what else it could
   be. Nothing has been decided, the job is still `order`, and walking away leaves it exactly there. */
const other = ref(false)

const words = computed(() => knockWords(b.value?.kind))
const garage = computed(() => isGarageKnock(b.value?.kind))
/* A Nest on our software (design/thermostat-joins/, B): already on the Wi-Fi, so no Wi-Fi question; its press is a
   Yes on its own screen, so nothing to count instead; and it ends on design/matter-thermostat/'s takeover. */
const thermostat = computed(() => isThermostatKnock(b.value?.kind))
const notStrip = computed(() => garage.value || thermostat.value)
const TITLE: Record<string, string> = {
  knocking: t('strip.titleKnocking'),
  press: t('strip.titlePress'),
  rhythm: t('strip.titleRhythm'),
  working: t('strip.titleWorking'),
  order: t('strip.titleOrder'),
  length: t('strip.titleLength'),
  'order:colors': t('strip.titleColorsAgain'),
  'length:length': t('strip.titleLengthAgain'),
  'ready:colors': t('strip.titleFixed'),
  'ready:length': t('strip.titleFixed'),
  room: t('strip.titleRoom'),
  ready: t('strip.titleReady'),
  failed: t('strip.titleFailed'),
  wifi: t('strip.titleWifi'),
  /* A strip controller's beats. design/controller-panel/AskWhichC.dc.html: the second strip is pointed
     out by lighting it, never by a socket number. design/roofline/: the two last beats for a light that
     is outside -- whether it is more of the Roofline, and its evenings, asked once. */
  second: t('strip.titleSecond'),
  'order:2': t('strip.titleOrder2'),
  'length:2': t('strip.titleLength2'),
  'room:2': t('strip.titleRoom2'),
  lit: t('strip.titleLit'),
  roofline: t('roofline.setupMoreTitle'),
  evenings: t('roofline.setupEveningsTitle'),
}
const title = computed(() =>
  b.value?.needs === 'wifi' ? TITLE.wifi
  : notStrip.value && b.value?.state === 'knocking' ? words.value.title
  : thermostat.value && b.value?.state === 'press' ? words.value.title
  : thermostat.value && b.value?.state === 'replace' ? ((b.value.asks?.length ?? 0) === 1 ? t('adding.askOne', { name: b.value.asks![0].name }) : t('adding.askMany'))
  : garage.value && b.value?.state === 'door' && b.value?.of ? (b.value.of[0] === 1 ? TWO.firstTitle : TWO.secondTitle)
  : garage.value && b.value?.state === 'door' ? DOOR.title
  : garage.value && b.value?.state === 'ready' && (b.value?.doors_done?.length ?? 0) > 1 ? MOVES.bothDone(b.value!.doors_done!)
  : garage.value && b.value?.state === 'seen' ? (b.value?.moves ? MOVES.seenTitle : DOOR.seenTitle)
  : garage.value && b.value?.state === 'stop' ? MOVES.stopTitle
  : garage.value && b.value?.state === 'try' ? MOVES.tryTitle
  : garage.value && b.value?.state === 'ready' && b.value?.door ? (b.value?.moves && !b.value?.nobeam ? MOVES.done(b.value.door) : DOOR.done(b.value.door))
  : b.value?.state === 'order' && b.value?.asking === 'lit' ? TITLE.lit
  : b.value?.state === 'order' && (other.value || b.value?.asking === 'which') ? t('strip.titleWhich')
  : b.value?.state === 'room' && b.value?.placing_run === 2 ? TITLE['room:2']
  : b.value?.run === 2 && TITLE[`${b.value.state}:2`] ? TITLE[`${b.value.state}:2`]
  : TITLE[`${b.value?.state}:${b.value?.revisit}`] ?? TITLE[b.value?.state ?? ''] ?? t('strip.titleFallback'))

/* Somebody who came back to fix something already knows what a light strip is and what this screen
   does. Repeating the introduction at them is the panel forgetting it has met them. */
const back = computed(() => b.value?.revisit)
const lede = computed(() => {
  if (back.value === 'colors' && b.value?.state === 'order')
    return t('strip.ledeColorsAgain')
  if (back.value === 'length' && b.value?.state === 'length')
    return t('strip.ledeLengthAgain')
  return ''
})
/* THE LAST BEAT DOES NOT CLAIM THE ROOM IT HAS NOT GOT. Putting a light in a room needs the house
   to have made a device for it, and discovery is a moment behind the room chip -- in a real house on
   22 September it was more than twenty seconds behind, the placing was given up on, and this line
   said "in the room it lives in" anyway. The household read that, saw the light in the wrong place,
   and set the whole strip up again. The brain keeps the choice now (hub/strip.py `_owed`), so this
   only has to say which of the two is true. */
const finished = computed(() =>
  back.value === 'colors' ? t('strip.finishedColors')
  : back.value === 'length' ? t('strip.finishedLength')
  : b.value?.placing ? t('strip.finishedPlacing', { room: b.value.placing })
  : t('strip.finished'))

/* ONE STEP, where a bridge has three. The hub does not hand over the Wi-Fi any more and never sees
   the password: commissioning carries it, encrypted, and does the letting-in at the same time. Two
   lines here would be a progress bar with nothing behind one of them. */
const STEPS = { letting: t('strip.stepAdding'), joining: t('strip.stepJoining') } as const
const steps = computed(() => [{ id: b.value?.step ?? 'letting', text: STEPS[b.value?.step ?? 'letting'], done: false, live: true }])
/* No progress bar. With one step it would sit at half for the whole wait and then vanish, which is
   a picture of progress rather than progress -- the very thing the one-step comment above objects to.
   The live dot says it is happening and does not claim to know how far along it is. */

/* What it could be showing, and the fourth one is not a color at all. A three-byte frame sent to a
   strip that carries a separate white channel misaligns by a byte a pixel and comes out as a repeating
   candy-stripe -- so "stripes" answers how many channels it has, which nobody has to be taught to see.
   "Nothing at all" is the only one that is a fault, and it goes somewhere else. */
type Pick = { id: string; name: string; sub?: string; show: 'red' | 'green' | 'blue' | 'stripes' | 'dark' }
const RED: Pick = { id: 'red', name: t('strip.pickRed'), show: 'red' }
const GREEN: Pick = { id: 'green', name: t('strip.pickGreen'), show: 'green' }
const BLUE: Pick = { id: 'blue', name: t('strip.pickBlue'), show: 'blue' }
const STRIPES: Pick = { id: 'stripes', name: t('strip.pickStripes'), sub: t('strip.pickStripesSub'), show: 'stripes' }
const NOTHING: Pick = { id: 'nothing', name: t('strip.pickNothing'), sub: t('strip.pickNothingSub'), show: 'dark' }
/* Each question gets the set that is honest for IT, and both come to four.
   The first has already asked about red, so red is not offered as an answer to itself; stripes
   belongs here because this is where somebody would first notice it. The second is only ever reached
   by somebody who has already said it is not striped, so that choice is spent -- and red comes back,
   because the second frame makes a different byte loud and red is a real thing to see. */
const picks = computed(() => b.value?.asking === 'which'
  ? [RED, GREEN, BLUE, NOTHING]
  : [GREEN, BLUE, STRIPES, NOTHING])

async function run(fn: () => Promise<any>, after?: string) {
  if (busy.value) return
  busy.value = true
  try { store.strip = await fn(); if (after) notify(after) }
  catch (e: any) { notify(e.message, 'error') }
  busy.value = false
  refreshStrip()
}
/* No code passed: a development board's is public and the brain fills it in. When real units
   exist this is where the one off the label goes. */
const adopt = () => run(() => adoptStrip())
/* A thermostat's end: the takeover the brain already made, said as Add says it, with Keep both as its undo; or the
   question, when which one it replaces isn't plain. The room then keeps its line until nobody is looking. */
const tookSaid = computed(() => b.value?.took ? tookSentence(b.value.took) : null)
const tickList = computed(() => b.value?.took ? ticks(b.value.took) : [])
watch(() => b.value?.took, (k) => { if (k && b.value?.device) noteReplaced(b.value.device, k) })
const kept = ref('')
const instead = (from: string) => run(() => thermostatInstead(from))
const asWell = () => run(thermostatAsWell)
async function bothStay() {
  const id = b.value?.device, k = b.value?.took
  if (!id || !k || busy.value) return
  busy.value = true
  try { await keepBoth(id); noteKept(id); kept.value = k.name }
  catch (e: any) { notify(failedWith(t('adding.keepBothFailed'), e), 'error') }
  busy.value = false
}
function openRoutines() { close(); store.sheet = 'routines' }
const reach = () => run(stripReach)
const dismiss = () => run(dismissStrip)
const saw = (what: string) => { other.value = false; run(() => stripSaw(what)) }
const ends = () => run(stripEnds)
const again = () => run(stripAgain)
/* WHICH ONE WAS TAPPED, SAID AT ONCE AND BY THE THING THAT WAS TAPPED. The chips used to carry
   `busy` -- which every chip got, so the whole row dimmed together and none of them said "you
   picked me". They were also styled `chip`, which is the camera tile's status badge and not a
   button at all: no press state, because it was never meant to be pressed. This is `chip-btn`, the
   room picker the panel already uses for this same question under Add, and the answer is set before
   the request goes out, because the person has to see their own tap land. Nothing vanishes under
   the finger that touched it (AGENTS.md §4). */
const chose = ref('')
const room = (id: string) => { chose.value = id; run(() => stripRoom(id)) }
/* WHICH DOOR, AND WHERE (design/garage-door-setup/). Two answers on one screen and one Next, so both
   chosen chips stay lit until it is tapped. "Something else" opens a field for a name of their own. */
const doorName = ref(''), doorRoom = ref(''), ownName = ref(false)
const pickName = (n: string) => { ownName.value = false; doorName.value = n }
const doorReady = computed(() => !!doorName.value.trim() && !!doorRoom.value)
const door = () => { if (doorReady.value) run(() => stripDoor(doorName.value.trim(), doorRoom.value)) }
/* Finish later is a real answer: the door is named and in its room, and simply learns where it is the
   next time it moves. So the house's job ends here, the same as Done. */
const later = () => { close(); run(stripDone) }
const noBeam = () => run(stripNoBeam)
/* The one open from the house. Tapped once; the button says it was heard until the board says the door moved. */
const asked = ref(false)
const openHere = () => { asked.value = true; run(stripOpen) }
/* The ticks for a door the house can move, in the order they come. */
const movesTicks = computed(() => {
  const s = b.value?.seen ?? { open: false, shut: false }
  return [
    { id: 'shut', done: !!s.shut, text: s.shut ? MOVES.shut : MOVES.waitShut },
    { id: 'open', done: !!s.open, text: s.open ? MOVES.open : MOVES.waitOpen },
    { id: 'again', done: !!s.again, text: s.again ? MOVES.again : MOVES.waitAgain },
  ]
})
/* The second room is a second question, so the first one's tap is not left lit on it. */
watch(() => b.value?.placing_run, () => { chose.value = '' })
/* Part of this light, or a light of its own; more of the Roofline, or its own; and its evenings. The
   answer tapped stays lit while the brain hears it, like the room chips (AGENTS.md §4). */
const picked = ref('')
watch(() => b.value?.state, () => { picked.value = '' })
const second = (as: 'part' | 'own') => { picked.value = as; run(() => stripSecond(as)) }
const roofline = (more: boolean) => { picked.value = more ? 'more' : 'own'; run(() => stripRoofline(more)) }
const evenings = (mode: Evenings) => { picked.value = mode; run(() => stripEvenings(mode)) }
const EVENINGS: { id: Evenings; name: string; sub: string }[] = [
  { id: 'every', name: t('roofline.everyEvening'), sub: t('roofline.everyEveningSub') },
  { id: 'occasion', name: t('roofline.onlyOccasions'), sub: t('roofline.onlyOccasionsSub') },
  { id: 'never', name: t('roofline.notByItself'), sub: t('roofline.notByItselfSub') },
]

/* A PRESS, ON THE THING (design/door/PressIt.dc.html, design/strip/Press.dc.html). The one thing our
   own door asks, and there is nothing on this screen to do: the session is already open, the strip is
   lit, and the credentials are still on the hub because THE GATE IS ON THE STRIP. The wall waits and
   says it is waiting; the beat ends when the strip says it was touched, never on a timer here.

   FOUR COUNTS, READ OFF THE LIGHT, is the rung below (design/strip/ReachRhythm.dc.html) and is
   reached one way only: by saying the button cannot be reached. It shipped for a few hours as what
   everybody got, and counting four groups of flashes from across a room is a chore -- but it keeps a
   real secret behind SRP6a, which is why it is the fallback rather than deleted. A wrong answer is
   somebody having miscounted rather than having mistyped, which is why the sheet offers to start
   again rather than telling anybody off. */
const counts = ref<number[]>([0, 0, 0, 0])
const most = computed(() => b.value?.most ?? 6)
watch(() => b.value?.state, (now, was) => { if (now === 'rhythm' && was !== 'rhythm') counts.value = [0, 0, 0, 0] })
const bump = (i: number) => { counts.value[i] = counts.value[i] >= most.value ? 1 : counts.value[i] + 1 }
const counted = computed(() => counts.value.every(n => n >= 1))
const send = () => run(() => stripCounted(counts.value.join('')))

const ssid = ref(''), password = ref('')
const tell = () => {
  const name = ssid.value.trim()
  if (!name) return notify(t('strip.needWifiName'), 'error')
  run(() => stripWifi(name, password.value))
}

/* A finished job has nothing left to say once it has been read, and until the brain is told so it
   keeps reporting it -- the sheet goes away and the very next poll brings it straight back. Which
   states end a job is api.ts's to say, because it is a fact about the brain's machine. */
function close() {
  other.value = false
  const was = b.value?.state
  /* PUTTING A KNOCK DOWN IS NOT THROWING IT AWAY (design/knock/). A strip that is still asking goes
     back to being a line in the band and a dot on the + door, exactly as it was before anybody
     tapped -- so closing this is un-asking, and nothing of the strip's is forgotten. Blanking it
     here would take the line away too, and the strip is still in the room, still knocking.
     "Not mine" is how a household says they do not want it, and it is a button of its own. */
  store.stripAsked = false
  store.stripPutDown = true
  if (stripWaiting(was)) return
  if (store.strip) store.strip = { ...store.strip, state: 'none' }
  if (readStripOnce(was)) run(stripDone)
}
/* ESCAPE PUTS THIS DOWN AND NOTHING ELSE. This can be open over This house -- a knock opens it from
   Add -- and both listen on the window, so one press was closing the conversation AND throwing the
   household out of the page they opened it from. Captured, so it is answered before the page
   underneath hears it, and stopped there. */
function key(e: KeyboardEvent) {
  if (e.key !== 'Escape' || b.value?.state === 'working') return
  e.stopImmediatePropagation()
  close()
}
onMounted(() => window.addEventListener('keydown', key, true))
onUnmounted(() => window.removeEventListener('keydown', key, true))
</script>

<template>
  <div class="sheet-back" v-if="b" @click.self="b.state === 'working' || close()">
    <div class="sheet strip" role="dialog" :aria-label="title">
      <div class="sheet-head">
        <h2 class="display">{{ title }}</h2>
        <button class="round sheet-close" v-if="b.state !== 'working'" @click="close" :aria-label="t('common.close')"><Icon name="close" :size="20" /></button>
      </div>
      <div class="sheet-body">

        <!-- it has power and is saying hello. Nothing of the house's has gone anywhere yet, and the
             identity check is the object: it is two meters of lit strip and it is the only one lit. -->
        <template v-if="b.state === 'knocking'">
          <p class="sheet-lede">{{ words.lede }}</p>
          <div class="stage" v-if="!notStrip">
            <StripArt show="lit" />
            <span class="caption"><span class="pulse-dot"></span>{{ t('strip.litNow') }}</span>
          </div>
          <div class="bridge-row">
            <span class="bridge-icon"><Icon name="lock" :size="18" /></span>
            <span class="bridge-text"><span class="bridge-name">{{ t('strip.nothingAdded') }}</span><span class="bridge-sub">{{ t('strip.nothingAddedSub') }}</span></span>
          </div>
          <div class="flow-actions">
            <button class="button" :class="{ busy }" @click="adopt">{{ t('strip.addIt') }}</button>
            <button class="button ghost" @click="dismiss">{{ t('strip.notMine') }}</button>
          </div>
        </template>

<!-- OUR OWN DOOR, AND THE ONE THING IT ASKS. Not a code and nothing to count: press the button
             on the controller of the thing just unpacked (design/strip/Press.dc.html). A strip that
             came through Matter's door never reaches this. -->
        <template v-else-if="b.state === 'press'">
          <!-- the thermostat's own screen, asking the same thing at the same time -->
          <div class="nest-face" v-if="thermostat" aria-hidden="true"><span class="nest-q">{{ t('strip.thermostatAsks') }}</span><span class="nest-yes">{{ t('strip.thermostatYes') }}</span></div>
          <p class="sheet-lede">{{ words.press }}</p>
          <div class="stage" v-if="!notStrip">
            <StripArt show="lit" />
            <span class="caption">{{ t('strip.pressCaption') }}</span>
          </div>
          <p class="waiting" v-if="thermostat"><span class="pulse-dot"></span>{{ t('strip.waitingThermostat') }}</p>
          <p class="waiting" v-else><span class="pulse-dot"></span>{{ t('strip.waitingPress') }}</p>
          <!-- a garage door's box and a thermostat have no flashes to count instead: the press on the thing is the only way in -->
          <div class="flow-actions" v-if="!notStrip">
            <button class="button ghost wide" :class="{ busy }" @click="reach">{{ t('strip.noButton') }}</button>
          </div>
        </template>

        <!-- THE RUNG BELOW, and the only way here is the button above (design/strip/ReachRhythm.dc.html). -->
        <template v-else-if="b.state === 'rhythm'">
          <p class="sheet-lede">{{ t('strip.rhythmLede') }}</p>
          <div class="stage">
            <StripArt show="lit" />
            <span class="caption"><span class="pulse-dot"></span>{{ t('strip.rhythmCaption') }}</span>
          </div>
          <div class="rhythm-row">
            <button v-for="(n, i) in counts" :key="i" class="rhythm-count" :class="{ set: n >= 1 }"
                    @click="bump(i)" :aria-label="n ? t('strip.groupCounted', { group: i + 1, n }) : t('strip.groupNotCounted', { group: i + 1 })">
              <span class="rhythm-n">{{ n || '–' }}</span>
              <span class="rhythm-sub">{{ t('strip.flashes', { n }) }}</span>
            </button>
          </div>
          <div class="flow-actions">
            <button class="button" :class="{ busy }" :disabled="!counted" @click="send">{{ t('strip.countedIt') }}</button>
            <button class="button ghost" @click="dismiss">{{ t('strip.cantSeeEither') }}</button>
          </div>
        </template>

        <!-- it needs the one thing the hub cannot know for a thing it has never met -->
        <template v-else-if="b.needs === 'wifi'">
          <p class="sheet-lede">{{ b.text || t('strip.wifiLede') }}</p>
          <label class="field"><span class="field-label">{{ t('strip.wifiName') }}</span><input class="input" v-model="ssid" autocomplete="off" autocapitalize="off" spellcheck="false" @keydown.enter="tell" /></label>
          <label class="field"><span class="field-label">{{ t('strip.password') }}</span><input class="input" type="password" v-model="password" autocomplete="off" @keydown.enter="tell" /></label>
          <div class="flow-actions">
            <button class="button" :class="{ busy }" @click="tell">{{ t('common.continue') }}</button>
            <button class="button ghost" @click="close">{{ t('common.notNow') }}</button>
          </div>
        </template>

        <!-- the hub is talking to it over Bluetooth. Nothing to do, so nothing to press. -->
        <template v-else-if="b.state === 'working'">
          <p class="sheet-lede">{{ thermostat ? t('strip.workingThermostat') : t('strip.workingLede') }}</p>
          <div class="stage" v-if="!notStrip"><StripArt show="lit" /></div>
          <ul class="bridge-steps">
            <li v-for="s in steps" :key="s.id" :class="{ done: s.done, live: s.live }">
              <span class="bridge-tick"><Icon v-if="s.done" name="check" :size="13" /><span v-else-if="s.live" class="pulse-dot"></span></span>
              <span>{{ s.text }}</span>
            </li>
          </ul>
        </template>

        <!-- A SECOND STRIP ON THE SAME CONTROLLER (design/controller-panel/AskWhichC.dc.html, decided C).
             Asked once, with the strips themselves as the picture: both lit is what one light looks
             like; one lit and one dark is two. Part of this light is first. -->
        <template v-else-if="b.state === 'second'">
          <p class="sheet-lede">{{ t('strip.secondLede') }}</p>
          <div class="two-picks">
            <button class="pick" :class="{ on: picked === 'part', busy }" :aria-pressed="picked === 'part'" @click="second('part')">
              <span class="two"><i class="lit long"></i><i class="lit short"></i></span>
              <span class="bridge-name">{{ t('strip.partOfThis') }}</span><span class="bridge-sub">{{ t('strip.partOfThisSub') }}</span>
            </button>
            <button class="pick" :class="{ on: picked === 'own', busy }" :aria-pressed="picked === 'own'" @click="second('own')">
              <span class="two"><i class="lit long"></i><i class="short"></i></span>
              <span class="bridge-name">{{ t('strip.ownLight') }}</span><span class="bridge-sub">{{ t('strip.ownLightSub') }}</span>
            </button>
          </div>
          <p class="after left">{{ t('strip.secondAfter') }}</p>
        </template>

        <!-- IT TRIES THE OTHER WAY, AND ASKS AGAIN (design/controller-panel/TryAgainA.dc.html). Only
             when the controller said it could not tell how many wires the strip has (MeasureC, the
             decided C): "Nothing at all" is given a job, and still dark is the real failure. -->
        <template v-else-if="b.state === 'order' && b.asking === 'lit'">
          <p class="sheet-lede">{{ t('strip.litLede') }}</p>
          <div class="stage">
            <StripArt show="red" />
            <span class="caption">{{ t('strip.litCaption') }}</span>
          </div>
          <div class="flow-actions">
            <button class="button" :class="{ busy }" @click="saw('lit')">{{ t('strip.yesLit') }}</button>
            <button class="button ghost" @click="saw('dark')">{{ t('strip.stillDark') }}</button>
          </div>
        </template>

        <!-- MORE OF THE ROOFLINE (design/roofline/OneLight.dc.html, decided C then A). A box's own setup
             is unchanged; only this last beat is new, and only when a roofline already exists. -->
        <template v-else-if="b.state === 'roofline'">
          <p class="sheet-lede">{{ t('roofline.setupMoreLede') }}</p>
          <div class="two-picks">
            <button class="pick" :class="{ on: picked === 'more', busy }" :aria-pressed="picked === 'more'" @click="roofline(true)">
              <span class="two"><i class="lit long"></i><i class="lit short"></i></span>
              <span class="bridge-name">{{ t('roofline.setupMore') }}</span><span class="bridge-sub">{{ t('roofline.setupMoreSub') }}</span>
            </button>
            <button class="pick" :class="{ on: picked === 'own', busy }" :aria-pressed="picked === 'own'" @click="roofline(false)">
              <span class="two"><i class="lit long"></i><i class="short"></i></span>
              <span class="bridge-name">{{ t('roofline.setupOwn') }}</span><span class="bridge-sub">{{ t('roofline.setupOwnSub') }}</span>
            </button>
          </div>
        </template>

        <!-- ITS EVENINGS, ASKED ONCE (design/roofline/EveningsB.dc.html, decided B). Like a porch light:
             the roof turns on because it was asked to keep evenings, by the household, once. An
             occasion decides only how it looks. -->
        <template v-else-if="b.state === 'evenings'">
          <p class="sheet-lede">{{ t('roofline.setupEveningsLede') }}</p>
          <ul class="picks one">
            <li v-for="e in EVENINGS" :key="e.id">
              <button class="pick row" :class="{ on: picked === e.id, busy }" :aria-pressed="picked === e.id" @click="evenings(e.id)">
                <span class="bridge-name">{{ e.name }}</span><span class="bridge-sub">{{ e.sub }}</span>
              </button>
            </li>
          </ul>
        </template>

        <!-- WHICH COLOR COMES OUT FIRST. Strips do not agree and nothing can be read back off one, so
             it is lit and the household names what they see. design/strip/Order.dc.html -->
        <template v-else-if="b.state === 'order' && !other && b.asking === 'red'">
          <p class="sheet-lede">{{ lede || (b.run === 2 ? t('strip.orderLede2') : t('strip.orderLede')) }}</p>
          <div class="stage">
            <StripArt show="red" />
            <span class="caption">{{ t('strip.orderCaption') }}</span>
          </div>
          <div class="flow-actions">
            <button class="button" :class="{ busy }" @click="saw('red')">{{ t('strip.yesRed') }}</button>
            <button class="button ghost" @click="other = true">{{ t('strip.somethingElse') }}</button>
          </div>
        </template>

        <!-- whatever they are looking at IS the answer -->
        <template v-else-if="b.state === 'order'">
          <p class="sheet-lede">{{ t('strip.whichLede') }}</p>
          <ul class="picks">
            <li v-for="p in picks" :key="p.id">
              <button class="pick" :class="{ busy }" @click="saw(p.id)">
                <StripArt :show="p.show" />
                <span class="bridge-name">{{ p.name }}</span>
                <span class="bridge-sub" v-if="p.sub">{{ p.sub }}</span>
              </button>
            </li>
          </ul>
        </template>

        <!-- HOW FAR IT GOES. It fills from the plug end; the moment the far end lights, the picture
             stops changing, and that is the thing a person can catch. design/strip/Fill.dc.html -->
        <template v-else-if="b.state === 'length'">
          <p class="sheet-lede">{{ lede || t('strip.lengthLede') }}</p>
          <div class="stage">
            <StripArt show="fill" />
            <span class="ends"><span>{{ t('strip.plugEnd') }}</span><span>{{ t('strip.stillFilling') }}</span></span>
            <span class="caption"><span class="pulse-dot"></span>{{ t('strip.lengthCaption') }}</span>
          </div>
          <div class="flow-actions stack">
            <button class="button wide" :class="{ busy }" @click="ends">{{ t('strip.wholeOfIt') }}</button>
            <button class="button ghost wide" @click="again">{{ t('strip.startAgain') }}</button>
          </div>
          <!-- CLOSE ENOUGH IS FINE, AND SAYING SO IS WHAT KEEPS THIS BEAT ONE TAP. Tapping a beat
               late or early is a few lights out either way, and somebody who does not know it can
               be fixed afterwards will sit through the fill again to get it exact. It can be fixed
               afterwards -- on the strip's own light pane, which is where the length was decided to
               live for ever after (design/strip/Nudge.dc.html). This line is only honest because
               that control exists; it went in with it. -->
          <p class="after">{{ t('strip.lengthAfter') }}</p>
        </template>

        <!-- the ordinary room chips every other new device gets. Nothing here is invented. -->
        <template v-else-if="b.state === 'room'">
          <p class="sheet-lede">{{ b.placing_run === 2 ? t('strip.roomLede2') : t('strip.roomLede') }}</p>
          <div class="stage" v-if="!notStrip"><StripArt show="lit" /></div>
          <div class="press-rooms">
            <button class="chip-btn" v-for="r in b.rooms ?? []" :key="r.id" :class="{ on: chose === r.id }"
                    :aria-pressed="chose === r.id" @click="room(r.id)">{{ r.name }}</button>
          </div>
        </template>

        <!-- A GARAGE DOOR, AFTER THE PRESS: which door and where, then the house sees it move once. -->
        <template v-else-if="b.state === 'door'">
          <p class="sheet-lede">{{ b.of ? (b.of[0] === 1 ? TWO.firstLede : TWO.secondLede) : DOOR.lede }}</p>
          <div class="press-rooms">
            <button class="chip-btn" v-for="n in b.names ?? []" :key="n" :class="{ on: !ownName && doorName === n }"
                    :aria-pressed="!ownName && doorName === n" @click="pickName(n)">{{ n }}</button>
            <button class="chip-btn" :class="{ on: ownName }" :aria-pressed="ownName" @click="ownName = true; doorName = ''">{{ DOOR.other }}</button>
          </div>
          <label class="field" v-if="ownName"><span class="field-label">{{ t('strip.doorName') }}</span><input class="input" v-model="doorName" maxlength="40" @keydown.enter="door" /></label>
          <p class="sheet-lede door-where">{{ DOOR.where }}</p>
          <div class="press-rooms">
            <button class="chip-btn" v-for="r in b.rooms ?? []" :key="r.id" :class="{ on: doorRoom === r.id }"
                    :aria-pressed="doorRoom === r.id" @click="doorRoom = r.id">{{ r.name }}</button>
          </div>
          <div class="flow-actions"><button class="button" :class="{ busy }" :disabled="!doorReady" @click="door">{{ t('common.next') }}</button></div>
        </template>

        <!-- A DOOR THE HOUSE CAN MOVE is seen further: there and back, then turned back by its sensors. -->
        <template v-else-if="b.state === 'seen' && b.moves">
          <p class="sheet-lede"><template v-if="b.of">{{ b.door }}. </template>{{ MOVES.seenLede }}</p>
          <ul class="bridge-steps">
            <li v-for="(tick, i) in movesTicks" :key="tick.id" :class="{ done: tick.done, live: !tick.done && movesTicks.slice(0, i).every(x => x.done) }">
              <span class="bridge-tick"><Icon v-if="tick.done" name="check" :size="13" /><span v-else-if="movesTicks.slice(0, i).every(x => x.done)" class="pulse-dot"></span></span>
              <span>{{ tick.text }}</span>
            </li>
          </ul>
          <div class="flow-actions"><button class="button ghost" @click="later">{{ DOOR.later }}</button></div>
        </template>

        <template v-else-if="b.state === 'stop'">
          <p class="sheet-lede"><template v-if="b.of">{{ b.door }}. </template>{{ MOVES.stopLede }} {{ MOVES.stopNote }}</p>
          <ul class="bridge-steps">
            <li class="done"><span class="bridge-tick"><Icon name="check" :size="13" /></span><span>{{ t('strip.stopTick', { shut: MOVES.shut, open: MOVES.open.toLowerCase() }) }}</span></li>
            <li :class="{ done: b.seen?.stopped, live: !b.seen?.stopped }">
              <span class="bridge-tick"><Icon v-if="b.seen?.stopped" name="check" :size="13" /><span v-else class="pulse-dot"></span></span>
              <span>{{ b.seen?.stopped ? MOVES.stopped : MOVES.waitStopped }}</span>
            </li>
          </ul>
          <div class="flow-actions"><button class="button ghost wide" @click="noBeam">{{ MOVES.noBeam }}</button></div>
          <div class="flow-actions"><button class="button ghost" @click="later">{{ DOOR.later }}</button></div>
        </template>

        <template v-else-if="b.state === 'try'">
          <p class="sheet-lede"><template v-if="b.of">{{ b.door }}. </template>{{ MOVES.tryLede }} {{ MOVES.tryNote }}</p>
          <div class="flow-actions">
            <button class="button" :class="{ busy }" :disabled="asked" @click="openHere">{{ asked ? MOVES.trying : MOVES.tryButton }}</button>
            <button class="button ghost" @click="later">{{ DOOR.later }}</button>
          </div>
        </template>

        <template v-else-if="b.state === 'ready' && garage && b.door && b.moves">
          <p class="flow-done">
            <span class="done-icon"><Icon name="check" :size="20" /></span>
            <span>{{ (b.doors_done?.length ?? 0) > 1 ? MOVES.bothLede : b.nobeam ? MOVES.doneNoBeam : `${MOVES.doneLede} ${MOVES.doneWarn}` }}</span>
          </p>
          <div class="flow-actions"><button class="button" @click="close">{{ t('common.done') }}</button></div>
        </template>

        <template v-else-if="b.state === 'seen'">
          <p class="sheet-lede">{{ DOOR.seenLede }}</p>
          <ul class="bridge-steps">
            <li :class="{ done: b.seen?.open, live: !b.seen?.open }">
              <span class="bridge-tick"><Icon v-if="b.seen?.open" name="check" :size="13" /><span v-else class="pulse-dot"></span></span>
              <span>{{ b.seen?.open ? DOOR.open : DOOR.waitOpen }}</span>
            </li>
            <li :class="{ done: b.seen?.shut, live: b.seen?.open && !b.seen?.shut }">
              <span class="bridge-tick"><Icon v-if="b.seen?.shut" name="check" :size="13" /><span v-else-if="b.seen?.open" class="pulse-dot"></span></span>
              <span>{{ b.seen?.shut ? DOOR.shut : DOOR.waitShut }}</span>
            </li>
          </ul>
          <div class="flow-actions"><button class="button ghost" @click="later">{{ DOOR.later }}</button></div>
        </template>

        <template v-else-if="b.state === 'ready' && garage && b.door">
          <p class="flow-done">
            <span class="done-icon"><Icon name="check" :size="20" /></span>
            <span>{{ DOOR.doneLede }}</span>
          </p>
          <div class="flow-actions"><button class="button" @click="close">{{ t('common.done') }}</button></div>
        </template>

        <!-- WHICH ONE IT IS INSTEAD OF, when that isn't plain: design/matter-thermostat/'s question, here on the knock's sheet -->
        <template v-else-if="b.state === 'replace'">
          <div class="ways">
            <template v-if="(b.asks?.length ?? 0) === 1">
              <button class="way" :disabled="busy" @click="instead(b.asks![0].id)">
                <span class="way-icon"><Icon name="climate" :size="21" /></span>
                <span class="way-text"><span class="way-title">{{ t('adding.askInstead') }}</span><span class="way-sub">{{ t('adding.askInsteadSub') }}</span></span>
              </button>
            </template>
            <button v-else v-for="c in b.asks ?? []" :key="c.id" class="way" :disabled="busy" @click="instead(c.id)">
              <span class="way-icon"><Icon name="climate" :size="21" /></span>
              <span class="way-text"><span class="way-title">{{ c.name }}</span><span class="way-sub">{{ candidateSub(c) }}</span></span>
            </button>
            <button class="way" :disabled="busy" @click="asWell">
              <span class="way-icon"><Icon name="plus" :size="21" /></span>
              <span class="way-text"><span class="way-title">{{ (b.asks?.length ?? 0) === 1 ? t('adding.askAsWell') : t('adding.askAsWellMany') }}</span><span class="way-sub">{{ t('adding.askAsWellSub') }}</span></span>
            </button>
          </div>
        </template>

        <!-- a thermostat that took over from the old one: what moved, and Keep both as the undo -->
        <template v-else-if="b.state === 'ready' && b.took && tookSaid">
          <p class="sheet-lede" v-if="kept">{{ t('adding.keptBoth', { name: kept }) }}</p>
          <template v-else>
            <p class="sheet-lede">
              <Words v-if="tookSaid.time" k="adding.tookOverQuiet" :vars="{ time: tookSaid.time }"><template #name><b>{{ b.took.name }}</b></template></Words>
              <Words v-else k="adding.tookOver"><template #name><b>{{ b.took.name }}</b></template></Words>
            </p>
            <ul class="bridge-steps">
              <li v-for="k in tickList" :key="k.text" :class="k.missing ? 'waiting' : 'done'">
                <span class="bridge-tick"><Icon v-if="!k.missing" name="check" :size="13" /></span>
                <span>{{ k.text }} <button v-if="k.missing" type="button" class="linkish" @click="openRoutines">{{ t('common.change') }}</button></span>
              </li>
            </ul>
          </template>
          <div class="flow-actions">
            <button class="button" @click="close">{{ t('common.done') }}</button>
            <button class="button ghost" v-if="!kept" :class="{ busy }" @click="bothStay">{{ t('adding.keepBoth') }}</button>
          </div>
        </template>

        <template v-else-if="b.state === 'ready'">
          <p class="flow-done">
            <span class="done-icon"><Icon name="check" :size="20" /></span>
            <span>{{ words.ready ?? finished }}</span>
          </p>
          <div class="flow-actions"><button class="button" @click="close">{{ t('common.done') }}</button></div>
        </template>

        <!-- It did not work, in the brain's words and never a library's. The brain's sentence must
             not open the way the title does: the first one to reach a screen began "That did not
             work." under a heading reading "That did not work." -->
        <template v-else>
          <p class="sheet-lede">{{ b.text || t('strip.failedLede') }}</p>
          <div class="flow-actions"><button class="button ghost" @click="close">{{ t('common.notNow') }}</button></div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* the thermostat's own screen, small, saying what it is asking at the same time (design/thermostat-joins/AsksB) */
.nest-face {
  width: 150px; height: 150px; margin: 0 auto 18px; border-radius: 50%; padding: 8px;
  background: linear-gradient(145deg, #e4e6ea, #8d9198 55%, #c7cace);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  position: relative; box-shadow: 0 14px 30px -14px rgba(0,0,0,.8);
}
.nest-face::before {
  content: ''; position: absolute; inset: 8px; border-radius: 50%; background: radial-gradient(circle at 50% 40%, #15171b, #000 70%);
}
.nest-q, .nest-yes { position: relative; color: #fff; text-align: center; }
.nest-q { font-size: 12px; line-height: 1.2; padding: 0 22px; }
.nest-yes { font-size: 11px; padding: 2px 10px; border-radius: 999px; background: #fff; color: #000; font-weight: 500; }
/* the second question on the which-door screen, set apart from the first one's answers */
.door-where {
  margin-top: 18px;
}
/* Scoped rather than added to panel.css: every name in here is about a strip and nothing else draws
   one, and panel.css is a flat global sheet where a repeated class silently restyles the other
   component (AGENTS.md §4). NetworkSheet.vue does the same for the same reason. */
.stage {
  position: relative; padding: 46px 22px 40px; margin-bottom: 18px;
  border-radius: var(--r-lg); background: rgba(var(--wash-rgb), .03);
  border: 1px solid var(--edge); overflow: hidden;
}
.ends {
  display: flex; justify-content: space-between; margin-top: 12px;
  font-size: 13px; color: var(--muted);
}
.caption {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  margin-top: 26px; font-size: 13px; color: var(--muted); text-align: center;
}
.picks { list-style: none; margin: 0 0 4px; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.pick {
  width: 100%; display: flex; flex-direction: column; gap: 10px; text-align: left;
  padding: 16px 16px 15px; border-radius: var(--r-md);
  background: var(--surface); border: 1px solid var(--edge); color: var(--ink);
}
.pick:active { background: var(--surface-press); }
/* The room chips are `press-rooms`, which is the picker Add already uses for this same question --
   not a row of this screen's own. This used to be a `.rooms` block here, and `.rooms` in panel.css
   is THE ROOMS TAB's container: `flex-direction: column`. A scoped block only overrides what it
   names, so the wrap here was set and the direction came from the other screen, and every room in
   the house was a full-width row. In a house with twenty-three of them that is the whole sheet.
   AGENTS.md §4, and lint:css cannot see this one because the two blocks are not both in panel.css. */
.button.wide { width: 100%; }
/* Two answers drawn as the strips themselves (AskWhichC): both lit is one light; one lit, one dark is two. */
.two-picks { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
.pick.on { border-color: rgba(var(--lamp-rgb), 0.6); background: rgba(var(--lamp-rgb), 0.1); }
.two { display: flex; flex-direction: column; gap: 9px; padding: 8px 0 6px; }
.two i {
  display: block; height: 18px; border-radius: 4px;
  background: repeating-linear-gradient(90deg, rgba(var(--wash-rgb), 0.13) 0 4px, transparent 4px 7px);
}
.two i.long { width: 88%; }
.two i.short { width: 62%; }
.two i.lit {
  background: repeating-linear-gradient(90deg, var(--lamp) 0 4px, transparent 4px 7px);
  filter: drop-shadow(0 0 9px rgba(var(--lamp-rgb), 0.7));
}
.picks.one { grid-template-columns: 1fr; }
.pick.row { gap: 2px; }
.after.left { text-align: left; margin-top: 0; }
/* a full-width primary with a small ghost beside it reads as an orphan, so they stack */
.flow-actions.stack { flex-direction: column; align-items: stretch; }
/* The line that says nothing is happening yet, and that nothing is meant to be. It sits between the
   strip and the only button, where a primary would be on every other beat -- because on this one the
   thing to press is not on the wall. */
/* The line under the two ways out, quieter than either of them: it is not an instruction and not a
   third thing to press, it is permission to stop worrying about the tap. */
.after {
  margin: 14px 0 0;
  text-align: center;
  font-size: 13px;
  color: var(--muted);
}
.waiting {
  display: flex; align-items: center; justify-content: center; gap: 9px;
  margin: 0 0 16px; font-size: 13.5px; color: var(--ink-2);
}
</style>
