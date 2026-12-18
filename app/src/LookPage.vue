<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * How the house looks: one question, three answers.
 *
 * The house decides first. Pick one for every screen and every panel in the place
 * changes at once, and a screen plugged in next year is already right — so that
 * saves to the hub rather than to the browser. A screen can keep a style of its
 * own (design/polish/, A style for just this screen, AskA): the question is asked
 * when a style is kept, and this page then says so first, with the way back.
 *
 * What is NOT a disagreement is a phone laying the same look out as a column
 * while the wall lays it out as a row. That was three of the four questions this
 * page used to ask, and the screen has always known the answer better than the
 * person tapping — look.ts has the argument. So the page asks the one thing
 * nobody can answer for you, and says plainly underneath what it worked out on
 * its own, because a panel that quietly rearranges itself is worse than one that
 * asks.
 *
 * Nothing was taken away. Customize still holds all four, still writes them to
 * the house, and a house that set its look by hand before feels existed opens
 * this page already showing them. It is a disclosure, not a downgrade.
 *
 * Light or dark is the one exception, and the page says so first (design/appearance/,
 * B, decided 7 October). It is about the room a screen is in rather than about the
 * house -- a bright kitchen and a dark bedroom want different answers at the same
 * moment -- so it is kept on this screen and never sent to the hub (shade.ts).
 */
import { computed, ref } from 'vue'
import { setLook, type Look } from './api'
import { notify, store } from './store'
import { LAYOUTS, NAVS, isLayout, isNav } from './layout'
import { placeOf, TOUCHED_AT } from './look'
import { keepHere, nightFrom, own, styleFrom, trying, tryStyle, type Night, type StyleName } from './style'
import { defaultChoice, pick as pickShade, picked, type ShadeChoice } from './shade'
import Icon from './Icon.vue'
import StylePicker from './StylePicker.vue'
import BackgroundPhotos from './BackgroundPhotos.vue'
import { isScreen } from './screen'
import { t } from './words'
import Words from './words/Words.vue'

const stored = computed<Partial<Look>>(() => store.ambient.look ?? {})
const houses = computed(() => styleFrom(stored.value))
const style = computed(() => styleFrom(stored.value, null, own.value))
const busy = ref('')
const more = ref(false)
const showPhotos = ref(false)

/* what the four dials are actually set to, once the feel and the screen have
   had their say: the same resolution App.vue does, so the rows below can never
   disagree with the panel behind them */
const place = computed(() => placeOf(window.innerWidth, window.innerHeight))
const layout = computed(() => isLayout(stored.value.layout) ? stored.value.layout : 'auto')
const nav = computed(() => isNav(stored.value.nav) ? stored.value.nav : 'auto')



async function write(look: Record<string, string>, key: string): Promise<boolean> {
  if (busy.value) return false
  busy.value = key
  const was = { ...stored.value }
  store.ambient.look = { ...was, ...look } as any      // the panel answers first; the hub confirms
  let ok = true
  try { store.ambient.look = await setLook(look as any) }
  catch (e: any) { store.ambient.look = was as any; notify(e.message, 'error'); ok = false }
  busy.value = ''
  return ok
}

/* Tapping a style tries it on this whole screen for a minute (TryStyle.vue says Keep it or Go back), so
   the page steps aside to let it be seen. Tapping the house's own style again just closes the try. */
function pickStyle(id: StyleName) {
  if (id === style.value.id && !trying.value) return
  tryStyle(id)
  store.sheet = null
}

const night = computed(() => nightFrom(stored.value))
const NIGHTS: { id: Night; label: string }[] = [{ id: 'dim', label: t('look.nightDim') }, { id: 'as-is', label: t('look.nightAsIs') }]
function chooseNight(id: Night) {
  if (night.value !== id) write({ night: id }, 'night' + id)
}

function choose(key: 'layout' | 'nav', value: string) {
  const current = { layout: layout.value, nav: nav.value }[key]
  if (current === value) return
  return write({ [key]: value }, key + value)
}


/* Light or dark, for this screen only. A phone gets a third answer, its own setting, which is
   also what it does until asked; a wall screen has no setting of its own to follow. */
const wide = window.innerWidth >= TOUCHED_AT
const shadeChoice = computed<ShadeChoice>(() => picked.value ?? defaultChoice(wide))
const SHADES: { id: ShadeChoice; label: string }[] = [
  ...(wide ? [] : [{ id: 'auto' as const, label: t('look.shadeAuto') }]),
  { id: 'light', label: t('look.shadeLight') },
  { id: 'dark', label: t('look.shadeDark') },
]

const AUTO_LAYOUT = computed(() => LAYOUTS.find(l => l.id === place.value.layout)!)
const AUTO_NAV = computed(() => NAVS.find(n => n.id === place.value.nav)!)
/* A wall screen's own room (design/companion/, C): Change asks again, the way it was asked the first time. */
/* a screen's own light or dark, room and turn live on This screen (design/this-screen/, A) */
const onScreen = isScreen()
const AROUND = computed(() => place.value.nav === 'top' ? t('look.aroundDock') : t('look.aroundRooms'))
</script>

<template>
  <BackgroundPhotos v-if="showPhotos" @back="showPhotos = false" />
  <div v-else class="page">
    <p class="page-lede" v-if="own"><Words k="look.ledeOwn" :vars="{ house: houses.label }"><template #style><b>{{ style.label }}</b></template><template #showHere><button class="linkish" @click="keepHere(null)">{{ t('look.showHere', { house: houses.label }) }}</button></template></Words></p>
    <p class="page-lede" v-else>{{ t('look.ledeHouse') }}<template v-if="!style.shade">{{ t('look.ledeShade', { style: style.label }) }}</template></p>

    <button v-if="store.ambient.backgrounds" class="background-photo-door" @click="showPhotos = true"><span>{{ t('look.photosDoor') }}<small>{{ t('look.photosDoorHint') }}</small></span><span aria-hidden="true">›</span></button>
    <StylePicker :current="style.id" :house="houses.id" :own="!!own" @pick="pickStyle" />
    <p class="look-place"><Words k="look.tryNote" :vars="{ around: AROUND }"><template #layout><b>{{ AUTO_LAYOUT.label.toLowerCase() }}</b></template></Words></p>
    <div class="look-night" v-if="style.dims">
      <span class="look-text">
        <span class="look-name">{{ t('look.atNight') }}</span>
        <span class="look-hint">{{ t('look.atNightHint', { style: style.label }) }}</span>
      </span>
      <span class="look-seg" role="group" :aria-label="t('look.atNight')">
        <button v-for="n in NIGHTS" :key="n.id" :class="{ on: night === n.id }" :aria-pressed="night === n.id" :disabled="!!busy" @click="chooseNight(n.id)">{{ n.label }}</button>
      </span>
    </div>

    <p class="shade-hint" v-if="onScreen"><Words k="look.shadeOnScreen"><template #link><button class="linkish" @click="store.sheet = 'screen'">{{ t('look.shadeOnScreenLink') }}</button></template></Words></p>
    <template v-else-if="!style.shade">
    <h3 class="label">{{ wide ? t('look.shadeHeadScreen') : t('look.shadeHeadPhone') }}</h3>
    <div class="shade-opts" :class="{ two: wide }">
      <button v-for="s in SHADES" :key="s.id" class="shade-opt" :class="{ on: shadeChoice === s.id }" @click="pickShade(s.id)">
        <span class="shade-mini" aria-hidden="true">
          <span v-for="half in (s.id === 'auto' ? ['light', 'dark'] : [s.id])" :key="half" class="shade-mini-face" :data-mini-shade="half">
            <i></i><i class="lit"></i><i class="wide"></i>
          </span>
        </span>
        <span class="shade-name">{{ s.label }}<span class="look-tick" v-if="shadeChoice === s.id"><Icon name="check" :size="11" /></span></span>
      </button>
    </div>
    <p class="shade-hint">{{ wide ? t('look.shadeHintScreen') : t('look.shadeHintPhone') }}</p>
    </template>

    <button class="look-more" :class="{ open: more }" @click="more = !more">
      <span>{{ t('look.arrange') }}</span>
      <Icon name="back" :size="15" />
    </button>

    <div v-if="more" class="look-custom">
      <h3 class="label">{{ t('look.arrangeHome') }}</h3>
      <div class="look-rows">
        <button class="look-row" :class="{ on: layout === 'auto', busy: busy === 'layoutauto' }" @click="choose('layout', 'auto')">
          <span class="look-text">
            <span class="look-name">{{ t('look.automatic') }}<span class="look-tick" v-if="layout === 'auto'"><Icon name="check" :size="11" /></span></span>
            <span class="look-hint">{{ t('look.automaticLayout', { layout: AUTO_LAYOUT.label.toLowerCase() }) }}</span>
          </span>
          <span class="look-shape" :class="'look-' + AUTO_LAYOUT.id" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button v-for="l in LAYOUTS" :key="l.id" class="look-row" :class="{ on: layout === l.id, busy: busy === 'layout' + l.id }" @click="choose('layout', l.id)">
          <span class="look-text">
            <span class="look-name">{{ l.label }}<span class="look-tick" v-if="layout === l.id"><Icon name="check" :size="11" /></span></span>
            <span class="look-hint">{{ l.hint }}</span>
          </span>
          <!-- prefixed: a bare "rail" here would also match the navigation rail's own class -->
          <span class="look-shape" :class="'look-' + l.id" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
      </div>

      <h3 class="label">{{ t('look.gettingAround') }}</h3>
      <div class="look-rows">
        <button class="look-row" :class="{ on: nav === 'auto', busy: busy === 'navauto' }" @click="choose('nav', 'auto')">
          <span class="look-text">
            <span class="look-name">{{ t('look.automatic') }}<span class="look-tick" v-if="nav === 'auto'"><Icon name="check" :size="11" /></span></span>
            <span class="look-hint">{{ t('look.automaticNav', { nav: AUTO_NAV.label.toLowerCase() }) }}</span>
          </span>
          <span class="look-shape" :class="'look-nav-' + AUTO_NAV.id" aria-hidden="true"><i></i><i></i></span>
        </button>
        <button v-for="n in NAVS" :key="n.id" class="look-row" :class="{ on: nav === n.id, busy: busy === 'nav' + n.id }" @click="choose('nav', n.id)">
          <span class="look-text">
            <span class="look-name">{{ n.label }}<span class="look-tick" v-if="nav === n.id"><Icon name="check" :size="11" /></span></span>
            <span class="look-hint">{{ n.hint }}</span>
          </span>
          <span class="look-shape" :class="'look-nav-' + n.id" aria-hidden="true"><i></i><i></i></span>
        </button>
      </div>

    </div>
  </div>
</template>

<style scoped>
/* Light or dark, drawn as itself. The two little pages are pictures of a shade, not this screen's
   shade, so their colors are fixed: a light one is light even while you look at it on a dark screen. */
.shade-opts {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.shade-opts.two {
  grid-template-columns: repeat(2, minmax(0, 200px));
}
.shade-opt {
  display: grid;
  gap: 8px;
  align-content: start;
  padding: 10px 10px 12px;
  border-radius: 20px;
  background: var(--surface-hi);
  border: 1px solid var(--edge);
  transition: background 0.18s var(--ease), border-color 0.18s var(--ease);
}
.shade-opt:active {
  transform: scale(0.99);
}
.shade-opt.on {
  background: linear-gradient(rgba(var(--lamp-rgb), 0.12), rgba(var(--lamp-rgb), 0.12)), var(--surface);
  border-color: rgba(var(--lamp-rgb), 0.55);
}
.shade-mini {
  position: relative;
  display: block;
  aspect-ratio: 4 / 3;
  border-radius: var(--r-sm);
  overflow: hidden;
}
.shade-mini-face {
  position: absolute;
  inset: 0;
}
.shade-mini-face + .shade-mini-face {
  clip-path: polygon(100% 0, 100% 100%, 0 100%);
}
.shade-mini-face[data-mini-shade='light'] {
  background: linear-gradient(180deg, oklch(0.8 0.06 245), oklch(0.89 0.04 230) 60%, oklch(0.94 0.02 95));
}
.shade-mini-face[data-mini-shade='dark'] {
  background: linear-gradient(180deg, rgb(10, 14, 34), rgb(38, 34, 74) 60%, rgb(110, 66, 66));
}
.shade-mini-face i {
  position: absolute;
  left: 10%;
  top: 12%;
  width: 37%;
  height: 36%;
  border-radius: 5px;
}
.shade-mini-face i.wide {
  top: 54%;
  width: 80%;
}
.shade-mini-face[data-mini-shade='light'] i {
  background: rgba(255, 255, 255, 0.78);
  box-shadow: 0 2px 6px -2px oklch(0.36 0.05 245 / 0.35);
}
.shade-mini-face[data-mini-shade='dark'] i {
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.shade-mini-face i.lit {
  left: 53%;
  background: linear-gradient(160deg, oklch(0.9 0.095 82), oklch(0.82 0.12 70));
  border: 0;
}
.shade-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15.5px;
  font-weight: 500;
}
.shade-hint {
  margin: 10px 0 20px;
  font-size: 13.5px;
  color: var(--ink-2);
}
</style>
