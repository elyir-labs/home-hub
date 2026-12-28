<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * This house: the one door to everything that is not turning something on or
 * off, as one panel. It rises the way an opened device does -- the home recedes
 * behind it -- and inside it is split the way a tablet's settings are: the
 * doors down the left, always in view; the page on the right, the only thing
 * that scrolls. The title and the close never move, and there is no way back
 * to lose, because the list never left.
 *
 * On a phone the same panel is the whole screen: the list first, a page in
 * front of it with a back arrow. One component, one breakpoint (panel.css).
 *
 * The pages were once separate sheets, each a card floating in the middle of
 * a 1440px wall with its own close button that scrolled away with the content.
 * They kept their code; only the frame changed.
 *
 * The doors are in four groups (pages.ts), and what needs somebody is said
 * first, above them on a phone and at the top of the front page beside them
 * (design/every-screen/, This house B). Where there is a dock the panel stands
 * above it rather than over it, so every place is still one tap away.
 */
import { computed, onMounted, onUnmounted, ref, watch, type Component } from 'vue'
import { linkNow, store, updateReady, loadSignals } from './store'
import { own, styleFrom } from './style'
import Icon from './Icon.vue'
import { useBack, swipe } from './back'
import { column } from './column'
import LocationPage from './LocationPage.vue'
import LookPage from './LookPage.vue'
import ScreenPage from './ScreenPage.vue'
import { isScreen, screenRoom } from './screen'
import { ask as askScreen, doorHint as screenHint, here } from './thisScreen'
import RoutinesPage from './RoutinesPage.vue'
import SignalsPage from './SignalsPage.vue'
import { doorHint } from './signals'
import PeoplePage from './PeoplePage.vue'
import AccountsPage from './AccountsPage.vue'
import ThingsPage from './ThingsPage.vue'
import PrintersPage from './PrintersPage.vue'
import PhotosPage from './PhotosPage.vue'
import AddPage from './AddPage.vue'
import SharePage from './SharePage.vue'
import HubPage from './HubPage.vue'
import CodePage from './CodePage.vue'
import NotesPage from './NotesPage.vue'
import HeardPage from './HeardPage.vue'
import HappenedPage from './HappenedPage.vue'
import ChangesPage from './ChangesPage.vue'
import DeveloperPage from './DeveloperPage.vue'
import { sshHint, versionLabel } from './developer'
import AdvancedLink from './AdvancedLink.vue'
import { grouped, isPage, LIT, type PageId } from './pages'
import { printerChip } from './printers'
import { kw } from './chargers'
import PhoneSteps from './PhoneSteps.vue'
import { dismissHomeScreen, narrow, setupLeft, setupNow, type SetupStep } from './band'
import { toAppDoor } from './move'
import { inApp } from './inapp'
import { t } from './words'

/* The way into the Houses app from This house, for whoever closed the band line or was told to look here
   (design/houses/, AppFirst: "open This house, then Add this phone to Houses"). It opens the same move, and stays
   after the phone has switched once (design/houses-code/, A's button). */
const toApp = computed(() => toAppDoor(store.me, inApp))
defineProps<{ docked?: boolean }>()

/* FINISH SETTING UP, on a phone (design/band/, KindsB-house): the three things the house would like
   finished, which on a wall are lines in the band and on a phone would be half of Home. Every step that
   applies, done ones ticked, so it counts down; gone once nothing is left. The menu carries a dot while
   anything is (TopBar.vue). The Home Screen step has no page of its own, so its steps open here. */
const steps = computed(() => narrow.value ? setupNow() : [])
const left = computed(() => setupLeft(steps.value))
const phoneSteps = ref(false)
function step(s: SetupStep) {
  if (s.id === 'passcode') go('code')
  else if (s.id === 'location') go('location')
  else phoneSteps.value = !phoneSteps.value
}
function homeScreenDone() { phoneSteps.value = false; store.homeScreenDone = true; dismissHomeScreen() }

const page = computed<PageId>(() => isPage(store.sheet) ? store.sheet : 'house')
const main = ref<HTMLElement | null>(null)
useBack({
  go: () => go('house'),
  when: () => narrow.value && page.value !== 'house',
  page: () => main.value,
  behind: 'doors',
  blocks: true,
})
const PAGE: Record<Exclude<PageId, 'house'>, Component> = { location: LocationPage, look: LookPage, screen: ScreenPage, routines: RoutinesPage, signals: SignalsPage, photos: PhotosPage, people: PeoplePage, accounts: AccountsPage, things: ThingsPage, printers: PrintersPage, add: AddPage, share: SharePage, hub: HubPage, code: CodePage, notes: NotesPage, happened: HappenedPage, changes: ChangesPage, developer: DeveloperPage, heard: HeardPage }

/* a conversation the house already has open (signing an account in again) is
   handed to the Add page on the way in, once, so the page reads as that one job */
const resume = ref<string | null>(null)
watch(page, p => { if (p === 'add') { resume.value = store.resume; store.resume = null } else resume.value = null }, { immediate: true })

const ready = computed(updateReady)
const locked = computed(() => !!store.status?.locked)
const title = computed(() => ({
  house: t('house.title'), location: t('house.pageLocation'), look: t('house.pageLook'), screen: t('house.pageScreen'), routines: t('house.pageRoutines'), signals: t('house.pageSignals'), photos: t('house.pagePhotos'), people: t('house.pagePeople'), accounts: t('house.pageAccounts'), things: t('house.pageThings'), printers: t('house.pagePrinters'),
  add: resume.value ? t('house.pageSignInAgain') : t('house.pageAdd'), share: t('house.pageShare'), hub: t('house.pageHub'), code: t('house.pageCode'),
  notes: t('house.pageNotes'), happened: t('house.pageHappened'), changes: t('house.pageChanges'), heard: t('house.pageHeard'),
  developer: store.devKey ? t('house.pageDevKey') : t('house.pageDeveloper'),
}[page.value]))

/* Which door is lit. Who changed what has no door of its own -- it is reached from inside What
   happened -- so the door it belongs to stays lit while it is open, and the list never looks as
   though nothing in it is selected. */
const lit = computed<PageId>(() => LIT[page.value] ?? page.value)

/* each door says where it leads and how things stand there, so most questions
   are answered from the list without opening anything */
/* One style, not four dials. The old line read "Follow the light · Stack · Side ·
   Paper", which is four answers to a question nobody asked and, since the
   arrangement went automatic, one of them was a guess: it said Stack on a wall
   panel laying itself out as a wall. A door says where it leads. */
const look = computed(() => own.value ? t('house.lookOwn', { house: styleFrom(store.ambient.look).label, screen: styleFrom(null, own.value).label }) : styleFrom(store.ambient.look).label)
const routines = computed(() => {
  const n = store.routines.length, off = store.routines.filter(r => r.enabled === false).length
  return off ? t('house.routinesCountOff', { n, off }) : t('house.routinesCount', { n })
})
const people = computed(() => {
  const p = store.presence?.people ?? [], home = p.filter(x => x.home === true).length, phones = store.phones.length
  const who = p.length ? t('house.peopleCount', { n: p.length, home }) : t('house.peopleNone')
  return phones ? `${who} · ${t('house.phonesCount', { n: phones })}` : who
})
/* the door answers the question the page exists for: is anything waiting on a person? */
const accounts = computed(() => {
  const a = store.accounts, want = a.filter(x => x.state !== 'on')
  if (!a.length) return t('house.accountsNone')
  if (!want.length) return t('house.accountsAllIn', { n: a.length })
  return want.length === 1 ? t(want[0].state === 'signin' ? 'house.accountSignIn' : 'house.accountQuiet', { name: want[0].name }) : t('house.accountsNeedLook', { n: want.length })
})
/* Units, not entries: a pathlight with a light, a motion sensor and a brightness in it is one thing
   somebody owns, and a door that said 3 would be counting Home Assistant rather than the house.
   The page's own count is worked out the same way in brain/hub/things.py. */
const things = computed(() => {
  const hw = new Set<string>()
  for (const r of store.rooms) for (const d of r.devices) hw.add(d.hw || `@${d.id}`)
  if (!hw.size) return t('house.thingsNone')
  return t('house.thingsCount', { n: hw.size })
})
/* "Atlas printing, 42%" -- the printer doing the most, the way the board's door says it; then how many. */
const printers = computed(() => store.printers?.printers ?? [])
const printersHint = computed(() => {
  const ps = printers.value
  const lead = ps.find(p => p.state === 'needs_you' || p.state === 'problem') ?? ps.find(p => p.state === 'printing') ?? null
  if (lead) return ps.length > 1 ? `${printerChip(lead)} · ${t('house.printersCount', { n: ps.length })}` : printerChip(lead)
  return ps.length === 1 ? `${ps[0].name}, ${ps[0].word || t('house.printerReady')}` : t('house.printersIdle', { n: ps.length })
})
/* The one door that says what it WORKS WITH rather than how it stands, until it is on. Nobody knows
   they can do this, so the hint is the advertisement: naming the apps is what makes somebody open it.
   Once it is shared the hint becomes the state, which is what every other door does. */
const share = computed(() => {
  const s = store.share
  /* Off, the hint is the three names and nothing else. The count belongs here too and does not fit:
     a door's hint is one line that ellipsises, and "9 things ready · Apple Home, Google Ho…" loses
     the third name, which is the one word that might be the reason somebody opens this. */
  if (!s || !s.ready || !s.on) return t('house.shareOff')
  return s.holders.length ? t('house.sharedWith', { n: s.shared, names: s.holders.map(h => h.name).join(t('house.and')) }) : t('house.sharedReady', { n: s.shared })
})
/* THE HOUSE'S POWER (design/energy/), only where there is a system to say it about. Its door opens the power
   pane rather than a page: the pane is the one place it lives, and the band opens it too. */
const power = computed(() => {
  const p = store.power; if (!p) return ''
  if (p.grid_up === false) return p.charge != null ? `${t('house.powerOut')} · ${t('house.battery', { charge: Math.round(p.charge) })}` : t('house.powerOut')
  const sun = (p.solar ?? 0) >= 0.05 ? t('house.fromSun', { kw: kw(p.solar) }) : t('house.noSun')
  return p.charge != null ? `${sun} · ${t('house.battery', { charge: Math.round(p.charge) })}` : sun
})
function openPower() { store.sheet = null; store.powerOpen = true }
/* The switch is a whole page; left open, This house sat over it and the tap looked like it did nothing (12 December). */
function toTheApp() { store.sheet = null; store.moving = true }
const version = computed(() => versionLabel(store.status?.version))
const hub = computed(() => ready.value ? `${version.value} · ${t('house.updateReady')}` : version.value)
const code = computed(() => locked.value ? t('house.codeSet') : t('house.codeNotSet'))
const notes = computed(() => store.notes.length === 1 ? store.notes[0].text : t('house.notesCount', { n: store.notes.length }))
/* The brain writes this line too. It has to say what is actually inside, and "2 things still on"
   versus "2 things still unlocked" is a distinction the panel cannot make from a count. */
const happened = computed(() => store.happened?.hint ?? t('house.happenedHint'))
const onScreen = isScreen()
const doors = computed(() => [
  { id: 'location' as const, icon: 'pin', name: t('house.doorLocation'), hint: store.ambient.location?.name ?? t('house.locationNotSet') },
  { id: 'look' as const, icon: 'sun', name: t('house.doorLook'), hint: look.value },
  /* Only on a screen: the glass, not the house (design/this-screen/, A). Its line says what this unit is
     before anybody opens it. */
  ...(onScreen ? [{ id: 'screen' as const, icon: 'tv', name: t('house.pageScreen'), hint: screenHint(store.rooms.find(r => r.id === screenRoom())?.name ?? null, here.value?.role ?? null, store.homeName || t('house.theHouse')) }] : []),
  { id: 'routines' as const, icon: 'sparkle', name: t('house.pageRoutines'), hint: routines.value },
  /* Beside Routines because a household's own signals ARE routines, listed again on this page under
     the house's four. design/signal/Chosen.dc.html. */
  { id: 'signals' as const, icon: 'light', name: t('house.pageSignals'), hint: doorHint(store.signals) },
  /* The household's photos, which the screens a household chooses show when nobody is watching them (design/tv-photos/,
     A; design/which-tv/, C). Only in a house that has a screen to show them on. */
  ...(store.status?.screens ? [{ id: 'photos' as const, icon: 'tv', name: t('house.pagePhotos'), hint: t('house.photosHint') }] : []),
  { id: 'people' as const, icon: 'people', name: t('house.doorPeople'), hint: people.value },
  { id: 'accounts' as const, icon: 'lock', name: t('house.pageAccounts'), hint: accounts.value, attention: store.accounts.some(a => a.state !== 'on') },
  /* The door that answers "what have I actually got, and how do I get rid of one of them". It sits
     between Accounts and Add on purpose: those two are where things come from, and this is the
     other end of the same life. design/forget/ThingsDoor.dc.html. */
  { id: 'things' as const, icon: 'home', name: t('house.pageThings'), hint: things.value },
  /* THE HOUSE'S 3D PRINTERS, beside Add because that is where they come from (design/printers/AddAnswers).
     Only while there is one: it is where a printer with no print and no room lives, and where one is
     forgotten. A printer that needs somebody lights it, the way an account that does lights Accounts. */
  ...(printers.value.length ? [{ id: 'printers' as const, icon: 'printer', name: t('house.pagePrinters'), hint: printersHint.value, attention: printers.value.some(p => p.state === 'needs_you' || p.state === 'problem') }] : []),
  { id: 'share' as const, icon: 'share', name: t('house.pageShare'), hint: share.value },
  { id: 'hub' as const, icon: 'home', name: t('house.pageHub'), hint: hub.value, attention: ready.value },
  /* Always here, unlike Needs a look: this is a place somebody goes to look something up, not a
     fault that should appear only when there is one. */
  { id: 'happened' as const, icon: 'clock', name: t('house.pageHappened'), hint: happened.value },
  ...(store.status?.setup_done ? [{ id: 'code' as const, icon: 'lock', name: t('house.pageCode'), hint: code.value, attention: !locked.value }] : []),
  ...(power.value ? [{ id: 'power' as const, icon: 'sun', name: t('house.doorPower'), hint: power.value, attention: store.power?.grid_up === false }] : []),
  /* only while there is something behind it. A door that is always there saying "nothing is wrong"
     teaches a person to stop reading it, which is the opposite of what a fault list is for. */
  ...(store.notes.length ? [{ id: 'notes' as const, icon: 'sparkle', name: t('house.pageNotes'), hint: notes.value, attention: true }] : []),
  /* Last, and only where the brain says so: on a hub that is not on releases, or one somebody tapped the
     version on seven times (design/developer/, B). Nothing on it is needed to run a house. */
  ...(store.developer?.shown ? [{ id: 'developer' as const, icon: 'code', name: t('house.pageDeveloper'), hint: sshHint(store.developer) }] : []),
])

const groups = computed(() => grouped(doors.value, onScreen))
/* What needs somebody, said once and first: the doors that are asking, in the words of the thing to do. Once:
   a passcode Finish setting up is already asking for is not asked for again under it. */
const needs = computed(() => doors.value.filter(d => d.attention && !(d.id === 'code' && steps.value.some(s => s.id === 'passcode' && !s.done))).map(d =>
  d.id === 'code' ? { ...d, name: t('house.needCode'), hint: t('house.needCodeHint') } : d))
type Door = (typeof doors.value)[number]
function open(d: Door) { if (d.id === 'power') openPower(); else go(d.id) }

/* the front page: the house at a glance, and the one line for the curious */
const homeLine = computed(() => {
  const p = store.presence?.people ?? [], home = p.filter(x => x.home === true).map(x => x.name)
  if (!p.length) return ''
  if (!home.length) return t('house.nobodyHome')
  if (home.length === p.length) return t('house.everyoneHome')
  return home.length === 1 ? t('house.oneHome', { name: home[0] }) : t('house.someHome', { names: home.slice(0, -1).join(', '), last: home[home.length - 1] })
})

function go(id: PageId) { store.sheet = id }
function close() { store.sheet = null }
function key(e: KeyboardEvent) { if (e.key === 'Escape') close() }
onMounted(() => { window.addEventListener('keydown', key); loadSignals(); if (onScreen) askScreen() })
onUnmounted(() => window.removeEventListener('keydown', key))
</script>

<template>
  <div class="house" :class="{ 'at-doors': page === 'house', docked, 'swiping-back': swipe.way?.behind === 'doors' }" :style="swipe.way?.behind === 'doors' ? { '--swipe-dx': `${swipe.dx}px` } : undefined" role="dialog" :aria-label="t('house.title')">
    <div class="house-veil" @click="close"></div>
    <div class="house-panel">
      <aside class="house-doors">
        <div class="house-doors-head">
          <span class="house-doors-title display">{{ t('house.title') }}</span>
          <button class="round house-close" @click="close" :aria-label="t('common.close')"><Icon name="close" :size="20" /></button>
        </div>
        <section class="finish" v-if="left" :aria-label="t('house.finishSettingUp')">
          <div class="finish-head"><span class="finish-title">{{ t('house.finishSettingUp') }}</span><span class="finish-count">{{ t('house.finishCount', { done: steps.length - left, total: steps.length }) }}</span></div>
          <div class="finish-bar"><i :style="{ width: `${100 * (steps.length - left) / steps.length}%` }"></i></div>
          <template v-for="s in steps" :key="s.id">
            <button v-if="!s.done" class="finish-step" @click="step(s)">
              <Icon :name="s.id === 'passcode' ? 'lock' : s.id === 'location' ? 'pin' : 'phone'" :size="18" /><span>{{ s.title }}</span><Icon name="chevron" :size="16" />
            </button>
            <span v-else class="finish-step done"><Icon name="check" :size="18" /><span>{{ s.title }}</span></span>
            <div class="finish-phone" v-if="s.id === 'home-screen' && phoneSteps">
              <PhoneSteps />
              <button class="button small ghost" @click="homeScreenDone">{{ t('house.homeScreenDone') }}</button>
            </div>
          </template>
        </section>
        <button v-if="toApp" class="door to-app" @click="toTheApp">
          <span class="door-icon"><Icon name="home" :size="18" /></span>
          <span class="door-text"><span class="door-name">{{ t('house.toApp') }}</span><span class="door-hint">{{ t('house.toAppHint') }}</span></span>
          <Icon name="chevron" :size="16" />
        </button>
        <div class="house-needs" v-if="narrow && needs.length" :aria-label="t('house.needsYou')">
          <button v-for="d in needs" :key="d.id" class="house-need" @click="open(d)">
            <span class="door-icon"><Icon :name="d.icon" :size="18" /></span>
            <span class="door-text"><span class="door-name">{{ d.name }}</span><span class="door-hint">{{ d.hint }}</span></span>
            <Icon name="chevron" :size="16" />
          </button>
        </div>
        <nav class="doors" :aria-label="t('house.pagesLabel')">
          <section v-for="g in groups" :key="g.name" class="door-group">
            <h3 class="door-group-name">{{ g.name }}</h3>
            <button v-for="d in g.doors" :key="d.id" class="door" :class="{ on: lit === d.id, attention: d.attention }" @click="open(d)">
              <span class="door-icon"><Icon :name="d.icon" :size="18" /></span>
              <span class="door-text"><span class="door-name">{{ d.name }}</span><span class="door-hint">{{ d.hint }}</span></span>
              <Icon name="back" :size="16" class="flip" />
            </button>
          </section>
        </nav>
        <p class="house-foot"><span class="link" :class="linkNow().cls">{{ linkNow().word }}</span></p>
      </aside>

      <section class="house-main" ref="main">
        <header class="house-head">
          <button v-if="!column" class="round house-back" @click="go('house')" :aria-label="t('house.backLabel')"><Icon name="back" :size="20" /></button>
          <h2 class="display">{{ title }}</h2>
          <button class="round house-close" @click="close" :aria-label="t('common.close')"><Icon name="close" :size="20" /></button>
        </header>
        <Transition name="view" mode="out-in">
          <div class="house-page" :key="page">
            <div class="page" v-if="page === 'house'">
              <div class="house-needs" v-if="!narrow && needs.length" :aria-label="t('house.needsYou')">
                <button v-for="d in needs" :key="d.id" class="house-need" @click="open(d)">
                  <span class="door-icon"><Icon :name="d.icon" :size="18" /></span>
                  <span class="door-text"><span class="door-name">{{ d.name }}</span><span class="door-hint">{{ d.hint }}</span></span>
                  <Icon name="chevron" :size="16" />
                </button>
              </div>
              <p class="page-lede">{{ t('house.lede') }}</p>
              <ul class="hub-rows">
                <li><span class="hub-k">{{ t('house.homeRow') }}</span><span class="hub-v">{{ store.ambient.location?.name ?? t('house.noLocation') }}<span class="hub-sub" v-if="homeLine"> · {{ homeLine }}</span></span><button class="button small ghost" @click="go(store.ambient.location ? 'people' : 'location')">{{ store.ambient.location ? t('house.peopleButton') : t('house.setIt') }}</button></li>
                <li><span class="hub-k">{{ t('house.softwareRow') }}</span><span class="hub-v">{{ version }}<span class="hub-sub" v-if="ready"> · {{ t('house.updateReady') }}</span></span><button class="button small" :class="{ ghost: !ready }" @click="go('hub')">{{ ready ? t('house.updateButton') : t('house.hubButton') }}</button></li>
                <li><span class="hub-k">{{ t('house.passcodeRow') }}</span><span class="hub-v">{{ locked ? t('house.passcodeIsSet') : t('house.passcodeNotSet') }}</span><button class="button small" :class="{ ghost: locked }" v-if="store.status?.setup_done" @click="go('code')">{{ locked ? t('house.changeIt') : t('house.setPasscode') }}</button><span v-else></span></li>
              </ul>
              <AdvancedLink />
            </div>
            <component v-else :is="PAGE[page]" :resume="resume" :class="'page-' + page" />
          </div>
        </Transition>
      </section>
    </div>
  </div>
</template>
