// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The houses on this person's Elyir account, beside the ones already on this phone (design/account-signin/, B): who
 * is signed in, what the account lists, and opening one, which puts it in this phone's list like any other house.
 */
import { reactive } from 'vue'
import { accept, decline, inList, keepSession, loadSession, myHouses, openWith, passFor, type AccountHouse, type Session } from './account'
import { add, deviceOf, originOf, phoneName, state, type HouseRecord } from './houses'
import { t } from './words'

export const mine = reactive({ session: loadSession() as Session | null, houses: [] as AccountHouse[], loaded: false, error: '' })

/** The account's houses that aren't on this phone yet, invites last. A house the account lists without its own web
    address yet can't be opened from the app, which reaches every house by that name. */
export const notHere = () => mine.houses.filter(h => h.label && !inList(h, state.houses))
  .sort((a, b) => (a.state === 'invited' ? 1 : 0) - (b.state === 'invited' ? 1 : 0))

export async function refresh() {
  if (!mine.session) { mine.houses = []; mine.loaded = true; return }
  try { mine.houses = await myHouses(mine.session); mine.error = '' }
  catch (e: any) { if (e?.status === 401) signOut(); else mine.error = e.message }
  mine.loaded = true
}

export function signedIn(o: Session) { mine.session = o; return refresh() }

export function signOut() { keepSession(null); mine.session = null; mine.houses = [] }

/** This phone's name for a house, as the house will list it: the account's email before the @ is the person. */
export function nameForPhone(email: string, ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1): string {
  const who = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim()
  return phoneName(who, deviceOf(ua, touch))
}

/** Open a house on the account: a pass from the account, handed to the house at home first, then at its own name.
    The house checks it and answers with this phone's key, and the house is on this phone from then on. */
export async function openFromAccount(h: AccountHouse): Promise<string> {
  if (!mine.session) throw new Error(t('account.signInAgain'))
  if (h.state === 'invited') Object.assign(h, await accept(mine.session, h.id))
  const origin = originOf(h.label, location)
  const at = [...(h.lan ? [`https://${h.lan}`] : []), origin]
  const got = await openWith(await passFor(mine.session, h.id), at, nameForPhone(mine.session.email))
  const rec: HouseRecord = { id: h.label, name: h.name, origin, lan: got.lan ?? h.lan ?? '', token: got.token, added: Date.now(), opened: Date.now() }
  await add(rec)
  return rec.id
}

export async function notNow(h: AccountHouse) {
  if (!mine.session) return
  await decline(mine.session, h.id)
  mine.houses = mine.houses.filter(x => x.id !== h.id)
}
