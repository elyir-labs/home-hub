<!--
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<script setup lang="ts">
import { CANCELED } from './code'
/*
 * People and phones. Who the house knows and who is in, as the house sees it;
 * the phones that belong to it, with one way out each; and how one more person
 * joins. A person is still a phone -- the house goes onto their phone and that
 * phone is theirs from then on (docs/settings.md, People) -- but since 12 December
 * 2026 a phone can come in with its person's Elyir account rather than a code
 * (design/account-signin/, B): who the house belongs to, who is invited, and each
 * phone let in that way, said at the top while it is new.
 *
 * The phones used to live on the hub page. They are about who, not about the
 * little computer, so they moved here with the people they belong to.
 */
import { computed, onMounted, ref } from 'vue'
import { store, notify, holdsKeys, loadMe, loadPhones } from './store'
import { getAddress, letOut, removePhone, type AddressState, type Phone } from './api'
import { staysHome, switchFor } from './move'
import { offersOutside } from './address'
import { shell } from './inapp'
import AwayAsk from './AwayAsk.vue'
import { seen } from './seen'
import { initials, personTone } from './people'
import Icon from './Icon.vue'
import PhoneSteps from './PhoneSteps.vue'
import HandOverSheet from './HandOverSheet.vue'
import InviteSheet from './InviteSheet.vue'
import { arrivals, arrivalLine, belongsTo, initialOf, memberLine, removeMember, linkElyir, placeWords, roleWords, type Member } from './elyir'
import { inApp, linkCode } from './inapp'
import { locale } from './lang'
import { t } from './words'

const people = computed(() => store.presence?.people ?? [])
const state = (home: boolean | null) => home === true ? t('people.stateHome') : home === false ? t('people.stateAway') : t('people.stateNotSure')

/* the phones that belong to the house: who, since when, for how long, and one way out each */
const HOW = { code: 'people.howCode', wall: 'people.howWall', setup: 'people.howSetup', 'plugged in': 'people.howPluggedIn', open: 'people.howOpen' } as const
/* the wall was named "This wall" when the house was set up; to anyone else it is the screen on the wall */
const phoneName = (p: Phone) => p.kind === 'wall' && p.name === 'This wall' ? t('people.wallScreen') : p.name
const day = (ts: number) => new Date(ts * 1000).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
function phoneLine(p: Phone) {
  const how = p.how === 'account'
    ? (p.account?.email ? t('people.howAccount', { email: p.account.email, day: day(p.joined) }) : t('people.howAccountNoEmail', { day: day(p.joined) }))
    : t(HOW[p.how as keyof typeof HOW] ?? 'people.howJoined', { day: day(p.joined) })
  const bits = [how, seen(p.last_seen)]   // seen: what tells five rows of the same name apart
  if (p.expires) bits.push(t('people.until', { day: day(p.expires) }))
  if (p.push) bits.push(t('people.pushOn'))    // read only: only the phone itself turns it on, in Houses (design/notify/, B)
  return bits.join(' · ')
}
const sure = ref(''), removing = ref('')
async function remove(p: Phone) {
  if (sure.value !== p.id) { sure.value = p.id; return }         // one tap asks, the second does
  removing.value = p.id
  try { await removePhone(p.id); notify(p.me ? t('people.removedMe') : t('people.removed', { name: phoneName(p) })) }
  catch (e: any) { if (e.message !== CANCELED) notify(e.message, 'error') }
  sure.value = ''; removing.value = ''
}
const adding = ref(new URLSearchParams(location.search).get('add') === '1')

/* Home only, or Anywhere (design/words-people/, C; the switch itself is design/away/, C): per phone, Home only
   for all of them until somebody who keeps the house picks Anywhere for one, and never for the wall, which stays
   home. The first Anywhere in a house that isn't set up for away from home yet asks for it under that phone
   (AwayAsk.vue; design/one-address/, B) and sets the phone once it is on. */
const away = ref<AddressState | null>(null)
onMounted(async () => { try { away.value = await getAddress() } catch { /* an older hub, or no service: Anywhere waits */ } })
const awayOn = computed(() => !!store.me?.address || !!away.value?.carried)
const outside = (p: Phone) => switchFor(p, awayOn.value || offersOutside(away.value, shell), keys.value)
const asking = ref('')
const letting = ref('')
const handing = ref(false)
async function pick(p: Phone, anywhere: boolean) {
  if (anywhere === p.remote || letting.value) return
  if (anywhere && !awayOn.value) { asking.value = p.id; return }
  letting.value = p.id
  try { await letOut(p.id, anywhere); await loadPhones(true); notify(anywhere ? t('people.worksAnywhere', { name: phoneName(p) }) : t('people.worksHomeOnly', { name: phoneName(p) })) }
  catch (e: any) { notify(e.message, 'error') }
  letting.value = ''
}   // ?sheet=people&add=1 previews the steps
async function awayIsOn(p: Phone) {
  asking.value = ''
  try { away.value = await getAddress() } catch { /* the next look says */ }
  loadMe()
  if (awayOn.value) await pick(p, true)
}

/* A phone that was let in at a wall is shown itself and nobody else -- the hub answers /phones with what
   this phone may see, not with the household. So the count below would be reading its own row back as
   "One phone can use the house", which is both wrong and the kind of wrong that reads as a bug. It
   says what is true instead: this is your phone, here is the way out of the house, and the rest of it is
   not yours to see. */
const keys = computed(() => holdsKeys())

/* The Elyir account (design/account-signin/, B). Only a phone that can let others in sees who the house belongs
   to; the hub sends nobody else the list. */
const elyir = computed(() => store.elyir)
const members = computed(() => belongsTo(elyir.value?.members ?? []))
const fresh = computed(() => keys.value ? arrivals(store.phones) : [])
const inviting = ref(false), changing = ref<Member | null>(null)
const time = (ts: number) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
const memberOf = (p: Phone) => members.value.find(m => m.email === p.account?.email)
function arrivalSub(p: Phone) {
  const m = memberOf(p)
  return m ? t('elyir.arrivalSub', { role: roleWords(m.role), place: placeWords(m.place) }) : ''
}
const ousting = ref('')
async function notRight(p: Phone) {
  if (!p.account) return
  if (ousting.value !== p.id) { ousting.value = p.id; return }
  try { store.elyir = await removeMember(p.account.email); notify(t('elyir.ousted', { name: p.name, email: p.account.email })) }
  catch (e: any) { if (!e?.canceled) notify(e.message, 'error') }
  ousting.value = ''
}
const linking = ref(false)
async function putOnAccount() {
  if (linking.value) return
  linking.value = true
  try { store.elyir = await linkElyir(await linkCode()); notify(t('elyir.linked')) }
  catch (e: any) { if (!e?.canceled && e.message) notify(e.message, 'error') }
  linking.value = false
}

</script>

<template>
  <div class="page">
    <p class="page-lede">{{ t('people.lede') }}</p>

    <div class="arrival" v-for="p in fresh" :key="p.id">
      <span><span class="arrival-t">{{ t('elyir.arrivalAt', { line: arrivalLine(p), time: time(p.joined) }) }}</span><span class="arrival-s">{{ arrivalSub(p) }}</span></span>
      <button class="button small ghost" :class="{ warn: ousting === p.id }" @click="notRight(p)">{{ ousting === p.id ? t('elyir.notRightSure') : t('elyir.notRight') }}</button>
    </div>

    <ul class="hub-rows">
      <li class="hub-wide" v-if="people.length">
        <ul class="phones">
          <li v-for="(p, i) in people" :key="p.name" class="people-row">
            <span class="person" :class="{ out: p.home === false, unknown: p.home === null }" :style="{ background: personTone(i) }">{{ initials(p.name) }}</span>
            <span class="phones-text"><span class="phones-name">{{ p.name }}</span></span>
            <span class="people-state" :class="{ in: p.home === true }">{{ state(p.home) }}</span>
          </li>
        </ul>
      </li>
      <li v-else>
        <span class="hub-k">{{ t('people.householdHead') }}</span>
        <span class="hub-v">{{ t('people.nobodyYet') }}<span class="hub-sub line">{{ t('people.nobodyYetSub') }}</span></span>
        <span></span>
      </li>
      <template v-if="elyir && keys">
        <li v-if="!elyir.linked">
          <span class="hub-k">{{ t('elyir.accountHead') }}</span>
          <span class="hub-v">{{ t('elyir.notOnOne') }}<span class="hub-sub line">{{ inApp ? t('elyir.notOnOneApp') : t('elyir.notOnOneBrowser') }}</span></span>
          <button class="button small" v-if="inApp" :class="{ busy: linking }" @click="putOnAccount">{{ t('elyir.putOnAccount') }}</button>
          <span v-else></span>
        </li>
        <template v-else>
          <li class="hub-wide">
            <span class="hub-k belongs-k">{{ t('elyir.belongsTo') }}</span>
            <ul class="phones">
              <li v-for="(m, i) in members" :key="m.email" class="people-row">
                <span class="person" :class="{ unknown: m.state === 'invited' }" :style="{ background: personTone(i) }">{{ initialOf(m.email) }}</span>
                <span class="phones-text"><span class="phones-name">{{ m.email }}</span><span class="phones-sub">{{ memberLine(m) }}</span></span>
                <button class="button small ghost" @click="changing = m">{{ t('common.change') }}</button>
              </li>
              <li class="people-row">
                <span class="person invite-plus"><Icon name="plus" :size="14" /></span>
                <span class="phones-text"><span class="phones-name">{{ t('elyir.invite') }}</span><span class="phones-sub">{{ t('elyir.inviteSub') }}</span></span>
                <button class="button small ghost" @click="inviting = true">{{ t('elyir.inviteButton') }}</button>
              </li>
            </ul>
          </li>
        </template>
      </template>
      <li>
        <span class="hub-k">{{ t('people.addHead') }}</span>
        <span class="hub-v">{{ t('people.addPhone') }}<span class="hub-sub line">{{ t('people.addPhoneSub') }}</span></span>
        <button class="button small" @click="adding = !adding">{{ adding ? t('people.hideHow') : t('people.showHow') }}</button>
      </li>
      <li class="hub-wide" v-if="adding"><PhoneSteps /></li>
      <li v-if="store.status?.locked && keys">
        <span class="hub-k">{{ t('people.phonesHead') }}</span>
        <span class="hub-v">{{ t('people.phonesCount', { n: store.phones.length }) }}<span class="hub-sub line">{{ awayOn || offersOutside(away, shell) ? t('people.phonesSubAnywhere') : t('people.phonesSub') }}</span></span>
        <span></span>
      </li>
      <li v-else-if="store.status?.locked">
        <span class="hub-k">{{ t('people.thisPhoneHead') }}</span>
        <span class="hub-v">{{ t('people.thisPhone') }}<span class="hub-sub line">{{ t('people.thisPhoneSub') }}</span></span>
        <span></span>
      </li>
      <li class="hub-wide" v-if="store.status?.locked && store.phones.length">
        <ul class="phones">
          <li v-for="p in store.phones" :key="p.id">
            <span class="phones-icon"><Icon :name="staysHome(p) ? 'home' : 'phone'" :size="16" /></span>
            <span class="phones-text"><span class="phones-name">{{ phoneName(p) }}<span class="phones-me" v-if="p.me"> · {{ t('people.thisOne') }}</span></span><span class="phones-sub">{{ phoneLine(p) }}</span></span>
            <span class="phones-where" v-if="awayOn && keys && staysHome(p)"><span class="where-fixed">{{ t('people.homeOnly') }}</span></span>
            <span class="phones-where" v-else-if="outside(p)"><span class="where-pick" :class="{ busy: letting === p.id }" role="radiogroup" :aria-label="t('people.whereWorks', { name: phoneName(p) })"><button role="radio" :aria-checked="!p.remote" @click="pick(p, false)">{{ t('people.homeOnly') }}</button><button role="radio" :aria-checked="p.remote" @click="pick(p, true)">{{ t('people.anywhere') }}</button></span></span>
            <button class="button small ghost" :class="{ busy: removing === p.id, warn: sure === p.id }" @click="remove(p)">{{ sure === p.id ? (p.me ? t('people.removeMeSure') : t('people.removeSure')) : t('common.remove') }}</button>
            <AwayAsk class="phones-ask" v-if="asking === p.id && away" :state="away" :name="phoneName(p)" @on="awayIsOn(p)" @cancel="asking = ''" />
          </li>
        </ul>
      </li>
      <li v-else-if="store.status?.setup_done && !store.status?.locked">
        <span class="hub-k">{{ t('people.openHead') }}</span>
        <span class="hub-v">{{ t('people.open') }}<span class="hub-sub line">{{ t('people.openSub') }}</span></span>
        <button class="button small" @click="store.sheet = 'code'">{{ t('people.setPasscode') }}</button>
      </li>
      <li v-if="store.status?.setup_done">
        <span class="hub-k">{{ t('people.movingOutHead') }}</span>
        <span class="hub-v">{{ t('people.movingOut') }}<span class="hub-sub line">{{ t('people.movingOutSub') }}</span></span>
        <button class="button small ghost" @click="handing = true">{{ t('people.handOver') }}</button>
      </li>
    </ul>
    <HandOverSheet v-if="handing" @close="handing = false" />
    <InviteSheet v-if="inviting || changing" :member="changing" :offered="offersOutside(away, shell)" @close="inviting = false; changing = null" />
  </div>
</template>

<style scoped>
.arrival { display: grid; grid-template-columns: 1fr auto; gap: 16px; align-items: center; margin: 0 0 14px; padding: 14px 18px; border-radius: 20px;
  background: rgba(var(--lamp-rgb), .08); border: 1px solid rgba(var(--lamp-rgb), .3); }
@media (max-width: 560px) { .arrival { grid-template-columns: 1fr; gap: 10px; } .arrival .button { justify-self: start; } }
.arrival-t { display: block; font-size: 16px; line-height: 22px; }
.arrival-s { display: block; font-size: 13.5px; line-height: 19px; color: var(--ink-2); margin-top: 2px; }
.belongs-k { display: block; margin-bottom: 4px; }
.invite-plus { background: transparent; border: 1px dashed var(--edge-hi); color: var(--ink-2); display: grid; place-items: center; }
.phones-ask { grid-column: 1 / -1; }
</style>
