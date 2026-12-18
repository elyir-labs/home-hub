// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The house on an Elyir account, as People shows it (design/account-signin/, B, decided 12 December 2026).
 *
 * People sign in to the Houses app and the house opens without a code; somebody else gets in by an invite to their
 * email, saying what they can do and where. The hub keeps the final word (brain/hub/elyir.py): this file only says
 * what it said, in the board's words. On the wall it is the Elyir account in full, never "Account", which is
 * already the page for the services the house signed into.
 */
import { request, plainError } from './code'
import type { Phone } from './api'
import { t } from './words'

export type Role = 'owner' | 'change' | 'use'
export type Place = 'home' | 'anywhere'
export type Member = { email: string; role: Role; place: Place; state: 'member' | 'invited'; invited_by?: string | null }
export type Elyir = { linked: boolean; members?: Member[]; checked?: number | null }

const json = { 'Content-Type': 'application/json' }
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await request(url, { method, headers: json, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!r.ok) {
    let detail = r.statusText
    try { detail = (await r.json())?.detail ?? detail } catch {}
    if (detail === 'code') detail = t('app.wrongPasscode')
    throw plainError(detail)
  }
  return r.json()
}

export const getElyir = () => call<Elyir>('GET', '/elyir')
export const linkElyir = (code: string) => call<Elyir>('POST', '/elyir/link', { code })
export const unlinkElyir = () => call<Elyir>('DELETE', '/elyir/link')
export const invite = (email: string, role: 'use' | 'change', place: Place) => call<Elyir>('POST', '/elyir/invites', { email, role, place })
export const changeMember = (email: string, change: { role?: Role; place?: Place }) => call<Elyir>('PATCH', '/elyir/members', { email, ...change })
export const removeMember = (email: string) => call<Elyir>('DELETE', `/elyir/members/${encodeURIComponent(email)}`)

/** What a person may do, said the way the invite asked it. */
const ROLE = { owner: 'elyir.roleOwner', change: 'elyir.roleChange', use: 'elyir.roleUse' } as const
const PLACE = { home: 'elyir.placeHome', anywhere: 'elyir.placeAnywhere' } as const
export const roleWords = (r: Role) => t(ROLE[r])
export const placeWords = (p: Place) => t(PLACE[p])

export function memberLine(m: Member): string {
  if (m.state === 'invited') return t(m.role === 'change' ? 'elyir.invitedChange' : 'elyir.invitedUse', { place: placeWords(m.place) })
  return t('elyir.member', { role: roleWords(m.role), place: placeWords(m.place) })
}

/** Owners first, then the rest in the order they came; invites after everybody who is in. */
export function belongsTo(members: Member[]): Member[] {
  const rank = (m: Member) => (m.state === 'invited' ? 2 : m.role === 'owner' ? 0 : 1)
  return [...members].sort((a, b) => rank(a) - rank(b))
}

/** A person's name from their email, for an avatar: alex@example.com is A. */
export const initialOf = (email: string) => (email.trim()[0] ?? '?').toUpperCase()

/** Phones that came in with somebody's Elyir account in the last hour: said at the top of People and in the band,
    with the way to take them back out, because something outside the house let them in (the board's "1"). */
export const FRESH = 3600
export function arrivals(phones: Phone[], now = Date.now() / 1000): Phone[] {
  return phones.filter(p => p.how === 'account' && !p.me && now - p.joined < FRESH)
}

export function arrivalLine(p: Phone): string {
  return p.account?.email ? t('elyir.arrival', { name: p.name, email: p.account.email }) : t('elyir.arrivalNoEmail', { name: p.name })
}

export const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/
