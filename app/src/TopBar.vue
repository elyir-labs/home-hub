<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * The way around the house, across the top: the clock, three tabs, and the two
 * things the side list used to keep in reach -- adding a device, and whether
 * the hub is connected -- plus the one door to everything else, This house.
 * Chosen in How the house looks; see layout.ts.
 *
 * docked: the dock along the foot has the tabs and the two doors (design/every-screen/, B), so the bar keeps
 * only what a glance wants: the time, whether the house is connected, and who is home.
 */
import { computed } from 'vue'
import { waitingToAdd } from './adding'
import { homeTab } from './layout'
import { linkNow, store, updateReady, weatherParts } from './store'
import Icon from './Icon.vue'
import WeatherArt from './WeatherArt.vue'
import People from './People.vue'
import { narrow, setupLeft, setupNow } from './band'
import { app, inApp, openHouses } from './inapp'
import { t } from './words'
import { column } from './column'
import { initialOf } from './elyir'

const meInitial = computed(() => { const e = store.me?.phone?.account?.email; return e ? initialOf(e) : '' })
const props = defineProps<{ clock: string; day: string; now: Date; tab: 'home' | 'rooms' | 'cameras'; inRoom: boolean; docked?: boolean }>()
const emit = defineEmits<{ go: [tab: 'home' | 'rooms' | 'cameras'] }>()

/* the first tab is named for the time of day, the way the greeting is */
const yours = computed(() => homeTab(props.now.getHours()))
/* The sky, in the bar, and only where a phone has taken it out of the stage --
   see the Wall's phone rules in panel.css, and design/phone/Main.dc.html. It is
   rendered always and hidden by CSS rather than switched here, because whether
   there is room for it is a question about the width of the screen and belongs
   where the widths are. The number only: the drawing IS the condition, and the
   words do not fit a 390px bar on the day the forecast says "Unusual weather". */
const temp = computed(() => weatherParts().temp)

/* On a phone the setup suggestions are not in the band but in This house, so its door says so. */
const unfinished = computed(() => narrow.value && setupLeft(setupNow()) > 0)

const waiting = computed(waitingToAdd)

const tabs = computed(() => [
  { id: 'home' as const, label: yours.value, icon: 'home' },
  { id: 'rooms' as const, label: t('app.tabRooms'), icon: 'switch' },
  { id: 'cameras' as const, label: t('app.tabCameras'), icon: 'camera' },
])
</script>

<template>
  <header class="topbar" :class="{ docked }">
    <div class="topbar-clock">
      <span class="topbar-time display">{{ clock }}</span>
      <span class="topbar-day">{{ day }}</span>
    </div>
    <nav class="tabs" :aria-label="t('app.tabsLabel')" v-if="!docked">
      <!-- as drawn: the house glyph leads, the tabs are words -->
      <button v-for="b in tabs" :key="b.id" class="tab" :class="{ active: tab === b.id && !(inRoom && b.id === 'home') }" @click="emit('go', b.id)">
        <Icon v-if="b.id === 'home'" :name="b.icon" :size="16" /><span>{{ b.label }}</span>
      </button>
    </nav>
    <div class="topbar-right">
      <!-- The house, then what it is like there (design/band/, NameThenSky): on a phone this is the top
           row, and its left end is where a screen says what it is. With one house that is whether it is
           connected; with several it will be the house's name (design/houses/, B). -->
      <button v-if="inApp && app.name" class="house-switch" :class="{ up: store.linkUp, others: app.others }" @click="openHouses"
              :aria-label="app.others ? t('app.switchHouseOthers', { name: app.name }) : t('app.switchHouse', { name: app.name })">
        <span class="house-switch-dot"></span><span class="house-switch-name">{{ app.name }}</span><Icon name="chevron" :size="14" class="house-switch-open" />
      </button>
      <span v-else class="link" :class="linkNow().cls">{{ linkNow().word }}</span>
      <span class="topbar-wx" v-if="temp" :aria-label="t('app.outside', { temp })">
        <WeatherArt class="topbar-cloud" />
        <span class="topbar-temp">{{ temp }}</span>
      </span>
      <!-- The dot is the quiet half of an arrival and it does not fold: a knock's line in the band
           stops shouting after an hour, and this stays for as long as the thing is knocking, so the
           house goes quiet without forgetting. design/knock/. -->
      <!-- On the Duo only the person signed in on this phone, never who is home or a way to add somebody
           (design/duo/, slim rail A): a tap opens People. A phone that came in with a code shows nobody. -->
      <button v-if="docked && column && meInitial" class="topbar-me" @click="store.sheet = 'people'" :aria-label="t('people.meSignedIn', { email: store.me!.phone!.account!.email })">{{ meInitial }}</button>
      <People v-else-if="docked && !column" />
      <button v-if="!docked" class="topbar-add" :class="{ attention: waiting }" @click="store.sheet = 'add'" :aria-label="waiting ? t('app.addWaiting', { n: waiting }) : t('app.addToHouse')">
        <Icon name="plus" :size="18" />
      </button>
      <button v-if="!docked" class="topbar-add topbar-house" :class="{ attention: updateReady() || unfinished }" @click="store.sheet = 'house'" :aria-label="updateReady() ? t('app.thisHouseUpdate') : unfinished ? t('app.thisHouseUnfinished') : t('app.thisHouse')">
        <Icon name="menu" :size="18" />
      </button>
    </div>
  </header>
</template>
