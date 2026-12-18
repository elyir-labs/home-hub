// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The house's own address, as the panel says it. design/address/ is the spec: asked once, as the last
 * and optional step of setup ("From outside, too?"), worded plainly -- the house is complete without
 * it, reaching it from outside is a service we run, the price in the open, and what stopping does --
 * and afterwards a row on This hub. Every rule a screen leans on is here, as a plain function, so
 * tests/address.test.ts can pin the picture the household chose.
 */
import type { AddressState, NameLook, Offer } from './api'
import type { Shell } from './inapp'
import { t } from './words'

export const ZONE = 'elyir.app'

/** The setup step appears only when the service is offering and the house has no address yet -- and, inside
    the store app, only on the US storefront, the one place a store lets the app point at paying elsewhere
    (design/store-app/, C). */
export const offersOutside = (a: AddressState | null | undefined, where: Shell | null = null) =>
  !!a && a.offer.open && !a.house && (!where || where.store === 'US')

/** Where the store app sends somebody to pay. Android has no one browser to name. */
export const browserFor = (where: Shell) => (where.os === 'ios' ? 'Safari' : t('address.yourBrowser'))

/** What goes where the address becomes a house, from what somebody typed: Jordan's House -> jordans-house. */
export function cleanName(typed: string) {
  return typed.trim().toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '')
}

/** The line beside the field. Nothing while it is being checked; one line in the color of the problem when it is not free, never a box. */
export function verdict(look: NameLook | null, typed: string): { tone: 'ok' | 'no' | ''; text: string } {
  const name = cleanName(typed)
  if (!name || !look || look.name !== name) return { tone: '', text: '' }
  if (look.free) return { tone: 'ok', text: t('address.free', { address: look.address ?? `${name}.${ZONE}` }) }
  if (look.why === 'taken') return { tone: 'no', text: t('address.taken', { address: `${name}.${ZONE}` }) }
  return { tone: 'no', text: look.why ?? t('address.cannot') }
}

/** The price, split the way the board draws it: the amount large, the rest small. null when there is nothing to pay. */
export function price(offer: Offer): { amount: string; rest: string } | null {
  if (offer.by_hand || !offer.price) return null
  const [amount, ...rest] = offer.price.trim().split(/\s+/)
  return { amount, rest: rest.join(' ') }
}

/** The button that takes the address: paid on a phone, never on the shared wall -- or, by hand, simply taken.
    In the store app the phone is the phone, so the button opens the browser rather than a code for its camera. */
export const takeWords = (offer: Offer, where: Shell | null = null) =>
  !offer.pay ? t('address.takeByHand') : where ? t('address.takeInBrowser', { browser: browserFor(where) }) : t('address.takeOnPhone')

// In UTC: an entitlement ends at midnight UTC on the day it was granted to, and reading it locally moved it a day early west of London.
const day = (ts: number) => new Date(ts * 1000).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** The row on This hub, once the house has an address: what it is, how it is, and the one thing to do. Who pays is
    the Elyir account's (design/account/, B), by its masked email: the wall is shared, and a name is not something the
    account has. */
export function outsideRow(a: AddressState | null | undefined): { value: string; sub: string; action: string } | null {
  if (!a?.house || !a.address) return null
  const off = a.want === 'off'
  const value = off ? t('address.rowOff', { address: a.address }) : t('address.rowOn', { address: a.address })
  let sub: string
  if (a.lost) sub = t('address.lost')
  else if (off) sub = t('address.offSub')
  else if (a.waiting || (!a.on && a.carried)) sub = t('address.gettingReady')
  else if (!a.carried) sub = a.offer.by_hand ? t('address.turningOnSub') : t('address.waitingPaymentSub')
  else if (a.paid?.payer && a.paid.paid_until) {
    const vars = { price: a.paid.price ?? '', payer: a.paid.payer, date: day(a.paid.paid_until) }
    sub = a.paid.price ? t(a.paid.cancels ? 'address.paidPriceEnds' : 'address.paidPriceNext', vars) : t(a.paid.cancels ? 'address.paidEnds' : 'address.paidNext', vars)
  }
  else if (a.entitled_until) sub = t(a.offer.by_hand ? 'address.freeUntil' : 'address.paidUntil', { date: day(a.entitled_until) })
  else sub = t('address.onSub')
  return { value, sub, action: off ? t('address.turnOn') : t('address.turnOff') }
}
