<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/* A TV at rest (design/rest-tv/): the household's photos, the sky when there are none, the music while it
   plays, and Bedtime late in the evening. Drawn 1920 wide, as the boards are, as tall as the screen's own shape,
   and scaled to it; restTv.ts decides which face and where everything sits this minute. A wall screen with its
   photos switched on rests on the photo face alone, with nothing about a remote (design/which-tv/, Wall A). */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Room } from './api'
import { imageUrl, photoUrl, qrUrl } from './api'
import { photosPageUrl } from './photos'
import { clockParts, restingFacts, restWeather } from './resting'
import { countWords, daysTo, drift, faceFor, funCards, paintingAt, houseToday, isMorning, localDay, morningLine, MORNING_FOR, loadRestPhotos, noteFrom, noteWhen, withCards, bedtimeLine, mmss, nightOf, photoLine, playingNow, playingRooms, position, rest, shapeOf,
  SLEEP_AFTER, BEAT_FOR, beats, beatAt, dayTitle, agoLine, stillOn, type Photo, type Shape } from './restTv'
import { locale } from './lang'
import { store } from './store'
import { changeLine, range } from './weather'
import Icon from './Icon.vue'
import TvPainting from './TvPainting.vue'
import TvBackdrop from './TvBackdrop.vue'
import { canFloat } from './dither'
import { t } from './words'

const props = defineProps<{ now: Date; room: Room | null; since: number; wall?: boolean }>()

const scale = ref(1)
/* A TV draws its dark backgrounds between shades, with grain, so they don't band (dither.ts); a wall keeps its CSS. */
const dithered = !props.wall && canFloat()
const tall = ref(1080)
const fit = () => { scale.value = innerWidth / 1920; tall.value = Math.round(1920 * innerHeight / innerWidth) }

const photos = computed(() => rest.photos)
const learned = ref<Record<string, Shape>>({})
const qrOk = ref(true)

const tick = ref(Date.now())
let timer: number | undefined, reload: number | undefined
onMounted(() => {
  fit(); addEventListener('resize', fit)
  timer = window.setInterval(() => (tick.value = Date.now()), 1000)
  reload = window.setInterval(loadRestPhotos, 10 * 60 * 1000)
})
onUnmounted(() => { removeEventListener('resize', fit); clearInterval(timer); clearInterval(reload) })

const music = computed(() => playingNow())
const left = computed(() => stillOn())
const listed = computed(() => (left.value.length > 6 ? left.value.slice(0, 5) : left.value))
const board = computed(() => rest.view === 'board')
/* A screen that shows paintings all day (design/tv-art/, the channel): one at a time, until the hub has them. */
const gallery = computed(() => rest.view === 'art' ? paintingAt(rest.paintings, tick.value) : null)
/* The morning card (design/tv-moments/MorningA): the first time a screen rests after first light, until a key is
   pressed or MORNING_FOR has gone by, then not again that day. */
const greeting = computed(() => morningLine(props.now))
const morning = computed(() => rest.lines && !!greeting.value && isMorning(props.now, store.sky.elevation) && rest.morningSeen !== localDay(props.now))
const face = computed(() => props.wall ? (morning.value ? 'morning' : board.value ? 'board' : gallery.value ? 'art' : 'photos') : faceFor({ bedtime: store.bedtime.at, playing: !!music.value, stillOn: left.value.length,
  photos: rest.shows ? photos.value.length : 0, now: props.now, notYet: rest.notYet === nightOf(props.now), board: board.value, art: !!gallery.value,
  morning: morning.value, night: !!rest.goodnight }))
watch(face, f => { if (!props.wall) rest.face = f }, { immediate: true })
let morningTimer: number | undefined
watch(face, f => {
  clearTimeout(morningTimer)
  if (f === 'morning') morningTimer = window.setTimeout(() => (rest.morningSeen = localDay(new Date())), MORNING_FOR)
}, { immediate: true })
onUnmounted(() => clearTimeout(morningTimer))
/* The weather in words for the morning: what it is now and how warm it gets, then what changes, if anything does. */
const outside = computed(() => {
  const w = restWeather(); if (!w) return ''
  const r = range(props.now)
  return r?.high != null ? t('rest.outsideNowHigh', { condition: w.label, temp: w.temp, high: Math.round(r.high) }) : t('rest.outsideNow', { condition: w.label, temp: w.temp })
})
const outsideNext = computed(() => changeLine(props.now))
const waiting = computed(() => {
  const soon = rest.board.countdowns.filter(c => daysTo(c.next, props.now) <= 0 || Number(countWords(c, props.now).big) <= 7).slice(0, 1)
    .map(c => { const n = daysTo(c.next, props.now); return n <= 0 ? t('rest.countToday', { what: c.what }) : t('rest.countIn', { what: c.what, n }) })
  const note = rest.board.notes[0] ? [rest.board.notes[0].by ? t('rest.aNoteFrom', { by: rest.board.notes[0].by }) : t('rest.aNote')] : []
  return [...soon, ...note]
})

const timeline = computed(() => withCards(beats(photos.value, rest.play, props.now), rest.cards ? rest.board : { notes: [], countdowns: [] }, funCards(rest.words, rest.fun, rest.paintings, props.now)))
const heldFrom = Date.now()
const previewBeat = new URLSearchParams(location.search).get('beat')   // ?beat=note (or count, title, collage) holds the first of that kind, for a preview
const current = computed(() => {
  const held = previewBeat ? timeline.value.find(b => b.kind === previewBeat) : null
  return held ? { beat: held, index: 0, from: heldFrom, lasts: BEAT_FOR[held.kind] } : beatAt(timeline.value, tick.value)
})
const onCard = computed(() => !!beat.value && !['photo', 'title', 'collage'].includes(beat.value.kind))
watch(current, c => { rest.beat = c?.beat.kind ?? ''; rest.beatKey = String(c?.from ?? '') }, { immediate: true })
/* A trivia question's answer and a joke's punchline wait for OK on a TV; on their own they come in a little before
   the card goes, and a joke's after a few seconds, so a screen nobody can press still gets there. */
const into = computed(() => (current.value ? tick.value - current.value.from : 0))
const revealed = computed(() => {
  const b = beat.value, c = current.value
  if (!b || !c) return false
  if (rest.revealed === rest.beatKey) return true
  return b.kind === 'joke' ? into.value > 6_000 : b.kind === 'trivia' ? into.value > c.lasts - 7_000 : true
})
const today = computed(() => {
  const r = range(props.now), unit = store.ambient.weather?.unit ?? '°F'
  return houseToday(props.now, store.ambient.location, { low: r?.low ?? null, frost: /C/.test(unit) ? 0 : 32, change: changeLine(props.now) },
    d => { const c = clockParts(d); return `${c.time}${c.period ? ` ${c.period}` : ''}` })
})
/* The family board (design/tv-moments/BoardC): the notes as paper, what is coming up, and one photo at a time beside them. */
const boardNotes = computed(() => rest.board.notes.slice(0, 4))
const boardCounts = computed(() => rest.board.countdowns.slice(0, 3))
const framed = computed(() => photos.value.length && rest.shows ? photos.value[Math.floor(tick.value / BEAT_FOR.photo) % photos.value.length] : null)
const beat = computed(() => current.value?.beat ?? null)
const beatKey = computed(() => `${current.value?.from}`)
const isTall = (p: Photo) => shapeOf(p, learned.value) === 'tall'
const said = computed(() => beat.value?.kind === 'photo' ? beat.value.photo : null)
const titled = computed(() => beat.value?.kind === 'title' ? dayTitle(beat.value, locale()) : null)
function opened(p: Photo, e: Event) {
  const img = e.target as HTMLImageElement
  if (!shapeOf(p, learned.value) && img.naturalWidth) learned.value = { ...learned.value, [p.id]: img.naturalHeight > img.naturalWidth ? 'tall' : 'wide' }
}

const place = computed(() => drift(props.now))
const time = computed(() => clockParts(props.now))
const day = computed(() => props.now.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }))
const wx = computed(() => restWeather())
const facts = computed(() => restingFacts(props.now).filter(f => f.key !== 'playing' && f.key !== 'next'))
const unlocked = computed(() => { const h = facts.value.find(f => f.key === 'house'); return h?.icon === 'lock' ? t('rest.doorUnlocked', { where: h.where }) : '' })

const where = computed(() => (music.value ? playingRooms(music.value) : []))
const played = computed(() => (music.value ? position(music.value, tick.value) : null))
const art = computed(() => (music.value?.attrs.entity_picture ? imageUrl(music.value.id, String(music.value.attrs.entity_picture)) : null))

const sleepsIn = computed(() => Math.max(1, Math.ceil((props.since + SLEEP_AFTER - tick.value) / 60000)))

const ok = computed(() => {
  if (props.wall || face.value === 'night') return ''
  if (face.value === 'bedtime') return t('rest.bedtime')
  if (face.value === 'photos' && !revealed.value && beat.value?.kind === 'trivia') return t('rest.answer')
  if (face.value === 'photos' && !revealed.value && beat.value?.kind === 'joke') return t('rest.punchline')
  return props.room ? t('rest.theRoom', { room: props.room.name.toLowerCase() }) : ''
})
</script>

<template>
  <div class="tvrest-fit">
    <div class="tvrest" :style="{ transform: `translate(-50%, -50%) scale(${scale})`, height: `${tall}px` }" :data-face="face" :data-wall="wall ? '' : null">

      <template v-if="face === 'photos'">
        <Transition name="tvrest-fade">
          <div class="tvrest-slide" v-if="beat" :key="beatKey" :style="{ '--beat': `${current?.lasts ?? 18000}ms` }">
            <template v-if="beat.kind === 'photo'">
              <template v-if="isTall(beat.photo)">
                <img class="tvrest-fill" :src="photoUrl(beat.photo.id)" alt="" />
                <div class="tvrest-tall"><img class="tvrest-move" :class="`m${beat.move}`" :src="photoUrl(beat.photo.id)" alt="" @load="opened(beat.photo, $event)" /></div>
              </template>
              <img v-else class="tvrest-photo tvrest-move" :class="`m${beat.move}`" :src="photoUrl(beat.photo.id)" alt="" @load="opened(beat.photo, $event)" />
            </template>
            <template v-else-if="beat.kind === 'title' && titled">
              <img class="tvrest-fill tvrest-fill-dim" :src="photoUrl(beat.cover.id)" alt="" />
              <div class="tvrest-daytitle"><div class="tvrest-daytitle-day">{{ titled.day }}</div><div class="tvrest-daytitle-sub">{{ titled.sub }}</div></div>
            </template>
            <template v-else-if="beat.kind === 'collage'">
              <img class="tvrest-fill tvrest-fill-dim" :src="photoUrl(beat.photos[0].id)" alt="" />
              <div class="tvrest-collage"><div v-for="p in beat.photos" :key="p.id"><img class="tvrest-move m1" :src="photoUrl(p.id)" alt="" /></div></div>
            </template>
            <template v-else-if="beat.kind === 'note'">
              <img v-if="photos.length" class="tvrest-fill tvrest-fill-dim" :src="photoUrl(photos[0].id)" alt="" /><TvBackdrop v-else kind="night" :dithered="dithered" />
              <div class="tvrest-card">
                <div class="tvrest-paper">{{ beat.note.text }}</div>
                <div class="tvrest-card-from">{{ noteFrom(beat.note, now, locale()) }}</div>
              </div>
            </template>
            <template v-else-if="beat.kind === 'day'">
              <TvBackdrop kind="night" :dithered="dithered" /><div class="tvrest-stars"></div>
              <div class="tvrest-card">
                <div class="tvrest-card-cap">{{ t('rest.houseToday') }}</div>
                <div class="tvrest-card-big">{{ today.lines.join(' ') }}</div>
                <div class="tvrest-card-sub">{{ today.under }}</div>
              </div>
            </template>
            <template v-else-if="beat.kind === 'fact' || beat.kind === 'trivia'">
              <TvBackdrop kind="night" :dithered="dithered" /><div class="tvrest-stars"></div>
              <div class="tvrest-card">
                <div class="tvrest-card-cap">{{ beat.kind === 'fact' ? t('rest.fact') : t('rest.trivia') }}</div>
                <div class="tvrest-card-big">{{ beat.first }}</div>
                <div class="tvrest-card-sub" :class="{ 'tvrest-answer': beat.kind === 'trivia' }" v-if="beat.kind === 'fact' || revealed">{{ beat.second }}</div>
              </div>
            </template>
            <template v-else-if="beat.kind === 'joke' || beat.kind === 'quote'">
              <img v-if="photos.length" class="tvrest-fill tvrest-fill-dim" :src="photoUrl(photos[Math.min(1, photos.length - 1)].id)" alt="" /><TvBackdrop v-else kind="night" :dithered="dithered" />
              <div class="tvrest-card">
                <div class="tvrest-card-cap" v-if="beat.kind === 'joke'">{{ t('rest.joke') }}</div>
                <div class="tvrest-card-big" :class="{ 'tvrest-quote': beat.kind === 'quote' }">{{ beat.kind === 'quote' ? `“${beat.first}”` : beat.first }}</div>
                <div class="tvrest-card-sub" v-if="beat.kind === 'quote' || revealed">{{ beat.second }}</div>
              </div>
            </template>
            <TvPainting v-else-if="beat.kind === 'art'" :painting="beat.painting" :tall="tall" />
            <template v-else-if="beat.kind === 'count'">
              <img v-if="photos.length" class="tvrest-fill tvrest-fill-dim" :src="photoUrl(photos[photos.length - 1].id)" alt="" /><TvBackdrop v-else kind="night" :dithered="dithered" />
              <div class="tvrest-card">
                <div class="tvrest-card-cap">{{ beat.count.what }}</div>
                <div class="tvrest-count display" :class="{ word: daysTo(beat.count.next, now) <= 0 }">{{ countWords(beat.count, now, locale()).big }}</div>
                <div class="tvrest-card-under" v-if="countWords(beat.count, now).under">{{ countWords(beat.count, now, locale()).under }}</div>
              </div>
            </template>
          </div>
        </Transition>
        <div class="tvrest-scrim"></div>
      </template>

      <template v-else-if="face === 'playing' && music">
        <TvBackdrop kind="wash" :art="art" :dithered="dithered" />
      </template>

      <template v-else-if="face === 'bedtime'">
        <TvBackdrop kind="night" :dithered="dithered" />
      </template>

      <template v-else-if="face === 'board'">
        <TvBackdrop kind="board" :dithered="dithered" />
      </template>

      <template v-else-if="face === 'art' && gallery">
        <TvPainting :key="gallery.painting.id" :painting="gallery.painting" :tall="tall" :drift="place" />
      </template>

      <template v-else-if="face === 'morning'">
        <div class="tvrest-dawn"></div>
      </template>

      <template v-else-if="face === 'night'">
        <div class="tvrest-black"></div>
      </template>

      <div class="tvrest-moves" :class="{ flip: place.flip }" :style="{ translate: `${place.x}px ${place.y}px` }">

        <template v-if="face === 'photos' && onCard">
          <div class="tvrest-cardclock"><span class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></span><span class="tvrest-day">{{ day }}</span></div>
        </template>
        <template v-else-if="face === 'photos'">
          <div class="tvrest-said" v-if="said">
            <span class="tvrest-ago" v-if="beat?.kind === 'photo' && beat.ago"><Icon name="clock" :size="26" />{{ agoLine(beat.ago) }}</span>{{ photoLine(said, locale()) }}
          </div>
          <div class="tvrest-clock-corner">
            <div class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></div>
            <div class="tvrest-day">{{ day }}<template v-if="wx"> · {{ wx.temp }}, {{ wx.label.toLowerCase() }}</template></div>
          </div>
          <div class="tvrest-strip">
            <div class="tvrest-fact" v-for="f in facts" :key="f.key" :class="{ live: f.live }">
              <span class="tvrest-fact-value"><Icon :name="f.icon" :size="30" />{{ f.value }}</span>
              <span class="tvrest-fact-where" v-if="f.key !== 'house'">{{ f.key === 'inside' ? t('rest.inside') : f.where }}</span>
            </div>
          </div>
        </template>

        <template v-else-if="face === 'morning' && greeting">
          <div class="tvrest-morning">
            <div class="tvrest-card-cap">{{ t('rest.goodMorning') }}</div>
            <div class="tvrest-morning-line">{{ greeting.text }}</div>
            <div class="tvrest-card-from" v-if="greeting.from">{{ greeting.from }}</div>
          </div>
          <div class="tvrest-morning-foot">
            <div v-if="outside"><div class="tvrest-card-cap small">{{ t('rest.outside') }}</div><div>{{ outside }}</div><div class="tvrest-morning-next" v-if="outsideNext">{{ outsideNext }}</div></div>
            <div v-if="waiting.length"><div class="tvrest-card-cap small">{{ t('rest.waiting') }}</div><div v-for="w in waiting" :key="w">{{ w }}</div></div>
          </div>
          <div class="tvrest-clock-top"><span class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></span></div>
        </template>

        <template v-else-if="face === 'night'">
          <div class="tvrest-goodnight">
            <div class="tvrest-goodnight-line">{{ rest.goodnight }}</div>
            <div class="tvrest-goodnight-foot">{{ t('rest.goodnightFoot') }}</div>
          </div>
        </template>

        <template v-else-if="face === 'board'">
          <div class="tvrest-boardclock"><span class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></span><span class="tvrest-day">{{ day }}<template v-if="wx"> · {{ wx.temp }}</template></span></div>
          <div class="tvrest-boardnotes" v-if="boardNotes.length || boardCounts.length">
            <div class="tvrest-paper small" v-for="(n, k) in boardNotes" :key="n.id" :class="`tone${k % 2}`">{{ n.text }}<small>{{ n.by ? t('rest.boardFrom', { by: n.by, when: noteWhen(n.added, now, locale()) }) : noteWhen(n.added, now, locale()) }}</small></div>
            <div class="tvrest-coming" v-if="boardCounts.length">
              <div class="tvrest-card-cap">{{ t('rest.comingUp') }}</div>
              <div class="tvrest-coming-row"><span v-for="c in boardCounts" :key="c.id"><b class="display">{{ countWords(c, now).big }}</b>{{ daysTo(c.next, now) <= 0 ? '' : ' ' + t('rest.comingDays', { n: daysTo(c.next, now) }) }} · {{ c.what }}</span></div>
            </div>
          </div>
          <div class="tvrest-boardempty" v-else>{{ t('rest.boardEmpty') }}</div>
          <div class="tvrest-boardphoto" v-if="framed"><img :src="photoUrl(framed.id)" alt="" /></div>
          <div class="tvrest-boardsaid" v-if="framed">{{ photoLine(framed, locale()) }}</div>
          <div class="tvrest-strip tvrest-strip-small">
            <div class="tvrest-fact" v-for="f in facts.slice(0, 2)" :key="f.key" :class="{ live: f.live }">
              <span class="tvrest-fact-value"><Icon :name="f.icon" :size="26" />{{ f.value }}</span>
              <span class="tvrest-fact-where" v-if="f.key === 'lights' && f.live">{{ f.where }}</span>
            </div>
          </div>
        </template>

        <template v-else-if="face === 'art'">
          <div class="tvrest-cardclock"><span class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></span><span class="tvrest-day">{{ day }}<template v-if="wx"> · {{ wx.temp }}</template></span></div>
        </template>

        <template v-else-if="face === 'window'">
          <div class="tvrest-alert" v-if="unlocked"><Icon name="lock" :size="32" />{{ unlocked }}</div>
          <div class="tvrest-ask" v-if="rest.photosKnown && !photos.length && qrOk">
            <div><h2>{{ t('rest.photosAsk') }}</h2><p>{{ t('rest.photosAskBody') }}</p></div>
            <img :src="qrUrl(photosPageUrl())" :alt="t('rest.photosCode')" @error="qrOk = false" />
          </div>
          <div class="tvrest-caption">
            <div class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></div>
            <div class="tvrest-day" v-if="wx">{{ t('rest.tempAndCondition', { temp: wx.temp, condition: wx.label.toLowerCase() }) }}</div>
          </div>
        </template>

        <template v-else-if="face === 'playing' && music">
          <div class="tvrest-art">
            <img v-if="art" :src="art" alt="" />
            <Icon v-else name="music" :size="160" />
          </div>
          <div class="tvrest-song">
            <div class="tvrest-where"><Icon name="music" :size="26" />{{ where.length > 1 ? t('rest.playingInRooms', { n: where.length }) : t('rest.playingInThe', { room: (where[0] ?? '').toLowerCase() }) }}</div>
            <div class="tvrest-title">{{ music.attrs.media_title || t('rest.music') }}</div>
            <div class="tvrest-artist" v-if="music.attrs.media_artist">{{ music.attrs.media_artist }}</div>
            <div class="tvrest-bar" v-if="played"><span>{{ mmss(played.at) }}</span><i><b :style="{ width: `${(played.at / played.of) * 100}%` }"></b></i><span>{{ mmss(played.of) }}</span></div>
            <div class="tvrest-rooms" v-if="where.length > 1"><span v-for="r in where" :key="r"><Icon name="media" :size="24" />{{ r }}</span></div>
          </div>
          <div class="tvrest-clock-top">
            <span class="tvrest-day" v-if="wx">{{ wx.temp }} · {{ day }}</span>
            <span class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></span>
          </div>
          <div class="tvrest-strip tvrest-strip-small">
            <div class="tvrest-fact" v-for="f in facts.slice(0, 2)" :key="f.key" :class="{ live: f.live }">
              <span class="tvrest-fact-value"><Icon :name="f.icon" :size="26" />{{ f.value }}</span>
              <span class="tvrest-fact-where" v-if="f.key === 'lights' && f.live">{{ f.where }}</span>
            </div>
          </div>
        </template>

        <template v-else-if="face === 'bedtime'">
          <div class="tvrest-clock-top tvrest-clock-left">
            <span class="tvrest-time display">{{ time.time }}<span class="tvrest-period" v-if="time.period">{{ time.period }}</span></span>
            <span class="tvrest-day">{{ day }}<template v-if="wx"> · {{ t('rest.tempOutside', { temp: wx.temp }) }}</template></span>
          </div>
          <div class="tvrest-left">
            <h2>{{ t('rest.stillOnHead') }}</h2>
            <ul>
              <li v-for="s in listed" :key="s.kind + s.name"><i :class="s.kind"></i>{{ s.name }}<small>{{ s.what }}</small></li>
              <li v-if="listed.length < left.length" class="tvrest-more">{{ t('rest.andMore', { n: left.length - listed.length }) }}</li>
            </ul>
          </div>
          <div class="tvrest-bed">
            <div class="tvrest-go"><Icon name="moon" :size="64" /><div><b>{{ t('rest.bedtime') }}</b><small>{{ bedtimeLine(left) }}</small></div></div>
            <div class="tvrest-sleeps">{{ t('rest.sleepsIn', { n: sleepsIn }) }}</div>
            <div class="tvrest-sleeps">{{ t('rest.afterBedtime') }}</div>
            <div class="tvrest-evening" v-if="rest.lines && rest.words.evening">{{ rest.words.evening }}</div>
          </div>
          <div class="tvrest-back"><kbd>Back</kbd>{{ t('rest.notYet') }}</div>
        </template>

        <div class="tvrest-ok" v-if="ok"><kbd>OK</kbd>{{ ok }}</div>
      </div>
    </div>
  </div>
</template>
