<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { failed } from './code'
/*
 * One device, opened in place.
 *
 * The home does not get covered, it recedes: scaled back, blurred and dimmed,
 * so the panel reads as something in front of the house rather than a new page.
 * The timings are measured, not invented — 320ms for the home to fall back,
 * 380ms for the panel to rise, and the content comes up behind it in four beats.
 *
 * Those are paper's. Glass has a measured set of its own, and a room that dims
 * rather than blurring — all of it in panel.css under [data-face='glass'], none
 * of it here, because a face gets to change how a thing moves and not what it
 * is. The one exception is `closing` below, which exists because CSS cannot see
 * the difference between a pane that has not risen yet and one on its way out.
 *
 * The field takes the device's own color while it is open: a warm lamp pushes
 * the whole room amber, a camera cools it.
 *
 * WHAT THIS PANE IS, since it used to be one layout for everything. Six slots,
 * and only the fifth changes from a lamp to a mower:
 *
 *   1  where and what      the room, then the name -- and under it, quietly, what
 *                          the house is showing this as when its owner has
 *                          disagreed with the driver (docs/kinds.md)
 *   2  what you can do     the kind's real verbs -- never a blanket power
 *                          button, which for a lock, a blind, a camera and a
 *                          mower was an action the brain refuses with a 400
 *   3  what it says        one reading, large
 *   4  why it is like that one line, then the facts this thing actually knows
 *   5  the instrument      the control a tile is too small for. This is the
 *                          half of the pane that used to hold a 260px
 *                          watermark of the device's own icon and nothing else
 *   6  what it did today   /events, narrowed to this one device
 *
 * See design/device for the boards all of that was drawn on.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { forgetDevice, getDeviceEvents, getDeviceKinds, moveDevice, renameDevice, setDeviceHome, setDeviceKind, setDeviceLead, setDeviceLimit, setDeviceShared, type Device, type Event, type Kinds } from './api'
import { limitChoices, limitSay, limitWord, metered, working, cutHeld } from './plugs'
import PlugDay from './panes/PlugDay.vue'
import { TOLD, waitForTaps } from './told'
import { partnerOf, partsOf, renameParts, renamesUnit } from './units'
import { isMachine } from './machines'
import MachinePane from './panes/MachinePane.vue'
import { canShare, cap, defaultKind, deviceById, isDead, isShared, load, nameInFull, notify, perform, roomOf, shownAs, store } from './store'
import { facts as factsOf, moments as momentsOf, paneKind, reading, verbs as verbsOf, whyLine } from './pane'
import { useArm } from './twice'
import { bulbColor } from './art'
import { oklch } from './sky'
import Icon from './Icon.vue'
import { t } from './words'
import LightPane from './panes/LightPane.vue'
import { heldOf, quietOf } from './controller'
import MediaPane from './panes/MediaPane.vue'
import ClimatePane from './panes/ClimatePane.vue'
import CoverPane from './panes/CoverPane.vue'
import GaragePane from './panes/GaragePane.vue'
import LockPane from './panes/LockPane.vue'
import CameraPane from './panes/CameraPane.vue'
import SimplePane from './panes/SimplePane.vue'
import SensePane from './panes/SensePane.vue'
import RoofPane from './panes/RoofPane.vue'
import RoofPlate from './RoofPlate.vue'
import { roofSentence } from './roof'
import { nameSwitch, switchOfDevice, type SwitchSetup } from './api'
import { switchLine, switchName, switchSaw, type SwitchRow } from './switchSetup'
import { ON_HOME_SAY, alwaysIds, keepAlways, offersOnHome, onHomeOf, onHomeWhy, type OnHome } from './onhome'
import OnItsOwn from './OnItsOwn.vue'
import { ownLine, simpleFor } from './routine'
import { remoteOffered } from './remote'
import RemoteControls from './RemoteControls.vue'
import { useNarrow } from './panes/slide'

const dev = computed(() => store.opened)
const kind = computed(() => dev.value ? cap(dev.value) : '')

/* A light with a wall switch the house set up says how the switch is set up, and Change opens the page
   its setup ended on (design/switch-setup/, dimming is your choice, A). */
const wallSwitch = ref<SwitchSetup | null>(null)
async function lookForSwitch() {
  const d = dev.value
  if (!d || kind.value !== 'light') { wallSwitch.value = null; return }
  try { const s = await switchOfDevice(d.id); if (dev.value?.id === d.id) wallSwitch.value = s } catch { wallSwitch.value = null }
}
watch(() => [dev.value?.id, kind.value], lookForSwitch, { immediate: true })
watch(() => store.switchSettings, (now, was) => { if (was && !now) lookForSwitch() })
/* Every switch for one light is listed, each with what its sensor last saw (design/switch-pair/, B), and another
   is added from the list's own heading (design/switch-more/, A). */
const switchRows = computed<SwitchRow[]>(() => held.value ? [] : wallSwitch.value?.switches ?? [])
const switchSays = computed(() => wallSwitch.value
  ? switchLine({ light: wallSwitch.value.light, dims: wallSwitch.value.dims, walkin: wallSwitch.value.walkin }, switchRows.value.length > 0) : '')
const naming = ref<string | null>(null), namingAs = ref('')
const nameField = ref<HTMLInputElement[]>([])
function nameRow(s: SwitchRow) { naming.value = s.switch; namingAs.value = s.name ?? ''; nextTick(() => nameField.value[0]?.focus()) }
async function namedRow() {
  const addr = naming.value, sw = wallSwitch.value
  if (!addr || !sw) return
  naming.value = null
  if (namingAs.value.trim() === (sw.switches?.find(s => s.switch === addr)?.name ?? '')) return
  try { const r = await nameSwitch(addr, namingAs.value); if (wallSwitch.value === sw) sw.switches = r.switches }
  catch { notify(t('devices.nameNotKept'), 'error') }
}
function openSwitch(another = false) {
  if (!wallSwitch.value || !dev.value) return
  store.switchSettings = { addr: wallSwitch.value.switch, deviceId: dev.value.id, name: dev.value.name, another }
}

/*
 * What lamplight IS, while a colored bulb is open.
 *
 * --lamp is the panel's accent for everything a light does: the power button, the
 * brightness column, the bar under a dimmer. It is amber because a lamp is, and
 * that was true of every bulb in the house until one could say otherwise. It is
 * set here rather than in LightPane because the pane is assembled from a shell
 * and a rig, and the power button is in the shell -- so a magenta lamp opened
 * into an amber screen, with the swatch it is set to ringed two feet away.
 *
 * Both forms, because --lamp is `rgb(var(--lamp-rgb))` computed at :root and a
 * later --lamp-rgb cannot reach back into it. And the ink with them: the chip is
 * dark type on the accent, and near-black amber on a magenta chip is a stain.
 *
 * Only while it is ON and only when the bulb has told the house a color. A warm
 * white lamp keeps the amber, which is not a fallback -- amber IS what it is
 * emitting.
 */
const lampTint = computed(() => {
  const d = dev.value
  if (!d || cap(d) !== 'light' || d.state !== 'on') return undefined
  const c = bulbColor(d.attrs)
  if (!c) return undefined
  const rgb = c.join(',')
  return { '--lamp-rgb': rgb, '--lamp': `rgb(${rgb})`, '--lamp-ink': `oklch(.24 .06 ${oklch(c).H.toFixed(1)})` }
})
const room = computed(() => dev.value ? roomOf(dev.value) : null)
const shown = ref(false)              // flipped a frame after mount, so the transitions have a from-state to leave from
const dead = computed(() => !!dev.value && isDead(dev.value))

const INSTRUMENTS: Record<string, any> = {
  light: LightPane, media: MediaPane, climate: ClimatePane, cover: CoverPane, garage: GaragePane,
  lock: LockPane, camera: CameraPane, fan: SimplePane, switch: SimplePane, alarm: SimplePane, appliance: SimplePane, vacuum: SimplePane, sense: SensePane, machine: MachinePane,
}
/* THE ROOFLINE'S OWN PANE (design/roofline/DrawnC.dc.html, chosen 1 October 2026). One light on the wall
   however many boxes it is, and the one light whose state has a place: so its pane draws the roof across
   its floor (RoofPlate), and its instrument is brightness as a bar with the look and its evenings beside
   each other (RoofPane) -- none of a lamp's colors or levels, which a season overrides and nobody reads
   by. The left column is every light's, with one sentence that says what is wrong when something is. */
const roof = computed(() => {
  const r = store.roofline, d = dev.value
  return r?.exists && d && r.light === d.id ? r : null
})
const roofSaid = computed(() => roof.value && dev.value ? roofSentence(dev.value, roof.value) : null)
const instrument = computed(() => roof.value ? RoofPane : dev.value ? INSTRUMENTS[paneKind(dev.value)] ?? SimplePane : null)

/* what this one thing has done, from the log the brain already keeps. Asked for once on the way in
   and again whenever the thing itself changes, which is the only time there is anything new. */
const events = ref<Event[]>([])
async function look() {
  const d = dev.value; if (!d) return
  /* a machine's day is its features' days, together: the brain has no record under the machine's own name */
  const ids = isMachine(d) ? (d.attrs.parts as string[]) : [d.id]
  try {
    const all = await Promise.all(ids.map(id => getDeviceEvents(id, 12).catch(() => [] as Event[])))
    events.value = all.flat().sort((a, b) => b.ts - a.ts).slice(0, 12)
  } catch { events.value = [] }
}
watch(() => dev.value?.id, look, { immediate: true })
watch(() => [dev.value?.state, JSON.stringify(dev.value?.attrs ?? {})].join('|'), () => { if (dev.value) look() })

/* ---------- what it is, when the house has it wrong ----------
   A lamp on a smart plug is a switch to the driver and a light to everybody who lives there, and until
   somebody can say so from here the only way to fix it is to leave the panel and edit an entity in Home
   Assistant -- the one move the whole box is shaped to avoid. So it sits under the name, because that is
   where somebody already is when they notice.

   What may be offered is the brain's to decide, not this file's: it is computed from what the device can
   already serve, which is what stops a brightness slider being drawn onto something that cannot dim. An
   offer of fewer than two is no choice at all, and nothing is drawn. */
const kinds = ref<Kinds | null>(null)
const picking = ref(false)
const offer = computed(() => kinds.value && kinds.value.offer.length > 1 ? kinds.value : null)
const said = computed(() => dev.value ? shownAs(dev.value) : '')

/* Kept out of the other apps, or not. On the device's own pane and nowhere else, for the reason
   *Show this as* is here: a person decides this standing in front of the lamp, and the Share page
   would otherwise have to draw a row per light, which is the list it exists to avoid. */
const shareable = computed(() => !!dev.value && canShare(dev.value))
const shared = computed(() => !!dev.value && isShared(dev.value))
const sharing = ref(false)
async function shareIt(next: boolean) {
  const d = dev.value
  if (!d || sharing.value || next === shared.value) return
  sharing.value = true
  try { store.share = await setDeviceShared(d.id, next) }
  catch (e: any) { notify(e.message, 'error') }
  sharing.value = false
}
/* SHARING IS SAID BY THE ROOM, on the Roofline's own pane (design/roofline/SaidB.dc.html, chosen
   2 October 2026). There the row would make the left column taller than the board's and push the roof
   off the width of the wall, so it folds to a chip on the room's line -- where the pane already says
   facts about the light -- and the same choice opens from it as a small card over the name. The card
   stays put while a choice is made in it, and the chip says what the light now is, so it is its own
   undo; it goes when the pane is touched anywhere else, or the chip is tapped again. */
const shareChip = computed(() => !!roof.value && shareable.value)
const shareOpen = ref(false)
const shareChipEl = ref<HTMLElement | null>(null), shareCardEl = ref<HTMLElement | null>(null)
function shareAway(e: PointerEvent) {
  const target = e.target as Node
  if (shareChipEl.value?.contains(target) || shareCardEl.value?.contains(target)) return
  shareOpen.value = false
}
watch(shareOpen, open => {
  if (open) document.addEventListener('pointerdown', shareAway, true)
  else document.removeEventListener('pointerdown', shareAway, true)
})
watch(() => dev.value?.id, () => (shareOpen.value = false))
watch(() => dev.value?.id, async id => {
  kinds.value = null; picking.value = false
  if (!id || (dev.value && isMachine(dev.value))) return     // a machine is not a thing to re-type; its features are, each on its own page
  try { const k = await getDeviceKinds(id); if (dev.value?.id === id) kinds.value = k } catch { kinds.value = null }
}, { immediate: true })

/* The row stays open behind the choice, and the choice stays where the finger left it: what you just
   touched is the way back out of it. The pane re-draws at once rather than waiting for the brain to say
   so -- the same guess every other control on this panel makes -- and puts itself back if it was wrong. */
async function showAs(k: string) {
  const d = dev.value; if (!d || !kinds.value) return
  if (k === kinds.value.kind) return
  const was = d.kind
  d.kind = k === defaultKind(d) ? null : k     // the way back is what it would be shown as anyway, which for a fridge's switch is the house's guess
  kinds.value = { ...kinds.value, kind: k }
  try { await setDeviceKind(d.id, k) }
  catch (e: any) {
    d.kind = was
    kinds.value = { ...kinds.value, kind: was || defaultKind(d) }
    notify(e.message, 'error')
  }
}

/* The verb row asks twice about the same two things the tile does, and says so in the one place on
   this pane that is already words: the reading. A row of icon-only buttons cannot wear a sentence,
   and a dialogue over the top of the pane would be the "Are you sure?" health.py rules out. */
const { armed, tap: armedTap, clear: disarm } = useArm()
watch(() => dev.value?.id, () => disarm())
/* A STRIP THE CONTROLLER IS KEEPING DARK says why HERE, in the left column, where the pane already
   says what a light is doing (design/controller-panel/HeldPane.dc.html). The big state reads Staying off
   where it would read Off or 75%; the sentence under it is the reason; the two supplies are as their
   labels print them, because the label on the brick is the one thing anybody can check; and one card
   says the next step, which is done at the controller, not here. The power button stays, disabled
   rather than gone, and the instrument stays at half strength: a color chosen now is what the strip
   comes back as, so nothing in it vanishes and nothing in it pretends to work. */
const held = computed(() => heldOf(dev.value) ?? cutHeld(dev.value))   // a plug that cut out is held the same way (plugs.ts)
const quiet = computed(() => quietOf(dev.value))
const big = computed(() => held.value ? (held.value.state ?? t('devices.stayingOff')) : armed.value || (dev.value ? reading(dev.value, store.tempUnit) : ''))
const facts = computed(() => dev.value ? factsOf(dev.value, room.value, store.tempUnit, events.value) : [])
const narrow = useNarrow()
/* a thermostat on a phone is one surface that says each thing once (design/thermostat-phone/, B with one row):
   the number, the mode and Off are in it, so the sheet drops its own reading, the line under it, the facts and the power button */
const thermo = computed(() => narrow.value && kind.value === 'climate')
const remoteOn = ref(false)
watch(() => dev.value?.id, () => (remoteOn.value = false))
const verbs = computed(() => {
  if (!dev.value) return []
  const out = verbsOf(dev.value).filter(v => !(thermo.value && v.id === 'power'))
  /* ThingC's clock: On its own, between the switch and the rest, lit while something switches it by the clock */
  /* a box's remote, last in the row, whatever the box is doing: its own page on a phone (design/phone-remote/PadAPane),
     the right-hand panel on a wall or tablet, lit while it is (design/wall-remote/RigBOn) */
  if (remoteOffered(dev.value)) out.push({ id: 'remote', icon: 'remote', label: t('remote.open'), on: remoteOn.value })
  if (ownable.value) out.splice(1, 0, { id: 'own', icon: 'clock', label: ownLine(dev.value.id, store.routines), on: owning.value || !!Object.values(simpleFor(dev.value.id, store.routines)).some(Boolean) })
  return out
})
const moments = computed(() => dev.value ? momentsOf(events.value, dev.value, 4, Date.now(), store.tempUnit) : [])
const why = computed(() => dev.value ? whyLine(dev.value, events.value, room.value, Date.now(), store.tempUnit) : '')
/* a lamp or a plug can be told when to come on and go off right here (design/routines/ThingC) */
const ownable = computed(() => !!dev.value && !roof.value && ['light', 'switch'].includes(kind.value) && dev.value.room_id !== 'unassigned')
const owning = ref(false)
watch(() => dev.value?.id, () => { owning.value = false })

async function verb(id: string) {
  const d = dev.value; if (!d) return
  if (id === 'own') { owning.value = !owning.value; return }
  if (id === 'why') { store.whyRoom = d.room_id; store.sheet = 'why'; return }
  if (id === 'edit') { startEdit(); return }
  if (id === 'remote') { if (narrow.value) { store.remote = d.id; close() } else remoteOn.value = !remoteOn.value; return }
  if (id === 'watch') { store.viewer = d; close(); return }
  if (id === 'lamp' || id === 'fan') {
    const other = deviceById(String(id === 'lamp' ? d.attrs.light : d.attrs.fan))
    if (other) await perform(other, other.state === 'on' ? 'off' : 'on', undefined, { state: other.state === 'on' ? 'off' : 'on' })
    return
  }
  if (id === 'power') {
    if (dead.value || held.value) return
    const on = d.state === 'on' || d.state === 'playing' || (cap(d) === 'climate' && d.state !== 'off')
    armedTap(cap(d), on ? 'off' : 'on', async () => {
      try { await perform(d, on ? 'off' : 'on', undefined, { state: on ? 'off' : 'on' }) }
      catch (e: any) { notify(e.message, 'error') }
    })
  }
}

/* A fan with a light in it: which part is the tile. Fan by default -- it is the thing on the ceiling and
   the light is a part of it -- and the owner may say the light instead, from either part's pane, if that
   is the half they reach for. The brain keeps it with the kinds (docs/units.md). */
const partner = computed(() => dev.value ? partnerOf(dev.value) : undefined)
const leads = computed(() => (dev.value?.attrs.leads as 'fan' | 'light' | undefined) ?? 'fan')
async function leadWith(k: 'fan' | 'light') {
  const d = dev.value, p = partner.value; if (!d || !p || k === leads.value) return
  const was = leads.value
  d.attrs.leads = k; p.attrs.leads = k
  try { await setDeviceLead(d.id, k) }
  catch (e: any) { d.attrs.leads = was; p.attrs.leads = was; notify(e.message, 'error') }
}

/* Whether it is on Home (design/home-keep/, B). Always is this screen's and is kept here; Never is the house's and goes
   to the brain. The roofline is its own pane and keeps its own evenings, so it is not asked. */
const homeOffered = computed(() => !!dev.value && offersOnHome(kind.value) && !roof.value)
const onHome = computed<OnHome>(() => dev.value ? onHomeOf(dev.value) : 'on')
const homing = ref(false)
const homeFull = ref<string[]>([])
async function showOnHome(v: OnHome) {
  const d = dev.value; if (!d || v === onHome.value) return
  homeFull.value = []
  if (v === 'always' && !keepAlways(d.id, true)) {
    homeFull.value = alwaysIds().map(id => deviceById(id)?.name).filter((n): n is string => !!n)
    return
  }
  if (v !== 'always') keepAlways(d.id, false)
  const never = v === 'never', was = !!d.attrs.off_home
  if (never === was) return
  if (never) d.attrs.off_home = true; else delete d.attrs.off_home
  try { await setDeviceHome(d.id, never ? 'never' : 'on') }
  catch (e: any) {
    if (was) d.attrs.off_home = true; else delete d.attrs.off_home
    notify(e.message, 'error')
  }
}

/* The most a plug may draw before it switches itself off (design/plug-power/LineOpenA). */
const limiting = ref(false)
const limitLine = computed(() => dev.value ? limitSay(dev.value) : null)
async function cutOutAbove(w: number) {
  const d = dev.value; if (!d || d.attrs.cuts_out === w) return
  const was = d.attrs.cuts_out
  d.attrs.cuts_out = w
  try { await setDeviceLimit(d.id, w) }
  catch (e: any) { d.attrs.cuts_out = was; notify(failed(t('devices.limitFailed'), e), 'error') }
}

/* Rename or move it, HERE. The verb used to open the house's settings panel, which has no rename in it --
   a promise the button made and the panel broke. The name and the room are the two things a person can see
   and disagree with (the kind is the third, above), so they are edited where they are read: the head of
   the pane turns into a name field and a room picker, and Done puts it back.

   A light called "Walkway Pathlight Light" on hardware called "Walkway Pathlight" is the unit, so renaming
   it renames the unit and its parts follow (units.ts). A fridge's "Ice Maker" is a feature: only itself. */
/* ---------- the way out, on the thing itself ----------
 *
 * The shortcut chosen on 22 September beside the door under This house
 * (design/forget/OnTheThing.dc.html). It is the fourth of the pane's quiet rows -- the same dotted
 * line that opens a small choice with a sentence under it as "Show this as" and "Lead with" -- it
 * is the only one in --danger, and it is INSIDE EDIT, so it is never on the screen of somebody who
 * opened the pane to turn a lamp off.
 *
 * NOTHING VANISHES UNDER THE FINGER, and this is the one act in the panel that cannot be its own
 * undo. So the pane does not close itself: it stays, drained, saying what it now is, and the person
 * closes it. The asking carries the whole of the care instead, with the name in the question.
 *
 * And a refusal is a door rather than a dead end. Some integrations will not give a device up one
 * at a time; the brain says which account it goes with, and this is where that sentence can be
 * acted on -- "What this house has" groups the thing under exactly that account.
 */
const ending = ref(false), ended = ref(''), keptBy = ref(''), refused = ref('')
/* One that has to hear it is leaving (told.ts): the row waits for three taps on the thing, and says
   afterwards whether it was told. `unheard` is the taps not arriving, which leaves it in the house. */
const telling = ref(false), endedHow = ref<'' | 'told' | 'untold'>(''), unheard = ref('')
let stopWaiting = () => {}
onUnmounted(() => stopWaiting())
watch(() => dev.value?.id, () => { stopWaiting(); telling.value = false; endedHow.value = ''; unheard.value = ''; ending.value = false; ended.value = ''; keptBy.value = ''; refused.value = ''; homing.value = false; homeFull.value = [] })
function itHasGone(d: Device, how: '' | 'told' | 'untold', by = '') {
  const full = nameInFull(d)
  ended.value = full.charAt(0).toUpperCase() + full.slice(1)
  keptBy.value = by; endedHow.value = how
  editing.value = false; ending.value = false; telling.value = false
  load()
}
async function takeItOut(gone = false) {
  const d = dev.value; if (!d || saving.value) return
  saving.value = true
  try {
    if (gone) stopWaiting()
    const r = await forgetDevice(d.id, gone)
    if (r.tell) {
      telling.value = true; ending.value = false; unheard.value = ''
      stopWaiting = waitForTaps({ left: () => itHasGone(d, 'told'), stopped: why => { telling.value = false; unheard.value = why } })
    } else itHasGone(d, r.untold ? 'untold' : '', r.kept_by ?? '')
  } catch (e: any) {
    if (gone || telling.value) { telling.value = false; unheard.value = e.message } else refused.value = e.message
    ending.value = false
  }
  saving.value = false
}
function toTheDoor() { close(); store.sheet = 'things' }

const editing = ref(false), saving = ref(false)
const newName = ref(''), newRoom = ref('')
const rooms = computed(() => store.rooms.filter(r => r.id !== 'unassigned'))
const asUnit = computed(() => !!dev.value && (isMachine(dev.value) || renamesUnit(dev.value)))   // a machine IS its unit: the fridge's name is the hardware's
function startEdit() {
  const d = dev.value; if (!d) return
  newName.value = asUnit.value ? (d.hw_name ?? d.name) : d.name
  newRoom.value = d.room_id === 'unassigned' ? '' : d.room_id
  editing.value = true
}
watch(() => dev.value?.id, () => (editing.value = false))
async function saveEdit() {
  const d = dev.value; if (!d || saving.value) return
  const name = newName.value.trim(), was = asUnit.value ? (d.hw_name ?? d.name) : d.name
  const room = newRoom.value
  saving.value = true
  try {
    /* a machine has no id the brain knows: its first feature stands for it, and the brain renames and
       moves the hardware through that one, which carries the rest */
    const through = isMachine(d) ? partsOf(d)[0] ?? d : d
    if (name && name !== was) {
      if (asUnit.value) { await renameDevice(through.id, name, true); renameParts(partsOf(d), was, name); if (isMachine(d)) { d.name = name; d.hw_name = name } }
      else { await renameDevice(d.id, name); d.name = name }
    }
    if (room && room !== d.room_id) {
      await moveDevice(through.id, room)
      if (isMachine(d)) d.room_id = room
      /* the thing goes now, its parts with it; the house confirms with a rebuild */
      for (const part of partsOf(d)) {
        const from = store.rooms.find(r => r.id === part.room_id), to = store.rooms.find(r => r.id === room)
        if (from && to && from !== to) { from.devices = from.devices.filter(x => x.id !== part.id); to.devices.push(part); part.room_id = room }
      }
    }
    if ((name && name !== was) || (room && room !== d.room_id)) notify(name !== was && room !== d.room_id ? movedSay(name, room) : name !== was ? t('devices.renamed', { name }) : movedSay(d.name, room))
    editing.value = false
  } catch (e: any) { notify(failed(t('devices.changeFailed'), e), 'error') }
  saving.value = false
}
function movedSay(name: string, id: string) {
  const to = rooms.value.find(r => r.id === id)?.name
  return to ? t('devices.movedTo', { name, room: to }) : t('devices.movedToNoRoom', { name })
}

/* `closing` is not the same fact as `!shown`, and the difference is two frames:
   between mounting and the rise beginning, the pane is also not shown, and CSS
   cannot tell those two apart. Something has to, because the bottom bar's way
   back is counted from the moment the fall STARTS -- see panel.css. The
   timeout is a frame past the longest fall either face has, paper's 280ms and
   glass's 300, so the last of the slide is never clipped. */
const closing = ref(false)
function close() { shown.value = false; closing.value = true; setTimeout(() => (store.opened = null), 320) }

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (shareOpen.value) { shareOpen.value = false; return }     // the small card first, then the pane
  close()
}
/* Two frames, not one. onMounted runs before the browser has painted anything,
   and a single requestAnimationFrame still lands inside the frame that paints
   the panel for the first time -- so `shown` was already on by that first paint
   and there was nothing to transition from: the panel simply appeared. The
   second frame is the one that gets painted down at translateY(100%), and the
   rise begins from there. Closing never had the problem, which is why it was
   only ever wrong in one direction. */
onMounted(() => {
  requestAnimationFrame(() => requestAnimationFrame(() => (shown.value = true)))
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('pointerdown', shareAway, true)
})
</script>

<template>
  <div class="opened" :class="{ shown, closing }" v-if="dev" role="dialog" :aria-label="dev.name">
    <div class="opened-veil" @click="close"></div>
    <div class="opened-panel" :class="{ warn: !!held }" :data-cap="kind" :style="lampTint">
      <button class="back opened-close" @click="close" :aria-label="t('common.close')"><Icon name="close" :size="18" /></button>

      <div class="opened-body pane-body" :class="{ 'pane-roof': !!roof, 'pane-thermo': thermo }">
        <div class="pane-said">
          <div class="opened-step s0">
            <template v-if="!editing">
              <div class="opened-room" :class="{ 'has-share': shareChip }" v-if="room || shareChip">
                {{ room?.name }}
                <!-- the Roofline's share row, folded to one quiet word on the room's line (SaidB) -->
                <button class="room-share" :class="{ open: shareOpen }" ref="shareChipEl" v-if="shareChip"
                        :aria-expanded="shareOpen" @click="shareOpen = !shareOpen">
                  <i class="room-share-dot" v-if="shared"></i>{{ shared ? t('devices.sharedChip') : t('devices.keptChip') }}<Icon class="room-share-more" name="chevron" :size="12" />
                </button>
                <div class="room-share-card" ref="shareCardEl" v-if="shareChip && shareOpen" role="group" :aria-label="t('devices.otherAppsLabel')">
                  <div class="opened-kind-say still">{{ shared ? t('devices.sharedChip') : t('devices.keptChip') }}</div>
                  <div class="opened-kind-row">
                    <button class="opened-kind-one" :class="{ on: shared, busy: sharing }" :aria-pressed="shared" @click="shareIt(true)">{{ t('devices.shareOn') }}</button>
                    <button class="opened-kind-one" :class="{ on: !shared, busy: sharing }" :aria-pressed="!shared" @click="shareIt(false)">{{ t('devices.shareOff') }}</button>
                  </div>
                  <p class="opened-kind-why">{{ shared ? t('devices.sharedWhy') : t('devices.keptWhy') }}</p>
                </div>
              </div>
              <h2 class="display opened-name">{{ dev.name }}</h2>
            </template>
            <!-- the same two lines, as things to change: the room, then the name -->
            <form class="opened-edit" v-else @submit.prevent="saveEdit">
              <select class="sort-room opened-edit-room" v-model="newRoom" :aria-label="t('devices.roomLabel')">
                <option value="" disabled>{{ t('devices.whichRoom') }}</option>
                <option v-for="r in rooms" :key="r.id" :value="r.id">{{ r.name }}</option>
              </select>
              <input class="opened-edit-name" v-model="newName" spellcheck="false" :aria-label="t('devices.nameLabel')" autofocus @keydown.escape="editing = false" />
              <p class="opened-edit-note" v-if="asUnit">{{ t('devices.unitNote', { n: partsOf(dev).length }) }}</p>
              <div class="opened-edit-acts">
                <button type="submit" class="button small" :disabled="saving || !newName.trim()">{{ t('common.done') }}</button>
                <button type="button" class="button small ghost" :disabled="saving" @click="editing = false">{{ t('common.cancel') }}</button>
              </div>
            </form>

            <!-- what it is. Quiet, and only ever here: a tile is a glance, and the point of the
                 override is that the thing stops looking unusual. -->
            <div class="opened-kind" v-if="offer">
              <button class="opened-kind-say" :aria-expanded="picking" @click="picking = !picking">
                {{ said || t('devices.showAs') }}
              </button>
              <div class="opened-kind-pick" v-if="picking">
                <div class="opened-kind-row">
                  <button v-for="k in offer.offer" :key="k" class="opened-kind-one" :class="{ on: k === offer.kind }"
                          :aria-pressed="k === offer.kind" @click="showAs(k)">{{ offer.words[k] }}</button>
                </div>
                <p class="opened-kind-why">{{ offer.why }}</p>
              </div>
            </div>
            <!-- whether it is on Home: the same quiet row, under Show this as (design/home-keep/KeepBPane) -->
            <div class="opened-kind opened-home" v-if="homeOffered && !editing">
              <button class="opened-kind-say" :aria-expanded="homing" @click="homing = !homing">{{ ON_HOME_SAY[onHome] }}</button>
              <div class="opened-kind-pick" v-if="homing">
                <div class="opened-kind-row">
                  <button class="opened-kind-one" :class="{ on: onHome === 'always' }" :aria-pressed="onHome === 'always'" @click="showOnHome('always')">{{ t('devices.homeAlways') }}</button>
                  <button class="opened-kind-one" :class="{ on: onHome === 'on' }" :aria-pressed="onHome === 'on'" @click="showOnHome('on')">{{ t('devices.homeWhenOn') }}</button>
                  <button class="opened-kind-one" :class="{ on: onHome === 'never' }" :aria-pressed="onHome === 'never'" @click="showOnHome('never')">{{ t('devices.homeNever') }}</button>
                </div>
                <p class="opened-kind-why">{{ onHomeWhy(onHome, room?.name ?? null, homeFull) }}</p>
              </div>
            </div>
            <!-- what a plug cuts out above: the same quiet row (design/plug-power/, A) -->
            <div class="opened-kind opened-limit" v-if="limitLine && !editing">
              <button class="opened-kind-say" :aria-expanded="limiting" @click="limiting = !limiting">{{ limitLine }}</button>
              <div class="opened-kind-pick" v-if="limiting">
                <div class="opened-kind-row">
                  <button v-for="w in limitChoices(dev!)" :key="w" class="opened-kind-one" :class="{ on: dev!.attrs.cuts_out === w }"
                          :aria-pressed="dev!.attrs.cuts_out === w" @click="cutOutAbove(w)">{{ limitWord(w) }}</button>
                </div>
                <p class="opened-kind-why">{{ dev!.attrs.cuts_out ? t('devices.limitWhy') : t('devices.limitNeverWhy') }}</p>
              </div>
            </div>
            <!-- whether the other apps can see this one. Only where the house is sharing this kind at
                 all: a switch that cannot mean anything is worse than no switch. docs/matter.md.
                 Not on the Roofline's pane, where it is the chip on the room's line instead. -->
            <div class="opened-kind opened-share" v-if="shareable && !roof">
              <span class="opened-kind-say still">{{ shared ? t('devices.sharedChip') : t('devices.keptChip') }}</span>
              <div class="opened-kind-pick">
                <div class="opened-kind-row">
                  <button class="opened-kind-one" :class="{ on: shared, busy: sharing }" :aria-pressed="shared" @click="shareIt(true)">{{ t('devices.shareOn') }}</button>
                  <button class="opened-kind-one" :class="{ on: !shared, busy: sharing }" :aria-pressed="!shared" @click="shareIt(false)">{{ t('devices.shareOff') }}</button>
                </div>
                <p class="opened-kind-why">{{ shared ? t('devices.sharedWhy') : t('devices.keptWhy') }}</p>
              </div>
            </div>
            <!-- the end of it, last of the quiet rows and only while the pane is being edited -->
            <div class="opened-kind opened-end" v-if="telling">
              <span class="opened-kind-say still">{{ TOLD.ask }}</span>
              <p class="opened-kind-why">{{ TOLD.why }}</p>
              <p class="opened-kind-why told-wait"><span class="pulse-dot"></span>{{ TOLD.waiting }}</p>
              <div class="opened-kind-pick">
                <div class="opened-kind-row"><button class="opened-kind-one" :class="{ busy: saving }" @click="takeItOut(true)">{{ TOLD.gone }}</button></div>
                <p class="opened-kind-why">{{ TOLD.goneWhy }}</p>
              </div>
            </div>
            <div class="opened-kind opened-end" v-else-if="editing && !ended">
              <button class="opened-kind-say end" :aria-expanded="ending" @click="ending = !ending">{{ t('devices.removeRow') }}</button>
              <p class="opened-kind-why" v-if="unheard && !ending">{{ unheard }}</p>
              <div class="opened-kind-pick" v-if="ending">
                <div class="opened-kind-row">
                  <button class="opened-kind-one danger" :class="{ busy: saving }" @click="takeItOut()">{{ t('devices.removeNamed', { name: nameInFull(dev) }) }}</button>
                  <button class="opened-kind-one" @click="ending = false">{{ t('common.keepIt') }}</button>
                </div>
                <p class="opened-kind-why">{{ t('devices.removeWhy') }}</p>
              </div>
            </div>
            <!-- taken out, and still here: the pane says what happened and the person closes it -->
            <div class="opened-kind opened-end" v-if="ended">
              <span class="opened-kind-say still">{{ t('devices.removed', { name: ended }) }}</span>
              <p class="opened-kind-why" v-if="endedHow">{{ endedHow === 'told' ? TOLD.left : TOLD.untold }}</p>
              <p class="opened-kind-why" v-else-if="keptBy">{{ t('devices.keptBy', { account: keptBy }) }}</p>
              <p class="opened-kind-why" v-else>{{ t('devices.removedClean') }}</p>
            </div>
            <!-- ...or it would not go alone, and the brain named the account it goes with -->
            <div class="opened-kind opened-end" v-if="refused">
              <span class="opened-kind-say still">{{ refused }}</span>
              <div class="opened-kind-pick">
                <div class="opened-kind-row"><button class="opened-kind-one" @click="toTheDoor">{{ t('devices.whatHouseHas') }}</button></div>
                <p class="opened-kind-why">{{ t('devices.listedThere') }}</p>
              </div>
            </div>
            <!-- a fan with a light in it: which of the two is the tile. The same quiet row as the kind. -->
            <div class="opened-kind opened-lead" v-if="partner">
              <span class="opened-kind-say still">{{ t('devices.showFirst') }}</span>
              <div class="opened-kind-pick">
                <div class="opened-kind-row">
                  <button class="opened-kind-one" :class="{ on: leads === 'fan' }" :aria-pressed="leads === 'fan'" @click="leadWith('fan')">{{ t('devices.leadFan') }}</button>
                  <button class="opened-kind-one" :class="{ on: leads === 'light' }" :aria-pressed="leads === 'light'" @click="leadWith('light')">{{ t('devices.leadLight') }}</button>
                </div>
                <p class="opened-kind-why">{{ t('devices.leadWhy') }}</p>
              </div>
            </div>
          </div>

          <div class="opened-step s1 opened-acts">
            <button v-for="v in verbs" :key="v.id" class="ctl" :class="{ primary: v.primary, off: v.primary && !v.on, lit: !v.primary && v.on }"
                    :disabled="(dead || !!held) && v.id === 'power'" :aria-label="v.label" :title="v.label" @click="verb(v.id)">
              <Icon :name="v.icon" :size="v.primary ? 22 : 20" />
            </button>
          </div>

          <div class="opened-step s2" v-if="!thermo">
            <div class="opened-big display" :class="{ absent: dead, held: !!held }">{{ big }}</div>
            <template v-if="held">
              <p class="held-text">{{ held.text }}</p>
              <div class="held-supplies" v-if="held.set_up_on && held.now_on && held.held === 'supply'">
                <span class="held-supply"><span class="held-supply-k">{{ t('devices.setUpOn') }}</span><span class="held-supply-v">{{ held.set_up_on }}</span></span>
                <Icon name="chevron" :size="16" />
                <span class="held-supply now"><span class="held-supply-k">{{ t('devices.pluggedIntoNow') }}</span><span class="held-supply-v">{{ held.now_on }}</span></span>
              </div>
              <div class="held-step">
                <span class="held-step-icon"><Icon name="plug" :size="18" /></span>
                <span><b>{{ held.next }}</b><small v-if="held.after">{{ held.after }}</small></span>
              </div>
            </template>
            <p class="pane-why" :class="{ 'roof-wrong': roofSaid.wrong }" v-else-if="roofSaid">{{ roofSaid.text }}</p>
            <p class="pane-why" v-else-if="why && !(dev && working(dev))">{{ why }}<template v-if="quiet"> {{ quiet }}</template></p>
            <p class="pane-why" v-else-if="quiet">{{ quiet }}</p>
            <PlugDay v-if="dev && metered(dev) && !held" :device="dev" :key="dev.id" />
            <!-- a lamp's pane, or a plug's with its day of use, has no height to spare for the line; the clock says the same -->
            <OnItsOwn v-if="ownable && !held && kind !== 'light' && !metered(dev)" :device="dev" summary @open="owning = !owning" />
            <div class="pane-pair" v-if="switchRows.length">
              <span class="pane-pair-head"><span>{{ t('devices.itsSwitches') }}</span>
                <button class="pane-pair-add" @click="openSwitch(true)"><Icon name="plus" :size="17" />{{ t('devices.addSwitch') }}</button></span>
              <div class="pane-pair-row" v-for="s in switchRows" :key="s.switch">
                <span class="pane-switch-i"><Icon name="plate" :size="17" /></span>
                <span class="pane-pair-says">
                  <input v-if="naming === s.switch" class="pane-pair-field" v-model="namingAs" ref="nameField" maxlength="40" :placeholder="switchName({ ...s, name: null })"
                         :aria-label="t('devices.switchNameLabel')" @keydown.enter="namedRow" @blur="namedRow" />
                  <span v-else class="pane-pair-name">{{ switchName(s) }}</span>
                  <span class="pane-pair-saw" :class="{ now: s.sees === 'now' }" v-if="switchSaw(s)">{{ switchSaw(s) }}</span>
                </span>
                <button class="pane-pair-pen" :aria-label="t('devices.nameSwitch', { name: switchName(s) })" @click="nameRow(s)"><Icon name="edit" :size="17" /></button>
              </div>
            </div>
            <p class="pane-switch" v-if="wallSwitch && !held">
              <span class="pane-switch-i" v-if="!switchRows.length"><Icon name="plate" :size="17" /></span><span>{{ switchSays }}</span>
              <button class="linkish" @click="openSwitch()">{{ t('common.change') }}</button>
            </p>
          </div>

        </div>

        <!-- the facts sit under what was said on a wall, and under the INSTRUMENT on a phone, where
             the control has to be reachable without scrolling past four numbers to get to it -->
        <div class="opened-step s3 opened-facts pane-facts" v-if="facts.length && !roof && !switchRows.length && !thermo">
          <div v-for="f in facts" :key="f.k">
            <div class="opened-fact-v">{{ f.v }}</div>
            <div class="opened-fact-k">{{ f.k }}</div>
          </div>
        </div>

        <!-- the instrument: the control a tile is too small for -->
        <div class="pane-rig" :class="{ held: !!held }" v-if="instrument">
          <OnItsOwn v-if="ownable && owning" :device="dev" @done="owning = false" />
          <RemoteControls v-else-if="remoteOn && !narrow" :device="dev" layout="panel" />
          <component v-else :is="instrument" :device="dev" :events="events" :moments="moments" @close="close" />
        </div>

        <!-- the roof, across the floor of the pane, where a lamp's facts and its day would be -->
        <RoofPlate class="opened-step s3" v-if="roof" :roof="roof" :on="dev.state === 'on'" />
      </div>

      <!-- what this one thing did today -->
      <div class="opened-step s3 pane-day" v-if="moments.length && !roof">
        <span class="opened-fact-k pane-day-head">{{ t('devices.today') }}</span>
        <div class="pane-day-row">
          <div v-for="(m, i) in moments" :key="i" class="pane-moment">
            <div class="pane-moment-t">{{ m.when }}</div>
            <div class="pane-moment-x">{{ m.text }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
