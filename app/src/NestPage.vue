<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
/*
 * The Nest steps, on a computer, at /nest (design/nest/ComputerA, A with B's button).
 *
 * Six steps, one open at a time, the list beside them saying how far it has got. A green tick is one the house
 * checked itself; the first two are the person's word, because Google does not let the house see them. Whoever is
 * here walked away yesterday or is somebody the household asked to help: the list is the hub's, so it picks up
 * where it was on any screen. A helper stops at the sign-in, which is the household's own account.
 *
 * None of the house is loaded behind it. This page holds a grant for this one job (nest.ts says how).
 */
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import Icon from './Icon.vue'
import Words from './words/Words.vue'
import { t } from './words'
import { parseKeyFile } from './keyfile'
import { GOOGLE, STEP_TITLE, answer, getNestSetup, giveKey, openNestSetup, sayDone, ticked, type NestSetup } from './nest'

const link = new URLSearchParams(location.search).get('h')
const st = ref<NestSetup | null>(null)
const shut = ref(false), busy = ref(false), error = ref(''), code = ref(''), note = ref('')
const key = reactive({ id: '', secret: '', file: '', hints: {} as Record<string, string> })
const answers = reactive<Record<string, string>>({})

async function load() {
  try { st.value = await getNestSetup(); shut.value = false; error.value = '' }
  catch (e: any) { if (e.status === 401 || e.status === 403) shut.value = true; else error.value = e.message }
}
async function open(how: { link?: string; code?: string }) {
  busy.value = true; error.value = ''
  try {
    await openNestSetup(how)
    if (how.link) history.replaceState(null, '', '/nest')     // spent: a reload must not try it again
    await load()
  } catch (e: any) { error.value = e.message }
  busy.value = false
}
async function act(run: () => Promise<NestSetup>) {
  if (busy.value) return
  busy.value = true; error.value = ''
  try { st.value = await run() } catch (e: any) { error.value = e.message }
  busy.value = false
}

const at = computed(() => st.value?.at ?? null)
const index = computed(() => (st.value?.steps.findIndex(s => s.id === at.value) ?? -1) + 1)
const flow = computed(() => st.value?.flow ?? null)
const fields = computed(() => flow.value?.type === 'form' ? flow.value.fields ?? [] : [])

/* The key file Google hands out fills both boxes, and carries the Cloud project's ID for step four. Read here and
   never sent anywhere; only the two values and that ID go to the hub. */
async function fromFile(f: File | undefined | null) {
  if (!f) return
  const k = parseKeyFile(await f.text())
  if (!k) { error.value = t('adding.notKeyFile', { name: f.name }); return }
  key.id = k.client_id; key.secret = k.client_secret; key.file = f.name; error.value = ''
  key.hints = k.project_id ? { cloud_project_id: k.project_id } : {}
}
const dropped = (e: DragEvent) => fromFile(e.dataTransfer?.files?.[0])
const picked = (e: Event) => { const i = e.target as HTMLInputElement; fromFile(i.files?.[0]); i.value = '' }
function sendKey() {
  if (!key.id.trim() || !key.secret.trim()) { error.value = t('nest.bothNeeded'); return }
  act(() => giveKey(key.id.trim(), key.secret.trim(), key.hints))
}
function sendAnswers() {
  const data = Object.fromEntries(fields.value.map(f => [f.name, (answers[f.name] ?? f.default ?? '').toString().trim()]))
  act(() => answer(data)).then(() => { for (const k of Object.keys(answers)) delete answers[k] })
}
async function copy(text: string) { try { await navigator.clipboard.writeText(text); note.value = t('nest.copied') } catch { note.value = text } }

let poll: number | undefined
onMounted(async () => {
  if (link) await open({ link }); else await load()
  /* The house moves some steps on by itself -- a sign-in on another screen, the first devices arriving -- so the
     page asks again now and then rather than waiting to be told. */
  poll = window.setInterval(() => { if (!shut.value && !busy.value) load() }, 5000)
})
onUnmounted(() => clearInterval(poll))
</script>

<template>
  <main class="setup nest-setup">
    <!-- not let in yet: a link that did not work, or the passcode -->
    <section class="setup-page" v-if="shut || (!st && !error)">
      <span class="setup-mark"><Icon name="home" :size="30" /></span>
      <h1 class="display">{{ t('nest.title') }}</h1>
      <p class="setup-lede" v-if="link && busy">{{ t('nest.opening') }}</p>
      <template v-else-if="shut">
        <p class="setup-lede" v-if="link">{{ error }}</p>
        <template v-else>
          <p class="setup-lede">{{ t('nest.openLede') }}</p>
          <label class="field"><span class="field-label">{{ t('nest.codeLabel') }}</span>
            <input class="input" v-model="code" type="password" inputmode="numeric" autocomplete="off" @keydown.enter="open({ code })" /></label>
          <p class="error" v-if="error">{{ error }}</p>
          <div class="setup-actions"><button class="button big" :class="{ busy }" @click="open({ code })">{{ t('nest.start') }}</button></div>
        </template>
      </template>
    </section>

    <section class="nest-card" v-else-if="st">
      <div class="nest-list">
        <h1 class="nest-title">{{ t('nest.title') }}</h1>
        <ul>
          <li v-for="s in st.steps" :key="s.id" class="nest-tick" :class="[s.state]">
            <i><Icon v-if="ticked(s.state)" name="check" :size="13" /></i>{{ STEP_TITLE[s.id] }}
          </li>
        </ul>
        <p class="nest-note">{{ t('nest.tickNote') }}</p>
      </div>

      <div class="nest-step" v-if="at === null">
        <h2>{{ st.helper ? t('nest.hearDoneHelper') : t('nest.hearDone') }}</h2>
      </div>

      <div class="nest-step" v-else>
        <div class="nest-of">{{ t('nest.stepOf', { n: index, of: st.of }) }}</div>
        <h2>{{ STEP_TITLE[at] }}</h2>
        <p class="error" v-if="error">{{ error }}</p>

        <template v-if="at === 'project'">
          <p class="flow-desc">{{ t('nest.projectDo') }}</p>
          <p class="flow-desc" v-if="st.helper">{{ t('nest.projectHelper') }}</p>
          <div class="flow-actions">
            <a class="button" :href="GOOGLE.project" target="_blank" rel="noopener">{{ t('nest.openGoogle') }}</a>
            <button class="button ghost" @click="act(() => sayDone('project'))">{{ t('nest.doneThat') }}</button>
          </div>
        </template>

        <template v-else-if="at === 'services'">
          <p class="flow-desc">{{ t('nest.servicesDo') }}</p>
          <div class="flow-desc"><ol>
            <li><a :href="GOOGLE.sdm" target="_blank" rel="noopener">{{ t('nest.servicesSdm') }}</a></li>
            <li><a :href="GOOGLE.pubsub" target="_blank" rel="noopener">{{ t('nest.servicesPubsub') }}</a></li>
          </ol></div>
          <div class="flow-actions"><button class="button" @click="act(() => sayDone('services'))">{{ t('nest.doneThat') }}</button></div>
        </template>

        <template v-else-if="at === 'key'">
          <div class="flow-desc"><ol>
            <li><Words k="nest.keyConsent"><template #page><a :href="GOOGLE.consent" target="_blank" rel="noopener">{{ t('nest.consentPage') }}</a></template></Words></li>
            <li><Words k="nest.keyClient"><template #page><a :href="GOOGLE.credentials" target="_blank" rel="noopener">{{ t('nest.keyPage') }}</a></template></Words></li>
            <li>{{ t('nest.keyRedirect') }} <span class="nest-copy"><code>{{ GOOGLE.redirect }}</code><button class="button small ghost" @click="copy(GOOGLE.redirect)">{{ t('nest.copy') }}</button></span></li>
          </ol></div>
          <label class="drop" :class="{ has: key.file }" @dragover.prevent @drop.prevent="dropped">
            <input type="file" accept=".json,application/json" hidden @change="picked" />
            <Icon :name="key.file ? 'check' : 'plus'" :size="18" />
            <span v-if="key.file">{{ t('nest.keyFilled', { file: key.file }) }}</span>
            <span v-else><Words k="nest.keyFile"><template #choose><b>{{ t('nest.keyChoose') }}</b></template></Words></span>
          </label>
          <div class="nest-two">
            <label class="field"><span class="field-label">{{ t('nest.clientId') }}</span><input class="input" v-model="key.id" autocomplete="off" spellcheck="false" /></label>
            <label class="field"><span class="field-label">{{ t('nest.clientSecret') }}</span><input class="input" type="password" v-model="key.secret" autocomplete="off" spellcheck="false" /></label>
          </div>
          <p class="sheet-status"><span class="pulse-dot"></span> {{ t('nest.keyChecks') }}</p>
          <div class="flow-actions"><button class="button" :class="{ busy }" @click="sendKey">{{ t('nest.continue') }}</button></div>
        </template>

        <template v-else-if="at === 'nest'">
          <p class="flow-desc"><Words k="nest.nestPay"><template #page><a :href="GOOGLE.deviceAccess" target="_blank" rel="noopener">{{ t('nest.deviceAccess') }}</a></template></Words></p>
          <p class="flow-desc">{{ t('nest.nestThen') }}</p>
          <label class="field" v-for="f in fields" :key="f.name"><span class="field-label">{{ f.label }}</span>
            <input class="input" :placeholder="f.default ?? ''" v-model="answers[f.name]" autocomplete="off" spellcheck="false" @keydown.enter="sendAnswers" />
            <span class="field-err" v-if="flow?.errors?.[f.name]">{{ flow.errors[f.name] }}</span></label>
          <div class="flow-actions"><button class="button" :class="{ busy }" @click="sendAnswers">{{ t('nest.continue') }}</button></div>
        </template>

        <template v-else-if="at === 'signin'">
          <p class="flow-desc" v-if="st.helper">{{ t('nest.signInHelper') }}</p>
          <template v-else>
            <p class="flow-desc">{{ t('nest.signInDo') }}</p>
            <p class="flow-desc">{{ t('nest.signInWarn') }}</p>
            <p class="flow-desc" v-if="flow?.ha_url"><Words k="nest.signInAddress"><template #address><b>{{ flow.ha_url }}</b></template></Words></p>
            <div class="flow-actions">
              <a class="button" v-if="flow?.url" :href="flow.url" target="_blank" rel="noopener">{{ t('nest.signInButton') }}</a>
              <button class="button ghost" @click="load">{{ t('nest.checkAgain') }}</button>
            </div>
          </template>
        </template>

        <template v-else-if="at === 'hear'">
          <template v-if="flow?.type === 'form'">
            <p class="flow-desc">{{ t('nest.hearConfirm') }}</p>
            <div class="flow-desc" v-if="flow.description" v-html="flow.description"></div>
            <div class="flow-actions"><button class="button" :class="{ busy }" @click="sendAnswers">{{ t('nest.continue') }}</button></div>
          </template>
          <p class="sheet-status" v-else><span class="pulse-dot"></span> {{ t('nest.hearWaiting') }}</p>
        </template>
        <p class="nest-said" v-if="note">{{ note }}</p>
      </div>
    </section>

    <section class="setup-page" v-else><p class="setup-lede">{{ error }}</p></section>
  </main>
</template>
