// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Away from home, as the panel says it (design/one-address/, B, 13 December 2026). Nobody chooses or sees a web
 * address: people use houses.elyir.app with their Elyir account, and the house's own name underneath is the hub's
 * business. Away from home is asked for the first time somebody sets a phone to Anywhere, paid on a phone and never
 * on the wall, and The hub says whether it is on. Every rule a screen leans on is here, so tests/address.test.ts can
 * pin the picture that was chosen.
 */
import type { AddressState, Offer } from './api'
import type { Shell } from './inapp'
import { t } from './words'

/** Whether away from home can be asked for at all: the service is offering it and the house isn't set up for it yet --
    and, inside the store app, only on the US storefront, the one place a store lets the app point at paying elsewhere
    (design/store-app/, C). */
export const offersOutside = (a: AddressState | null | undefined, where: Shell | null = null) =>
  !!a && a.offer.open && !a.house && (!where || where.store === 'US')

/** Where the store app sends somebody to pay. Android has no one browser to name. */
export const browserFor = (where: Shell) => (where.os === 'ios' ? 'Safari' : t('address.yourBrowser'))

/** The price, split the way the boards draw it: the amount large, the rest small. null when there is nothing to pay. */
export function price(offer: Offer): { amount: string; rest: string } | null {
  if (offer.by_hand || !offer.price) return null
  const [amount, ...rest] = offer.price.trim().split(/\s+/)
  return { amount, rest: rest.join(' ') }
}

/** How the ask is finished: by hand nothing is paid; in the store app the payment page opens in the browser;
    anywhere else a code is shown for a phone's camera, because the wall is shared and no place to pay. */
export const finishBy = (offer: Offer, where: Shell | null = null): 'hand' | 'browser' | 'code' =>
  !offer.pay ? 'hand' : where ? 'browser' : 'code'

// In UTC: an entitlement ends at midnight UTC on the day it was granted to, and reading it locally moved it a day early west of London.
const day = (ts: number) => new Date(ts * 1000).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** The row on The hub: on or off, what that means, and the one thing to do, if there is one. Before anybody has
    wanted it, it says how it turns on rather than offering a button nobody in the room asked for. Who pays is the
    Elyir account's, by its masked email: the wall is shared. */
export function awayRow(a: AddressState | null | undefined): { value: string; sub: string; action: string | null } | null {
  if (!a) return null
  if (!a.house) {
    if (!a.offer.open) return null
    return { value: t('address.awayOff'), sub: a.offer.by_hand ? t('address.offHowByHand') : t('address.offHowPaid'), action: null }
  }
  const off = a.want === 'off'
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
  return { value: off ? t('address.awayOff') : t('address.awayOn'), sub, action: off ? t('address.turnOn') : t('address.turnOff') }
}
