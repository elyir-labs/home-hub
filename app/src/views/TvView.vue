<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* The house on a TV, from the sofa (design/living-room/RowsB). It opens on the room the TV is in, because
   that is where whoever holds the remote is, and reads down in rows: this room's things, its scenes, the
   other rooms, the cameras. Up and Down move between rows, and the lit row rides to the top while the
   ones above slide away. Drawn at the TV's 1920x1080 and scaled to whatever the TV says it is.

   With a streaming box beside the TV, a Watch row comes above the room (design/tv-box/, A): what the box last had on,
   then its apps. OK on one opens it on the box and switches the TV over, after two seconds that say how to come back:
   a colored button on the TV's remote where this screen hears one meant for the box, Input otherwise, and the box going
   to sleep always (coming back: B, falling back to A). Back, the app is still lit and says Just now. */
import { computed, nextTick, onMounted, onUnmounted, ref, watch, watchEffect } from 'vue'
import type { Device, Room } from '../api'
import { activity, capsOf, done, iconFor, keepDone, shortName, perform, roomActive, runScene, scenesFor, store, type Scene } from '../store'
import { levelOf } from '../levels'
import { appsOf, appTint, boxAsleep, boxIn, HANDOVER_MS, wayBack, camerasIn, COLOR_OF, hintFor, hintParts, keySender, lastOn, leadsOf, light, lit, louder, musicIn, okOf, passTo, playPause, speakersOf, stateOf, thingsIn } from '../tv'
import { showOnTv, tvShowing } from '../thisScreen'
import { getGlow, imageUrl, pressKey } from '../api'
import { locale } from '../lang'
import Icon from '../Icon.vue'
import { t } from '../words'

const props = defineProps<{ rooms: Room[]; here: Room | null; now: Date; home: string | null }>()
const emit = defineEmits<{ open: [id: string | null] }>()

const scale = ref(1)
const fit = () => (scale.value = Math.min(innerWidth / 1920, innerHeight / 1080))

/* What plays here leads the room as a row of its own (design/tv-music/, A); its speakers leave the room's row for it. */
const music = computed(() => musicIn(props.here))
const speakers = computed(() => music.value && props.here ? speakersOf(music.value, props.here) : [])
const box = computed(() => boxIn(props.here))
const things = computed(() => props.here ? thingsIn(props.here).filter(d => !speakers.value.includes(d) && d !== box.value) : [])
const leads = computed(() => leadsOf(props.here))
const lead = computed(() => leads.value.length)
const playedOn = computed(() => {
  const names = speakers.value.map(d => shortName(d, props.here!))
  const vol = music.value?.attrs.volume_level
  return `${names.length > 1 ? t('tv.listAnd', { list: names.slice(0, -1).join(', '), last: names[names.length - 1] }) : names[0] ?? ''}${vol != null ? ` · ${Math.round(Number(vol) * 100)}%` : ''}`
})
const elsewhere = computed(() => {
  const mates = ((music.value?.attrs.together as string[] | undefined) ?? []).map(id => props.rooms.find(r => r.id !== props.here?.id && r.devices.some(d => d.id === id))).filter(Boolean)
  const names = [...new Set(mates.map(r => r!.name))]
  return names.length ? t('tv.alsoIn', { rooms: names.join(', ') }) : t('tv.onlyHere')
})
function volume(e: Event) { if (music.value && props.here && louder(music.value, props.here, (e as CustomEvent<1 | -1>).detail)) e.preventDefault() }
const pickMusic = () => { if (props.here) store.musicPane = props.here.id }

const apps = computed(() => box.value ? appsOf(box.value) : { shown: [], more: [] })
const allApps = ref(false)
const shownApps = computed(() => allApps.value ? [...apps.value.shown, ...apps.value.more] : apps.value.shown)
const last = computed(() => box.value ? lastOn(box.value) : null)
const justLeft = (app: string) => !!box.value && !!done[`app:${box.value.id}:${app}`]
const appLine = (app: string) => justLeft(app) ? t('tv.justNow') : last.value?.app === app && last.value.title !== app ? last.value.title : ''
function showAll() {
  const first = apps.value.more[0]
  allApps.value = true
  if (first) nextTick(() => light(rowsEl.value?.querySelector<HTMLElement>(`[data-app="${CSS.escape(first)}"]`) ?? null))
}
/* Sent to the box. The TV comes back when the box goes to sleep, or is found showing the house again: a colored button
   (startup/cec-watch.py switches it) or Input on the TV's remote, or Home or a colored button on a remote plugged into
   the hub. While the box has the TV, that remote works the box. */
let sent: { id: string; app: string | null; awake: boolean; away: boolean } | null = null
let asking: number | undefined
const onBox = ref(false)
const sendKey = keySender(k => box.value?.attrs.keys ? pressKey(box.value.id, k) : Promise.resolve())
watchEffect(() => { passTo.value = onBox.value ? { key: sendKey, back: () => cameBack(true) } : null })
const colors = ref(false)
const handover = ref<{ app: string; tint: string } | null>(null)
async function watchOn(app: string | null) {
  const b = box.value; if (!b || handover.value) return
  sent = { id: b.id, app, awake: !boxAsleep(b), away: false }
  colors.value = (await tvShowing())?.colors ?? false
  handover.value = { app: app ?? shortName(b, props.here), tint: appTint(app ?? b.name) }
  const opening = app ? perform(b, 'app', { source: app }) : perform(b, 'on')
  await Promise.all([opening, new Promise(r => setTimeout(r, HANDOVER_MS))])
  handover.value = null
  if (!sent) return     // it came back while it was opening
  onBox.value = true
  showOnTv('box')
  follow()
}
function follow() {
  clearInterval(asking)
  asking = window.setInterval(async () => {
    const t = await tvShowing()
    if (!sent || !t?.showing) return
    if (t.showing === 'elsewhere') sent.away = true
    else if (sent.away) cameBack(false)
  }, 2000)
}
function cameBack(switchTv: boolean) {
  const b = box.value, s = sent
  sent = null
  onBox.value = false
  clearInterval(asking)
  if (switchTv) showOnTv('house')
  if (!b || !s?.app) return
  keepDone(`app:${b.id}:${s.app}`, t('tv.justNow'))
  nextTick(() => light(rowsEl.value?.querySelector<HTMLElement>(`[data-app="${CSS.escape(s.app!)}"]`) ?? null))
}
const backToLast = () => watchOn(last.value?.app && box.value?.attrs.apps?.includes(last.value.app) ? last.value.app : null)
watch(() => box.value?.state, (now, was) => {
  const b = box.value
  if (!sent && b && was && now && boxAsleep({ ...b, state: was }) && !boxAsleep(b)) setTimeout(adopt, 3000)
  if (!sent || !b || b.id !== sent.id) return
  if (!boxAsleep(b)) sent.awake = true
  else if (sent.awake) cameBack(true)
})
/* An app opened from the wall or a phone (design/box-card/, B): the box switches the TV over as it wakes, and where it
   was already awake this screen does, and then brings the house back the same way as from its own Watch row. */
watch(() => [box.value?.id, box.value?.attrs.opened?.at] as const, ([id, at], [wasId]) => {
  const b = box.value
  if (!at || id !== wasId || !b || sent) return
  sent = { id: b.id, app: b.attrs.opened.app ?? null, awake: !boxAsleep(b), away: false }
  onBox.value = true
  showOnTv('box')
  follow()
})
/* The box woken by its own remote takes the TV over HDMI itself; where this screen hears that, it follows as if it
   had sent it, so a remote plugged into the hub works the box and Home comes back. Without HDMI it can't tell. */
async function adopt() {
  const b = box.value
  if (sent || !b || boxAsleep(b) || (await tvShowing())?.showing !== 'elsewhere' || sent) return
  sent = { id: b.id, app: null, awake: true, away: true }
  onBox.value = true
  follow()
}
onUnmounted(() => { clearInterval(asking); passTo.value = null })
const scenes = computed(() => props.here ? scenesFor(props.here) : [])
const others = computed(() => props.rooms.filter(r => r.id !== props.here?.id && r.id !== 'unassigned' && r.devices.length))
const cameras = computed(() => camerasIn(props.rooms))
const away = computed(() => !!props.here && !!props.home && props.here.id !== props.home)

const clock = computed(() => props.now.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }))
const day = computed(() => props.now.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }))
const who = computed(() => {
  const names = (store.presence?.people ?? []).filter(p => p.home).map(p => p.name)
  if (!names.length) return ''
  return t('tv.who', { n: names.length, names: names.length === 1 ? names[0] : t('tv.listAnd', { list: names.slice(0, -1).join(', '), last: names[names.length - 1] }) })
})

function ok(d: Device) {
  const o = okOf(d)
  if ('open' in o) { store.opened = d; return }
  perform(d, o.action, undefined, o.guess)
}
const more = (d: Device) => { store.opened = d }
const scene = (s: Scene) => props.here && runScene(props.here, s)
const watchCam = (d: Device) => { store.viewer = d }

const hint = computed(() => hintParts(lit.value?.dataset.hint ?? ''))
/* a strip in the TV's room that can follow the picture brings its setup to the house's row (design/tv-glow/, A) */
const glowable = ref(false)
watch(() => props.home, async (room) => { try { glowable.value = !!room && (await getGlow(room)).choices.some(c => c.reachable) } catch { glowable.value = false } }, { immediate: true })

/* The lit row rides at the top of the view; the rows above it slide away. */
const rowsEl = ref<HTMLElement | null>(null)
const ride = ref(0), rowAt = ref(0)
watch(lit, (e) => {
  const rows = rowsEl.value; if (!e || !rows || !rows.contains(e)) return
  const r = e.closest<HTMLElement>('.tv-row'); if (!r) return
  rowAt.value = [...rows.querySelectorAll('.tv-row')].indexOf(r)
  ride.value = r.offsetTop
  /* along a row, the lit card stays in view */
  const strip = r.querySelector<HTMLElement>('.tv-cards')
  if (strip) {
    const want = e.offsetLeft - 96, room = strip.scrollWidth - strip.clientWidth
    if (e.offsetLeft + e.offsetWidth > strip.scrollLeft + strip.clientWidth - 96 || e.offsetLeft < strip.scrollLeft + 96)
      strip.scrollTo({ left: Math.max(0, Math.min(room, want)), behavior: 'smooth' })
  }
})
/* Going to another room starts on its first thing, and coming back to this one does too. */
watch(() => props.here?.id, () => nextTick(() => { ride.value = 0; rowAt.value = 0; allApps.value = false; light(rowsEl.value?.querySelector<HTMLElement>('[data-tv-start]') ?? null) }))

onMounted(() => { fit(); window.addEventListener('resize', fit); light(rowsEl.value?.querySelector<HTMLElement>('[data-tv-start]') ?? null) })
onUnmounted(() => window.removeEventListener('resize', fit))
</script>

<template>
  <div class="tv-wrap">
    <div class="tv" :style="{ zoom: scale }" data-tv-own-scroll>
      <div class="tv-top">
        <div class="tv-clock">{{ clock }}<small>{{ day }}</small></div>
        <div class="tv-who" v-if="who"><span class="tv-dot"></span>{{ who }}</div>
      </div>
      <div class="tv-title" v-if="here">
        <h1>{{ here.name }}</h1>
        <p>{{ activity(here) }}</p>
      </div>
      <div class="tv-view" data-scrolled>
        <div class="tv-rows" ref="rowsEl" :style="{ transform: `translateY(${-ride}px)` }">
          <section class="tv-row tv-here" :class="{ gone: rowAt > 0 }" v-if="music">
            <h2>{{ t('tv.playingHere') }}</h2>
            <div class="tv-cards" data-scrolled>
              <button class="tv-card tv-now" data-tv data-tv-start :data-hint="`OK|${music.state === 'playing' ? t('tv.pause') : t('tv.play')};▲ ▼|${t('tv.louderQuieter')};~${t('tv.hold')} OK|${t('tv.somethingElse')}`"
                      :data-thing="music.id" @click="playPause(music, here!)" @tv-level="volume" @tv-hold="pickMusic">
                <span class="tv-art"><img v-if="music.attrs.entity_picture" :src="imageUrl(music.id)" alt="" /></span>
                <span class="tv-now-body">
                  <span><span class="tv-nm">{{ music.attrs.media_title || t('tv.music') }}</span><span class="tv-st">{{ music.state === 'paused' ? t('tv.paused') : music.attrs.media_artist || '' }}</span></span>
                  <span class="tv-now-where">{{ playedOn }}</span>
                </span>
              </button>
              <button class="tv-card tv-thing" data-tv :data-hint="`OK|${t('tv.skip')}`" @click="perform(music, 'next')">
                <span class="tv-ic"><Icon name="next" :size="26" /></span>
                <span><span class="tv-nm">{{ t('tv.next') }}</span><span class="tv-st">{{ t('tv.skip') }}</span></span>
              </button>
              <button class="tv-card tv-thing" data-tv :data-hint="`OK|${t('tv.chooseRoomsMusic')}`" @click="pickMusic">
                <span class="tv-ic"><Icon name="music" :size="26" /></span>
                <span><span class="tv-nm">{{ t('tv.otherRooms') }}</span><span class="tv-st">{{ elsewhere }}</span></span>
              </button>
            </div>
          </section>
          <section class="tv-row tv-watch" :class="{ 'tv-here': leads[0] === 'watch', gone: rowAt > leads.indexOf('watch') }" v-if="box">
            <h2>{{ t('tv.watchOn', { box: shortName(box, here) }) }}</h2>
            <div class="tv-cards" data-scrolled>
              <button v-if="last" class="tv-card tv-last" data-tv :data-tv-start="leads[0] === 'watch' ? '' : null" :data-hint="`OK|${t('tv.backTo', { title: last.title })}`" @click="backToLast">
                <span class="tv-still"><img v-if="box.state === 'playing' && box.attrs.entity_picture" :src="imageUrl(box.id)" alt="" /></span>
                <span class="tv-last-body">
                  <span><span class="tv-lbl">{{ last.label }}</span><span class="tv-nm">{{ last.title }}</span></span>
                  <span class="tv-last-where">{{ last.where }}</span>
                </span>
              </button>
              <button v-for="(a, i) in shownApps" :key="a" class="tv-card tv-app" :class="{ was: justLeft(a) }" data-tv :data-app="a"
                      :data-tv-start="!last && i === 0 && leads[0] === 'watch' ? '' : null" :data-hint="`OK|${t('tv.watchApp', { app: a })}`" :style="{ '--t': appTint(a) }" @click="watchOn(a)">
                <span><span class="tv-nm">{{ a }}</span><span class="tv-st">{{ appLine(a) || '\u00a0' }}</span></span>
              </button>
              <button v-if="apps.more.length && !allApps" class="tv-card tv-app tv-all" data-tv :data-hint="`OK|${t('tv.everyApp', { box: shortName(box, here) })}`" @click="showAll">
                <span class="tv-ic"><Icon name="grid" :size="26" /></span>
                <span><span class="tv-nm">{{ t('tv.allApps') }}</span><span class="tv-st">{{ t('tv.nMore', { n: apps.more.length }) }}</span></span>
              </button>
            </div>
          </section>
          <section class="tv-row" :class="{ 'tv-here': !lead, gone: rowAt > lead }" v-if="things.length">
            <h2>{{ t('tv.inThe', { room: here!.name.toLowerCase() }) }}</h2>
            <div class="tv-cards" data-scrolled>
              <button v-for="(d, i) in things" :key="d.id" class="tv-card tv-thing" :class="{ on: d.state === 'on' || d.state === 'playing' || d.state === 'open', dead: d.state === 'unavailable' }"
                      data-tv :data-tv-start="i === 0 && !lead ? '' : null" :data-hint="hintFor(d, false)" :data-thing="d.id"
                      :style="{ '--v': `${Math.round((levelOf(d) ?? 0) * 100)}%` }"
                      @click="ok(d)" @tv-hold="more(d)">
                <span class="tv-ic"><Icon :name="iconFor(d)" :size="26" /></span>
                <span><span class="tv-nm">{{ shortName(d, here) }}</span><span class="tv-st">{{ stateOf(d) }}</span></span>
                <span class="tv-bar" v-if="levelOf(d) != null"><i></i></span>
              </button>
            </div>
          </section>
          <section class="tv-row" :class="{ gone: rowAt > lead + 1 }" v-if="scenes.length">
            <h2>{{ t('tv.scenesHere') }}</h2>
            <div class="tv-cards" data-scrolled>
              <button v-for="(s, i) in scenes" :key="s.id" class="tv-card tv-scene" data-tv :data-tv-start="!lead && !things.length && i === 0 ? '' : null"
                      :data-hint="`OK|${t('tv.startScene', { scene: s.label })}`" @click="scene(s)">
                <span class="tv-ic"><Icon :name="s.icon" :size="26" /></span>
                <span><span class="tv-nm">{{ s.label }}</span><span class="tv-st">{{ s.hint(capsOf(here!.devices)) }}</span></span>
                <span class="tv-key" :class="COLOR_OF[s.id]" v-if="COLOR_OF[s.id]"></span>
              </button>
            </div>
          </section>
          <section class="tv-row" :class="{ gone: rowAt > lead + 2 }" v-if="others.length || away">
            <h2>{{ t('tv.otherRooms') }}</h2>
            <div class="tv-cards" data-scrolled>
              <button v-if="away" class="tv-card tv-room lit" data-tv :data-hint="`OK|${t('tv.backToTvRoom')}`" @click="emit('open', home)">
                <span class="tv-nm">{{ rooms.find(r => r.id === home)?.name }}</span><span class="tv-st">{{ t('tv.whereTheTvIs') }}</span>
              </button>
              <button v-for="r in others.filter(r => r.id !== home)" :key="r.id" class="tv-card tv-room" :class="{ lit: roomActive(r) }" data-tv
                      :data-hint="`OK|${t('tv.goTo', { room: r.name.toLowerCase() })}`" @click="emit('open', r.id)">
                <span class="tv-nm">{{ r.name }}</span><span class="tv-st">{{ activity(r) }}</span>
              </button>
            </div>
          </section>
          <section class="tv-row" :class="{ gone: rowAt > lead + 3 }" v-if="cameras.length">
            <h2>{{ t('tv.cameras') }}</h2>
            <div class="tv-cards" data-scrolled>
              <button v-for="c in cameras" :key="c.id" class="tv-card tv-cam" data-tv :data-hint="`OK|${t('tv.watchCamera', { camera: c.name.toLowerCase() })}`" @click="watchCam(c)">
                <span class="tv-ic"><Icon name="camera" :size="26" /></span>
                <span class="tv-nm">{{ c.name }}</span>
              </button>
            </div>
          </section>
          <section class="tv-row">
            <h2>{{ t('tv.thisHouse') }}</h2>
            <div class="tv-cards" data-scrolled>
              <button class="tv-card tv-scene" data-tv :data-hint="`OK|${t('tv.addHint')}`" @click="store.sheet = 'add'">
                <span class="tv-ic"><Icon name="plus" :size="26" /></span><span class="tv-nm">{{ t('tv.addToHouse') }}</span>
              </button>
              <button v-if="glowable" class="tv-card tv-scene" data-tv :data-hint="`OK|${t('tv.glowHint')}`" @click="store.glowSetup = true">
                <span class="tv-ic"><Icon name="light" :size="26" /></span><span class="tv-nm">{{ t('tv.glow') }}</span>
              </button>
              <button class="tv-card tv-scene" data-tv :data-hint="`OK|${t('tv.settingsHint')}`" @click="store.sheet = 'house'">
                <span class="tv-ic"><Icon name="menu" :size="26" /></span><span class="tv-nm">{{ t('tv.thisHouse') }}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
      <div class="tv-handover" v-if="handover" role="status" :style="{ '--t': handover.tint }">
        <span class="tv-handover-tile">{{ handover.app }}</span>
        <span>
          <b>{{ t('tv.opening', { app: handover.app, box: box ? shortName(box, here) : t('tv.tv') }) }}</b>
          <span class="tv-handover-way">{{ wayBack(colors, box ? shortName(box, here) : t('tv.box')) }}<template v-if="colors"> <i class="tv-key red"></i><i class="tv-key green"></i><i class="tv-key yellow"></i><i class="tv-key blue"></i></template></span>
        </span>
        <span class="tv-handover-bar" :style="{ animationDuration: `${HANDOVER_MS}ms` }"></span>
      </div>
      <div class="tv-hint" aria-live="polite" v-show="!handover">
        <span v-for="(h, i) in hint" :key="i">{{ h.before }}<kbd v-for="k in h.keys" :key="k">{{ k }}</kbd>{{ h.words }}</span>
        <span v-if="hint.length && away"><kbd>Back</kbd>{{ t('tv.backRoom', { room: rooms.find(r => r.id === home)?.name.toLowerCase() ?? '' }) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tv-wrap { position: fixed; inset: 0; z-index: 1; overflow: hidden; }
.tv { position: relative; width: 1920px; height: 1080px; color: var(--ink); --safe-x: 96px; --safe-y: 54px; }
.tv-top { position: absolute; left: var(--safe-x); right: var(--safe-x); top: var(--safe-y); display: flex; justify-content: space-between; align-items: baseline; }
.tv-clock { font-size: 40px; font-weight: 300; }
.tv-clock small { font-size: 22px; color: var(--ink-2); margin-left: 14px; }
.tv-who { font-size: 22px; color: var(--ink-2); display: flex; gap: 14px; align-items: center; }
.tv-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--live); }
.tv-title { position: absolute; left: var(--safe-x); top: 140px; }
.tv-title h1 { margin: 0; font-size: 76px; font-weight: 400; letter-spacing: -0.03em; line-height: 1; }
.tv-title p { margin: 12px 0 0; font-size: 26px; color: var(--ink-2); }
.tv-view { position: absolute; left: 0; right: 0; top: 300px; bottom: 120px; overflow: hidden;
  mask: linear-gradient(transparent, #000 34px, #000 calc(100% - 60px), transparent); }
.tv-rows { padding: 34px 0 0; transition: transform 0.28s cubic-bezier(0.2, 0.7, 0.2, 1); }
.tv-row { margin-bottom: 46px; transition: opacity 0.28s; }
.tv-row.gone { opacity: 0; }
.tv-row h2 { margin: 0 0 18px var(--safe-x); font-size: 20px; font-weight: 500; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); }
.tv-row.tv-here h2 { color: var(--lamp); }
/* room for the lit card's rim and lift, which a strip that scrolls would otherwise clip */
.tv-cards { display: flex; gap: 28px; overflow: hidden; padding: 16px var(--safe-x); margin: -16px 0; }
.tv-card { position: relative; flex: none; display: flex; text-align: left; font: inherit; color: inherit; cursor: pointer;
  border-radius: var(--r-lg); background: var(--surface); border: 1px solid var(--edge); overflow: hidden; backdrop-filter: blur(24px); }
.tv-nm { display: block; font-size: 28px; font-weight: 500; letter-spacing: -0.005em; }
/* a state line or a name wraps and the card grows with it, never "…" (design/polish/, Nothing cut off) */
.tv-st { display: block; font-size: 22px; color: var(--ink-2); margin-top: 4px; overflow-wrap: break-word; }
.tv-ic { width: 44px; height: 44px; border-radius: var(--r-sm); display: grid; place-items: center; background: rgba(255, 255, 255, 0.08); flex: none; }
.tv-now { width: 820px; height: 230px; padding: 24px; gap: 28px; align-items: stretch; }
.tv-art { width: 182px; height: 182px; flex: none; border-radius: 18px; overflow: hidden;
  background: radial-gradient(60% 60% at 30% 30%, rgba(var(--lamp-rgb), 0.55), transparent 70%), linear-gradient(160deg, #2a3142, #151a24); }
.tv-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tv-now-body { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; }
.tv-now .tv-nm { font-size: 34px; }
.tv-now .tv-st { font-size: 24px; }
.tv-now-where { font-size: 22px; color: var(--muted); }
.tv-last { width: 580px; height: 230px; }
.tv-still { width: 300px; height: 100%; flex: none; position: relative; overflow: hidden;
  background: radial-gradient(70% 90% at 25% 30%, rgba(var(--lamp-rgb), 0.5), transparent 70%), linear-gradient(160deg, #2a3142, #151a24); }
.tv-still img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tv-last-body { flex: 1; min-width: 0; padding: 24px; display: flex; flex-direction: column; justify-content: space-between; }
.tv-lbl { display: block; font-size: 18px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--lamp); }
.tv-last .tv-nm { font-size: 32px; }
.tv-last-where { font-size: 20px; color: var(--muted); }
.tv-app { width: 240px; min-height: 230px; padding: 24px; flex-direction: column; justify-content: flex-end;
  background: linear-gradient(160deg, rgba(var(--t), 0.55), rgba(var(--t), 0.16) 70%, var(--surface)); border-color: rgba(var(--t), 0.4); }
.tv-app .tv-nm { font-size: 30px; }
.tv-app .tv-st { font-size: 20px; }
.tv-app.was .tv-st { color: var(--lamp); }
.tv-app.tv-all { justify-content: space-between; background: var(--surface); border-color: var(--edge); }
.tv-handover { position: absolute; left: var(--safe-x); right: var(--safe-x); bottom: 40px; z-index: 4; display: flex; gap: 28px; align-items: center;
  padding: 26px 32px; border-radius: var(--r-lg); background: var(--surface); border: 1px solid rgba(var(--lamp-rgb), 0.45); backdrop-filter: blur(30px);
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6); animation: tv-handover-in 0.25s ease both; }
@keyframes tv-handover-in { from { opacity: 0; transform: translateY(20px); } }
.tv-handover-tile { width: 96px; height: 96px; flex: none; border-radius: 20px; display: grid; place-items: end start; padding: 12px; font-size: 18px; font-weight: 500;
  background: linear-gradient(160deg, rgba(var(--t), 0.7), rgba(var(--t), 0.25)); }
.tv-handover b { display: block; font-size: 34px; font-weight: 500; letter-spacing: -0.01em; }
.tv-handover-way { display: block; margin-top: 8px; font-size: 26px; color: var(--ink-2); line-height: 1.35; }
.tv-handover-way .tv-key { position: static; display: inline-block; width: 22px; height: 22px; margin: 0 3px; vertical-align: -3px; }
.tv-handover-way .tv-key:first-of-type { margin-left: 12px; }
.tv-handover-bar { position: absolute; left: 32px; right: 32px; bottom: 12px; height: 4px; border-radius: 2px; background: var(--lamp);
  transform-origin: left; animation: tv-handover-bar linear both; }
@keyframes tv-handover-bar { from { transform: scaleX(0); } }
.tv-thing { width: 260px; min-height: 230px; padding: 24px 24px 44px; flex-direction: column; justify-content: space-between; }
.tv-thing.on { background: linear-gradient(160deg, rgba(var(--lamp-rgb), 0.5), rgba(var(--lamp-rgb), 0.12) 60%, var(--surface)); border-color: rgba(var(--lamp-rgb), 0.5); }
.tv-thing.on .tv-ic { background: var(--lamp); color: var(--lamp-ink); }
.tv-thing.on .tv-st { color: var(--lamp); }
.tv-thing.dead { opacity: 0.55; }
.tv-bar { position: absolute; left: 24px; right: 24px; bottom: 22px; height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.12); }
.tv-bar i { display: block; height: 100%; border-radius: 3px; background: var(--lamp); width: var(--v, 0%); transition: width 0.15s; }
.tv-scene { width: 400px; height: 112px; padding: 0 28px; gap: 20px; align-items: center; }
.tv-key { position: absolute; top: 16px; right: 16px; width: 18px; height: 18px; border-radius: 50%; }
.tv-key.red { background: #e5484d; } .tv-key.green { background: #46a758; } .tv-key.yellow { background: #f5d90a; } .tv-key.blue { background: #3e63dd; }
.tv-room { width: 260px; min-height: 190px; padding: 24px; flex-direction: column; }
.tv-room.lit { background: linear-gradient(170deg, rgba(var(--lamp-rgb), 0.2), var(--surface) 70%); }
.tv-cam { width: 400px; height: 225px; padding: 22px; flex-direction: column; justify-content: space-between; background: linear-gradient(#2b3444, #11151c); }
.tv-hint { position: absolute; left: 0; right: 0; bottom: var(--safe-y); display: flex; gap: 28px; justify-content: center; align-items: center; font-size: 22px; color: var(--ink-2); white-space: nowrap; }
.tv-hint span { display: inline-flex; gap: 10px; align-items: center; }
.tv-hint kbd { font-family: inherit; font-size: 17px; font-weight: 600; line-height: 1; letter-spacing: 0.04em; color: var(--ink); min-width: 40px; height: 36px; padding: 0 10px; display: inline-grid; place-items: center;
  border-radius: 18px; background: rgba(255, 255, 255, 0.1); border: 1px solid var(--edge-hi); }
</style>
