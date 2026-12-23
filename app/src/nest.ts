// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Adding Nest through the Google account, on a computer (design/nest/, A with B's button).
 *
 * The wall says plainly that this part needs a computer; the computer opens /nest and gets six steps with one open
 * at a time, ticked by the house where it can see that one worked. Somebody else can be asked to do it with a link
 * that opens these steps and nothing else, once, for a day.
 *
 * The /nest page is not one of the house's phones, so it never goes through code.ts's request(): it holds a grant for
 * this one job in a cookie the brain set (brain/hub/nest_setup.py), and asks for the passcode on its own page.
 */
import type { Step } from './api'
import { request } from './code'
import { t } from './words'

export type StepId = 'project' | 'services' | 'key' | 'nest' | 'signin' | 'hear'
export type StepState = 'now' | 'said' | 'seen' | 'later'
export type NestSetup = { steps: { id: StepId; state: StepState }[]; at: StepId | null; done: number; of: number;
  flow: Step | null; heard: number; helper: boolean; helping: { until: number } | null }
export type HelperLink = { url: string; until: number; anywhere: boolean }

export const STEP_TITLE: Record<StepId, string> = {
  project: t('nest.stepProject'), services: t('nest.stepServices'), key: t('nest.stepKey'),
  nest: t('nest.stepNest'), signin: t('nest.stepSignIn'), hear: t('nest.stepHear'),
}
export const ticked = (s: StepState) => s === 'said' || s === 'seen'

export const GOOGLE = {
  project: 'https://console.cloud.google.com/projectcreate',
  sdm: 'https://console.cloud.google.com/apis/library/smartdevicemanagement.googleapis.com',
  pubsub: 'https://console.cloud.google.com/apis/library/pubsub.googleapis.com',
  consent: 'https://console.cloud.google.com/apis/credentials/consent',
  credentials: 'https://console.cloud.google.com/apis/credentials',
  deviceAccess: 'https://console.nest.google.com/device-access',
  redirect: 'https://my.home-assistant.io/redirect/oauth',
} as const

/* Where the job goes from a screen that cannot do it. Google's pages need a keyboard and a pointer, so a wall,
   a TV and anything touched are not a computer; a mouse on a wide screen is. */
export function onComputer(w: { matchMedia: (q: string) => { matches: boolean }; innerWidth: number }): boolean {
  return w.matchMedia('(pointer: fine)').matches && w.innerWidth >= 1000
}
/** What to type on a computer at home: the address this screen reached the house at, and the page. */
export const nestAddress = (host: string) => `${host || 'hub.local'}/nest`

/* ---- the page's own requests, with its grant ---- */
async function nest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`/nest/setup${path}`, { credentials: 'same-origin', ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } })
  if (!r.ok) {
    let detail = ''
    try { detail = (await r.json()).detail ?? '' } catch {}
    throw Object.assign(new Error(detail === 'code' ? t('nest.wrongCode') : detail || t('nest.notAnswering')), { status: r.status, detail })
  }
  return r.json()
}
const send = <T>(path: string, body?: unknown) => nest<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) })

export const getNestSetup = () => nest<NestSetup>('')
export const openNestSetup = (how: { link?: string; code?: string }) => send<{ helper: boolean; until: number }>('/open', how)
export const sayDone = (step: StepId) => send<NestSetup>('/said', { step })
export const giveKey = (client_id: string, client_secret: string, hints?: Record<string, string>) => send<NestSetup>('/key', { client_id, client_secret, hints })
export const answer = (data: Record<string, unknown>) => send<NestSetup>('/answer', { data })

/* ---- from the house's own screens, as one of its phones (the passcode is asked the usual way) ---- */
async function asPhone<T>(method: string, path: string): Promise<T> {
  const r = await request(`/nest/setup${path}`, { method })
  if (!r.ok) { let d = ''; try { d = (await r.json()).detail ?? '' } catch {}; throw new Error(d || t('nest.notAnswering')) }
  return r.json()
}
export const nestProgress = () => asPhone<NestSetup>('GET', '')
export const askHelper = () => asPhone<HelperLink>('POST', '/helper')
export const stopHelper = () => asPhone<{ ok: boolean; text: string }>('DELETE', '/helper')

/** Under Accounts while the job is under way: started, or somebody asked to help, and not finished. */
export const underWay = (s: NestSetup | null) => !!s && s.at !== null && (s.done > 0 || !!s.helping)
