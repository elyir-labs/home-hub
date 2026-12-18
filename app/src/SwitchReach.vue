<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { checkSwitches, findSwitchLinks, getSwitchReach, removeSwitches, restoreSwitches } from './api'
import { notify } from './store'
import { HUB, MAP, anyLinks, groups, labelAt, lines, lit, outsiders, place, shown, word, type Reach, type ReachSwitch } from './switchReach'
import Icon from './Icon.vue'
import { t } from './words'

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

/* Taking out a switch that is gone (design/switch-remove/, B with A's button). What was just removed keeps its dot,
   its row and its card, drained, and is the way back; it goes when the sheet is closed, never under the finger. */
const removed = ref<{ s: ReachSwitch; label: string; i: number }[]>([])
const order: string[] = []
async function remove(ids: string[]) {
  if (busy.value) return
  const alone = !listed.value
  const was = ids.map((id) => ({ s: switches.value.find((s) => s.switch === id)!, label: gone.value?.rows.find((r) => r.switch === id)?.label ?? '', i: switches.value.findIndex((s) => s.switch === id) })).filter((r) => r.s)
  asking.value = true
  try {
    reach.value = await removeSwitches(ids)
    removed.value = [...removed.value, ...was]
    if (alone) picked.value = ids[0]
  } catch (e: any) { notify(e.message, 'error') }
  asking.value = false
}
async function back(id: string) {
  if (busy.value) return
  asking.value = true
  try { reach.value = await restoreSwitches([id]); removed.value = removed.value.filter((r) => r.s.switch !== id); window.clearTimeout(timer); timer = window.setTimeout(load, 1000) }
  catch (e: any) { notify(e.message, 'error') }
  asking.value = false
}

const live = computed(() => reach.value?.switches ?? [])
const switches = computed(() => {
  const all = [...live.value]
  for (const r of [...removed.value].sort((a, b) => a.i - b.i)) if (!all.some((l) => l.switch === r.s.switch)) all.splice(Math.min(r.i, all.length), 0, r.s)
  return all
})
const gone = computed(() => reach.value?.gone ?? null)
const out = computed(() => removed.value.find((r) => r.s.switch === picked.value) ?? null)
const listed = computed(() => !picked.value && !!gone.value && (removed.value.length > 0 || gone.value.rows.length > 1))
const rows = computed(() => {
  const all = [...(gone.value?.rows ?? []).map((r) => ({ ...r, out: false })),
    ...removed.value.map((r) => ({ switch: r.s.switch, label: r.label || r.s.card.title, since: gone.value?.removed ?? '', out: true }))]
  const rank = new Map(all.map((r, n) => [r.switch, order.includes(r.switch) ? order.indexOf(r.switch) : order.length + n]))
  return all.sort((a, b) => rank.get(a.switch)! - rank.get(b.switch)!)
})
watch(rows, (now) => { for (const r of now) if (!order.includes(r.switch)) order.push(r.switch) }, { immediate: true })
const dots = computed(() => place(switches.value).map((d) => ({ ...d, label: labelAt(d) })))
const rings = computed(() => groups(switches.value))
const links = computed(() => lines(dots.value, picked.value))
const on = computed(() => lit(switches.value, picked.value))
const outside = computed(() => outsiders(switches.value))
const card = computed(() => shown(picked.value ? switches.value : live.value, picked.value))
const busy = computed(() => asking.value || !!reach.value?.checking || !!reach.value?.links?.running)
const ask = computed(() => reach.value?.links ?? null)
const hollow = (state: string) => (state === 'waiting' || state === 'unknown' || state === 'unset' ? 'wait' : state)

function key(e: KeyboardEvent) { if (e.key === 'Escape') emit('close') }
onMounted(() => { load(); window.addEventListener('keydown', key) })
onUnmounted(() => { window.clearTimeout(timer); window.removeEventListener('keydown', key) })
</script>

<template>
  <div class="sheet-back" @click.self="emit('close')">
    <div class="sheet sr" role="dialog" :aria-label="t('switches.reachTitle')">
      <div class="sheet-head">
        <h2 class="display">{{ t('switches.reachTitle') }}</h2>
        <button class="round sheet-close" @click="emit('close')" :aria-label="t('common.close')"><Icon name="close" :size="20" /></button>
      </div>
      <div class="sheet-body" v-if="reach">
        <div class="sr-two">
          <svg class="sr-map" :class="{ quiet: on }" :viewBox="`0 0 ${MAP.w} ${MAP.h}`" role="img" :aria-label="t('switches.mapLabel')">
            <circle v-for="(r, i) in [...MAP.radii].reverse()" :key="r" class="ring" :class="{ r1: i === MAP.radii.length - 1 }" :cx="MAP.cx" :cy="MAP.cy" :r="r" />
            <line v-for="(l, i) in links" :key="i" class="sr-line" :class="l.kind" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" />
            <rect class="sr-hub" :x="HUB.x - 13" :y="HUB.y - 13" width="26" height="26" rx="8" />
            <text :x="HUB.x + 24" :y="HUB.y + 5">{{ t('switches.theHub') }}</text>
            <circle class="hub" :cx="MAP.cx" :cy="MAP.cy" r="26" /><circle class="core" :cx="MAP.cx" :cy="MAP.cy" r="7" />
            <text :x="MAP.cx" :y="MAP.cy + 46" text-anchor="middle" class="sub">{{ t('switches.theBridge') }}</text>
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
            <div v-if="out?.s.card.removed" class="sr-card sr-gone out">
              <h3>{{ out.s.card.removed.title }}</h3>
              <p v-for="line in out.s.card.removed.text" :key="line">{{ line }}</p>
              <div class="sr-act"><button class="button small ghost" :disabled="busy" @click="back(out.s.switch)">{{ out.s.card.removed.button }}</button></div>
            </div>
            <div v-else-if="listed && gone" class="sr-card sr-gone" :class="{ bad: gone.rows.length }">
              <h3>{{ gone.title }}</h3>
              <p>{{ gone.text }}</p>
              <ul>
                <li v-for="r in rows" :key="r.switch" :class="{ out: r.out }" :data-switch="r.switch">
                  <b @click="picked = r.switch">{{ r.label }}</b><small>{{ r.since }}</small>
                  <button class="button small ghost" :disabled="busy" @click="r.out ? back(r.switch) : remove([r.switch])">{{ r.out ? gone.back : gone.remove }}</button>
                </li>
              </ul>
              <button v-if="gone.all" class="button small" :disabled="busy" @click="remove(gone.all.switches)">{{ gone.all.button }}</button>
            </div>
            <div v-else-if="card" class="sr-card" :class="{ bad: card.card.bad }">
              <h3>{{ card.card.title }}</h3>
              <p v-for="line in card.card.text" :key="line">{{ line }}</p>
              <dl v-if="card.card.rows.length"><template v-for="[k, v] in card.card.rows" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></dl>
              <p v-if="card.card.after">{{ card.card.after }}</p>
              <template v-if="card.card.remove">
                <p>{{ card.card.remove.text }}</p>
                <div class="sr-act"><button class="button small" :disabled="busy" @click="remove([card.switch])">{{ card.card.remove.button }}</button></div>
              </template>
            </div>
            <ul class="sr-key" v-if="!picked && !listed">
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
              <ul class="sr-legend" v-if="!listed">
                <li><svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true"><line class="sr-line wifi" x1="1" y1="5" x2="33" y2="5" /></svg>{{ t('switches.legendWifi') }}</li>
                <li><svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true"><line class="sr-line own" x1="1" y1="5" x2="33" y2="5" /></svg>{{ t('switches.legendOwn') }}</li>
              </ul>
              <div v-if="ask?.running" class="sr-card sr-ask">
                <h3>{{ ask.running.title }}</h3>
                <div class="sr-bar"><b :style="{ width: `${Math.max(4, ask.running.part * 100)}%` }"></b></div>
                <p>{{ ask.running.text }}</p>
              </div>
              <div v-else-if="ask?.offer" class="sr-card sr-ask">
                <h3>{{ ask.offer.title }}</h3>
                <p v-for="line in ask.offer.text" :key="line">{{ line }}</p>
                <button class="button small" :disabled="busy" @click="find">{{ ask.offer.button }}</button>
              </div>
              <p class="sr-how" v-else-if="anyLinks(switches)">{{ t('switches.howLinks') }}</p>
              <p class="sr-how" v-else>{{ t('switches.howRings') }}</p>
            </template>
            <div class="sr-foot" v-if="reach.can && switches.length">
              <template v-if="picked">
                <button v-if="!out" class="button small" :class="{ busy }" :disabled="busy" @click="check(picked)">{{ reach.checking || asking ? t('switches.checking') : t('switches.checkThis') }}</button>
                <button class="button small ghost" @click="picked = null">{{ t('switches.backToAll') }}</button>
              </template>
              <template v-else>
                <button class="button small" :class="{ busy }" :disabled="busy" @click="check(null)">{{ reach.checking ? t('switches.checking') : t('switches.checkNow') }}</button>
                <span>{{ reach.checking ? t('switches.noLightChanges') : reach.checked ? t('switches.checked', { when: reach.checked }) : t('switches.asksEach') }}</span>
              </template>
            </div>
            <p class="sr-found" v-if="ask?.found && !picked">{{ ask.found }} <button :disabled="busy" @click="find">{{ t('switches.lookAgain') }}</button></p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
