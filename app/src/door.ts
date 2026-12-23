// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Which door this page reaches the hub through (design/away/, C; docs/away.md).
 *
 * A phone that has moved to the house's own name -- https://maple-court.elyir.app -- loads the app there,
 * from wherever it is. On the sofa, going out to the relay and back for every tap is exactly what the
 * relay is not for, so the app looks for the hub's name at home -- https://192-168-1-53.maple-court.home.elyir.app,
 * which the relay's DNS answers with the hub's LAN address -- and talks to it directly when it answers.
 * Away, that name is a private address nobody can reach, the look fails fast, and everything goes the
 * way the page came: through the relay.
 *
 * Two names are two origins, and a browser keeps a cookie per name, so the phone carries its token itself
 * here -- in this origin's storage, sent as `Authorization: Bearer` and, on a websocket, as a subprotocol so
 * it is never in a URL. A page on hub.local never has a token and never looks: it is already at home.
 */
import { reactive } from 'vue'
import type { Channel } from './channel'

const TOKEN = 'hub-token', LAN = 'hub-lan'
const read = (k: string) => { try { return localStorage.getItem(k) || '' } catch { return '' } }
const write = (k: string, v: string) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch { /* a private window keeps nothing */ } }

export const door = reactive({
  token: read(TOKEN),     // this phone's token on this origin, set by the move (empty on hub.local)
  lan: read(LAN),         // the hub's name at home, as the hub last said it
  base: '',               // '' for this page's own origin, or https://<lan> while it answers
})

/** The move landed: this origin's token, and the name at home to look for. */
export function moved(token: string, lan: string | null) {
  door.token = token; write(TOKEN, token)
  learnLan(lan)
}

/** Inside the Houses app (inapp.ts): the pass the app handed over, kept in memory only -- the app keeps it. */
export function carry(token: string, lan: string | null) {
  door.token = token
  door.lan = lan && /^[a-z0-9.-]+\.home\.[a-z0-9.-]+$/.test(lan) ? lan : ''
}

export function learnLan(lan: string | null | undefined) {
  const v = lan && /^[a-z0-9.-]+\.home\.[a-z0-9.-]+$/.test(lan) ? lan : ''
  if (v === door.lan) return
  door.lan = v; write(LAN, v)
  if (!v) door.base = ''
}

/** Only a moved phone on the house's own name looks for the hub at home; hub.local is already there. */
export const looks = () => !channel && !!door.token && !!door.lan && location.protocol === 'https:' && location.hostname !== door.lan

/*
 * Inside Elyir Home the panel's files come from Cloudflare and everything that is the house comes over the
 * channel (channel.ts, docs/away-direct.md): this page's own origin is not the hub, so every path the hub owns is
 * sent along it -- requests, websockets, and pictures, which an <img> cannot fetch that way and so get a copy
 * held in this page.
 */
let channel: Channel | null = null
export function through(c: Channel | null) {
  channel = c
  door.base = ''
  for (const u of pictures.values()) if (u) URL.revokeObjectURL(u)
  pictures.clear(); asked.clear()
}
export const viaChannel = () => !!channel

/** fetch() for a path the hub owns, whichever way this page reaches it. */
export function send(path: string, init: RequestInit = {}): Promise<Response> {
  const asked = { ...init, headers: withToken(new Headers(init.headers)) }
  return channel && path.startsWith('/') ? channel.fetch(path, asked) : fetch(apiUrl(path), asked)
}

/** A websocket to the hub, whichever way this page reaches it. */
export const socket = (path: string): WebSocket =>
  channel ? channel.socket(path, wsProtocols()) as unknown as WebSocket : new WebSocket(wsUrl(path), wsProtocols())

const KEPT = 120
const pictures = reactive(new Map<string, string>())
const asked = new Set<string>()

/** What an <img> or <video> should load for a path the hub owns: the path itself, or over the channel a copy held
 *  here ('' until it has come). Reactive, so a template that reads it draws the picture when it arrives. */
export function pictured(path: string): string {
  if (!channel || !path.startsWith('/')) return path
  const got = pictures.get(path)
  if (got === undefined && !asked.has(path)) { asked.add(path); void fetchPicture(path, channel) }
  return got ?? ''
}

async function fetchPicture(path: string, via: Channel) {
  try {
    const r = await via.fetch(path, { headers: withToken(new Headers()) })
    if (!r.ok) throw new Error(String(r.status))
    const url = URL.createObjectURL(await r.blob())
    if (channel !== via) return URL.revokeObjectURL(url)
    pictures.set(path, url)
    for (const [old, u] of pictures) {
      if (pictures.size <= KEPT) break
      pictures.delete(old); asked.delete(old); URL.revokeObjectURL(u)
    }
  } catch {
    setTimeout(() => asked.delete(path), 30_000)
  }
}

/** On the house's own network: hub.local, or the house's name while the hub answers there directly. */
export const atHome = () => !looks() || !!door.base

let looking: Promise<void> | null = null
/** Is the hub's name at home answering? A second and a half, then the relay. */
export function look(): Promise<void> {
  if (!looks()) { door.base = ''; return Promise.resolve() }
  looking ??= (async () => {
    const at = `https://${door.lan}`
    try {
      const r = await fetch(`${at}/alive`, { signal: AbortSignal.timeout(1500), cache: 'no-store' })
      door.base = r.ok ? at : ''
    } catch { door.base = '' }
  })().finally(() => { looking = null })
  return looking
}

export const apiUrl = (path: string) => (door.base && path.startsWith('/') ? door.base + path : path)

export function wsUrl(path: string) {
  if (door.base) return door.base.replace(/^https:/, 'wss:') + path
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`
}

/** The token as a websocket subprotocol pair, `hub, <token>`, or nothing on hub.local, where the cookie does it. */
export const wsProtocols = (): string[] | undefined => (door.token ? ['hub', door.token] : undefined)

export function withToken(headers: Headers) {
  if (door.token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${door.token}`)
  return headers
}

/** Looking again when it could have changed: the phone came back to the page, or the link dropped. */
export function watchDoor(onChange: () => void) {
  let was = door.base
  const again = () => look().then(() => { if (door.base !== was) { was = door.base; onChange() } })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') again() })
  window.addEventListener('online', again)
  return again
}
