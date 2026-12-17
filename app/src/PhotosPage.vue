<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * Photos (design/tv-photos/PageA, decided 20 November 2026 with C; design/which-tv/, C's screens). Add photos opens
 * the phone's own picker; each one is redrawn here and sent in turn, the grid filling as they land. Anyone in the
 * house can take any photo off, from the sheet a tap opens, which says when it was taken and whose phone it came from.
 * Above the grid, every screen the house has and a switch for whether it shows them at rest: a TV starts on.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { addCountdown, getArt, getBoard, getPhotosPage, leaveMorning, leaveNote, photoUrl, removePhoto, sendPhoto, showOnScreen, takeDown, type BoardNote, type Countdown, type ArtState, type MorningLine, type ShownScreen } from './api'
import { artLines, countLine, morningFor, noteLine, prepare, screenLines, sentLine, untilFor, yearly, type Until } from './photos'
import { countWords } from './restTv'
import { photoLine, type Photo } from './restTv'
import { locale } from './lang'
import { notify } from './store'
import Icon from './Icon.vue'
import { t } from './words'

const photos = ref<Photo[]>([])
const screens = ref<ShownScreen[]>([])
const switching = ref('')
const screen = ref<ShownScreen | null>(null)   // the screen whose own page is open (design/tv-moments/ScreenA)
/* Notes and countdowns (design/tv-moments/WriteEvery). One taken down keeps its row, saying so, with Put it back, until
   the page is left: nothing vanishes under the finger that touched it. */
const notes = ref<BoardNote[]>([])
const counts = ref<Countdown[]>([])
const gone = ref<Record<string, BoardNote | Countdown | MorningLine>>({})
const writing = ref<'note' | 'count' | 'morning' | null>(null)
const text = ref(''), until = ref<Until>('tonight'), what = ref(''), day = ref(''), dawn = ref('')
const mornings = ref<MorningLine[]>([])
const saving = ref(false)
async function loadBoard() { try { const b = await getBoard(); notes.value = b.notes; counts.value = b.countdowns; mornings.value = b.mornings ?? [] } catch { /* an older hub */ } }
async function write() {
  if (saving.value) return
  saving.value = true
  try {
    if (writing.value === 'note') { await leaveNote(text.value, untilFor(until.value)); notify(t('notes.noteSent')); text.value = '' }
    else if (writing.value === 'count') { await addCountdown(what.value, day.value); notify(t('notes.countSent')); what.value = ''; day.value = '' }
    else { await leaveMorning(dawn.value, morningFor()); notify(t('notes.morningSent')); dawn.value = '' }
    writing.value = null
    await loadBoard()
  } catch (e: any) { notify(e.message, 'error') }
  saving.value = false
}
async function down(item: BoardNote | Countdown | MorningLine) {
  try { await takeDown(item.id); gone.value = { ...gone.value, [item.id]: item } } catch (e: any) { notify(e.message, 'error') }
}
async function putBack(item: BoardNote | Countdown | MorningLine) {
  try {
    if ('day' in item) await leaveMorning(item.text, item.day)
    else if ('text' in item) await leaveNote(item.text, item.until && item.until > Date.now() / 1000 ? item.until : null)
    else await addCountdown(item.what, item.date)
    const { [item.id]: _, ...rest } = gone.value; gone.value = rest
    await loadBoard()
  } catch (e: any) { notify(e.message, 'error') }
}
const shownNotes = computed(() => [...notes.value.filter(n => !gone.value[n.id]), ...Object.values(gone.value).filter((x): x is BoardNote => 'until' in x)])
const shownMornings = computed(() => [...mornings.value.filter(m => !gone.value[m.id]), ...Object.values(gone.value).filter((x): x is MorningLine => 'day' in x)])
const shownCounts = computed(() => [...counts.value.filter(c => !gone.value[c.id]), ...Object.values(gone.value).filter((x): x is Countdown => 'what' in x)])
const loaded = ref(false)
const sending = ref<{ done: number; of: number } | null>(null)
const open = ref<Photo | null>(null)
const removing = ref(false)
const picker = ref<HTMLInputElement | null>(null)

/* Paintings (design/tv-art/PhoneEvery): the switch is there only on a hub whose code has a set to download. */
const art = ref<ArtState | null>(null)
async function loadArt() { try { art.value = await getArt() } catch { /* an older hub has no paintings */ } }
const artWanted = computed(() => screens.value.some(s => s.art === true || s.shows === 'art'))
const artSaid = computed(() => art.value && art.value.of ? artLines(art.value, artWanted.value) : null)
let artPoll: number | undefined
watch(() => art.value?.getting, getting => { clearTimeout(artPoll); if (getting) artPoll = window.setTimeout(loadArt, 3000) })
onUnmounted(() => clearTimeout(artPoll))

onMounted(async () => {
  try { const p = await getPhotosPage(); photos.value = p.photos; screens.value = p.screens ?? [] } catch (e: any) { notify(e.message, 'error') }
  loadBoard()
  loadArt()
  loaded.value = true
})

const counted = computed(() => countLine(photos.value))

async function picked(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  if (!files.length || sending.value) return
  sending.value = { done: 0, of: files.length }
  let failed = 0
  for (const f of files) {
    try { photos.value = [await sendPhoto(await prepare(f)), ...photos.value] }
    catch (e: any) { failed++; if (failed === 1) notify(e.message, 'error') }
    sending.value = { done: sending.value.done + 1, of: files.length }
  }
  sending.value = null
  if (!failed) notify(files.length === 1 ? t('photos.sentOne') : t('photos.sentMany', { n: files.length }))
}

/* The day's cards each screen may show between its photos (design/tv-moments/ScreenA); jokes and quotes start off. */
const FUN = [
  { key: 'today', name: t('photos.funToday'), sub: t('photos.funTodaySub'), on: true },
  { key: 'facts', name: t('photos.funFacts'), sub: t('photos.funFactsSub'), on: true },
  { key: 'jokes', name: t('photos.funJokes'), sub: t('photos.funJokesSub'), on: false },
  { key: 'quotes', name: t('photos.funQuotes'), sub: t('photos.funQuotesSub'), on: false },
] as const
const funOn = (s: ShownScreen, k: (typeof FUN)[number]['key'], start: boolean) => (s[k] ?? start) === true
async function setScreen(s: ShownScreen, set: { on?: boolean; play?: 'each' | 'days'; shows?: 'photos' | 'board' | 'art'; notes?: boolean; lines?: boolean; today?: boolean; facts?: boolean; jokes?: boolean; quotes?: boolean; art?: boolean }) {
  if (switching.value) return
  switching.value = s.id
  try {
    const now = await showOnScreen(s.id, set)
    screens.value = screens.value.map(x => x.id === s.id ? { ...x, ...now } : x)
    if (screen.value?.id === s.id) screen.value = screens.value.find(x => x.id === s.id) ?? null
    if ('art' in set || set.shows) window.setTimeout(loadArt, 500)
  } catch (e: any) { notify(e.message, 'error') }
  switching.value = ''
}

async function takeOff(p: Photo) {
  if (removing.value) return
  removing.value = true
  try { await removePhoto(p.id); photos.value = photos.value.filter(x => x.id !== p.id); open.value = null }
  catch (e: any) { notify(e.message, 'error') }
  removing.value = false
}
</script>

<template>
  <div class="page photos-page" v-if="screen">
    <button class="linkish photos-back" @click="screen = null"><Icon name="back" :size="16" />{{ t('photos.screensHead') }}</button>
    <h2 class="photos-screen-title">{{ screenLines(screen).name }}</h2>
    <p class="page-lede">{{ t('photos.screenLede') }}</p>
    <ul class="photos-screens">
      <li class="photos-play-row">
        <span class="photos-screen-text"><b>{{ t('photos.whatItShows') }}</b><span>{{ screen.shows === 'art' ? t('photos.whatArtLine') : t('photos.whatBoardLine') }}</span></span>
        <span class="photos-play">
          <button class="button small" :class="{ ghost: screen.shows === 'board' || screen.shows === 'art' }" @click="setScreen(screen, { shows: 'photos' })">{{ t('photos.showPhotos') }}</button>
          <button class="button small" :class="{ ghost: screen.shows !== 'board' }" @click="setScreen(screen, { shows: 'board' })">{{ t('photos.showBoard') }}</button>
          <button class="button small" v-if="artSaid" :class="{ ghost: screen.shows !== 'art' }" @click="setScreen(screen, { shows: 'art' })">{{ t('photos.showArt') }}</button>
        </span>
      </li>
      <li v-if="screen.shows !== 'art'">
        <span class="photos-screen-text"><b>{{ t('photos.showPhotos') }}</b><span>{{ counted.count }}, {{ counted.from }}</span></span>
        <button class="photos-switch" role="switch" :aria-checked="screen.photos" :aria-label="t('photos.showPhotos')" :class="{ on: screen.photos, busy: switching === screen.id }" @click="setScreen(screen, { on: !screen.photos })"></button>
      </li>
      <li class="photos-play-row" v-if="screen.photos && screen.shows !== 'art'">
        <span class="photos-screen-text"><b>{{ t('photos.howTheyPlay') }}</b><span>{{ t('photos.howTheyPlayLine') }}</span></span>
        <span class="photos-play">
          <button class="button small" :class="{ ghost: screen.play !== 'each' }" @click="setScreen(screen, { play: 'each' })">{{ t('photos.playEach') }}</button>
          <button class="button small" :class="{ ghost: (screen.play ?? 'days') !== 'days' }" @click="setScreen(screen, { play: 'days' })">{{ t('photos.playDays') }}</button>
        </span>
      </li>
      <li v-if="screen.shows !== 'board' && screen.shows !== 'art'">
        <span class="photos-screen-text"><b>{{ t('notes.boardHead') }}</b><span>{{ t('notes.boardSwitchSub') }}</span></span>
        <button class="photos-switch" role="switch" :aria-checked="screen.notes !== false" :aria-label="t('notes.boardHead')" :class="{ on: screen.notes !== false, busy: switching === screen.id }" @click="setScreen(screen, { notes: screen.notes === false })"></button>
      </li>
      <template v-if="screen.shows !== 'board' && screen.shows !== 'art'">
        <li v-for="f in FUN" :key="f.key">
          <span class="photos-screen-text"><b>{{ f.name }}</b><span>{{ f.sub }}</span></span>
          <button class="photos-switch" role="switch" :aria-checked="funOn(screen, f.key, f.on)" :aria-label="f.name" :class="{ on: funOn(screen, f.key, f.on), busy: switching === screen.id }" @click="setScreen(screen, { [f.key]: !funOn(screen, f.key, f.on) })"></button>
        </li>
        <li v-if="artSaid">
          <span class="photos-screen-text"><b>{{ t('photos.showArt') }}</b><span>{{ artSaid.sub }}</span></span>
          <button class="photos-switch" role="switch" :aria-checked="screen.art === true" :aria-label="t('photos.showArt')" :class="{ on: screen.art === true, busy: switching === screen.id }" @click="setScreen(screen, { art: screen.art !== true })"></button>
        </li>
      </template>
      <li>
        <span class="photos-screen-text"><b>{{ t('photos.dayLine') }}</b><span>{{ t('photos.dayLineSub') }}</span></span>
        <button class="photos-switch" role="switch" :aria-checked="screen.lines !== false" :aria-label="t('photos.dayLine')" :class="{ on: screen.lines !== false, busy: switching === screen.id }" @click="setScreen(screen, { lines: screen.lines === false })"></button>
      </li>
    </ul>
    <p class="photos-foot photos-left photos-art-foot" v-if="artSaid">{{ artSaid.foot }}</p>
  </div>
  <div class="page photos-page" v-else-if="writing">
    <button class="linkish photos-back" @click="writing = null"><Icon name="back" :size="16" />{{ t('photos.screensHead') }}</button>
    <span class="photos-play photos-tabs">
      <button class="button small" :class="{ ghost: writing !== 'note' }" @click="writing = 'note'">{{ t('notes.tabNote') }}</button>
      <button class="button small" :class="{ ghost: writing !== 'count' }" @click="writing = 'count'">{{ t('notes.tabCount') }}</button>
      <button class="button small" :class="{ ghost: writing !== 'morning' }" @click="writing = 'morning'">{{ t('notes.morning') }}</button>
    </span>
    <template v-if="writing === 'note'">
      <h2 class="photos-screen-title">{{ t('notes.leaveNote') }}</h2>
      <label class="photos-label" for="note-text">{{ t('notes.whatItSays') }}</label>
      <textarea id="note-text" v-model="text" class="photos-field" maxlength="120" rows="3" :placeholder="t('notes.notePlaceholder')"></textarea>
      <span class="photos-label">{{ t('notes.shownUntil') }}</span>
      <span class="photos-play">
        <button class="button small" :class="{ ghost: until !== 'tonight' }" @click="until = 'tonight'">{{ t('notes.tonight') }}</button>
        <button class="button small" :class="{ ghost: until !== 'tomorrow' }" @click="until = 'tomorrow'">{{ t('notes.tomorrow') }}</button>
        <button class="button small" :class="{ ghost: until !== 'down' }" @click="until = 'down'">{{ t('notes.untilTaken') }}</button>
      </span>
      <button class="button photos-add photos-go" :class="{ busy: saving }" :disabled="!text.trim()" @click="write">{{ t('notes.putOnScreens') }}</button>
    </template>
    <template v-else-if="writing === 'morning'">
      <h2 class="photos-screen-title">{{ t('notes.morningHead') }}</h2>
      <label class="photos-label" for="morning-text">{{ t('notes.whatItSays') }}</label>
      <textarea id="morning-text" v-model="dawn" class="photos-field" maxlength="90" rows="3" :placeholder="t('notes.morningPlaceholder')"></textarea>
      <p class="photos-foot photos-left">{{ t('notes.morningFoot') }}</p>
      <button class="button photos-add photos-go" :class="{ busy: saving }" :disabled="!dawn.trim()" @click="write">{{ t('notes.leaveForMorning') }}</button>
    </template>
    <template v-else>
      <h2 class="photos-screen-title">{{ t('notes.countHead') }}</h2>
      <label class="photos-label" for="count-what">{{ t('notes.countWhat') }}</label>
      <input id="count-what" v-model="what" class="photos-field" maxlength="40" :placeholder="t('notes.countPlaceholder')" />
      <label class="photos-label" for="count-day">{{ t('notes.countWhen') }}</label>
      <input id="count-day" v-model="day" class="photos-field" type="date" />
      <p class="photos-foot photos-left" v-if="what && yearly(what)">{{ /anniversary/i.test(what) ? t('notes.yearlyAnniversary') : t('notes.yearlyBirthday') }}</p>
      <button class="button photos-add photos-go" :class="{ busy: saving }" :disabled="!what.trim() || !day" @click="write">{{ t('notes.addTheCountdown') }}</button>
    </template>
  </div>
  <div class="page photos-page" v-else>
    <p class="page-lede">{{ t('photos.lede') }}</p>
    <input ref="picker" class="photos-input" type="file" accept="image/*" multiple @change="picked" />
    <button class="button photos-add" :class="{ ghost: !!sending }" :disabled="!!sending" @click="picker?.click()">
      <template v-if="sending">{{ t('photos.sending', { done: sending.done + 1, of: sending.of }) }}</template>
      <template v-else><Icon name="plus" :size="18" />{{ t('photos.add') }}</template>
    </button>
    <template v-if="screens.length">
      <div class="photos-count photos-on-head"><b>{{ t('photos.screensHead') }}</b><span>{{ t('photos.screensHeadSub') }}</span></div>
      <ul class="photos-screens">
        <li v-for="s in screens" :key="s.id">
          <button class="photos-screen-open" @click="screen = s">
            <Icon :name="s.tv ? 'tv' : 'phone'" :size="20" />
            <span class="photos-screen-text"><b>{{ screenLines(s).name }}</b><span>{{ screenLines(s).sub }}</span></span>
            <Icon name="chevron" :size="16" />
          </button>
        </li>
      </ul>
    </template>
    <div class="photos-count photos-on-head"><b>{{ t('notes.boardHead') }}</b><span>{{ t('notes.boardHeadSub') }}</span></div>
    <ul class="photos-screens" v-if="shownNotes.length || shownCounts.length || shownMornings.length">
      <li v-for="n in shownNotes" :key="n.id" :class="{ 'photos-gone': !!gone[n.id] }">
        <span class="photos-screen-text"><b>{{ n.text }}</b><span>{{ gone[n.id] ? t('notes.takenDown') : noteLine(n.until, n.by) }}</span></span>
        <button class="button small ghost" @click="gone[n.id] ? putBack(n) : down(n)">{{ gone[n.id] ? t('notes.putBack') : t('notes.takeDown') }}</button>
      </li>
      <li v-for="m in shownMornings" :key="m.id" :class="{ 'photos-gone': !!gone[m.id] }">
        <span class="photos-screen-text"><b>{{ m.text }}</b><span>{{ gone[m.id] ? t('notes.takenDown') : m.by ? t('notes.morningBy', { by: m.by }) : t('notes.morning') }}</span></span>
        <button class="button small ghost" @click="gone[m.id] ? putBack(m) : down(m)">{{ gone[m.id] ? t('notes.putBack') : t('notes.takeDown') }}</button>
      </li>
      <li v-for="c in shownCounts" :key="c.id" :class="{ 'photos-gone': !!gone[c.id] }">
        <span class="photos-screen-text"><b>{{ c.what }}</b><span>{{ gone[c.id] ? t('notes.removed') : (countWords(c, new Date()).big === 'Today' ? t('notes.countToday') : t('notes.countIn', { n: countWords(c, new Date()).big })) + (c.yearly && !gone[c.id] ? ' · ' + t('notes.everyYear') : '') }}</span></span>
        <button class="button small ghost" @click="gone[c.id] ? putBack(c) : down(c)">{{ gone[c.id] ? t('notes.putBack') : t('common.remove') }}</button>
      </li>
    </ul>
    <span class="photos-play photos-write">
      <button class="button small" @click="writing = 'note'"><Icon name="edit" :size="16" />{{ t('notes.leaveNote') }}</button>
      <button class="button small" @click="writing = 'count'"><Icon name="clock" :size="16" />{{ t('notes.addCountdown') }}</button>
    </span>
    <button class="linkish photos-morning-link" @click="writing = 'morning'"><Icon name="moon" :size="16" />{{ t('notes.leaveMorning') }}</button>
    <template v-if="photos.length">
      <div class="photos-count"><b>{{ counted.count }}</b><span>{{ counted.from }}</span></div>
      <div class="photos-grid">
        <button v-for="p in photos" :key="p.id" class="photos-cell" :aria-label="photoLine(p, locale())" @click="open = p">
          <img :src="photoUrl(p.id)" alt="" loading="lazy" />
        </button>
      </div>
    </template>
    <p class="empty" v-else-if="loaded">{{ t('photos.empty') }}</p>

    <div class="photos-scrim" v-if="open" @click="open = null"></div>
    <div class="photos-sheet" v-if="open" role="dialog" :aria-label="photoLine(open, locale())">
      <div class="photos-sheet-head">
        <img :src="photoUrl(open.id)" alt="" />
        <div><b>{{ photoLine({ ...open, by: null }, locale()) }}</b><span>{{ sentLine(open, new Date(), locale()) }}</span></div>
      </div>
      <button class="button ghost warn photos-off" :class="{ busy: removing }" @click="takeOff(open)">{{ t('photos.takeOff') }}</button>
      <p class="photos-foot">{{ t('photos.takeOffFoot') }}</p>
    </div>
  </div>
</template>
