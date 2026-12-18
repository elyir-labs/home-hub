<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { failed } from './code'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { store, notify, loadRoutines, loadRoofline, done, keepDone } from './store'
import { say, act, keepLook, dropLook, removeRoutine, type Meant, type Proposal, type Said, type SayAfter, type Routine } from './api'
import RoutineCard from './RoutineCard.vue'
import { sentenceText } from './routine'
import { canListen, hearingHere, listen, type Ear } from './ear'
import { talkInApp } from './move'
import { inApp } from './inapp'
import { speak, hush as quiet } from './mouth'
import { tone, wake } from './chime'
import { drawWave } from './wave'
import Icon from './Icon.vue'
import { t } from './words'
import Words from './words/Words.vue'
import { tryLine, useExamples } from './examples'

/* The command box. A sentence goes to the brain, whose fixed grammar runs it at once the way a tap does ("kitchen
   lights off", "movie in the den", "is the front door locked?"). What the grammar cannot place goes to the assistant,
   which only proposes: an action to confirm here, or a routine to approve under Routines. Every sentence is kept,
   understood or not, so the grammar can grow from what people actually say. `room` is the room the panel is showing,
   so "lights off" inside a room means that room. */
const props = defineProps<{ room?: string | null }>()
const text = ref(''), busy = ref(false), note = ref(''), answer = ref(''), proposal = ref<(Proposal & { said: string }) | null>(null), doing = ref(false)

/* At rest the box can be only its orb -- design/nightfall move 7, and it is the
   face that decides whether that happens, not this file. `open` is one fact in
   one place so the stylesheet never has to work out for itself whether there is
   anything in the box: it is open while somebody is in it, while it is carrying
   words, and while it is still finishing something. The last three matter more
   than they look. `busy` disables the input, which drops focus, so without it a
   box would shut on itself the moment a sentence was sent; and a note, an
   answer or a proposal is the box's reply, which nobody has read yet. */
const field = ref<HTMLInputElement | null>(null)
const focused = ref(false)
/* Move 6 of the eight, and the last one to find somewhere to live: the orb held
   at 1.18 for as long as somebody is talking, and one ring when the sentence
   lands. `listening` is the held state the canvas was not drawn with -- a tap
   has no letting go, so the house decides when you stopped, and the orb has to
   say it is still there. `landed` is the ring, which is one shot and not a
   state: it is taken off on its own animationend so a second sentence gets a
   second ring rather than nothing. design/nightfall Motion, 6 - Listening. */
const listening = ref(false)
const landed = ref(false)
let ear: Ear | null = null
/* design/listening/, C. While the house listens the bar is a wave that follows the voice, with the keyboard at
   one end for typing instead and Stop at the other, and the words on the sheet above it. `thinking` is the
   second half of a turn: the sentence is over and the hub is working out its words, which on the hub takes
   about a second and used to look exactly like listening. The voice level is read every frame by the wave
   and never drawn by Vue, so it is a plain number rather than a ref. */
const thinking = ref(false)
let level = 0
/* What was heard and what came of it, on a card over the bar after a spoken sentence. It stays until the
   screen looks away (the `done` map, AGENTS.md section 4) or the next sentence starts. */
type Heard = { said: string; did: string; ok: boolean; tick: boolean; options?: Meant[] }
const heard = ref<Heard | null>(null)
/* "Did you mean ...?" (design/listening/, B). The house was not sure which thing was meant, so it asks instead of
   acting: each thing it might be is a button, and after a spoken sentence it listens for yes, no or a name once the
   question has been said. It asks twice at most in a row; after that the card waits with its buttons. */
const asked = ref<{ said: string; options: Meant[]; spoken: boolean } | null>(null)
const answering = ref(false)
const typedOptions = ref<Meant[]>([])
let followUps = 0, turn = 0
const card = computed(() => (heard.value && done.said && (!open.value || answering.value) ? heard.value : null))
function show(h: Heard) { heard.value = h; keepDone('said', h.ok ? 'heard' : 'missed') }
/* A room that has gone to bed gets its tones at half volume; the spoken answer the brain already keeps quiet. */
const soft = () => (props.room ? store.rooms.find(r => r.id === props.room)?.intent : null) === 'asleep'
/* Open while somebody is IN it -- typing, talking, or waiting on something in flight -- and no
   longer while its reply is merely unread. The replies hang above the bar on their own sheets and
   do not need the box wide to be read, and holding it open for them meant a sentence the house
   could not place left a 460px box on the wall with no way back to the orb but typing another one.
   A sentence somebody is still typing does keep it open, and `e2e/say.spec.ts` holds that. So does a routine
   being read back: its card hangs from the box, and a box shutting under a tapped word took the word with it. */
const open = computed(() => focused.value || listening.value || !!text.value.trim() || busy.value || !!drafted.value)
/* The whole pill is the way in, because at rest the orb is all there is to aim
   at and the input behind it is clipped to nothing.
   And the orb is the microphone -- settled 12 September 2026 -- but only where
   something can actually hear. Where nothing can, which is every house today,
   this is the line it has always been: the tap opens the box to type in. That
   is why the gesture was chosen over hold-to-talk. `ear.ts` has the rest. */
/* design/orb-at-home/, C: on a page no browser will give a microphone to, the orb says where talking works and
   opens the switch to the Houses app. Type instead is kept for as long as the page is open. */
const elsewhere = ref(false)
let typing = false
function reach() {
  if (listening.value) return hush()          // a second tap is how you stop
  if (!open.value && !canListen() && !typing && !elsewhere.value) {
    const h = hearingHere()
    if (talkInApp(store.me, inApp, h.hub, h.capture)) { note.value = ''; answer.value = ''; proposal.value = null; heard.value = null; elsewhere.value = true; return }
  }
  if (open.value || !canListen()) return void field.value?.focus()
  followUps = 0; turn++
  /* a new sentence starts with the last one's answer cleared away -- the same thing `go` does for
     something typed, and without it the house appears to be answering what you are only now saying.
     `quiet()` is that same clearing for the half you hear: talking over the last answer is the one
     way a voice can be ruder than silence. */
  note.value = ''; answer.value = ''; proposal.value = null; heard.value = null; typedOptions.value = []; drafted.value = null; kept.value = null; quiet()
  /* inside the tap, so the tones and the spoken answer seconds later are allowed to sound (chime.ts) */
  wake()
  startEar(false)
}
/* `followUp`: this turn answers the card's question, which stays up over the wave while it is said. Where the card
   offers things, what is said is sent as the answer to it; after "OK, what did you mean?" it is a sentence of its own. */
function startEar(followUp: boolean) {
  const offered = followUp && asked.value && heard.value?.options?.length ? asked.value : null
  const replyTo: SayAfter | undefined = offered ? { answering: { said: offered.said, options: offered.options.map(o => o.id) } } : undefined
  answering.value = followUp
  ear = listen({
    /* the words as they arrive, so a long sentence visibly keeps the house's attention rather than
       looking like nothing is happening */
    hearing(sofar) { if (listening.value) text.value = sofar },
    level(v) { level = v },
    sent() { thinking.value = true; level = 0; tone('heard', soft()) },
    heard(said) { if (!thinking.value) tone('heard', soft()); text.value = said; ring(); hush(); go(true, replyTo) },
    ended() { hush(); text.value = '' },
    /* a microphone that will not start, a browser that will not let it, or a recording the hub made
       nothing of: said on the card, with what was heard so far and the two ways on */
    failed(why) {
      const sofar = text.value.trim(), wasAnswer = followUp
      hush(); text.value = ''; tone('missed', soft())
      if (!wasAnswer) show({ said: sofar, did: why, ok: false, tick: false })   // the question stays up with its buttons
    },
  })
  listening.value = !!ear
  if (ear) { tone('listening', soft()); void nextTick(draw) } else field.value?.focus()
}
function hush() { ear?.stop(); ear = null; listening.value = false; thinking.value = false; answering.value = false; level = 0 }
/* Stop, from its own button: the same as a second tap on the bar, and what was half heard goes with it. */
function stop() { hush(); text.value = '' }
/* The keyboard at the end of the bar: listening stops and the box opens to type in, holding whatever had
   been heard so far, so a sentence the house is getting wrong is corrected rather than said again. */
async function typeInstead(sofar = text.value) {
  hush(); heard.value = null; turn++
  text.value = sofar
  await nextTick()
  field.value?.focus()
}
function switchPhone() { elsewhere.value = false; store.moving = true }
function typeHere() { elsewhere.value = false; typing = true; void typeInstead() }
function tryAgain() { heard.value = null; reach() }
/* A tap on one of the things offered runs the sentence on it, as a yes would. */
function pick(o: Meant) {
  const a = asked.value; if (!a || busy.value) return
  hush(); turn++
  text.value = a.said
  go(a.spoken, { meant: o.id })
}

/* ---------- the wave ---------- */
const waveEl = ref<HTMLCanvasElement | null>(null)
let frame = 0
function draw() {
  cancelAnimationFrame(frame)
  const el = waveEl.value
  if (!el || !listening.value) return
  const dpr = window.devicePixelRatio || 1
  const c = el.getContext('2d')
  if (!c) return
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const light = document.documentElement.dataset.shade === 'light'
  /* the level is eased a little so the wave breathes with the voice rather than twitching with it */
  let shown = 0
  const tick = (t: number) => {
    if (!listening.value) return
    shown += (level - shown) * 0.25
    /* measured every frame: the box is still opening when the wave starts */
    const w = el.clientWidth, h = el.clientHeight
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawWave(c, w, h, { phase: thinking.value ? 'thinking' : 'listening', level: shown, t, reduced, light })
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
}
onBeforeUnmount(() => { cancelAnimationFrame(frame); hush() })
function ring() { landed.value = false; nextTick(() => { landed.value = true }) }

const examples = useExamples(() => props.room)
const hint = computed(() => listening.value ? t('command.listening') : tryLine(examples.value))

/* A LOOK FOR THE ROOFLINE, SAID (design/roofline/SaidC.dc.html, decided A with C). It is playing on the
   roof while this card is open, and kept only when told; "Not this", or walking away, puts the roof back.
   Each word is a chip, and tapping one says the sentence again with the next word in its place -- the
   same fixed grammar, so the vocabulary cannot grow from here. */
type Look = Extract<Said, { kind: 'look' }>
const look = ref<Look | null>(null)
const MOTION_WORDS = ['still', 'drifting', 'flickering', 'chasing', 'twinkling']
const COLOR_WORDS = ['red and green', 'red and white', 'orange and purple', 'red, white and blue']
const MOTION_OF: Record<string, string> = { still: 'still', drift: 'drifting', flicker: 'flickering', chase: 'chasing', twinkle: 'twinkling' }
const lookColors = computed(() => {
  const c = [...new Set(look.value?.colors ?? [])]
  return c.length < 2 ? c.join('') : `${c.slice(0, -1).join(', ')} and ${c[c.length - 1]}`
})
const lookColorsCap = computed(() => lookColors.value.charAt(0).toUpperCase() + lookColors.value.slice(1))
function sayLook(colors: string, motion: string, pace: string) {
  const l = look.value; if (!l) return
  text.value = `${l.occasion_name ? l.occasion_name + ': ' : ''}${colors}, ${motion}${pace ? ' ' + pace : ''}`
  go()
}
const nextMotion = () => { const l = look.value!; const m = MOTION_OF[l.motion] ?? l.motion; sayLook(lookColors.value, MOTION_WORDS[(MOTION_WORDS.indexOf(m) + 1) % 5], l.pace) }
const nextColors = () => { const l = look.value!; const i = COLOR_WORDS.indexOf(lookColors.value.replace(/,? and /g, ' and ').replace(/, /g, ', ')); sayLook(COLOR_WORDS[(i + 1) % COLOR_WORDS.length], MOTION_OF[l.motion] ?? l.motion, l.pace) }
const nextPace = () => { const l = look.value!; sayLook(lookColors.value, MOTION_OF[l.motion] ?? l.motion, l.pace === 'quickly' ? 'slowly' : 'quickly') }
const keeping = ref(false)
async function keepIt() {
  if (keeping.value) return
  keeping.value = true
  try { await keepLook(); notify(look.value?.occasion_name != null ? t('command.keptFor', { occasion: look.value.occasion_name }) : t('command.keptForRoofline')); look.value = null; loadRoofline() }
  catch (e: any) { notify(e.message, 'error') }
  keeping.value = false
}
async function notThis() { look.value = null; try { await dropLook(); loadRoofline() } catch {} }

/* Opened from somewhere else with the start of a sentence already in it -- the Roofline's "Say another
   look" -- so what is typed next finishes it. The last answer goes, as it does for any new sentence. */
watch(() => store.sayStart, async (start) => {
  if (start == null) return
  store.sayStart = null
  hush(); note.value = ''; answer.value = ''; proposal.value = null; look.value = null; heard.value = null; drafted.value = null
  text.value = start
  await nextTick()
  field.value?.focus()
}, { immediate: true })

/* A sentence with a time in it is never done now: it comes back as a routine on the card, kept only when told
   (design/routines/). The sentence stays in the box while the card is up, as the board has it, so the card reads as
   its answer; keeping it or Not now empties the box. Once kept, the reply says what was kept and is its undo. */
const drafted = ref<Routine | null>(null)
const kept = ref<{ id: string; text: string } | null>(null)
function dropDraft() { drafted.value = null; text.value = '' }
function onKept(r: Routine) { dropDraft(); kept.value = { id: r.id, text: t('command.routineKept', { name: r.name, sentence: sentenceText(r) }) } }
async function undoKept() {
  const k = kept.value; if (!k) return
  try { await removeRoutine(k.id); kept.value = null; loadRoutines(); notify(t('command.routineUndone')) } catch (e: any) { notify(e.message, 'error') }
}

async function go(spoken = false, after?: SayAfter) {
  const said = text.value.trim()
  if (!said || busy.value) return
  if (!spoken) followUps = 0
  busy.value = true; note.value = ''; answer.value = ''; proposal.value = null; look.value = null; heard.value = null; typedOptions.value = []; elsewhere.value = false; drafted.value = null; kept.value = null
  try {
    const r = await say(said, props.room, spoken, after)
    if (r.kind !== 'routine') text.value = ''
    let then: (() => void) | undefined
    if (r.kind === 'ask' || r.kind === 'again') {
      if (r.kind === 'ask') asked.value = { said: r.said, options: r.options, spoken }
      else if (asked.value) asked.value = { ...asked.value, options: r.options }
      const options = r.kind === 'ask' || r.options.length ? asked.value?.options ?? [] : []
      if (!spoken) { note.value = r.text; typedOptions.value = options }
      else {
        show({ said, did: r.text, ok: false, tick: false, options })
        /* listen for the answer once the question has been said, unless somebody has moved on since */
        if (followUps < 2) {
          followUps++
          const mine = ++turn
          then = () => { if (mine === turn && !listening.value && !busy.value && heard.value) startEar(true) }
        }
      }
      if (spoken) speak(r, then)
    } else {
      asked.value = null
      /* Out loud only where the sentence ARRIVED out loud -- docs/voice.md: the route decides, not the
         kind. Nobody types at a wall and wants it to talk back. The brain keeps this same rule and only
         mints a clip for a spoken turn, so this is the panel agreeing rather than the panel deciding. */
      if (spoken) speak(r)
      /* A spoken sentence is answered on the card with what was heard above it, so a mishearing that still
         ran is plain to see. Typed ones are answered where they always were. */
      if (spoken && r.kind === 'done') show({ said, did: r.text, ok: true, tick: true })
      else if (spoken && r.kind === 'answer') show({ said, did: r.text, ok: true, tick: false })
      else if (spoken && r.kind === 'explain') show({ said, did: r.answer, ok: true, tick: false })
      else if (r.kind === 'done') notify(r.text)
      else if (r.kind === 'answer') answer.value = r.text
      else if (r.kind === 'explain') answer.value = r.answer
      else if (r.kind === 'action') { proposal.value = r; note.value = t('command.proposalReady') }
      else if (r.kind === 'rule') { note.value = t('command.ruleWritten'); loadRoutines() }
      else if (r.kind === 'look') look.value = r
      else if (r.kind === 'routine') drafted.value = r.routine
    }
  } catch (e: any) {
    /* What was said goes into the answer rather than being left in the box. A spoken sentence is not
       "a sentence somebody is still typing" -- nobody is mid-word -- so leaving it there only held
       the box open, and the house repeating what it heard is the more useful half of it anyway. */
    if (spoken) { tone('missed', soft()); show({ said, did: e.message, ok: false, tick: false }) }
    else note.value = e.message
    /* and said, always. docs/voice.md is firm about this one: silence when the house did not catch
       you reads as being ignored, which is the lesson the note above already learned on the screen. */
    if (spoken) speak(e)
  } finally {
    if (spoken && !drafted.value) text.value = ''
    busy.value = false
  }
  /* and put the cursor back where it was. `busy` disables the input, which drops focus, and nothing
     was giving it back -- so after every sentence a keyboard was left outside the box and had to
     find its way in again. Under a face that rests the box, it also shut it on somebody who was
     plainly still talking to the house. Not after a routine read back: what comes next is a tap on its card, and
     the bar lays itself out again when the box lets go of the keyboard, which moved the card out from under it. */
  if (!spoken && !drafted.value) { await nextTick(); field.value?.focus() }
  /* the box shows the sentence from its start, as the card above reads it, not from where the typing ended */
  else if (drafted.value) { await nextTick(); if (field.value) field.value.scrollLeft = 0 }
}
async function doIt() {
  const p = proposal.value; if (!p || doing.value) return
  doing.value = true
  try { await act(p.device, p.action, Object.keys(p.data).length ? p.data : undefined); notify(p.name); proposal.value = null; note.value = '' }
  catch (e: any) { notify(failed(t('common.didntWork'), e), 'error') }
  doing.value = false
}
</script>

<template>
  <div class="say" :class="{ open, listening, thinking }">
    <form class="search say-box" @submit.prevent="go()" @click="reach">
      <!-- the orb: the house, listening. Drawn here rather than as a pseudo-element
           because under glass it is lit from inside by blooms turning against each
           other, and one ::before cannot hold two of them. Only the bottom bar shows
           it; everywhere else the box keeps its sparkle (panel.css). -->
      <span class="say-orb" aria-hidden="true"><i class="orb-cool"></i><i class="orb-warm"></i></span>
      <Icon name="sparkle" :size="18" />
      <input ref="field" v-model="text" :disabled="busy" @focus="focused = true" @blur="focused = false" :placeholder="room ? t('command.placeholderRoom') : t('command.placeholder')" :aria-label="t('command.label')" enterkeyhint="send" data-keys="command" :data-room="room ?? undefined" autocomplete="off" autocapitalize="off" spellcheck="false" />
      <button class="button small" type="submit" :class="{ busy }" :disabled="!text.trim()">{{ busy ? t('command.doing') : t('command.go') }}</button>
      <!-- while the house listens: the wave across the bar, the keyboard at one end and Stop at the other -->
      <canvas class="say-wave" ref="waveEl" aria-hidden="true"></canvas>
      <button class="say-kbd" type="button" v-if="listening" :aria-label="t('command.typeInstead')" @click.stop="typeInstead()"><Icon name="keyboard" :size="20" /></button>
      <button class="say-stop" type="button" v-if="listening" :aria-label="t('command.stopListening')" @click.stop="stop"><Icon name="close" :size="18" /></button>
    </form>
    <!-- the ring, once per sentence. A sibling of the box and not a child of it:
         the pill is `overflow: hidden` under glass and would clip it at 56px,
         and the orb is clipped tighter still to keep its blooms round. -->
    <i class="say-ring" v-if="landed" aria-hidden="true" @animationend="landed = false"></i>
    <div class="say-look" v-if="look">
      <span class="say-look-for">{{ look.occasion_name != null ? t('command.lookFor', { occasion: look.occasion_name }) : t('command.lookForTonight') }}</span>
      <div class="say-look-words">
        <button class="say-look-word" @click="nextColors">{{ lookColorsCap }}</button><span class="say-look-comma">,</span>
        <button class="say-look-word on" @click="nextMotion">{{ MOTION_OF[look.motion] ?? look.motion }}</button>
        <button class="say-look-word" v-if="look.pace" @click="nextPace">{{ look.pace }}</button>
      </div>
      <p class="say-look-note"><Words k="command.lookNote"><template #live><span class="say-look-live">●</span></template></Words></p>
      <div class="draft-actions">
        <button class="button small" :class="{ busy: keeping }" :disabled="!look.occasion" @click="keepIt">{{ look.occasion_name != null ? t('command.keepFor', { occasion: look.occasion_name }) : t('command.keepForOccasion') }}</button>
        <button class="button small ghost" @click="notThis">{{ t('command.notThis') }}</button>
      </div>
    </div>
    <ul class="drafts say-elsewhere" v-if="elsewhere">
      <li>
        <span class="routine-text">
          <span class="routine-name">{{ t('command.talkInApp') }}</span>
          <span class="routine-sub">{{ t('command.talkInAppSub') }}</span>
        </span>
        <span class="draft-actions">
          <button class="button small" @click="switchPhone">{{ t('command.switchPhone') }}</button>
          <button class="button small ghost" @click="typeHere">{{ t('command.typeInstead') }}</button>
        </span>
      </li>
    </ul>
    <!-- While listening this is the words as they are heard, on the sheet above the bar; otherwise the hint. -->
    <RoutineCard class="say-look say-routine" v-if="drafted" :routine="drafted" fresh @kept="onKept" @close="dropDraft" />
    <p class="say-answer say-kept" v-if="kept" role="status"><Icon name="check" :size="14" /><span>{{ kept.text }}</span><button class="linkish" type="button" @click.stop="undoKept">{{ t('common.undo') }}</button></p>
    <p class="say-hint" v-if="!note && !answer && !proposal && !look && !elsewhere && !answering && !drafted && !kept" :aria-live="listening ? 'polite' : undefined">
      <template v-if="listening">
        <span class="say-words" v-if="text.trim()">{{ text }}</span>
        <span class="say-wait" v-else-if="!thinking">{{ t('command.listening') }}</span>
        <span class="say-work" v-if="thinking">{{ t('command.workingItOut') }}</span>
      </template>
      <template v-else>{{ hint }}</template>
    </p>
    <!-- After a spoken sentence: what was heard, and under it what came of it. -->
    <div class="say-answer say-heard" v-if="card" role="status">
      <span class="say-heard-said" v-if="card.said"><Icon name="mic" :size="15" />“{{ card.said }}”</span>
      <span class="say-heard-did"><span class="say-heard-tick" v-if="card.tick"><Icon name="check" :size="13" /></span>{{ card.did }}</span>
      <span class="say-heard-listen" v-if="answering" aria-live="polite">{{ text.trim() || (!card.options?.length ? t('command.listening') : card.options.length > 1 ? t('command.sayWhichOne') : t('command.sayYesOrNo')) }}</span>
      <span class="say-heard-meant" v-if="card.options?.length">
        <button class="button small" type="button" v-for="o in card.options" :key="o.id" :disabled="busy" @click.stop="pick(o)">{{ o.label }}</button>
      </span>
      <span class="say-heard-again" v-if="!card.ok">
        <button class="button small" type="button" @click.stop="tryAgain">{{ t('common.tryAgain') }}</button>
        <button class="button small ghost" type="button" @click.stop="typeInstead(card.said)">{{ t('command.typeIt') }}</button>
      </span>
    </div>
    <p class="say-answer" v-if="answer"><Icon name="sparkle" :size="14" /><span>{{ answer }}</span></p>
    <p class="say-note" v-if="note">{{ note }} <button class="linkish" v-if="note.includes('Routines')" @click="store.sheet = 'routines'">{{ t('command.openRoutines') }}</button>
      <span class="say-heard-meant" v-if="typedOptions.length"><button class="button small" type="button" v-for="o in typedOptions" :key="o.id" :disabled="busy" @mousedown.prevent @click="pick(o)">{{ o.label }}</button></span>
    </p>
    <ul class="drafts" v-if="proposal">
      <li>
        <span class="routine-text">
          <span class="routine-name">{{ proposal.name }}</span>
          <span class="routine-sub">{{ t('command.proposalWhen', { device: proposal.device_name }) }}</span>
          <span class="draft-said">{{ t('command.youSaid', { said: proposal.said }) }}</span>
        </span>
        <span class="draft-actions">
          <button class="button small" :class="{ busy: doing }" @click="doIt">{{ t('command.doIt') }}</button>
          <button class="button small ghost" @click="proposal = null; note = ''">{{ t('common.notNow') }}</button>
        </span>
      </li>
    </ul>
  </div>
</template>
