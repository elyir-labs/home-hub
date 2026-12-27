<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { getCatalog, startFlow, getFlow, submitFlow, cancelFlow, setCredentials, type CatalogItem, type Step, type Field } from '../api'
import { notify } from '../store'
import { everyDevice, matterUp, sharedFirst, sharedRow, whatArrived, type Act, type Caught, type Working } from '../adding'
import Icon from '../Icon.vue'
import { parseKeyFile, keyFileWarning } from '../keyfile'
import { t } from '../words'
import { atHome } from '../door'
import Words from '../words/Words.vue'
import { askHelper, nestAddress, onComputer, type HelperLink } from '../nest'

/*
 * SIGN IN TO IT. Beat two for anything that came with its own app: Hue, Sonos, a doorbell, a
 * thermostat. The proof is not on the object at all -- it is an account, and the maker holds it.
 *
 * This is the one route the house does not finish alone, and the screen says so plainly rather than
 * pretending: it opens the maker's page, and comes back when they are done. Everything the makers'
 * own forms ask for is drawn here in the panel's own furniture, so a person never falls through into
 * somebody else's design half way through adding a lamp.
 *
 * It ends in an ENTRY, not a device -- one account can bring in six lights and a speaker at once --
 * so beat four asks the rooms under New devices instead of pretending there is one room to ask about.
 *
 * design/adding/Proving.dc.html.
 */
const props = defineProps<{ on?: string | null }>()
const emit = defineEmits<{ working: [Working], caught: [Caught], wrong: [string, boolean?], acts: [Act[]], head: [string], proof: [string, string?] }>()

const step = ref<Step | null>(null)
const before = everyDevice()
const values = reactive<Record<string, any>>({})
const busy = ref(false), q = ref(''), catalog = ref<CatalogItem[] | null>(null), error = ref('')
const warn = ref(''), hints = ref<Record<string, string>>({}), fileName = ref('')
const matches = computed(() => {
  const s = q.value.trim().toLowerCase()
  if (!s || !catalog.value) return []
  return catalog.value.filter(c => c.name.toLowerCase().includes(s) || c.domain.includes(s) || (c.brand ?? '').toLowerCase().includes(s)).slice(0, 8)
})
/* Somebody holding a thermostat that joins by code searches for what it is, not who made it
   (design/matter-thermostat/, C). */
const thermostat = computed(() => {
  const s = q.value.trim().toLowerCase()
  const w = t('adding.thermostatWord')
  return matterUp() && s.length > 3 && (w.startsWith(s) || s.startsWith(w))
})
async function loadCatalog() { if (!catalog.value) try { catalog.value = await getCatalog() } catch {} }

const blank = (f: Field) => f.default ?? (f.kind === 'boolean' ? false : '')
function show(s: Step) {
  step.value = s; error.value = ''; warn.value = ''; fileName.value = ''
  for (const k of Object.keys(values)) delete values[k]
  for (const f of s.fields ?? []) values[f.name] = f.kind === 'section' ? Object.fromEntries((f.fields ?? []).map(g => [g.name, blank(g)])) : blank(f)
  if (s.title) emit('head', s.type === 'credentials' && s.handler === 'nest' ? t('nest.needsComputerHead') : s.title)
  if (s.type === 'progress') { emit('working', { text: s.progress || t('adding.askingDevices') }); pollSoon() }
  if (s.type === 'create_entry') arrived(s.entry_title || s.kind)
  if (s.type === 'abort') { emit('head', t('adding.notAdded')); emit('wrong', `${s.reason}${s.hint ? ' ' + s.hint : ''}`, !!s.retry) }
}
/* An entry is not a device, but what it brought can be seen arriving, and a thermostat paired over HomeKit
   is one or two things somebody is standing next to -- so it is placed here, like anything else added by
   hand (design/arrived/). Only an add too big for one screen goes on to New devices. */
async function arrived(from: string) {
  emit('working', { text: t('adding.bringingIn', { from }) })
  emit('caught', await whatArrived(before, 6, from))
}
/* what goes back to the house: filled-in fields, numbers as numbers, a section as its own object */
function answers(fields: Field[], vals: Record<string, any>): Record<string, unknown> {
  return Object.fromEntries(fields.flatMap(f => {
    if (f.kind === 'section') return [[f.name, answers(f.fields ?? [], vals[f.name] ?? {})]]
    const v = vals[f.name]
    if (v === '' && !f.required) return []
    return [[f.name, f.kind === 'number' ? Number(v) : v]]
  }))
}
/* A conversation that was handed over can be gone by the time it is opened: used up by a first try,
   answered on another screen, or forgotten by the hub. That is not a failure worth a whole screen --
   and it must never be a dead end after "Try again", which is exactly where it used to land. So it
   falls back to the way in that always works, and says why it is asking again. */
const gone = ref(false)
async function open(flowId: string) {
  busy.value = true
  try { show(await getFlow(flowId)) } catch { gone.value = true; loadCatalog() }
  busy.value = false
}
/* A Nest that Google Home can share comes in by its code, with no key of the home's own; the account is
   the way on from there (design/nest/). */
async function begin(c: CatalogItem | { domain: string }, account = false) {
  const first = account ? null : sharedFirst(c.domain)
  if (first) return emit('proof', 'code', first)
  busy.value = true; q.value = ''
  try { show(await startFlow(c.domain)) } catch (e: any) { emit('wrong', t('adding.couldntStart', { why: e.message }), false) }
  busy.value = false
}
async function submit(data?: Record<string, unknown>) {
  if (!step.value || busy.value) return
  if (step.value.type === 'credentials') {
    if (!values.client_id?.trim() || !values.client_secret?.trim()) { error.value = t('adding.bothNeeded'); return }
    busy.value = true
    const h = hints.value; hints.value = {}
    try { show(await setCredentials(step.value.handler, values.client_id.trim(), values.client_secret.trim(), h)) } catch (e: any) { error.value = e.message; hints.value = h }
    busy.value = false; return
  }
  if (!step.value.flow_id) return
  busy.value = true
  const body = data ?? answers(step.value.fields ?? [], values)
  try { show(await submitFlow(step.value.flow_id, body)) } catch (e: any) { error.value = e.message }
  busy.value = false
}
let poll: number | undefined
function pollSoon() { clearTimeout(poll); poll = window.setTimeout(async () => { if (step.value?.type === 'progress' && step.value.flow_id) try { show(await getFlow(step.value.flow_id)) } catch {} }, 2000) }

const away = computed(() => step.value?.type === 'external' && !atHome())

/* NEST'S KEY IS A COMPUTER'S JOB (design/nest/, A with B's button). Google's developer pages can't be done on a wall,
   so the key step says so, gives the address to type on a computer at home, and offers to ask somebody else. */
const nestKey = computed(() => step.value?.type === 'credentials' && step.value.handler === 'nest')
const computer = onComputer(window)
const here = nestAddress(location.host)
const helper = ref<HelperLink | null>(null)
async function ask() {
  busy.value = true; error.value = ''
  try { helper.value = await askHelper(); emit('head', t('nest.sendHead')) } catch (e: any) { error.value = e.message }
  busy.value = false
}
async function shareLink() {
  const url = helper.value?.url
  if (!url) return
  try { if (navigator.share) return await navigator.share({ url }) } catch { return }
  copy(url)
}

/* The key file a maker's console hands out: choose it, drop it, or paste its text into either box. Read here,
   never sent anywhere; only the two fields go to the hub, plus the project ID for a later step. */
function absorb(text: string, name = ''): boolean {
  const k = parseKeyFile(text)
  if (!k) return false
  values.client_id = k.client_id; values.client_secret = k.client_secret
  hints.value = k.project_id ? { cloud_project_id: k.project_id } : {}
  warn.value = keyFileWarning(k, step.value?.redirect_url) ?? ''
  fileName.value = name || t('adding.pastedKey'); error.value = ''
  return true
}
async function fromFile(f: File | undefined | null) {
  if (!f) return
  if (!absorb(await f.text(), f.name)) error.value = t('adding.notKeyFile', { name: f.name })
}
const picked = (e: Event) => { const i = e.target as HTMLInputElement; fromFile(i.files?.[0]); i.value = '' }
const dropped = (e: DragEvent) => fromFile(e.dataTransfer?.files?.[0])
function pasted(e: ClipboardEvent) { const t = e.clipboardData?.getData('text') ?? ''; if (t.trim().startsWith('{') && absorb(t)) e.preventDefault() }
async function copy(text: string) { try { await navigator.clipboard.writeText(text); notify(t('adding.copied')) } catch { notify(text) } }

/* What this piece needs offering. The shell says them in the house's order, with the way out last. */
watch([step, helper], ([s]) => {
  if (!s) return emit('acts', [])
  if (nestKey.value && helper.value) return emit('acts', [{ label: t('nest.share'), primary: true, run: shareLink }, { label: t('nest.copy'), run: () => copy(helper.value!.url) }])
  if (nestKey.value) return emit('acts', [
    ...(computer ? [{ label: t('nest.openSteps'), primary: true, run: () => { window.location.href = '/nest' } }] : []),
    { label: t('nest.askSomeone'), primary: !computer, run: ask }])
  if (s.type === 'credentials' || s.type === 'form') emit('acts', [{ label: s.type === 'form' && !s.fields?.length ? t('adding.addIt') : t('common.continue'), primary: true, run: () => submit() }])
  else if (s.type === 'external' && away.value) emit('acts', [])
  else if (s.type === 'external') emit('acts', [
    { label: t('adding.openTheirPage'), primary: true, run: () => window.open(s.url, '_blank', 'noopener') },
    { label: t('adding.doneThat'), run: () => s.flow_id && getFlow(s.flow_id).then(show) },
  ])
  else emit('acts', [])
}, { immediate: true, deep: true })

/* Walking away from a flow this screen started closes it, so the hub is not left holding a half-asked
   question. A conversation handed over by somebody else is not this screen's to close. */
const brand = props.on?.startsWith('brand:') ? props.on.slice(6) : null
onMounted(() => { if (brand) begin({ domain: brand }, true); else if (props.on) open(props.on); else loadCatalog() })
onUnmounted(() => {
  clearTimeout(poll)
  const own = step.value?.flow_id !== props.on
  if (own && step.value?.flow_id && ['form', 'menu', 'external'].includes(step.value.type)) cancelFlow(step.value.flow_id)
})
</script>

<template>
  <!-- no flow yet: which maker is it -->
  <template v-if="!step && !brand">
    <button class="way shared-row" v-if="sharedRow() && !gone && !brand" @click="emit('proof', 'code', 'google')">
      <span class="way-icon"><Icon name="home" :size="21" /></span>
      <span class="way-text"><span class="way-title">{{ t('adding.sharedRow') }}</span><span class="way-sub">{{ t('adding.sharedRowSub') }}</span></span>
    </button>
    <p class="flow-desc" v-if="gone">{{ t('adding.searchGone') }}</p>
    <p class="flow-desc" v-else-if="sharedRow()">{{ t('adding.searchLedeOr') }}</p>
    <p class="flow-desc" v-else>{{ t('adding.searchLede') }}</p>
    <label class="search">
      <Icon name="search" :size="18" />
      <input v-model="q" @focus="loadCatalog" @input="loadCatalog" type="search" :placeholder="t('adding.searchPlaceholder')" autocomplete="off" spellcheck="false" />
    </label>
    <ul class="results" v-if="matches.length || thermostat">
      <li v-if="thermostat"><button :disabled="busy" @click="emit('proof', 'code', 'matter')"><span class="r-name">{{ t('adding.thermostatRow') }}</span><span class="r-sub">{{ t('adding.thermostatRowSub') }}</span></button></li>
      <li v-for="c in matches" :key="c.domain"><button :disabled="busy" @click="begin(c)"><span class="r-name">{{ c.name }}</span><span class="r-sub">{{ c.local ? t('adding.worksOffline') : t('adding.needsAccount') }}</span></button></li>
    </ul>
    <p class="sheet-status" v-else-if="q.trim().length > 1 && catalog && !thermostat">{{ t('adding.noMatch') }}</p>
  </template>

  <template v-else-if="step && nestKey && helper">
    <p class="flow-desc">{{ t('nest.sendLede') }}</p>
    <label class="field"><span class="field-label">{{ t('nest.linkLabel') }}</span><input class="input" readonly :value="helper.url" @focus="($event.target as HTMLInputElement).select()" /></label>
    <p class="field-hint" v-if="!helper.anywhere">{{ t('nest.atHomeOnly') }}</p>
  </template>

  <template v-else-if="step && nestKey">
    <p class="flow-desc">{{ t('nest.needsComputer') }}</p>
    <label class="field"><span class="field-label">{{ t('nest.onComputerLabel') }}</span><input class="input nest-address" readonly :value="here" /></label>
    <p class="field-hint">{{ t('nest.anyScreen') }}</p>
    <p class="error" v-if="error">{{ error }}</p>
  </template>

  <template v-else-if="step">
    <div class="flow-desc" v-if="step.description" v-html="step.description"></div>

    <template v-if="step.type === 'credentials'">
      <p class="error" v-if="error">{{ error }}</p>
      <div class="copy-row" v-if="step.redirect_url"><span class="copy-label">{{ t('adding.redirectLabel') }}</span><code class="copy-text">{{ step.redirect_url }}</code><button class="button small ghost" @click="copy(step.redirect_url!)">{{ t('adding.copy') }}</button></div>
      <label class="drop" :class="{ has: fileName }" @dragover.prevent @drop.prevent="dropped">
        <input type="file" accept=".json,application/json" hidden @change="picked" />
        <Icon :name="fileName ? 'check' : 'plus'" :size="18" />
        <span v-if="fileName"><Words k="adding.keyFileFilled"><template #file><b>{{ fileName }}</b></template></Words></span>
        <span v-else><Words k="adding.keyFileHint"><template #choose><b>{{ t('adding.keyFileChoose') }}</b></template></Words></span>
      </label>
      <p class="field-hint warn" v-if="warn">{{ warn }}</p>
      <label class="field" v-for="f in step.fields" :key="f.name">
        <span class="field-label">{{ f.label }}</span>
        <input class="input" :type="f.kind === 'password' ? 'password' : 'text'" v-model="values[f.name]" autocomplete="off" autocapitalize="off" spellcheck="false" @paste="pasted" @keydown.enter="submit()" />
      </label>
    </template>

    <template v-else-if="step.type === 'form'">
      <p class="error" v-if="step.errors?.base || error">{{ step.errors?.base || error }}</p>
      <template v-for="f in step.fields" :key="f.name">
        <details class="section" v-if="f.kind === 'section'" :open="f.expanded">
          <summary>{{ f.label }}</summary>
          <p class="field-hint" v-if="f.hint">{{ f.hint }}</p>
          <label class="field" v-for="g in f.fields" :key="g.name">
            <span class="field-label">{{ g.label }}<span v-if="!g.required" class="field-opt">{{ t('adding.optional') }}</span></span>
            <select v-if="g.kind === 'select'" v-model="values[f.name][g.name]" class="input"><option v-for="o in g.options" :key="String(o.value)" :value="o.value">{{ o.label }}</option></select>
            <span v-else-if="g.kind === 'boolean'" class="check"><input type="checkbox" v-model="values[f.name][g.name]" /><span>{{ g.hint || t('common.yes') }}</span></span>
            <input v-else class="input" :type="g.kind === 'password' ? 'password' : g.kind === 'number' ? 'number' : 'text'" v-model="values[f.name][g.name]" :placeholder="g.hint" autocomplete="off" autocapitalize="off" spellcheck="false" />
          </label>
        </details>
        <label class="field" v-else>
          <span class="field-label">{{ f.label }}<span v-if="!f.required" class="field-opt">{{ t('adding.optional') }}</span></span>
          <select v-if="f.kind === 'select'" v-model="values[f.name]" class="input"><option v-for="o in f.options" :key="String(o.value)" :value="o.value">{{ o.label }}</option></select>
          <span v-else-if="f.kind === 'boolean'" class="check"><input type="checkbox" v-model="values[f.name]" /><span>{{ f.hint || t('common.yes') }}</span></span>
          <input v-else class="input" :type="f.kind === 'password' ? 'password' : f.kind === 'number' ? 'number' : 'text'" v-model="values[f.name]" :placeholder="f.hint" autocomplete="off" autocapitalize="off" spellcheck="false" @keydown.enter="submit()" />
          <span class="field-hint" v-if="f.hint && f.kind !== 'boolean'">{{ f.hint }}</span>
          <span class="field-err" v-if="step.errors?.[f.name]">{{ step.errors[f.name] }}</span>
        </label>
      </template>
    </template>

    <template v-else-if="step.type === 'menu'">
      <div class="menu">
        <button v-for="o in step.options" :key="o.id" class="menu-item" :disabled="busy" @click="submit({ next_step_id: o.id })">{{ o.label }}<Icon name="back" :size="16" class="flip" /></button>
      </div>
    </template>

    <template v-else-if="step.type === 'external'">
      <p class="flow-desc" v-if="away">{{ t('adding.externalAway') }}</p>
      <p class="flow-desc" v-else><Words k="adding.external"><template #address><b>{{ step.ha_url }}</b></template></Words></p>
    </template>
  </template>
</template>
