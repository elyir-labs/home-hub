<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { checkSwitches, findSwitchLinks, getSwitchReach } from './api'
import { notify } from './store'
import { HUB, MAP, anyLinks, groups, labelAt, lines, lit, outsiders, place, shown, word, type Reach } from './switchReach'
import Icon from './Icon.vue'

/* Which wall switches are reaching the hub (design/switch-reach/, B with A's check as its button). The picture is
   never the only way to read it: the sentence and the card say the same thing in words, and on a phone the rings
   are a list. Every word and every switch's state is the brain's; a state it cannot vouch for is drawn hollow. */
const emit = defineEmits<{ (e: 'close'): void }>()

const reach = ref<Reach | null>(null)
const picked = ref<string | null>(null)
const asking = ref(false)
let timer = 0

async function load() {
  try { reach.value = await getSwitchReach() } catch { /* the last picture stays; the next look tries again */ }
  window.clearTimeout(timer)
  timer = window.setTimeout(load, reach.value?.checking || reach.value?.links?.running ? 1000 : 30000)
}
async function check(one: string | null) {
  if (asking.value || reach.value?.checking) return
  asking.value = true
  try { reach.value = await checkSwitches(one); window.clearTimeout(timer); timer = window.setTimeout(load, 1000) }
  catch (e: any) { notify(e.message, 'error') }
  asking.value = false
}

async function find() {
  if (busy.value) return
  asking.value = true
  try { reach.value = await findSwitchLinks(); window.clearTimeout(timer); timer = window.setTimeout(load, 1000) }
  catch (e: any) { notify(e.message, 'error') }
  asking.value = false
}

const switches = computed(() => reach.value?.switches ?? [])
const dots = computed(() => place(switches.value).map((d) => ({ ...d, label: labelAt(d) })))
const rings = computed(() => groups(switches.value))
const links = computed(() => lines(dots.value, picked.value))
const on = computed(() => lit(switches.value, picked.value))
const outside = computed(() => outsiders(switches.value))
const card = computed(() => shown(switches.value, picked.value))
const busy = computed(() => asking.value || !!reach.value?.checking || !!reach.value?.links?.running)
const ask = computed(() => reach.value?.links ?? null)
const hollow = (state: string) => (state === 'waiting' || state === 'unknown' || state === 'unset' ? 'wait' : state)

function key(e: KeyboardEvent) { if (e.key === 'Escape') emit('close') }
onMounted(() => { load(); window.addEventListener('keydown', key) })
onUnmounted(() => { window.clearTimeout(timer); window.removeEventListener('keydown', key) })
</script>

<template>
  <div class="sheet-back" @click.self="emit('close')">
    <div class="sheet sr" role="dialog" aria-label="Light switches">
      <div class="sheet-head">
        <h2 class="display">Light switches</h2>
        <button class="round sheet-close" @click="emit('close')" aria-label="Close"><Icon name="close" :size="20" /></button>
      </div>
      <div class="sheet-body" v-if="reach">
        <div class="sr-two">
          <svg class="sr-map" :class="{ quiet: on }" :viewBox="`0 0 ${MAP.w} ${MAP.h}`" role="img" aria-label="How far each switch is from the bridge">
            <circle v-for="(r, i) in [...MAP.radii].reverse()" :key="r" class="ring" :class="{ r1: i === MAP.radii.length - 1 }" :cx="MAP.cx" :cy="MAP.cy" :r="r" />
            <line v-for="(l, i) in links" :key="i" class="sr-line" :class="l.kind" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" />
            <rect class="sr-hub" :x="HUB.x - 13" :y="HUB.y - 13" width="26" height="26" rx="8" />
            <text :x="HUB.x + 24" :y="HUB.y + 5">The hub</text>
            <circle class="hub" :cx="MAP.cx" :cy="MAP.cy" r="26" /><circle class="core" :cx="MAP.cx" :cy="MAP.cy" r="7" />
            <text :x="MAP.cx" :y="MAP.cy + 46" text-anchor="middle" class="sub">The bridge</text>
            <g v-for="d in dots" :key="d.s.switch" class="sr-dot" :class="{ on: on?.has(d.s.switch) }" :data-switch="d.s.switch" :data-state="d.s.state" @click="picked = d.s.switch">
              <circle class="hit" :cx="d.x" :cy="d.y" r="22" />
              <circle v-if="card?.switch === d.s.switch && picked" class="picked" :cx="d.x" :cy="d.y" r="15" />
              <circle :class="hollow(d.s.state)" :cx="d.x" :cy="d.y" r="8" />
              <text :x="d.label.x" :y="d.label.y" :text-anchor="d.label.anchor">{{ d.s.room ?? d.s.name }}</text>
              <text v-if="d.s.room" :x="d.label.x" :y="d.label.y + 16" :text-anchor="d.label.anchor" class="sub">{{ d.s.name }}</text>
            </g>
          </svg>
          <div class="sr-side">
            <p class="sr-say" :class="reach.tone"><span v-if="reach.tone === 'busy'" class="pulse-dot"></span><i v-else></i>{{ reach.say }}</p>
            <div v-if="card" class="sr-card" :class="{ bad: card.card.bad }">
              <h3>{{ card.card.title }}</h3>
              <p v-for="t in card.card.text" :key="t">{{ t }}</p>
              <dl v-if="card.card.rows.length"><template v-for="[k, v] in card.card.rows" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></dl>
              <p v-if="card.card.after">{{ card.card.after }}</p>
            </div>
            <ul class="sr-key" v-if="!picked">
              <li v-for="g in rings" :key="g.ring">
                <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
                  <circle v-for="(r, i) in [4, 8, 12]" :key="r" cx="13" cy="13" :r="r" :class="{ on: i === g.ring }" />
                </svg>
                <b>{{ g.title }}</b><span>{{ g.switches.length }}</span>
              </li>
            </ul>
            <div class="sr-groups">
              <template v-for="g in rings" :key="g.ring">
                <h3 v-if="g.switches.length">{{ g.title }}</h3>
                <ul><li v-for="s in g.switches" :key="s.switch" :class="hollow(s.state)" @click="picked = s.switch">
                  <i></i><span><b>{{ s.room ?? s.name }}</b><em v-if="s.room"> · {{ s.name }}</em></span><small>{{ word(s) }}</small></li></ul>
              </template>
              <template v-for="g in outside" :key="g.title">
                <h3>{{ g.title }}</h3>
                <ul><li v-for="s in g.switches" :key="s.switch" :class="hollow(s.state)" @click="picked = s.switch">
                  <i></i><span><b>{{ s.room ?? s.name }}</b><em v-if="s.room"> · {{ s.name }}</em></span><small>{{ word(s) }}</small></li></ul>
              </template>
            </div>
            <template v-if="!picked">
              <ul class="sr-legend">
                <li><svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true"><line class="sr-line wifi" x1="1" y1="5" x2="33" y2="5" /></svg>The hub reaches the bridge over Wi‑Fi</li>
                <li><svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true"><line class="sr-line own" x1="1" y1="5" x2="33" y2="5" /></svg>The bridge talks to this one switch</li>
              </ul>
              <div v-if="ask?.running" class="sr-card sr-ask">
                <h3>{{ ask.running.title }}</h3>
                <div class="sr-bar"><b :style="{ width: `${Math.max(4, ask.running.part * 100)}%` }"></b></div>
                <p>{{ ask.running.text }}</p>
              </div>
              <div v-else-if="ask?.offer" class="sr-card sr-ask">
                <h3>{{ ask.offer.title }}</h3>
                <p v-for="t in ask.offer.text" :key="t">{{ t }}</p>
                <button class="button small" :disabled="busy" @click="find">{{ ask.offer.button }}</button>
              </div>
              <p class="sr-how" v-else-if="anyLinks(switches)">Tap a switch to see which switches it hears, and a way its messages get to the hub.</p>
              <p class="sr-how" v-else>Switches pass messages along to each other, so one far from the bridge still reaches the hub. The nearer the middle, the fewer hands a message goes through.</p>
            </template>
            <div class="sr-foot" v-if="reach.can && switches.length">
              <template v-if="picked">
                <button class="button small" :class="{ busy }" :disabled="busy" @click="check(picked)">{{ reach.checking || asking ? 'Checking' : 'Check this one' }}</button>
                <button class="button small ghost" @click="picked = null">Back to all</button>
              </template>
              <template v-else>
                <button class="button small" :class="{ busy }" :disabled="busy" @click="check(null)">{{ reach.checking ? 'Checking' : 'Check them now' }}</button>
                <span>{{ reach.checking ? 'No light changes.' : reach.checked ? `Checked ${reach.checked}` : 'It asks each switch. No light changes.' }}</span>
              </template>
            </div>
            <p class="sr-found" v-if="ask?.found && !picked">{{ ask.found }} <button :disabled="busy" @click="find">Look again</button></p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
