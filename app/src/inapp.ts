// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The panel inside the Houses app (design/houses/, B and The app, decided 2 and 3 October).
 *
 * A phone keeps every house it has joined in one app at home.elyir.com, and each house's own panel is
 * framed inside it, loaded from that house's own name. The app holds the house's pass; the panel asks for
 * it once it has loaded and keeps it in memory only, because the app is where the phone keeps it -- on an
 * iPhone, the Home Screen app's storage is its own, and this frame's is somewhere else again.
 *
 * Both sides check who they are talking to. The panel takes a pass only from its parent, and only when the
 * parent is the app. The app hands a pass only to the house it loaded, at that house's origin (the app's
 * own side of this). Nothing secret ever goes out of here: the panel's own messages say it is ready, whether
 * it is connected, and that somebody tapped the house's name.
 *
 * When the app says how to reach the house directly (docs/away-direct.md), the panel was loaded from Cloudflare,
 * not from the house, and opens its own channel to the hub with the pass: the app's message names the house, the
 * door it knocks at and the certificate the app pinned, and the panel tells the app the one it pins if the app had
 * none. Only the doors below are believed.
 */
import { reactive } from 'vue'
import { Channel, DOORS, type Pin } from './channel'
import { carry, door, moved, through } from './door'
import { t } from './words'
import { onSettle } from './settle'

/** The app at its own address and at the one it is moving from (design/one-app/, A), and its dev server on its
    developer's own machine. */
export const APP_ORIGINS = ['https://home.elyir.com', 'https://houses.elyir.app', 'http://localhost:5174']

/** The channel the app's message asks for, or null when it asks for none or for a door we don't know. */
export function channelPin(token: string, m: any): Pin | null {
  const c = m?.channel
  if (!c || typeof c.house !== 'string' || !/^[a-z0-9-]{1,63}$/.test(c.house) || !DOORS.includes(c.api)) return null
  return { house: c.house, api: c.api, token, fingerprint: typeof c.fingerprint === 'string' ? c.fingerprint : null }
}

/** Framed by the app: it loads each house with ?app=1. */
export const inApp = (() => {
  try { return window.parent !== window && new URLSearchParams(location.search).has('app') } catch { return false }
})()

/* Inside the app the frame is the screen, and the panel sizes itself to the frame rather than to 100dvh: in the
   Home Screen app on an iPhone, 100dvh inside the frame came out about 52pt short of it, so the sky stopped above
   the bottom of the screen and the dock floated over an empty band (12 December). --app-h is the frame's own
   height; panel.css reads it wherever it would have used 100dvh, and keeps 100dvh everywhere else. */
export function fitFrame(root = document.documentElement) {
  const fit = () => root.style.setProperty('--app-h', `${root.clientHeight}px`)
  onSettle(fit)
  fit()
  return fit
}
if (inApp) fitFrame()

/** The store app around the Houses app, and its storefront as two letters ('' when it could not say). Read only
    inside the app: design/store-app/ (C) is about what the stores allow, and a browser is not a store. */
export type Shell = { os: 'ios' | 'android'; store: string }
export function readShell(search: string): Shell | null {
  const q = new URLSearchParams(search)
  const os = q.get('shell')
  if (os !== 'ios' && os !== 'android') return null
  const store = (q.get('store') ?? '').toUpperCase()
  return { os, store: /^[A-Z]{2}$/.test(store) ? store : '' }
}
export const shell = inApp ? readShell(location.search) : null

/** What the app says about the houses: this one's name on this phone, and whether another house wants somebody. */
export const app = reactive({ name: '', others: false })

let appOrigin = ''

function house(m: any) {
  if (typeof m?.name === 'string') app.name = m.name.slice(0, 40)
  app.others = !!m?.others
}

let handing: Promise<void> | null = null
/** Wait for the app to hand over the house's pass. Says it is ready every half second, for eight seconds;
    after that the panel goes on without one, and the house shows the way in, as it would to anybody. Every
    request waits here (code.ts): one sent without the pass is refused away from home, and that shuts the panel. */
export function carried(): Promise<void> {
  if (!inApp) return Promise.resolve()
  return handing ??= new Promise(resolve => {
    const ready = () => window.parent.postMessage({ type: 'houses:ready' }, '*')
    const every = window.setInterval(ready, 500)
    const giveUp = window.setTimeout(() => { window.clearInterval(every); resolve() }, 8000)
    window.addEventListener('message', ev => {
      if (ev.source !== window.parent || !APP_ORIGINS.includes(ev.origin)) return
      const m = ev.data
      if (m?.type === 'houses:token' && typeof m.token === 'string' && m.token) {
        appOrigin = ev.origin
        carry(m.token, typeof m.lan === 'string' ? m.lan : null)
        const pin = channelPin(m.token, m)
        if (pin) {
          const c = new Channel(pin)
          c.onpinned = fingerprint => tell('houses:pinned', { fingerprint })
          through(c)
        }
        house(m)
        window.clearInterval(every); window.clearTimeout(giveUp); resolve()
      } else if (m?.type === 'houses:house') house(m)
    })
    ready()
  })
}

/** Tell the app something. Only once it has spoken, and only to it. */
export function tell(type: string, data: Record<string, unknown> = {}) {
  if (inApp && appOrigin) window.parent.postMessage({ type, ...data }, appOrigin)
}

/** The house let this phone in again while the page still held a pass the house had dropped. That one is sent ahead of
    the new cookie, so it has to be replaced here and wherever it is kept, or the phone is refused forever. */
export function admitted(got: { token?: string; lan?: string | null }) {
  if (!got.token || !(inApp || door.token)) return
  const lan = got.lan ?? (door.lan || null)
  if (!inApp) return moved(got.token, lan)
  carry(got.token, lan)
  tell('houses:pass', { token: got.token, lan })
}

/** A code from the app to put this house on the Elyir account signed in there (design/account-signin/, B). The app
    signs in first if it has to; a person who backs out of that gets an Error that says nothing went wrong. */
export function linkCode(wait = 5 * 60_000): Promise<string> {
  if (!inApp || !appOrigin) return Promise.reject(new Error(t('elyir.notInApp')))
  return new Promise((resolve, reject) => {
    const done = (ev: MessageEvent) => {
      if (ev.source !== window.parent || ev.origin !== appOrigin || ev.data?.type !== 'houses:link-code') return
      window.removeEventListener('message', done); clearTimeout(timer)
      if (typeof ev.data.code === 'string' && ev.data.code) resolve(ev.data.code)
      else reject(Object.assign(new Error(ev.data.error || t('passcode.tryAgain')), { canceled: !ev.data.error }))
    }
    const timer = window.setTimeout(() => { window.removeEventListener('message', done); reject(Object.assign(new Error(''), { canceled: true })) }, wait)
    window.addEventListener('message', done)
    tell('houses:link')
  })
}

/** Somebody tapped the house's name: the app opens Houses over it (HereB-sheet). */
export const openHouses = () => tell('houses:open')
