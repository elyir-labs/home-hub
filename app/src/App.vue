<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { inApp } from './inapp'
import { onSettle } from './settle'
import { t } from './words'
import { narrow } from './band'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { store, start, halt, deviceById, load, foundCount, visibleRooms, activity, roomActive, houseLine, weatherLine, needsSetup, dismissToast, updateReady, forgetDone, cap, linkNow, clockNow, runScene, scenesFor, notify, removedRooms, removedRoom, restartHub } from './store'
import { bringBack } from './roomEdit'
import { bandFor, probe, reach } from './reach'
import { door } from './door'
import Setup from './Setup.vue'
import Join from './Join.vue'
import Away from './Away.vue'
import MovePage from './MovePage.vue'
import ScreenRoom from './ScreenRoom.vue'
import { homeRoom, isScreen, needsRoom, screenRoom } from './screen'
import { lastTurn } from './thisScreen'
import CodePrompt from './CodePrompt.vue'
import Keys from './Keys.vue'
import { onWall } from './keys'
import { installRemote, musicIn, onTV, passTo, RECORD_AFTER, restAfter, sceneFor, type Press } from './tv'
import TvView from './views/TvView.vue'
import DoorCorner from './DoorCorner.vue'
import TvRecord from './TvRecord.vue'
import TvGlow from './TvGlow.vue'
import TvBand from './TvBand.vue'
import TvRest from './TvRest.vue'
import { bedtime, loadRestPhotos, localDay, nightOf, reportScreen, rest, SLEEP_AFTER } from './restTv'
import { sleepTv } from './thisScreen'
import type { Device } from './api'
import { countPress } from './api'
import { backgroundFor, useBackgroundPhoto } from './backgrounds'
import { pictureFor, pictureSrc } from './roomPictures'
import { lock } from './code'
import Sky from './Sky.vue'
import ArtDefs from './ArtDefs.vue'
import HomeView from './views/HomeView.vue'
import RoomView from './views/RoomView.vue'
import Viewer from './Viewer.vue'
import MomentViewer from './MomentViewer.vue'
import Remote from './Remote.vue'
import WhySheet from './WhySheet.vue'
import SwitchSheet from './SwitchSheet.vue'
import BridgeSheet from './BridgeSheet.vue'
import StripSheet from './StripSheet.vue'
import YardSheet from './YardSheet.vue'
import MusicPane from './MusicPane.vue'
import { stripSheetOpen } from './adding'
import HousePanel from './HousePanel.vue'
import AskPane from './AskPane.vue'
import { isPage } from './pages'
import Opened from './Opened.vue'
import PrinterPane from './PrinterPane.vue'
import PowerPane from './PowerPane.vue'
import WeatherPane from './WeatherPane.vue'
import Icon from './Icon.vue'
import { clockParts, restingFacts, restWeather } from './resting'
import WeatherArt from './WeatherArt.vue'
import { glassVars, isTone, toneVars, type ToneName } from './tone'
import { isFace, isLayout, isNav, type FaceName, type LayoutName, type NavName } from './layout'
import { placeOf, TOUCHED_AT, READ_AT, TALL_AT, TALL_ROW } from './look'
import { column, watchColumn, wideBeside } from './column'
import { isNightAnswer, nightFrom, own, setupLookPreview, styleFrom, trying, veilAt } from './style'
import TryStyle from './TryStyle.vue'
import { picked, shade, shadeOf } from './shade'
import RailView from './views/RailView.vue'
import WallView from './views/WallView.vue'
import RoomsView from './views/RoomsView.vue'
import CamerasView from './views/CamerasView.vue'
import TopBar from './TopBar.vue'
import Household from './Household.vue'
import { backWay, swipe, swipeBack } from './back'
import StartOverSheet from './StartOverSheet.vue'
import { locale } from './lang'

const now = ref(new Date())
const stuckStartOver = ref(false)
const screen = isScreen()   // a wall screen for a hub elsewhere, or for this one: it has a room of its own (design/companion/, C)
const selected = ref<string | null>(new URLSearchParams(location.search).get('room') ?? (screen ? screenRoom() : null) ?? safeGet('room'))   // ?room=kitchen deep-links a kiosk
function safeGet(k: string) { try { return localStorage.getItem(k) } catch { return null } }
function open(id: string | null) { selected.value = id; try { id ? localStorage.setItem('room', id) : localStorage.removeItem('room') } catch {} }

/* Somewhere else asked for a room to be opened -- New devices, after an account brought in several
   things at once and beat four had no single room to ask about. Taken once, then cleared. */
watch(() => store.goRoom, r => { if (r) { open(r); store.goRoom = null } })

const rooms = computed(visibleRooms)
/* the rail keeps the current room in view: on a wall it scrolls the list, on a phone the chip strip */
watch(selected, () => nextTick(() => document.querySelector('.rail-item.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })))
const setup = computed(() => !!store.status && (store.previewSetup || needsSetup()))
/* The house is not showing: either this phone is not in it yet, or it is being reached from outside and
   the house did not open. Both put a screen of their own up in place of everything. */
/* A screen in the house with no room yet is asked for one before anything else shows. */
const previewingSetup = computed(() => setup.value && setupLookPreview.value && !!trying.value)
const showingHome = computed(() => !setup.value || previewingSetup.value)
const placing = computed(() => screen && !lock.unpaired && !lock.away && !store.moving && !setup.value && needsRoom(rooms.value))
const shut = computed(() => lock.unpaired || !!lock.away || store.moving || placing.value)   // a page that is the whole screen: nothing of the house under it
const panel = computed(() => isPage(store.sheet))   // This house is open, on one of its pages
/* A phone at the door opens its own pane, and stays open until it is answered or put aside. It is
   not `store.opened` -- that is a device -- but it is the same surface and the room recedes behind
   it the same way, so it counts towards the shell's opened state. */
/* A phone that was at the door before this screen went away is not at the door now: the ask pane sits
   outside the guards below, so it is this computed that has to know the house is not showing. */
const asking = computed(() => !shut.value && store.asks.length > 0 && !store.askAside)
const room = computed(() => rooms.value.find(r => r.id === selected.value) ?? null)
const offline = computed(() => !store.loaded || !!store.restarting || !!store.updating?.lost || store.status?.driver !== 'ready')

const ambient = computed(() => store.sky.elevation < -8 ? 'night' : store.sky.elevation < 6 ? (store.sky.azimuth < 180 ? 'dawn' : 'dusk') : 'day')

/* How the panel looks is the house's answer, not this screen's: it arrives with
   the ambient and changes on every panel at once when someone picks another.
   ?tone= and ?layout= override it for this tab only, the way ?at= and ?wx= do,
   so previewing a look never changes what the rest of the house is showing. */
const params = new URLSearchParams(location.search)
// The wall unit has no keyboard of its own, so the panel brings one there and nowhere else (design/keyboard/, C).
const wall = onWall()
if (wall) {
  document.documentElement.dataset.wall = ''
  /* Frosted cards under a moving finger are more blur than the wall's GPU can redraw: a Pi 5 dropped about half the
     frames of a swipe, and 5% with no frost. So whatever is scrolling loses its frost while it moves and gets it back
     when it stops -- in motion the difference cannot be seen, still it is the same glass. */
  // Taken off as the finger lands on a strip that can scroll, so the first frames of a swipe are already light;
  // a tap that never scrolled has it back on lift-off.
  const scroller = (el: EventTarget | null) => {
    for (let n = el instanceof Element ? el : null; n; n = n.parentElement)
      if (n instanceof HTMLElement && n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return n
    return null
  }
  let held: HTMLElement | null = null, scrolled = false
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return
    held = scroller(e.target); scrolled = false
    if (held) held.dataset.moving = ''
  }, { capture: true, passive: true })
  document.addEventListener('pointerup', () => { if (held && !scrolled) delete held.dataset.moving; held = null }, { capture: true, passive: true })
  document.addEventListener('scroll', (e) => {
    if (!(e.target instanceof HTMLElement)) return
    scrolled = true; e.target.dataset.moving = ''
  }, { capture: true, passive: true })
  document.addEventListener('scrollend', (e) => { if (e.target instanceof HTMLElement) delete e.target.dataset.moving }, { capture: true, passive: true })
}
/* On a TV the house is worked from the sofa with a remote (design/living-room/, B with C's band): rows that open on
   the TV's own room, and while it rests, that room as a band over the picture. */
const tv = onTV()
if (tv) document.documentElement.dataset.onTv = ''
// A TV is worked with a remote: a mouse left plugged into the hub draws no pointer on it, as on a wall. Only on the
// hub's own screen, so a preview with ?tv=1 on a computer keeps its pointer.
if (tv && isScreen()) document.documentElement.dataset.tvScreen = ''
const tvHome = computed(() => homeRoom(rooms.value) ?? params.get('room')
  ?? rooms.value.find(r => r.devices.some(d => cap(d) === 'light'))?.id ?? rooms.value[0]?.id ?? null)
const tvRoom = computed(() => room.value ?? rooms.value.find(r => r.id === tvHome.value) ?? null)
const tvBand = ref(false)
const bandOn = ref<'pause' | 'volume'>('pause')   // where the sheet over the record opens: OK on Pause, Up or Down on the volume
/* while the TV's room plays music, the record is the TV's home and its sheet works the music, the room and the house (design/tv-playing/, A) */
/* A pause keeps the record up a while, so a song stopped for a phone call is one press from playing again rather than
   gone from the screen; it goes once it has been paused ten minutes, or something else plays. */
const PAUSE_HOLD = 10 * 60 * 1000
const pausedAt = ref<{ id: string; at: number } | null>(null)
watch(() => { const d = musicIn(tvRoom.value); return d ? `${d.id}|${d.state}` : '' }, (is, was) => {
  const [id, state] = is.split('|'), [wid, wstate] = (was ?? '').split('|')
  if (state === 'paused' && wstate === 'playing' && wid === id) pausedAt.value = { id, at: Date.now() }   // a pause seen happening, not one found on loading
  else if (state !== 'paused') pausedAt.value = null
})
const tvMusic = computed(() => {
  if (!tv) return null
  const on = musicIn(tvRoom.value, true)
  if (on) return on
  const p = pausedAt.value, d = p && tvRoom.value?.devices.find(x => x.id === p.id)
  return d && d.state === 'paused' && now.value.getTime() - p!.at < PAUSE_HOLD ? d : null
})
const toneParam = params.get('tone'), layoutParam = params.get('layout')

/* The house's style (style.ts), which is what the Look page writes, or this screen's own. It settles the face, the tone and,
   where it has one, light or dark. A style being tried on this screen, or ?style=, wins for now. */
const styleParam = params.get('style')
const style = computed(() => styleFrom(store.ambient.look, trying.value?.id ?? styleParam, own.value))
watch(() => style.value.id, id => { document.documentElement.dataset.style = id }, { immediate: true })
// Load the chosen photo before showing it. A late response from the previous room cannot
// paint over the current room; a missing image leaves the room's built-in picture.
const backgroundId = computed(() => style.value.id === 'glass'
  ? backgroundFor(store.ambient.backgrounds, room.value?.id ?? null, homeRoom(rooms.value, screen)) : null)
const photoFailed = ref(false)
const backgroundPhoto = useBackgroundPhoto(backgroundId, photoFailed)
// The built-in picture never shows while a photo is on its way, only instead of one.
const backgroundPicture = computed(() => style.value.id === 'glass' && (!backgroundId.value || photoFailed.value)
  ? pictureFor(store.ambient.pictures, rooms.value, room.value?.id ?? null, homeRoom(rooms.value, screen)) : null)
const backgroundStyle = computed(() => {
  const url = backgroundPhoto.value ?? (backgroundPicture.value && pictureSrc(backgroundPicture.value))
  return url ? { '--room-photo': `url("${url}")` } : {}
})
const backgroundMark = computed(() => backgroundPhoto.value ? backgroundId.value : backgroundPicture.value ? `picture:${backgroundPicture.value}` : null)

const nightParam = params.get('night')
const veil = computed(() => veilAt(style.value, isNightAnswer(nightParam) ? nightParam : nightFrom(store.ambient.look), store.sky.elevation))
watch(veil, v => {
  const root = document.documentElement
  root.style.setProperty('--night-veil', v.toFixed(3))
  if (v > 0) root.dataset.night = ''
  else delete root.dataset.night
}, { immediate: true })

/* Where this screen is. The ONE thing here that is the screen's answer rather
   than the house's, and only because it is not a preference: a phone is a phone.
   Bound to the two seams look.ts names so it re-reads on a rotate or a resize
   rather than being sampled once at boot -- a tablet turned on its side is a
   different room to arrange for. */
const atTouch = window.matchMedia(`(min-width: ${TOUCHED_AT}px)`)
const atRead = window.matchMedia(`(min-width: ${READ_AT}px)`)
const atTall = window.matchMedia(`(min-width: ${TALL_AT}px) and (orientation: portrait)`)
const width = ref(window.innerWidth), height = ref(window.innerHeight)
const measure = () => { width.value = window.innerWidth; height.value = window.innerHeight }
let stopMeasuring: (() => void) | undefined
/* ...except that a wall screen narrower than 861 is a 7-inch hung tall, not a phone, and gets the home's
   grid two across rather than the phone's page (design/every-screen/, DockB-Tall7) */
const place = computed(() => { const p = placeOf(width.value, height.value); return wall && p.layout === 'stack' ? { layout: 'rail' as LayoutName, nav: 'top' as NavName } : p })
/* A phone with its own column down one side (design/duo/, A with C's Rooms): the panel draws under it, the dock
   moves into it, and what is left beside it is what gets arranged. The open Duo is a small tablet on its side
   there: Home's grid of whole cards, which is the shape a screen held tall already has. */
const wide = computed(() => wideBeside(width.value, column.value))
const atTallRow = window.matchMedia(TALL_ROW)
const tallRow = ref(atTallRow.matches)
const onTallRow = () => (tallRow.value = atTallRow.matches)
const tall = computed(() => tallRow.value || wide.value)
/* ...and its Rooms is two panes, the way a tablet held wide has it (design/duo/, C): every room down the left, the
   one picked beside it. A room opened from Home opens here too, with the list beside it as the way to another. */
const split = computed(() => !!column.value && wide.value && nav.value === 'top' && (!!room.value || tab.value === 'rooms'))
const shownRoom = computed(() => room.value ?? rooms.value.find(r => r.id !== 'unassigned' && roomActive(r)) ?? rooms.value.find(r => r.id !== 'unassigned') ?? null)

/* Back, by the button above the rail or a swipe from the left edge (design/duo/, Back A with the swipe): nothing
   under a pane or a sheet goes back while it is open, and a wall or a TV keeps its buttons. */
const covered = computed(() => !!store.opened || !!store.printer || !!store.outside || !!store.musicPane || store.powerOpen
  || !!store.remote || !!store.viewer || !!store.moment || asking.value || (!!store.sheet && !isPage(store.sheet))
  || !!store.switchSettings || (!!store.bridge && store.bridge.state !== 'none'))
const back = computed(() => covered.value ? null : backWay())
const behindTab = computed(() => swipe.way?.behind === 'tab')
const behindBox = computed(() => ({ left: `${swipe.left}px`, top: `${swipe.top}px`, width: `${swipe.width}px`, height: `${swipe.height}px`, '--swipe-dx': `${swipe.dx}px`, '--swipe-w': `${swipe.width}px` }))
let unswipe: (() => void) | undefined
/* a room opens at its own top, not at however far down the Rooms list was scrolled: a room's stage doesn't scroll, so
   the list's offset would hide the room's name with no way to bring it back */
const stageEl = ref<HTMLElement | null>(null)
watch(() => room.value?.id, id => { if (id) nextTick(() => stageEl.value?.scrollTo({ top: 0 })) })

/* Light or dark, the one part of the look that is this screen's own (shade.ts). It lands on <html>
   rather than the shell so a sheet or a toast drawn outside the shell takes it too, and it tells the
   browser, so a scrollbar or a form control is drawn to match. */
const darkOS = window.matchMedia('(prefers-color-scheme: dark)')
const prefersDark = ref(darkOS.matches)
const onScheme = () => (prefersDark.value = darkOS.matches)
const shadeNow = computed(() => (!params.get('shade') && style.value.shade) || shadeOf(picked.value, width.value >= TOUCHED_AT, prefersDark.value, params.get('shade')))
watch(shadeNow, s => {
  shade.value = s
  document.documentElement.dataset.shade = s
  document.documentElement.style.colorScheme = s
}, { immediate: true })

const toneName = computed<ToneName>(() => isTone(toneParam) ? toneParam : style.value.tone)
const tone = computed(() => toneVars(store.sky.elevation, store.sky.condition, toneName.value, shadeNow.value))
const layout = computed<LayoutName>(() => isLayout(layoutParam) ? layoutParam : (isLayout(store.ambient.look?.layout) ? store.ambient.look!.layout as LayoutName : place.value.layout))

/* where the way around the house lives -- the side list, or tabs across the
   top -- is the house's choice too; ?nav=top previews it. The tab is this
   screen's own, like the room it is in. */
/* what the panel is made of: paper, or glass. The house's answer like the rest,
   and ?face=glass previews it for this tab alone. */
const faceParam = params.get('face')
const face = computed<FaceName>(() => isFace(faceParam) ? faceParam : style.value.face)
/* the pane's own properties, derived from the same sky the tone is -- and from
   the tone itself, which it ignored until 17 Sep 2026, so that Warm and Cool
   and Pastel did nothing at all on this face. A face that is not on costs
   nothing, because there is nothing to bind. */
const glass = computed(() => face.value === 'glass'
  ? glassVars(store.sky.elevation, store.sky.condition, toneName.value, shadeNow.value) : {})
/* Whether this screen can paint a pane at all. Asked once: it cannot change
   while the panel is open, and a host that cannot blur gets the face flattened
   rather than taken away -- panel.css says what that means. ?flat=1 previews
   it, which is the only way anyone will ever see it on a machine that can. */
const flat = params.get('flat') === '1'
  || !(CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'))

const navParam = params.get('nav')
/* Inside the Houses app a phone takes the tabs, whatever the house chose: the house's name, which is the way to
   the other houses, lives in the top bar's row (design/houses/, B), and a phone's side list has no room for it. */
const nav = computed<NavName>(() => isNav(navParam) ? navParam : (inApp && narrow.value) ? 'top' : (isNav(store.ambient.look?.nav) ? store.ambient.look!.nav as NavName : place.value.nav))
const tab = ref<'home' | 'rooms' | 'cameras'>('home')
/* The dock along the foot of every screen (design/every-screen/, B) */
const docked = computed(() => nav.value === 'top')
function go(t: 'home' | 'rooms' | 'cameras') { tab.value = t; open(null) }
/* What happened's camera line: the Cameras tab, on the day the line counted. Taken once, then cleared. */
watch(() => store.goCameras, d => { if (d) { store.cameraDay = d; go('cameras'); store.goCameras = null } })
/* A room just taken away (design/room-edit/, A): its card stays on the Rooms tab, drained, as the undo. Where
   there is no Rooms tab, the line saying it went carries the same undo. Watched rather than told: the house's
   push that the room is gone can arrive before the answer, and takes the room screen down with it. */
watch(() => selected.value && removedRoom(selected.value) && !store.rooms.some(r => r.id === selected.value) ? selected.value : null,
  id => { if (id) roomRemoved(id) })
function roomRemoved(id: string) {
  if (docked.value) return go('rooms')
  open(null)
  const gone = removedRooms[id]
  if (gone) notify(gone.said, 'info', { label: t('app.bringItBack'), run: () => bringBack(id) })
}

/* an opened device lends the room its color: a warm lamp pushes the field
   amber, a lock or a camera cools it. Falls back to the lamp, which is what a
   house at rest is lit by anyway. */
const openTint = computed(() => {
  const d = store.opened; if (!d) return {}
  const warm = ['light', 'media', 'switch', 'fan'].includes(cap(d))
  return { '--open-tint': `var(${warm ? '--tint-light' : '--tint-lock'}, rgba(233,184,114,.30))` }
})
const weather = computed(weatherLine)
const WX_ICON: Record<string, string> = { sunny: 'sun', 'clear-night': 'moon', partlycloudy: 'cloud', cloudy: 'cloud', fog: 'fog', rainy: 'rain', pouring: 'rain', hail: 'rain', lightning: 'bolt', 'lightning-rainy': 'bolt', snowy: 'snow', 'snowy-rainy': 'snow', windy: 'wind', 'windy-variant': 'wind', exceptional: 'cloud' }
const wxIcon = computed(() => WX_ICON[store.sky.condition] ?? 'cloud')

const previewAt = new URLSearchParams(location.search).get('at')   // ?at=19:30 previews an hour; the clock follows the sky so a preview agrees with itself
const shown = computed(() => { if (!previewAt) return now.value; const d = new Date(now.value); const [h, m] = previewAt.split(':').map(Number); d.setHours(h || 0, m || 0, 0, 0); return d })
/* Not while the hub is restarting, updating or not ready: those have their own screen, which says more. */
const band = computed(() => {
  if (!store.loaded || store.restarting || store.updating || store.restoring || store.status?.driver !== 'ready') return null
  return bandFor({ out: reach.out, lost: store.linkLost, since: reach.since, heard: reach.heard, phone: narrow.value, anywhere: !!door.token,
    at: t => new Date(t + clockNow() - Date.now()).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) })
})
const clock = computed(() => shown.value.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }))
const facts = computed(() => idle.value ? restingFacts(shown.value) : [])   // only worked out while the panel rests
const restWx = computed(() => idle.value ? restWeather() : null)
const restTime = computed(() => clockParts(shown.value))
const day = computed(() => shown.value.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }))

/* The wall panel rests after a few minutes: a clock, the date, and a row of facts about the house big
   enough to read across the room (resting.ts). A touch brings it back to Home. */
const IDLE_AFTER = 3 * 60 * 1000
const idle = ref(new URLSearchParams(location.search).get('rest') === '1')   // ?rest=1 previews the resting screen
let lastTouch = Date.now()
const kiosk = window.matchMedia('(min-width: 861px)')
/* Resting is for a screen on the wall or a TV: a phone or a tablet in somebody's hand never goes to the clock (said
   26 December 2026), whatever its width. A computer's browser keeps resting as it did. */
const rests = screen || wall || tv || !(inApp || window.matchMedia('(pointer: coarse)').matches)
const woke = ref(0)   // counted so Home can arrive again on every wake, not only on the first load
/* A TV at rest is sent to standby after SLEEP_AFTER with no key pressed (design/rest-tv/). Counted from when it
   started resting or from its last key, whichever is later, and sent once. */
const restSince = ref(Date.now())
let slept = false
watch(idle, v => { if (v) { restSince.value = Date.now(); slept = false; if (tv || screen) { reportScreen(tv); loadRestPhotos() } } })
/* A screen says what it is once the house is read, then again at each rest; a wall with its photos switched on rests
   on them (design/which-tv/, Wall A), and without them, or with none yet, as it always has. */
watch(() => store.loaded, l => { if (l && (tv || screen)) { reportScreen(tv); loadRestPhotos() } }, { immediate: true })
// A photo added or a switch flipped on a phone reaches a screen that is already resting, not only its next rest.
watch(() => store.restTick, () => { if (tv || screen) { reportScreen(tv); loadRestPhotos() } })
const wallPhotos = computed(() => !tv && screen && (rest.view === 'board' || (rest.view === 'art' && rest.paintings.length > 0) || (rest.shows && rest.photos.length > 0)))
function touched(e?: Event) {
  lastTouch = Date.now()
  if (!idle.value) return
  // a resting TV raises its band on OK, and Home is what wakes it; a mouse in the band is the same as the remote
  if (tv && (e?.type === 'keydown' || (e?.target as Element | null)?.closest?.('.tvb-wrap'))) { restSince.value = Date.now(); slept = false; return }
  wake()
}
function wake() {
  idle.value = false
  tvBand.value = false
  /* Waking goes home (a screen with a room goes to its room), so what somebody left open before the panel rested goes with it. A phone
     asking to join is the exception and stays: that one is a question still waiting for an answer,
     not something left lying around. */
  store.opened = null
  store.outside = false
  open(homeRoom(rooms.value))   // a screen wakes to its own room; everything else to Home
  woke.value++
}
/* A phone knocking wakes the wall, and clears anything put aside so the pane comes back up: this is
   one of the two events the panel turns the screen on for, and a knock that has been set aside must
   not silence the next one. */
watch(() => store.asks.length, (n, o) => { if (n > o) { store.askAside = false; touched() } })
/*
 * And the other one: a bridge knocking. Somebody has just plugged a thing in, in this room, and is
 * standing in front of a screen that has gone dark -- which is the same moment as the phone, and
 * wants the same answer.
 *
 * On the EDGE and not the state, exactly as the phone is. A bridge that nobody answers goes on
 * saying `knocking` every two seconds; waking on the state would mean a wall that can never rest
 * again until somebody deals with it, which is the opposite of what a house at rest is for.
 *
 * And only from a state we had already read: at boot, and after the link drops, `store.bridge` comes
 * back from nothing, and a knock that was already there is not news -- the panel is awake at boot
 * anyway, and a hub that knows nothing about bridges stays null forever and never gets here.
 */
watch(() => store.bridge?.state, (is, was) => { if (is === 'knocking' && was && was !== 'knocking') touched() })
/* The band's OK on a thing that opens rather than acts: a pane belongs to the awake panel. */
function wakeOpen(d: Device) { wake(); store.opened = d }
function wakeTo(id: string) { wake(); open(id) }
function wakeToMusic() { const r = tvRoom.value; wake(); if (r) store.musicPane = r.id }
function remote(p: Press): boolean {
  // somebody at the door: OK makes the door the whole screen, Back lets it go, awake or resting (design/tv-doorbell/, A)
  if (store.ringing && (p === 'ok' || p === 'back')) {
    const cam = deviceById(store.ringing.camera)
    store.ringing = null
    if (p === 'ok' && cam) { if (idle.value) wake(); store.viewer = cam }
    return true
  }
  if (!idle.value) return false
  if (tvBand.value) { if (p === 'home') { wake(); return true } return false }
  if (p === 'ok' && rest.face === 'photos' && (rest.beat === 'trivia' || rest.beat === 'joke') && rest.revealed !== rest.beatKey) { rest.revealed = rest.beatKey; return true }   // OK is the answer
  if (rest.face === 'morning') rest.morningSeen = localDay(shown.value)   // a key on the morning card is somebody up; it goes back to the photos
  if (!tvMusic.value && rest.face === 'bedtime' && p === 'ok') { bedtime(); return true }
  if (!tvMusic.value && rest.face === 'bedtime' && p === 'back') { rest.notYet = nightOf(shown.value); return true }
  if (p === 'ok' || p === 'up' || p === 'down') { bandOn.value = p === 'ok' ? 'pause' : 'volume'; tvBand.value = true }
  else if (p === 'home') wake()
  return true   // nothing else does anything to a resting TV
}
function remoteBack(): boolean {
  if (store.glowSetup) { store.glowSetup = false; return true }
  if (tvBand.value) { tvBand.value = false; return true }
  if (store.viewer) { store.viewer = null; return true }
  if (store.opened) { store.opened = null; return true }
  if (store.musicPane) { store.musicPane = null; return true }
  if (store.sheet) { store.sheet = null; return true }
  if (room.value && room.value.id !== tvHome.value) { open(tvHome.value); return true }
  return false
}
function remoteHome() {
  if (idle.value) { wake(); return }
  store.viewer = null; store.opened = null; store.musicPane = null; store.sheet = null
  open(tvHome.value)
}
function remoteColor(c: 'red' | 'green' | 'yellow' | 'blue') {
  const r = tvRoom.value; if (!r) return
  const s = sceneFor(c, scenesFor(r)); if (s) runScene(r, s)
}
let unremote: (() => void) | undefined
async function rejoin() { halt(); await start() }                       // this screen just joined: read the house and reconnect
function checkIdle() {
  // a page that is the whole screen is a question waiting for its answer (joining, which room), so it never rests under the clock
  // nor while a streaming box has the TV: the house is out of sight, and is what comes back when it is done
  const quiet = Date.now() - lastTouch
  const wait = restAfter(IDLE_AFTER, !!tvMusic.value, !!store.opened || !!store.musicPane || !!store.glowSetup)
  if (!idle.value && rests && kiosk.matches && !store.viewer && !store.sheet && !setup.value && !shut.value && !passTo.value && quiet > wait) idle.value = true
  if (idle.value && tvBand.value && tvMusic.value && quiet > RECORD_AFTER) tvBand.value = false
  forgetDone(idle.value)   // and the stale ones either way, for a screen that never rests
  if (idle.value) lastTurn.value = null   // This screen's Put it back, by the same rule
  if (tv && idle.value && !slept && Date.now() - restSince.value > SLEEP_AFTER) { slept = true; sleepTv() }
}
/*
 * The panel has looked away, and that is the ONE moment Home may take back a
 * card you have just quieted: at rest, behind another app, or half an hour on.
 * Nobody is watching, so the row closes over the gap with nothing moving under a
 * finger -- which is the whole reason those cards stay in the first place. See
 * `done` in store.ts. Coming back from hidden does not sweep: a phone brought
 * out of a pocket is somebody looking again, and this already ran on the way in.
 */
function looked() { if (document.visibilityState === 'hidden') forgetDone(true) }

let tick: number | undefined, idler: number | undefined
onMounted(() => {
  start()
  window.addEventListener('pointerdown', touched, { capture: true })
  window.addEventListener('keydown', touched, { capture: true })   // before the remote, which stops the keys it takes
  if (tv) unremote = installRemote({ first: remote, back: remoteBack, home: remoteHome, color: remoteColor, pressed: countPress })
  tick = window.setInterval(() => (now.value = new Date()), 10000)
  idler = window.setInterval(checkIdle, 5000)
  document.addEventListener('visibilitychange', looked)
  atTouch.addEventListener('change', measure)
  darkOS.addEventListener('change', onScheme)
  atRead.addEventListener('change', measure)
  atTall.addEventListener('change', measure)
  atTallRow.addEventListener('change', onTallRow)
  watchColumn()
  stopMeasuring = onSettle(measure)
  if (!wall && !tv && !screen) unswipe = swipeBack(() => back.value)
})
onUnmounted(() => {
  halt(); clearInterval(tick); clearInterval(idler); unremote?.()
  window.removeEventListener('pointerdown', touched, { capture: true })
  window.removeEventListener('keydown', touched, { capture: true })
  document.removeEventListener('visibilitychange', looked)
  atTouch.removeEventListener('change', measure)
  darkOS.removeEventListener('change', onScheme)
  atRead.removeEventListener('change', measure)
  atTall.removeEventListener('change', measure)
  atTallRow.removeEventListener('change', onTallRow)
  stopMeasuring?.()
  unswipe?.()
})
</script>

<template>
  <div class="shell" :data-column="column?.side" :data-wide="column && wide ? '' : null" :data-tall="tall ? '' : null" :data-room-photo="backgroundMark" :data-ringing="tv && store.ringing ? '' : null" :data-held="wall && !idle ? '' : null" :data-ambient="ambient" :data-nav="nav" :data-face="face" :data-layout="layout" :data-flat="face === 'glass' && flat ? '' : null" :style="[tone, glass, openTint, backgroundStyle, column ? { '--column': `${column.width}px`, ...(column.top ? { '--column-top': `${column.top}px` } : {}) } : {}]" :class="{ resting: idle, 'in-setup': (setup && !previewingSetup) || shut, 'opened-shell': !!store.opened || !!store.printer || store.outside || panel || asking, 'house-open': panel && docked, 'pane-open': !!store.opened && docked }">
    <Sky :quiet="!idle && !setup" :held="wall && !idle" :resting="idle" />
    <!-- glass lays its blooms on the sky the canvas just painted, under the veil -->
    <div class="sky-bloom" v-if="face === 'glass'"></div>
    <ArtDefs />
    <div class="sky-veil" v-if="!tv"></div>
    <Away v-if="lock.away" />
    <Join v-else-if="lock.unpaired" @joined="rejoin" />
    <MovePage v-else-if="store.moving" />
    <Setup v-else-if="setup" />
    <ScreenRoom v-else-if="placing" :home="store.status?.home || t('app.theHouseLower')" :locked="!!store.status?.locked" :rooms="rooms" :screens="store.phones" @placed="open" />
    <TryStyle />
    <TopBar :inert="previewingSetup || undefined" v-if="showingHome && !shut && !tv && nav === 'top'" :clock="clock" :day="day" :now="shown" :tab="tab" :in-room="!!room" :docked="docked" @go="go" />
    <aside class="rail" :inert="previewingSetup || undefined" v-if="showingHome && !shut && !tv && nav === 'side'">
      <div class="rail-clock">
        <div class="rail-time">{{ clock }}</div>
        <div class="rail-day">{{ day }}</div>
        <div class="rail-weather" v-if="weather"><Icon :name="wxIcon" :size="16" /><span>{{ weather }}</span></div>
      </div>
      <nav class="rail-nav">
        <button class="rail-item" :class="{ active: !room }" @click="open(null)">
          <Icon name="home" :size="20" /><span>{{ t('app.railHome') }}</span>
        </button>
        <div class="rail-label">{{ t('app.railRooms') }}</div>
        <button v-for="r in rooms" :key="r.id" class="rail-item" :class="{ active: room?.id === r.id, attention: r.id === 'unassigned' }" @click="open(r.id)">
          <span class="dot" :class="{ on: roomActive(r) }"></span>
          <span class="rail-name">{{ r.name }}</span>
          <span class="rail-sub">{{ activity(r) }}</span>
        </button>
      </nav>
      <div class="rail-tail">
        <button class="rail-item rail-add" :class="{ attention: foundCount() }" @click="store.sheet = 'add'">
          <Icon name="plus" :size="16" /><span class="rail-name">{{ t('app.addToHouse') }}</span>
          <span class="rail-sub" v-if="foundCount()">{{ t('app.foundNearby', { n: foundCount() }) }}</span>
        </button>
        <button class="rail-item rail-house" :class="{ attention: updateReady() }" @click="store.sheet = 'house'">
          <Icon name="menu" :size="16" /><span class="rail-name">{{ t('app.thisHouse') }}</span>
          <span class="rail-sub" v-if="updateReady()">{{ t('app.updateReady') }}</span>
        </button>
      </div>
      <div class="rail-foot">
        <span class="link" :class="linkNow().cls">{{ linkNow().word }}</span>
      </div>
    </aside>

    <div v-if="behindTab" class="stage swipe-behind" inert aria-hidden="true" :style="behindBox">
      <div class="swipe-behind-page">
        <RoomsView v-if="nav === 'top' && tab === 'rooms'" :rooms="rooms" :woke="woke" @open="open" />
        <CamerasView v-else-if="nav === 'top' && tab === 'cameras'" :rooms="rooms" :woke="woke" />
        <RailView v-else-if="layout === 'rail'" :rooms="rooms" :now="shown" :top-nav="nav === 'top'" :woke="woke" @open="open" @rooms="go('rooms')" />
        <WallView v-else-if="layout === 'wall'" :rooms="rooms" :now="shown" :top-nav="nav === 'top'" :woke="woke" @open="open" @rooms="go('rooms')" />
        <HomeView v-else :rooms="rooms" :now="shown" :top-nav="nav === 'top'" @open="open" />
      </div>
    </div>
    <main ref="stageEl" class="stage" :inert="previewingSetup || undefined" :class="{ hushed: band?.hushed }" v-if="showingHome && !shut && (!tv || offline)">

      <div class="offline" v-if="offline">
        <!-- A restart is the one thing this panel does that destroys the thing doing it, and it is
             short enough to count. So it gets the overlay from the moment it is asked for rather than
             when the hub next answers, and a number that runs out rather than a spinner: a spinner
             says "this may never end". The figure is the hub's own last restart at this rung. -->
        <template v-if="store.restarting">
          <span class="offline-icon pulse"><Icon name="refresh" :size="28" /></span>
          <h1 class="display">{{ store.restarting.rung === 'machine' ? t('app.poweringOffOn') : store.restarting.rung === 'everything' ? t('app.fullRestart') : t('app.restartingHub') }}</h1>
          <p>{{ store.restarting.left > 0 ? t('app.backInAbout', { n: store.restarting.left }) : t('app.takingLonger') }}</p>
          <p class="keeps">{{ store.restarting.rung === 'hub' ? t('app.lightsKeepWorking') : t('app.wallKeepsWorking') }}</p>
        </template>
        <!-- An update, and only the part of one that is actually dark. For the several minutes
             before this the brain is up, the house works, and the wait is a line on Home and on This
             hub rather than a wall across the panel: a screen that says "come back later" while every
             light in the house still answers is the panel exaggerating. What it says when the number
             runs out is the whole of piece 1 in a sentence -- the hub is not stuck, it is deciding. -->
        <template v-else-if="store.updating">
          <span class="offline-icon pulse"><Icon name="refresh" :size="28" /></span>
          <h1 class="display">{{ t('app.updatingHub') }}</h1>
          <p>{{ store.updating.left > 0 ? t('app.backInAbout', { n: store.updating.left }) : t('app.updateTakingLonger') }}</p>
          <p class="keeps">{{ t('app.lightsKeepWorking') }}</p>
        </template>
        <!-- design/reconnecting/, A: the hub tried to let itself back into its own records and couldn't. The
             only screen in that story with buttons, because it is the only moment a person can help. -->
        <template v-else-if="store.loaded && store.status?.driver === 'stuck' && !store.restoring">
          <span class="offline-icon"><Icon name="home" :size="28" /></span>
          <h1 class="display">{{ t('app.hubStuck') }}</h1>
          <p>{{ store.status.reason }}</p>
          <div class="offline-actions">
            <button class="button" @click="restartHub('everything')">{{ t('app.stuckRestart') }}</button>
            <button class="button ghost" @click="stuckStartOver = true">{{ t('app.stuckStartOver') }}</button>
          </div>
          <p class="keeps">{{ t('app.stuckSmall') }}</p>
        </template>
        <template v-else-if="store.loaded && store.status && store.status.driver !== 'ready'">
          <span class="offline-icon pulse"><Icon name="home" :size="28" /></span>
          <h1 class="display">{{ store.restoring ? t('app.restoring') : store.status.driver === 'down' ? t('app.hubStarting') : t('app.reconnecting') }}</h1>
          <p>{{ store.restoring ? t('app.restoringBody') : store.status.reason || t('app.backInAMoment') }}</p>
        </template>
        <template v-else-if="store.error">
          <span class="offline-icon"><Icon name="home" :size="28" /></span>
          <h1 class="display">{{ t('app.cantReach') }}</h1>
          <p>{{ t('app.cantReachBody') }}</p>
          <!-- No Restart here on purpose: there is nobody listening to ask. This is the floor of the
               ladder, and the physical answer is the only one left. docs/restart.md, piece 5. -->
          <p class="keeps">{{ t('app.unplugIt') }}</p>
          <button class="button" @click="load()"><Icon name="refresh" :size="18" /> {{ t('common.tryAgain') }}</button>
        </template>
        <template v-else>
          <span class="offline-icon pulse"><Icon name="home" :size="28" /></span>
          <p class="empty">{{ t('app.findingHouse') }}</p>
        </template>
      </div>
      <Transition v-else name="view" mode="out-in">
        <div v-if="split" key="split" class="split">
          <nav class="split-rooms" :aria-label="t('app.tabRooms')">
            <button v-for="r in rooms" :key="r.id" class="split-room" :class="{ active: shownRoom?.id === r.id }" :aria-current="shownRoom?.id === r.id ? 'page' : undefined" @click="open(r.id)">
              <b>{{ r.name }}</b><small>{{ activity(r) }}</small>
            </button>
          </nav>
          <div class="split-pane" v-if="shownRoom"><div class="split-scroll"><RoomView :key="shownRoom.id" :room="shownRoom" beside @back="open(null)" @open="open" /></div></div>
        </div>
        <RoomView v-else-if="room" :key="room.id" :room="room" @back="open(null)" @open="open" />
        <RoomsView v-else-if="nav === 'top' && tab === 'rooms'" key="rooms" :rooms="rooms" :woke="woke" @open="open" />
        <CamerasView v-else-if="nav === 'top' && tab === 'cameras'" key="cameras" :rooms="rooms" :woke="woke" />
        <RailView v-else-if="layout === 'rail'" key="home-rail" :rooms="rooms" :now="shown" :top-nav="nav === 'top'" :woke="woke" @open="open" @rooms="go('rooms')" />
        <WallView v-else-if="layout === 'wall'" key="home-wall" :rooms="rooms" :now="shown" :top-nav="nav === 'top'" :woke="woke" @open="open" @rooms="go('rooms')" />
        <HomeView v-else key="home-stack" :rooms="rooms" :now="shown" :top-nav="nav === 'top'" @open="open" />
      </Transition>
    </main>
    <StartOverSheet v-if="stuckStartOver" @close="stuckStartOver = false" />
    <TvView v-if="tv && !setup && !shut && !offline && !idle" :rooms="rooms" :here="tvRoom" :home="tvHome" :now="shown" @open="open" />

    <Household :inert="previewingSetup || undefined" v-if="showingHome && !shut && !tv && nav === 'top'" :room="room?.id ?? null" :docked="docked" :tab="tab" :in-room="!!room" :now="shown" :back="back && back.rail !== false ? back : null" @go="go" />

    <Viewer />
    <MomentViewer />
    <Remote v-if="store.remote" />
    <Opened v-if="store.opened" :class="{ docked }" />
    <MusicPane v-if="store.musicPane" />
    <PrinterPane v-if="store.printer" />
    <PowerPane v-if="store.powerOpen" />
    <WeatherPane v-if="store.outside" :now="shown" />
    <AskPane v-if="asking" />
    <!-- :duration because what moves is inside: Vue times a transition from the
         element it is put on, and this one's root never moves, so on the way out
         it was pulling the panel off the screen before it had slid anywhere.
         These two numbers are the panel's own slide and the veil's fade. -->
    <Transition name="house" :duration="{ enter: 420, leave: 320 }"><HousePanel v-if="panel" :docked="docked" /></Transition>
    <Transition name="sheet"><WhySheet v-if="store.sheet === 'why'" /></Transition>
    <Transition name="sheet"><SwitchSheet v-if="store.switchSettings" /></Transition>
    <!-- A bridge being set up opens itself: somebody has just plugged a thing in, in this room, and
         is standing here. It is not a place in the house to navigate to. -->
    <Transition name="sheet"><BridgeSheet v-if="store.bridge && store.bridge.state !== 'none'" /></Transition>
    <!-- One arrival at a time: a bridge on the cable outranks a strip knocking over the air, because
         somebody is holding the bridge.
         AND A KNOCK NO LONGER OPENS THIS BY ITSELF (design/knock/, direction C with A). Powering a
         strip on is not always a moment somebody asked to be interrupted in, and the hub can be a
         hundred seconds behind the plugging-in -- an interruption nobody asked for has to be
         instant or it reads as a fault, and this one cannot be. So a knock is a line in the band
         and a dot on the + door, and this opens when somebody taps one of those or is already
         standing on Add. Once it IS a conversation, it keeps the screen the way it always did:
         stripSheetOpen() only gates the beats that are still asking. -->
    <!-- the roofline's way round, shown on the roof while somebody stands in the yard (design/roofline/TapA) -->
    <Transition name="sheet"><YardSheet v-if="store.yard && store.roofline?.exists && store.roofline.yard" /></Transition>
    <Transition name="sheet"><StripSheet v-if="store.strip && stripSheetOpen(store.strip.state, store.sheet, store.stripAsked, store.stripPutDown) && !(store.bridge && store.bridge.state !== 'none')" /></Transition>
    <Transition name="sheet"><CodePrompt v-if="lock.prompt" /></Transition>
    <Keys v-if="wall" />

    <!-- This screen cut off from the hub, said along its foot before anyone taps (design/out-of-reach/, C) -->
    <Transition name="toast">
      <div class="reach-band" v-if="band" role="status">
        <span class="reach-band-icon"><Icon name="unlinked" :size="22" /></span>
        <span class="reach-band-text"><b>{{ band.title }}</b><small>{{ band.body }}</small></span>
        <button class="reach-band-act" @click="probe()"><Icon name="refresh" :size="16" />{{ t('reach.tryNow') }}</button>
      </div>
    </Transition>

    <Transition name="toast">
      <div class="toast" :class="[store.toast.kind, { 'over-band': band }]" v-if="store.toast" :key="store.toast.id" role="status">
        <span class="toast-text">{{ store.toast.text }}</span>
        <button class="toast-act" v-if="store.toast.action" @click="store.toast.action.run(); dismissToast()">{{ store.toast.action.label }}</button>
      </div>
    </Transition>

    <Transition name="idle">
      <div class="idle" v-if="idle && tvMusic && tvRoom" :aria-label="t('rest.tapToWake')" :class="{ 'on-cover': !!tvMusic.attrs.entity_picture }">
        <TvRecord :d="tvMusic" :room="tvRoom" :time="restTime.time" :period="restTime.period ?? ''" :day="day" :temp="restWx?.temp ?? null" :under="tvBand" />
      </div>
      <div class="idle" v-else-if="idle" :aria-label="t('rest.tapToWake')" :class="{ 'under-band': tvBand }">
        <TvRest v-if="tv || wallPhotos" :now="shown" :room="tvRoom" :since="restSince" :wall="!tv" />
        <template v-else>
        <div class="idle-wx" v-if="restWx">
          <WeatherArt />
          <div><div class="idle-wx-temp display">{{ restWx.temp }}</div><div class="idle-wx-label">{{ restWx.label }}</div></div>
        </div>
        <div class="idle-time display">{{ restTime.time }}<span class="idle-period" v-if="restTime.period">{{ restTime.period }}</span></div>
        <div class="idle-day">{{ day }}</div>
        <div class="idle-facts" v-if="facts.length">
          <div class="idle-fact" v-for="f in facts" :key="f.key" :class="{ live: f.live }">
            <div class="idle-fact-value"><Icon :name="f.icon" :size="38" /><span>{{ f.value }}<span class="idle-fact-period" v-if="f.period">{{ f.period }}</span></span></div>
            <div class="idle-fact-where"><span>{{ f.where }}</span></div>
          </div>
        </div>
        <div class="idle-line" v-else>{{ houseLine() }}</div>
        </template>
      </div>
    </Transition>
    <TvGlow v-if="tv && store.glowSetup && tvRoom" :room="tvRoom" />
    <DoorCorner v-if="tv && store.ringing" />
    <TvBand v-if="tv && idle && tvBand && tvRoom" :room="tvRoom" :music="tvMusic" :start="bandOn" @rooms="wake" @open="wakeOpen" @room="wakeTo" @music="wakeToMusic" />
  </div>
</template>
