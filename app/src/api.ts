// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Reach } from './switchReach'
import { request, plainError } from './code'
import { t } from './words'
import type { MusicItem } from './music'
import { pictured, send, socket, withToken } from './door'
/* `capability` is the driver's word for what this is and it picks the Home Assistant service; `kind` is
   the owner's, where they have given one. Read the two together through cap() in store.ts, never the raw
   field: a lamp on a smart plug is a switch to the driver and a light to everybody who lives there. */
export type Device = { id: string; name: string; room_id: string; capability: string; state: string; attrs: Record<string, any>; hw?: string | null; own_room?: boolean; maker?: string | null; model?: string | null; entry?: string | null; kind?: string | null; guess?: string | null; hw_name?: string | null; named_by_unit?: boolean; since?: number }   // since: when it entered the state it is in, in seconds
export type Room = { id: string; name: string; devices: Device[]; intent: string; set_by?: string | null; hold_until?: number | null; motion_at?: number | null; colors?: number[][] }   // colors: kept per room, [[hue, amount], …]
export type Intent = { room: string; intent: string; set_by: string | null; hold_until: number | null }
export type Home = { name?: string | null; temp_unit?: string; entry?: string[]; hears?: boolean; hears_live?: boolean; rooms: Room[] }   // entry: the rooms people come in through
export type Driver = 'down' | 'fresh' | 'needs-login' | 'connecting' | 'ready' | 'stuck'
export type Part = { id: string; name: string; state: 'unknown' | 'off' | 'adding' | 'ready' | 'failed' | 'sign-in' | 'waiting'; text: string; port: number }
/* channel: which code this hub follows — 'release' (version tags, what a house runs), or 'main' or
   'development' (that branch, for a hub being worked on), or any other branch an image was built from, until it lands
   in development (`latest.landed` names it then). `available` is null when the hub genuinely cannot tell, and
   `offer` is the same answer minus a version that was installed, would not start, and was put back:
   the hub stops raising that one on its own, and the button under This hub still installs it. */
/** What changed, in words a household reads. Written by hand into releases/<version>.md and shipped
   inside the brain's image, so these are the notes for the code this hub is actually running. */
export type ReleaseNotes = { version: string; what: string[]; details: string }
export type UpdateNotes = { notes: ReleaseNotes | null; history: ReleaseNotes[] }
export type Update = { version: string; commit: string; channel: string; latest: { version: string; sha: string; when: string; title: string; what: string[]; landed?: string } | null; whats_new: ReleaseNotes | null; held: boolean; reached_us: boolean; available: boolean | null; offer: boolean | null; rejected: string | null; auto: boolean; verified: boolean; checked: number | null; requested: boolean; state: { state: 'running' | 'done' | 'failed' | 'reverted' | 'refused'; started?: number; finished?: number; commit?: string; to?: string; bad?: string; reverted?: boolean } | null; error: string | null
  /* Where the host has got to, while it is getting there. The brain is alive for nearly all of an
     update -- the code, the signature and the pull all happen with it running -- so this is a real
     answer for most of the wait rather than a spinner. null when nothing is happening. */
  progress: UpdateProgress | null
  seconds: number        // how long an update takes in THIS house, measured rather than guessed
  dark_seconds: number   // ...and how much of that the wall is actually away for
}
export type UpdateProgress = {
  phase: 'checking' | 'fetching' | 'downloading' | 'building' | 'restarting' | 'proving' | 'putting_back'
  says: string           // the words for it, written in the brain: the panel decides none of them
  at: number | null; since: number
  dark: boolean          // the brain is not there to be asked during this one
  step: number | null; steps: number
  detail: string | null
  moving: string[] | null   // which containers this update really recreates, once the host has looked
  notices: string[]         // ...and what a household would notice about that, where there is anything
}
export type Status = { screens?: number; driver: Driver; reason: string; setup_done: boolean; locked?: boolean; handed_over?: boolean; owner: string | null; home: string | null; location: boolean; rooms: number; devices: number; drivers: Part[]; problems?: Problem[]; version?: string; update?: Update; language?: string }
/* One job on Needs a look. The brain writes every word of it, including the words on the buttons: the
   panel does not know what it is looking at, so it draws `acts` and invents nothing. `with` is what went
   quiet behind this one fault -- fix the fault and they all come back, which is why they are not lines of
   their own. See brain/hub/health.py. */
export type Act = { do: string; act: 'flow' | 'entry' | 'part' | 'check' | 'forget' | 'update' | 'restart' | 'bridge' | 'account' | 'strip' | 'backup' | 'open' | 'printer'; to: string | null
  ask?: string        // a question to answer first, where the doing is worth a second's thought
  yes?: string        // the words that answer it, with the name in them
  no?: string }       // ...and the ones that decline, where "Keep it" is not what is being kept
export type Quiet = { id: string; name: string; where: string }
/* Something the house said, as brain/hub/messages.py says it. The class decides where it goes, never the
   screen that hears it (docs/messages.md). */
export type MessageClass = 'receipt' | 'house' | 'attention' | 'alert'
export type Message = { id: string; class: MessageClass; text: string; subject: string | null; at: number }
export type Note = { kind: 'offline' | 'storage' | 'driver' | 'update' | 'restart' | 'bridge' | 'healed' | 'held' | 'printer'; text: string; since: number | null; subject: string | null
  id?: string         // the message it is, from the brain's catalog (brain/hub/messages.py)
  class?: MessageClass
  band?: string       // a strip held dark: the band's few words for it ("The kitchen strip is staying off")
  more?: string       // the second sentence, quieter: what a pattern means, under the line that names it
  head?: string       // the thing, its state in its tile's words, and the sentence under them (design/words-band-messages/, B);
  state?: string      //   absent for somebody else's words, which are `text` alone. `text` is always the whole line
  sub?: string
  where?: string      // an offline thing: which room, and what sort of thing it is -- enough to go and look at it
  name?: string       // an offline thing: what it is called, apart from the sentence it is in
  with?: Quiet[]      // what went quiet with this fault
  acts?: Act[] }      // what can be done about it, in order
export type Found = { flow_id: string; handler: string; kind: string; title: string; source: string }
export type CatalogItem = { domain: string; name: string; brand?: string | null; local: boolean }
export type Field = { name: string; kind: 'text' | 'password' | 'number' | 'boolean' | 'select' | 'section'; label: string; hint: string; required: boolean; default: any; options?: { value: any; label: string }[]; fields?: Field[]; expanded?: boolean }
export type Problem = { entry_id: string; domain: string; title: string; state: string; reason: string }
export type Step = { flow_id: string | null; handler: string; kind: string; type: 'form' | 'menu' | 'abort' | 'create_entry' | 'progress' | 'external' | 'credentials'; step_id: string; title: string; description: string; last_step: boolean | null;
  errors?: Record<string, string>; fields?: Field[]; options?: { id: string; label: string }[]; reason?: string; hint?: string; retry?: boolean; entry_title?: string; progress?: string; url?: string; redirect_url?: string; ha_url?: string }
export type Weather = { id: string; condition: string; temperature: number | null; unit: string; humidity: number | null; wind_speed: number | null; wind_unit: string | null }
export type Place = { name: string; lat: number; lon: number; tz?: string | null }
/* look: how the panel looks, decided once by the house rather than per screen */
export type Look = { style?: string; night?: string; feel?: string; tone: string; layout: string; nav?: string; face?: string }
/* What is coming. Asked for rather than watched (brain/hub/forecast.py says why), and either half
   may be empty: plenty of integrations serve daily and refuse hourly. `rain` is a probability in
   per cent where the house has one, which is not everywhere. */
export type Hour = { at: string; condition: string; temperature: number | null; rain: number | null }
export type Day = { at: string; condition: string; high: number | null; low: number | null; rain: number | null }
export type Forecast = { hourly: Hour[]; daily: Day[] }
export type Ambient = { backgrounds?: import('./backgrounds').Backgrounds; pictures?: import('./roomPictures').Pictures; location: Place | null; weather: Weather | null; forecast?: Forecast | null; look?: Look }
export type Event = { ts: number; kind: string; subject: string; old: string | null; new: string | null; source: string; detail: string | null }
/* Who is home, as the brain sees it: null while it cannot tell (no people, no alarm). */
export type Presence = { somebody: boolean | null; since: number | null; source: 'people' | 'alarm' | null; people: { name: string; home: boolean | null }[]; alarm: string | null }
export async function getPresence(): Promise<Presence> {
  const r = await request('/presence'); if (!r.ok) await fail(r); return r.json()
}

const json = { 'Content-Type': 'application/json' }
async function fail(r: Response): Promise<never> {
  let detail = r.statusText, speak: Spoken | undefined
  /* `speak` rides along on a refusal as well as on an answer, and the 422 from /say is the reason:
     docs/voice.md has the house say "I didn't catch that" out loud ALWAYS, because silence there
     reads as being ignored. Every other caller sees the Error it has always seen. */
  try { const body = await r.json(); detail = body?.detail ?? detail; speak = body?.speak ?? undefined } catch {}
  if (detail === 'code') detail = t('app.wrongPasscode')   // four wrong tries fall through to here
  throw Object.assign(plainError(detail), speak ? { speak } : {})
}

async function post<T = any>(url: string, body?: unknown): Promise<T> {
  const r = await request(url, { method: 'POST', headers: json, body: body === undefined ? undefined : JSON.stringify(body) }); if (!r.ok) await fail(r); return r.json()
}
export async function getStatus(): Promise<Status> {
  const r = await request('/setup/status'); if (!r.ok) await fail(r); return r.json()
}
/* The screen's own language rides along with the names. It is the last moment the engine's account
   can be given one -- Home Assistant takes it at onboarding and never asks again -- and nobody sets
   up a hub in order to answer a question about locales, so it is sent rather than asked for. */
export const setupOwner = (name: string, home: string) =>
  post<Status>('/setup/owner', { name, home, language: (() => { try { return navigator.language || 'en' } catch { return 'en' } })() })

/** The house's language, changed later from This hub. */
export const setLanguage = (language: string) => post<{ language: string }>('/language', { language })
export const setupLogin = (username: string, password: string) => post<Status>('/setup/login', { username, password })
export const setupHome = (name: string) => post<Status>('/setup/home', { name })
export const setupDone = () => post<Status>('/setup/done')
export const setPin = (pin: string) => post<Status>('/setup/pin', { pin })
export async function getAdvanced(): Promise<{ url: string; username: string | null; password: string | null }> {
  const r = await request('/setup/advanced'); if (!r.ok) await fail(r); return r.json()
}
export const checkDrivers = () => post<Status>('/setup/drivers')
export type Pair = { state: 'idle' | 'working' | 'listening' | 'found' | 'pin' | 'done' | 'failed' | 'closed' | 'freeing' | 'freed' | 'leaving' | 'left' | 'expecting' | 'later' | 'tap'; ours?: boolean; kind?: string; text?: string; needs?: string | null; seconds_left?: number | null; device?: { id: any; name: string | null; hw?: string | null } | null }
export const startPair = (kind: string, code?: string, shared = false) => post<Pair>('/pair', shared ? { kind, code, shared } : { kind, code })
export const pairPin = (pin: string) => post<Pair>('/pair/pin', { pin })
/* Listen for a switch that was set up with another hub, and tell it to let go (design/other-switch/). */
export const freePair = () => post<Pair>('/pair/free', {})
export async function getPair(): Promise<Pair> { const r = await request('/pair'); if (!r.ok) await fail(r); return r.json() }
export async function stopPair(): Promise<Pair> { const r = await request('/pair', { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json() }
/* A BRIDGE is a small thing on a charger that brings in devices the hub has no radio of its own for --
   today the wall switches on the Brilliant mesh. It arrives one of two ways and the house says the same
   sentence either way: on the hub's cable (a bare one, which the hub also gives its software to) or over
   the air (one that already has it, and knocks). The panel draws this state and decides nothing; the
   screens are design/puck/Knock.dc.html and design/puck/Cable.dc.html.

   `state` is where the job is, not what the thing is:
     none      nothing to say
     knocking  one is offering itself and is blinking; nobody has let it in
     working   it is being set up, which is `step` and the ones before it
     placing   set up, and now in somebody's hand looking for a socket
     ready     it is somewhere, and `switches` came in with it
     failed    `text` says why, in the brain's words */
export type Bridge = {
  state: 'none' | 'knocking' | 'working' | 'placing' | 'ready' | 'failed'
  how?: 'cable' | 'air'
  step?: 'software' | 'wifi' | 'keys'
  text?: string
  switches?: number                        // how many it can hear from where it is
  signal?: 'strong' | 'weak' | 'none'
  quiet?: true                             // placing, and it has not been heard from at all for a while: probably a socket with no Wi-Fi
  unplaced?: number                        // of those, how many have no room yet
  waiting?: number                         // switches nearby that have never been let in (see addSwitch)
  bridges?: number                         // how many are set up and working, job or no job
  needs?: 'wifi'                           // failed because the hub has nothing to give: usually the password, since the host never hands a PSK back up
  ssid?: string                            // ...and the network the hub is standing on, when that is the one it wants the password for
  moving?: NetMove                         // every bridge being handed a new Wi-Fi at once (docs/network.md)
  /* The ones running older software than the house ships. A standing fact, not a job and not a
     fault: a bridge a version behind is a bridge doing its whole work. docs/puck-updates.md. */
  behind?: { chip: string; room: string | null; fw: string; latest: string; online: boolean }[]
}
/* THE NETWORK the house runs on -- the hub's own connection, and the Wi-Fi the bridges are given.
   Two questions, and on most hubs the answer is different: the hub is on a cable and the bridges are
   on the Wi-Fi, because they have no cable to be on. docs/network.md, drawn in design/network/.

   `how` is the hub itself:
     cable    on ethernet. The steadier way round, and the one the product recommends
     wifi     on `ssid`, at `signal`
     none     it has a radio and is on nothing
     unknown  nobody here can tell -- a hub whose machine has no network script (a laptop, a NAS)

   `bridges.checked` is the difference between a fact and a memory, and the panel must not blur it:
   true means the hub read that name off its own connection, false means somebody typed it once and
   nothing has verified it since. `known` false means the hub has the name and not the password --
   which happens the moment the hub moves and is exactly the bug this was built for. */
export type NetState = {
  how: 'cable' | 'wifi' | 'none' | 'unknown'
  ip: string
  name: string                             // the hub's own hostname, which is what a puck resolves
  ssid?: string
  signal?: 'strong' | 'ok' | 'faint'
  band?: string
  spare?: string                           // on a cable, but a Wi-Fi is configured behind it
  can_change: boolean                      // there is a radio AND something on the host that can drive it
  managed: boolean
  stale?: true                             // the host's picture has not been refreshed lately
  moving?: { ssid: string; since: number }  // the hub is being moved right now, and the host is watching it
  reverted?: string                        // ...and one did not take, so this is the name that failed
  reverted_why?: 'password' | 'unreachable' // ...and why, when the router said
  setup?: { ssid: string; both: boolean; phones?: number   // the hub's own Wi-Fi is up, for a phone to set it up from (design/setup-network/)
            password?: string }                         // ...told only to the screen plugged into the hub (design/screen-wifi/)
  joined?: string                          // ...and the house's Wi-Fi it joined from there, before it goes
  bridges: { ssid: string; checked: boolean; known: boolean; count: number }
  bridges_moving?: NetMove | null          // the pucks' journey; `moving` above is the hub's own
}
/* A move, while it happens and after it. Rooms, never chip ids: a household knows where the hallway
   is and has never heard of c8ebba. `late` only appears once the hub has stopped waiting. */
export type NetMove = {
  state: 'moving' | 'done'
  ssid: string
  total: number
  followed: string[]
  waiting?: string[]
  late?: string[]
}
/* What the hub runs from, and the drive beside it (design/move-to-drive/). `ask` is first run's question;
   `drive` is the one with something on it. The host checks every move again (driver-layer/host/drive.sh). */
export type Drive = { name: string; serial: string; model: string; bytes: number; empty: boolean; system: string | null; used: number | null; last: number | null }
export type DriveState = { from: 'stick' | 'drive' | 'unknown'; drives: Drive[]; drive: Drive | null; ask: boolean; kept: boolean; moved: boolean; moving: boolean; refused?: string | null; failed?: string | null }
export async function getDrive(): Promise<DriveState> {
  const r = await request('/drive'); if (!r.ok) await fail(r); return r.json()
}
export const moveToDrive = (name: string, serial: string) => post<DriveState>('/drive/move', { name, serial })
/** Start over (design/leaving/, B): the hub erases the house and opens on Welcome. Behind the code. */
export const startOver = () => post<{ ok: boolean }>('/reset')
/** Moving out (design/leaving/, B): what handing the house over would take and leave, and doing it. Behind the code. */
export type HandoverAsk = { phones: number; people: string[]; accounts: string[]; rooms: number; devices: number; routines: number }
export async function getHandover(): Promise<HandoverAsk> { const r = await request('/handover'); if (!r.ok) await fail(r); return r.json() }
export const handOver = () => post<{ ok: boolean }>('/handover')
export const keepDrive = () => post<DriveState>('/drive/keep')
export const driveSeen = () => post<DriveState>('/drive/seen')
export type SeenNetwork = { ssid: string; signal?: 'strong' | 'ok' | 'faint'; band?: string | null; secure: boolean }
export async function getNetwork(): Promise<NetState> {
  const r = await request('/network'); if (!r.ok) await fail(r); return r.json()
}
export const scanNetworks = () => post<{ networks: SeenNetwork[]; can_change: boolean }>('/network/scan')
/* Move the bridges and leave the hub where it is -- the common case, and the safe one. */
export const moveBridges = (ssid: string, password: string) => post<NetMove>('/network/bridges', { ssid, password })
/* Move the hub as well. The brain tells the bridges FIRST and only then moves itself, so whichever
   arrives second finds the other already there; the host puts the old connection back if this hub
   never turns up on the new one. */
export const moveHub = (ssid: string, password: string) => post<NetState>('/network/hub', { ssid, password })
/* The hub's own Wi-Fi as a code, drawn by the brain for the screen plugged into the hub and nothing else (design/screen-wifi/). */
export const setupWifiQrUrl = '/network/setup.svg'
export const networkDone = () => post<Bridge>('/network/done')

/* Letting a NEW switch in, two ways, because a switch arrives in a hand or already screwed to a wall.

   WITH THE CODE on its back: `code` is whatever the camera read, sent whole -- the panel does not parse
   it, because what is in it is the bridge's business and changes per maker. A camera is the only way to
   read one and the wall panel has not got one, which is the whole of design/puck/Switch.dc.html (the
   wall hands over) and Scan.dc.html (the phone reads it).

   WITHOUT IT, because the code is behind the plate: the mesh never required that secret -- it is offered
   by these switches, not demanded. What the code really buys is knowing WHICH switch, so the codeless
   route has to prove that another way: ask the house what is waiting, make one of them announce itself,
   and let a person say whether the blinking one is the switch they just touched. No camera in any of it,
   so the wall can run the whole job on its own (design/puck/Held.dc.html and Waiting.dc.html). */
export type Letting = { state: 'working' | 'done' | 'failed'; text?: string; device_id?: string; name?: string
                        switch?: string; setup?: boolean; retry?: boolean; stopped?: string }
export const addSwitch = (code: string) => post<Letting>('/bridge/switches', { code })
export const letSwitchIn = (uuid: string) => post<Letting>('/bridge/switches', { uuid })

/* One switch the bridge can hear. `state` is whose side it is on, and it decides what can be said:
     unclaimed  nobody owns it -- ready as it stands, whether it is fresh out of a box or just reset
     ours       already on this house, living under its light; nothing to do here
     other      on somebody else's network. THE one case where it has to be started over first */
export type Waiting = { state: 'unclaimed' | 'ours' | 'other'; rssi: number; addr: string; uuid?: string; net?: string }
export type Nearby = { state: 'done' | 'failed'; text?: string; waiting?: Waiting[]; claimed_elsewhere?: Waiting[] }
export async function nearbySwitches(): Promise<Nearby> {
  const r = await request('/bridge/nearby'); if (!r.ok) await fail(r); return r.json()
}
/* Make one announce itself. Without a code this is the ONLY thing that tells the switch somebody
   touched from any other unclaimed one in radio range, so a failure here is not cosmetic: it means
   the next question cannot honestly be asked. */
export const blinkSwitch = (uuid: string, seconds = 5) => post<{ state: string; text?: string }>('/bridge/blink', { uuid, seconds })
/* A wall switch after it joins, set up by trying it on the light (design/switch-setup/, C). The switch is
   named by the address the house gave it; the bridge keeps what each answer means on the switch. */
import type { SwitchRow } from './switchSetup'
import type { Candidate, TookOver } from './replaced'
export type SwitchSetup = { switch: string; light: boolean | null; dims: boolean | null; can_dim?: boolean | null; partner: string | null
                            walkin: 'nothing' | 'on' | 'on_off'; finished: boolean; device_id?: string | null; name?: string | null
                            switches?: SwitchRow[] }
/** The wall switch behind a light, or null for a light that has none. */
export async function switchOfDevice(id: string): Promise<SwitchSetup | null> {
  const r = await request(`/devices/${encodeURIComponent(id)}/switch`)
  if (r.status === 404) return null
  if (!r.ok) await fail(r)
  return r.json()
}
export async function switchSetup(addr: string): Promise<SwitchSetup> {
  const r = await request(`/bridge/switches/${addr}`); if (!r.ok) await fail(r); return r.json()
}
/** Which part of adding a switch the hub is on: join, setup, find, or null when it is on none. */
export async function addingSwitch(): Promise<string | null> {
  const r = await request('/bridge/adding'); if (!r.ok) return null
  return (await r.json()).at ?? null
}
export const finishSwitch = (addr: string) => post<Letting>(`/bridge/switches/${addr}/finish`, {})
export const showOnSwitch = (addr: string, what: 'light' | 'dim') => post<{ state: string; seconds: number; every?: number; levels?: number[] }>(`/bridge/switches/${addr}/show`, { what })
export const switchHasLight = (addr: string, light: boolean) => post<SwitchSetup>(`/bridge/switches/${addr}/light`, { light })
export const switchDims = (addr: string, dims: boolean, found?: boolean, alone?: boolean) =>
  post<{ state: string; text?: string; restart?: boolean }>(`/bridge/switches/${addr}/dims`, { dims, ...(found === undefined ? {} : { found }), ...(alone ? { alone } : {}) })
export const listenForSwitch = (addr: string) => post<{ heard: { switch: string; device_id: string | null; name: string } | null }>(`/bridge/switches/${addr}/listen`, {})
export const pairSwitch = (addr: string, other: string) => post<{ state: string; text?: string; restart?: boolean; count?: number }>(`/bridge/switches/${addr}/pair`, { with: other })
export const nameSwitch = (addr: string, name: string) => post<{ state: string; switches: SwitchRow[] }>(`/bridge/switches/${addr}/name`, { name })
export const unpairSwitch = (addr: string) => post<{ state: string; text?: string }>(`/bridge/switches/${addr}/unpair`, {})
/** `room` and `name` are what the screen just gave the light: the hub's own picture of it catches up a moment later. */
export const switchWalkIn = (addr: string, mode: 'nothing' | 'on' | 'on_off', room?: string, name?: string) =>
  post<SwitchSetup>(`/bridge/switches/${addr}/walkin`, { mode, room, name })
export const BRIDGE_STEPS = ['software', 'wifi', 'keys'] as const
/* The states that have nothing left to say once somebody has read them.
 *
 * The brain keeps reporting one until it is told, so a sheet that closes only its own copy goes away
 * and the very next poll brings it straight back. That was fixed for `failed` and the same bug then
 * sat in `ready` -- "It's in." reappeared every minute after a bridge was set up, and pressing Done
 * did nothing the hub could hear. The list lives here rather than in the sheet so the next state that
 * ends a job is added where the rest of the bridge's vocabulary is. */
export const BRIDGE_READ_ONCE = ['ready', 'failed'] as const
export const readOnce = (state?: string) => (BRIDGE_READ_ONCE as readonly string[]).includes(state ?? '')
export async function getBridge(): Promise<Bridge> { const r = await request('/bridge'); if (!r.ok) await fail(r); return r.json() }
/** Yes, that one is mine. The keys only go anywhere after this. */
export const adoptBridge = () => post<Bridge>('/bridge/adopt')
/** Not mine: stop offering it. It knocks again if it is unplugged and plugged back in. */
export const dismissBridge = () => post<Bridge>('/bridge/dismiss')
/** The house's Wi-Fi, told once: a hub on a cable has no other way to know it. Kept for every bridge after. */
export const bridgeWifi = (ssid: string, password: string) => post<Bridge>('/bridge/wifi', { ssid, password })

/* ---------- a light strip, knocking over Bluetooth ----------
 *
 * The same four beats as a bridge, in the same shell, with the same words -- design/strip/Spine.dc.html
 * is mostly a demonstration that a strip needs no new flow. What it does need is two questions in the
 * middle, and both exist for one reason: NOTHING CAN BE READ BACK OFF A STRIP. The data line is
 * write-only on every one of these parts, so neither the order its colors come out in nor how far it
 * goes can be detected. They are shown, and the household names what it can see.
 *
 * `asking` is which half of the color question is on screen. `lit` is how far the fill has got, which
 * the strip publishes as it goes -- the panel does not count, because the strip is the only thing that
 * knows how fast it is actually going. */
export type Strip = {
  state: 'none' | 'knocking' | 'press' | 'rhythm' | 'working' | 'order' | 'length' | 'room' | 'ready' | 'failed'
    /* A strip CONTROLLER's beats (design/controller-panel/, design/roofline/): one question about a
       second strip; and for a light that is outside, whether it is more of the Roofline, and its
       evenings, asked once. */
    | 'second' | 'roofline' | 'evenings'
    /* a garage door's: which door it is, then seeing it open and shut once */
    | 'door' | 'seen'
    /* and for one the house can move: seeing its safety sensors turn it back, then one open from here */
    | 'stop' | 'try'
    /* a thermostat's: which of the house's thermostats it is instead of, when that isn't plain (design/matter-thermostat/) */
    | 'replace'
  /** What is knocking, when it is not a strip: 'garage' for a garage door board, 'thermostat' for a Nest on our software (knock.ts). */
  kind?: string
  name?: string
  /* Which strip on a controller with two the question is about, and what the second one is to be. */
  run?: 2
  second?: 'part' | 'own'
  placing_run?: 2                           // the room question is the second light's own
  boxes?: number                            // how many boxes the Roofline already has, at "more of the Roofline?"
  /* A strip plugged into a controller's second socket after setup, one line each for the band. */
  plugged?: { id: string; since: number; text: string }[]
  step?: 'letting' | 'joining'             // one, where a bridge has three: commissioning does the Wi-Fi and the letting-in together; a thermostat joins
  /** A thermostat's end (design/thermostat-joins/): what it took over, or the ones it might be instead of, and its id. */
  took?: TookOver
  asks?: Candidate[]
  device?: string
  /* `lit`: the controller could not tell how many wires the strip has, so it was sent its colors the
     other way and the household is asked once more (design/controller-panel/TryAgainA.dc.html). */
  asking?: 'red' | 'which' | 'lit'
  /* Set when one of the two setup questions is being asked AGAIN about a strip that is already in --
     somebody cut it down, joined another on, or replaced it with a different make. The sheet says a
     different sentence for it, because somebody who came back already knows what the thing does. */
  revisit?: 'colors' | 'length'
/* The rhythm beat, one rung below the press and reached only by saying the button cannot be
     reached. The strip mints four counts of one to six and flashes them; what somebody counts is the
     proof of possession. Nothing is printed on a strip and nothing is derived from its chip, so
     there is nothing to read out and nothing to leak. design/strip/ReachRhythm.dc.html. */
  groups?: number                          // how many groups to count (four)
  most?: number                            // the largest a group can be (six)
  lit?: number                             // how many lights the fill has reached
  count?: number                           // ...and where it stopped
  order?: string                           // which of the six it turned out to be
  white?: boolean                          // it carries a separate white channel (the "stripes" answer)
  rooms?: { id: string; name: string }[]
  /** A garage door's beats after the press (design/garage-door-setup/): the names to offer, the one
      chosen, and what the house has seen the door do so far. */
  names?: string[]
  door?: string
  seen?: { open: boolean; shut: boolean; again?: boolean; stopped?: boolean }
  /** A board that can move its door, and what its last beats have settled. */
  moves?: boolean
  /** A box that works two doors: which of the two is being set up, and the names of those done. */
  of?: [number, number]
  doors_done?: string[]
  nobeam?: boolean
  opened?: boolean
  strips?: number                          // how many are set up and working, job or no job
  text?: string
  /* A strip no longer gets its Wi-Fi from us at all -- commissioning carries it -- so this is only
     still here for a hub older than that change. */
  needs?: 'wifi'
  /* WHEN IT STARTED KNOCKING, in seconds since the epoch. The band's line stops shouting after an
     hour of this and folds in with anything else waiting; the dot on the + door stays either way,
     so the house goes quiet without forgetting (design/knock/). Absent on a hub older than that. */
  since?: number
  /* The room somebody chose, when the house has not made a device to put in it yet. Discovery is a
     moment behind the room chip and sometimes a long moment; the brain keeps the choice and applies
     it when it can, and the last beat says so rather than claiming the light is already there. */
  placing?: string
}
/* Ending a job is the brain's to know, exactly as it is for a bridge: a sheet that closes only its
   own copy goes away and the next poll brings it straight back. */
export const STRIP_READ_ONCE = ['ready', 'failed'] as const
export const readStripOnce = (state?: string) => (STRIP_READ_ONCE as readonly string[]).includes(state ?? '')
export async function getStrip(): Promise<Strip> { const r = await request('/strip'); if (!r.ok) await fail(r); return r.json() }
/** Yes, that one is mine, with its setup code.
 *
 * A development board needs none: its passcode is CHIP's own, compiled in and published, so the brain
 * fills it in rather than making somebody copy a public number off a terminal. A real unit is refused
 * without one, and that difference is keyed on the vendor id rather than a setting, so it cannot be
 * left switched on by accident. design/strip/CodeBox.dc.html. */
export const adoptStrip = (code = '') => post<Strip>('/strip/adopt', { code })
/** It has no button anybody can reach, so drop a rung: the strip mints four counts and flashes them.
 *  The only way to the rhythm beat, and a real button because a strip already taped behind a
 *  television is exactly the thing whose controller cannot be got at. design/strip/ReachRhythm.dc.html. */
export const stripReach = () => post<Strip>('/strip/reach')
/** Not mine. Needs no code -- refusing gives nothing away, and nothing was ever sent. */
export const dismissStrip = () => post<Strip>('/strip/dismiss')
/** Somebody is standing on Add, waiting, which is the one moment a Bluetooth scan is free.
 *
 *  Said again every few seconds for as long as the page is open, because the brain holds it for
 *  only a few: a wall that goes to rest or is unplugged mid-look must not leave a hub scanning for
 *  ever. design/knock/Look.dc.html, and hub/strip.py LOOK_HOLD. */
export const stripLooking = () => post<Strip>('/strip/looking')
/** How many times it flashed, in four groups. The proof of possession on the rung below the press,
 *  read off the light rather than off a label -- so a wrong count is not a typo, it is having
 *  miscounted, and the strip mints a fresh set every time it is asked. design/strip/ReachRhythm.dc.html. */
export const stripCounted = (rhythm: string) => post<Strip>('/strip/counted', { rhythm })
export const stripWifi = (ssid: string, password: string) => post<Strip>('/strip/wifi', { ssid, password })
/** What the household can see on it: red, green, blue, stripes, or nothing at all. */
export const stripSaw = (saw: string) => post<Strip>('/strip/saw', { saw })
/** That's the whole of it. The strip latches where the fill had got to the instant it hears this. */
export const stripEnds = () => post<Strip>('/strip/ends')
export const stripAgain = () => post<Strip>('/strip/again')
export const stripRoom = (room: string) => post<Strip>('/strip/room', { room })
export const stripDoor = (name: string, room: string) => post<Strip>('/strip/door', { name, room })
export const stripNoBeam = () => post<Strip>('/strip/nobeam', {})
export const stripOpen = () => post<Strip>('/strip/open', {})
/** Done with a strip: it goes from the house, and is told to forget the house with it -- the same
 *  thing the ten-second hold on its own button does, asked from here because that button is very
 *  often taped behind a television. `heard` is false when the strip was unplugged: the house lets
 *  go either way, and what is left to say is that the strip still believes it is ours and only its
 *  button can settle that now. */
export async function forgetStrip(id: string): Promise<{ forgotten: string; heard: boolean }> {
  const r = await request(`/strip/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json()
}
export const stripDone = () => post<Strip>('/strip/done')
export const thermostatInstead = (from: string) => post<Strip>('/thermostats/instead', { from })
export const thermostatAsWell = () => post<Strip>('/thermostats/as-well')
/** Part of this light, or a light of its own (design/controller-panel/AskWhichC.dc.html). */
export const stripSecond = (as: 'part' | 'own') => post<Strip>('/strip/second', { as })
/** The band's "Something new is plugged into the controller", tapped: the same question, later. */
export const stripSecondLater = (id: string) => post<Strip>('/strip/second/later', { id })
/** More of the Roofline, or a light of its own (design/roofline/OneLight.dc.html). */
export const stripRoofline = (more: boolean, place = '') => post<Strip>('/strip/roofline', { more, place })
/** "Most rooflines are on from dusk until bedtime. Shall this one?" (design/roofline/EveningsB.dc.html) */
export const stripEvenings = (mode: Evenings) => post<Strip>('/strip/evenings', { mode })
/** The second strip, afterwards: a light of its own (asks only a room), or part of the first (asks nothing).
 *  design/controller-panel/ChangeLaterC.dc.html. */
export const splitStrip = (id: string, room: string) => post<{ id: string; own: boolean }>('/strip/split', { id, room })
export const joinStrip = (id: string) => post<{ id: string; own: boolean }>('/strip/join', { id })
/* ---------- what this house has ----------
 *
 * One door holding everything the hub knows, grouped by what brought it, because what brought a
 * thing decides whether it may leave on its own. Chosen 22 September: design/forget/ThingsDoor.dc.html,
 * with the row on a thing's own pane as the shortcut. brain/hub/things.py writes every word of it,
 * including the words on the buttons and the question asked before the one act with no undo -- the
 * panel draws `out` and `act` and invents nothing, the same way Needs a look draws its `acts`.
 */
export type Thing = { id: string; name: string; sub: string; where: string; out: Act | null; why?: string }
export type ThingGroup = { id: string; kind: 'account' | 'here' | 'bridge' | 'engine'; name: string; act: Act | null; things: Thing[] }
export async function getThings(): Promise<{ groups: ThingGroup[]; count: number }> {
  const r = await request('/things'); if (!r.ok) await fail(r); return r.json()
}

/** Every strip the house has, for the rows that offer to ask one of them something again. */
export type StripRow = {
  id: string; online: boolean; count: number | null; order: string | null
  /* The house's own id for the hardware, which is how a light pane knows the light it is drawing IS
     one of these. Null until Home Assistant has made the device, which is a moment behind the rest. */
  device?: string | null
  /* A controller's second strip, where it has one: its length and colors are its own, and `own` says
     whether it is a light of its own. `light`/`light2` are the house's ids for each strip's light, so a
     pane knows which strip it is drawing (design/controller-panel/ChangeLaterC.dc.html). */
  run2?: { count: number; order: string | null; own: boolean }
  light?: string | null
  light2?: string | null
  board?: string
}
export async function listStrips(): Promise<{ strips: StripRow[] }> {
  const r = await request('/strip/list'); if (!r.ok) await fail(r); return r.json()
}
/** MOVING THE END OF A STRIP, AFTERWARDS. The fill is a measurement and a measurement has an error
 *  -- a person's reaction time -- so it lands a few lights either side: long, which is invisible
 *  because the surplus falls off the wire, or short, which leaves the far end dark for ever. These
 *  three are the afterwards half of the length question, on the strip's own pane rather than in
 *  setup, so setup stays one tap. design/strip/Nudge.dc.html.
 *
 *  `tune` lights it at the length it believes with a cool tail on the last few; `tuneBy` moves that
 *  end and is not written down; `tuneDone` puts it back to being a light and keeps the answer. */
export type Tuning = { id: string; count: number; tuning: boolean }
export const tuneStrip = (id: string) => post<Tuning>('/strip/tune', { id })
export const tuneStripBy = (id: string, by: number) => post<Tuning>('/strip/tune/by', { id, by })
export const tuneStripDone = (id: string, keep = true) => post<Tuning>('/strip/tune/done', { id, keep })

/** Ask a strip already in the house one of the two questions again. design/strip/Later.dc.html. */
export const revisitStrip = (id: string, what: 'colors' | 'length', run: 1 | 2 = 1) =>
  post<Strip>('/strip/revisit', { id, what, ...(run === 2 ? { run } : {}) })

/* ---------- what a strip controller says about a light (design/controller-panel/, "held") ----------
 * In the device's own attrs, under `strip`, written by the brain from the controller's power report
 * (brain/hub/controller.py). `held` is set only when the light is dark for a reason; `quiet` is the one
 * muted line for running hot or holding under 5 A, which change nothing on the tile. */
export type Held = {
  held?: 'supply' | 'range' | 'trips' | 'wiring' | 'cut'
  state?: string
  tile?: string; text?: string; next?: string; after?: string; row?: string; chip?: string
  set_up_on?: string | null; now_on?: string | null
  quiet?: string
  dark?: ({ run: number } & Held)[]
}

/* ---------- the roofline (design/roofline/) ----------
 * One light outside, made of several boxes. Its evenings are its own (B), the occasion showing decides
 * only how it looks (A), a look can be said (C), and the way round is asked in the yard when a chase is
 * first wanted (C then A). brain/hub/roofline.py. */
export type Evenings = 'every' | 'occasion' | 'never'
export type RoofBox = { chip: string; place: string; runs: number; online: boolean; state: 'Fine' | 'Dark' | 'Not answering'; sub: string; held?: string
  dark_runs?: number[] }                    // which of its runs are dark, when it is Dark; a hub from before says only the box
export type YardRow = { chip: string; run: number; name: string; led: number[]; place: string; nth: number | null; turned: boolean }
export type Yard = { step: 'tapping' | 'done'; rows: YardRow[]; all: boolean }
export type Roofline = { exists: false } | {
  exists: true; light: string | null; boxes: RoofBox[]; runs: number; lights: number
  parts?: { chip: string; run: number; count: number }[]   // each run's lights, which the pane draws its length from
  order: { chip: string; run: number; dir: number }[] | null; turned: number; ask_order: boolean; yard: Yard | null
  evenings: Evenings | null; evenings_words: string | null; until: string; until_words: string; dusk: string | null
  still: boolean; occasion: string | null; occasion_name: string | null; occasion_dates?: string | null; words: string | null
  look: { motion: string; colors?: number[][]; block?: number; ms?: number }; kept: string[]
  draft: { occasion: string | null; words: string } | null
  why: string; came_on: { at: number; text: string } | null
  /* design/roofline-early/: the coming occasion offered in the four weeks before it, one started early, and
     the colors showing by name, kept by hand or ours. A hub from before says none of these. */
  offer?: { occasion: string; name: string; starts: string; swatch: number[][] } | null
  early?: { occasion: string; on: string; today: boolean; at: number | null } | null
  colors?: string[]; hand?: boolean
}
export async function getRoofline(): Promise<Roofline> { const r = await request('/roofline'); if (!r.ok) await fail(r); return r.json() }
export const setEvenings = (mode: Evenings, until?: string) => post<Roofline>('/roofline/evenings', { mode, ...(until ? { until } : {}) })
export const holdStill = (still: boolean) => post<Roofline>('/roofline/still', { still })
export const yardBegin = () => post<Yard>('/roofline/yard')
export const yardTap = (chip: string, run: number) => post<Yard>('/roofline/yard/tap', { chip, run })
export const yardAgain = () => post<Yard>('/roofline/yard/again')
export const yardDone = () => post<Yard>('/roofline/yard/done')
export const yardKeep = () => post<Roofline>('/roofline/yard/keep')
export const yardLeave = () => post<Roofline>('/roofline/yard/leave')
export const keepLook = () => post<Roofline>('/roofline/look/keep')
export const dropLook = () => post<Roofline>('/roofline/look/drop')
export const startEarly = (occasion?: string) => post<Roofline>('/roofline/early', occasion ? { occasion } : {})
export const backToDates = () => post<Roofline>('/roofline/dates')
export const setRoofColors = (colors: string[]) => post<Roofline>('/roofline/colors', { colors })
export const forgetLook = (occasion: string) => post<Roofline>('/roofline/look/forget', { occasion })
/*
 * 3D PRINTERS, as the brain follows them (brain/hub/printers.py, docs/printers.md). Every sentence in a
 * view is the printer's own -- the headline, the detail, the labels on its actions -- or the brain's
 * (`word`, `filament`, the rows in `asks`), and the panel only chooses the frame: design/printers/.
 * `state` is one of the printer's six: ready, preparing, printing, needs_you, finished, problem.
 */
export type PrinterAction = { id: string; label: string; primary?: boolean; style?: string; args?: Record<string, any> }
export type PrintJob = { name: string | null; progress: number | null; layer: number | null; layers: number | null
  remaining_s: number | null; eta_clock: string | null; elapsed_s?: number | null; colors: (string | { color: string })[]
  material: string | null; filament?: string | null; thumbnail: string | null }
export type Printer = { id: string; name: string; connected: boolean; via: 'home' | 'away' | null
  state: 'ready' | 'preparing' | 'printing' | 'needs_you' | 'finished' | 'problem' | null
  headline: string | null; detail: string | null
  word?: string                         // the state as it fits after the name: "printing", "ready", "stopped"
  since?: number | null                 // when it came to be in this state
  room?: { id: string; name: string } | null
  actions: PrinterAction[]; temps: { nozzle?: number | null; bed?: number | null; chamber?: number | null }
  camera: string; job: PrintJob | null }
export type FoundPrinter = { id: string; name: string; home: string; away: string; kind?: string }
export type AskState = 'waiting' | 'allowed' | 'refused' | 'expired' | 'failed'
/* An ask as its row on Add says it, in the brain's words; `until` is when the printer stops asking. */
export type PrinterAsk = { id: string; name: string; state: AskState; title: string; detail: string; until: number | null }
export type Printers = { printers: Printer[]; found: FoundPrinter[]; asking: Record<string, AskState>; asks?: PrinterAsk[] }
export async function getPrinters(): Promise<Printers> { const r = await request('/printers'); if (!r.ok) await fail(r); return r.json() }

/* THE HOUSE'S OWN POWER (brain/hub/power.py, design/energy/): the sun on the roof, the house, the battery and the
   grid, in kW. `battery` is into the battery and `grid` is from the grid, so a negative is the battery giving and
   the house sending power away. `spare`, `out_since` and `back` are the brain's judgments, and the band's lines. */
export type Power = {
  solar: number | null; house: number | null; battery: number | null; grid: number | null
  charge: number | null; reserve: number | null; grid_up: boolean | null; left: number | null; has_battery: boolean
  spare: boolean; out_since: number | null; back: { at: number; lasted: number } | null
}
export type PowerDay = { made: number | null; used: number | null; peak: number | null; since: number; curve: { at: number; solar: number | null; house: number | null }[] }
export async function getPower(): Promise<Power | null> { const r = await request('/power'); if (!r.ok) await fail(r); return r.json() }
export async function getPowerDay(): Promise<PowerDay | null> { const r = await request('/power/day'); if (!r.ok) await fail(r); return r.json() }
export const lookForPrinters = () => post<Printers>('/printers/look')
export const askPrinter = (id: string) => post<Printers>(`/printers/${encodeURIComponent(id)}/add`)
export async function stopAsking(id: string): Promise<Printers> {
  const r = await request(`/printers/${encodeURIComponent(id)}/add`, { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json()
}
export async function forgetPrinter(id: string): Promise<Printers> {
  const r = await request(`/printers/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json()
}
export const printerAction = (id: string, action: string, args?: Record<string, any>) =>
  post<Printer>(`/printers/${encodeURIComponent(id)}/action`, { action, args: args ?? {} })
export const setPrinterRoom = (id: string, room: string | null) => post<Printer>(`/printers/${encodeURIComponent(id)}/room`, { room })

/* Take a bridge off the house. Offered only from the *Needs a look* line about one that has not come
   back, because it is the answer to a question the house asked first -- never a thing to go and find. */
/* ONE BRIDGE, as This hub lists it. Separate from `Bridge` above, which is the setting-up machine
   the sheet draws: this is the standing fact about a puck that is already in and working.
   `night` is null, not false, for a puck the hub has never heard speak -- "off" is a claim about a
   thing that has answered, and the card says "not heard from yet" instead of drawing a switch in a
   position nobody can vouch for. */
export type BridgeRow = {
  chip: string; room: string | null; where: string
  online: boolean; signal: 'strong' | 'weak' | 'none'
  switches: number; fw: string | null; behind: boolean; shipped: string | null
  night: boolean | null; level: number | null; lift: boolean
}
export async function listBridges(): Promise<{ bridges: BridgeRow[] }> {
  const r = await request('/bridge/list'); if (!r.ok) await fail(r); return r.json()
}
/* Which wall switches are reaching the hub (design/switch-reach/). The check is a question to each switch and changes no light. */
export async function getSwitchReach(): Promise<Reach> {
  const r = await request('/bridge/reach'); if (!r.ok) await fail(r); return r.json()
}
export const checkSwitches = (one: string | null) => post<Reach>('/bridge/reach/check', one ? { switch: one } : {})
/* Each switch in turn calls out while the others listen. Minutes, and no light changes (design/switch-links-ask/). */
export const findSwitchLinks = () => post<Reach>('/bridge/reach/links', {})
/* Taking out switches that aren't reaching the hub, and putting one back (design/switch-remove/). Behind the passcode. */
export const removeSwitches = (switches: string[]) => post<Reach>('/bridge/reach/remove', { switches })
export const restoreSwitches = (switches: string[]) => post<Reach>('/bridge/reach/restore', { switches })
/* A bridge's own light. Leaving a field out means "do not touch it", which is what lets the card
   send one change at a time rather than restating the whole state on every tap. */
export const setBridgeLight = (chip: string, what: { night?: boolean; level?: number; lift?: boolean }) =>
  post<{ bridges: BridgeRow[] }>('/bridge/light', { chip, ...what })
export const forgetBridge = (chip: string) => post<{ forgotten: string }>('/bridge/forget', { chip })
/** Leave it here -- the placing is over, whatever the signal says. */
/* "Leave it here" -- and, when the sheet asked it, the answer to "leave its light on?" in the same
   call (docs/puck-light.md). Left out entirely rather than sent as false when nothing was asked: a
   bridge placed without an answer is a bridge with no nightlight, which is not the same thing as one
   whose household said no, and only the brain should be deciding what to do with the difference. */
export const placedBridge = (night?: boolean) =>
  post<Bridge>('/bridge/placed', night === undefined ? undefined : { night })
export const retryEntry = (entry_id: string) => post<Status>(`/setup/retry/${encodeURIComponent(entry_id)}`)
export const setCredentials = (handler: string, client_id: string, client_secret: string, hints?: Record<string, string>) => post<Step>('/credentials', { handler, client_id, client_secret, hints })
export const addRoom = (name: string) => post<{ id: string; name: string }>('/rooms', { name })
export const renameRoom = (id: string, name: string) => post<{ id: string; name: string }>(`/rooms/${encodeURIComponent(id)}/rename`, { name })
/* Taking a room away (design/room-edit/, A): what it would touch, asked before; then the act, with where its
   things go (none: they wait in New devices); then Bring it back, while the drained card is still up. */
export type Removing = { id: string; name: string; things: number; screens: string[]; routines_going: string[]; routines_trimmed: string[] }
export async function removingRoom(id: string): Promise<Removing> {
  const r = await request(`/rooms/${encodeURIComponent(id)}/removing`); if (!r.ok) await fail(r); return r.json()
}
export type Removed = { id: string; name: string; things: number; to: string | null; to_name: string | null; routines_going: string[] }
export async function removeRoom(id: string, to: string | null): Promise<Removed> {
  const q = to ? `?to=${encodeURIComponent(to)}` : ''
  const r = await request(`/rooms/${encodeURIComponent(id)}${q}`, { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json()
}
export const bringRoomBack = (id: string) => post<{ id: string; name: string }>(`/rooms/${encodeURIComponent(id)}/back`)
export const moveDevice = (id: string, room_id: string | null) => post(`/devices/${encodeURIComponent(id)}/move`, { room_id })
/** `unit` names the hardware this is part of, and its parts follow (docs/units.md). */
export const renameDevice = (id: string, name: string, unit = false) => post(`/devices/${encodeURIComponent(id)}/rename`, unit ? { name, unit } : { name })
/** A thermostat just added takes the old one's place (design/matter-thermostat/, C). With no `from` the house
    decides, and answers what it did or which to ask about; `from` is the person's answer. */
export const takeOver = (id: string, from?: string) =>
  post<{ took?: import('./replaced').TookOver; ask?: import('./replaced').Candidate[] }>(`/devices/${encodeURIComponent(id)}/take-over`, from ? { from } : {})
export const keepBoth = (id: string) => post<{ ok: boolean; name: string }>(`/devices/${encodeURIComponent(id)}/keep-both`)
/* Show this as. `offer` is what this thing may be shown as, its own kind included, computed by the brain
   from what the device can already serve -- a plug may be a lamp, and may not be a blind. It comes back
   empty where there is nothing to choose, and the pane then offers nothing at all. */
export type Kinds = { capability: string; kind: string; offer: string[]; words: Record<string, string>; why: string }
export async function getDeviceKinds(id: string): Promise<Kinds> {
  const r = await request(`/devices/${encodeURIComponent(id)}/kinds`); if (!r.ok) await fail(r); return r.json()
}
/** A fan with a light in it: which part is the tile. 'fan' is the default and clears the record (docs/units.md). */
export const setDeviceLead = (id: string, lead: 'fan' | 'light') => post<{ ok: boolean; leads: string }>(`/devices/${encodeURIComponent(id)}/lead`, { lead })
export const setDeviceHome = (id: string, show: 'never' | 'on') => post<{ ok: boolean; show: string }>(`/devices/${encodeURIComponent(id)}/home`, { show })
/** What a plug drew today, hour by hour in kWh (design/plug-power/, C). */
export type PlugDay = { since: number; hours: (number | null)[] }
export async function getPlugDay(id: string): Promise<PlugDay> { const r = await request(`/devices/${encodeURIComponent(id)}/day`); if (!r.ok) await fail(r); return r.json() }
/** The most a plug may draw before it switches itself off; 0 is never. */
export const setDeviceLimit = (id: string, watts: number) => post<{ ok: boolean; watts: number }>(`/devices/${encodeURIComponent(id)}/limit`, { watts })
/** Say what a thing is. The driver's own word puts it back. */
export const setDeviceKind = (id: string, kind: string | null) => post<{ ok: boolean; kind: string }>(`/devices/${encodeURIComponent(id)}/kind`, { kind })
/* Every service the house has signed into: how it stands, and how much of the house came in with it.
   Three states and no more -- on, waiting to be signed into, or not answering. */
export type Account = { id: string; kind: string; name: string; state: 'on' | 'signin' | 'stopped'; why: string; flow: string | null; things: number }
export async function getAccounts(): Promise<Account[]> {
  const r = await request('/accounts'); if (!r.ok) await fail(r); return (await r.json()).accounts
}
export async function removeAccount(id: string) { const r = await request(`/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r) }

/* The end of a thing's life in the house: off whatever brought it, and out of the model with it.
   `kept_by` names an account that would not let it go: it has left the house and is still on that account. */
/* `tell` back means the thing has to hear that it is leaving: it goes when it is tapped, and the pairing
   session says when (told.ts). `gone` is for one that cannot be told. */
export async function forgetDevice(id: string, gone = false): Promise<{ kept_by?: string; tell?: boolean; untold?: boolean }> {
  const r = await request(`/devices/${encodeURIComponent(id)}${gone ? '?gone=true' : ''}`, { method: 'DELETE' }); if (!r.ok) await fail(r)
  return r.json().catch(() => ({}))
}
/** The light a garage door board is found by in the dark (design/garage-board-light/). */
export const setFind = (id: string, on: boolean) => post<{ ok: boolean; find: boolean }>(`/devices/${encodeURIComponent(id)}/find`, { on })
export const setFan = (id: string, minutes: number) => post<{ ok: boolean; fan_until: number | null }>(`/devices/${encodeURIComponent(id)}/fan`, { minutes })
/** On now, off again in `minutes`; 0 cancels the timer and leaves it on. A plug, a lamp, a heater. */
export const runFor = (id: string, minutes: number) => post<{ ok: boolean; off_at: number | null }>(`/devices/${encodeURIComponent(id)}/timer`, { minutes })
export const setSense = (id: string, sensor: string | null) => post(`/devices/${encodeURIComponent(id)}/sense`, { sensor })
export const setOwnSensor = (id: string, own: string) => post(`/devices/${encodeURIComponent(id)}/sense`, { own })
/* Ask a thing that has gone quiet whether it is there, and say what came back. A thing that is genuinely
   unplugged is still quiet afterwards, and saying so is the point: that is when removing it is the answer. */
export const checkDevice = (id: string) => post<{ ok: boolean; answering: boolean; text: string }>(`/devices/${encodeURIComponent(id)}/check`)
/** Make a thing blink so the person standing in the room can see which one the row is. The other half of
    "go and press one": pressing answers for what a hand can reach, this for eleven bulbs in a ceiling. */
export const identifyDevice = (id: string) => post<{ ok: boolean; text: string }>(`/devices/${encodeURIComponent(id)}/identify`)
/* Try a part of the driver layer again now, rather than waiting out its five-minute backoff. */
export const retryPart = (part_id: string) => post<{ ok: boolean; drivers: Part[] }>(`/drivers/${encodeURIComponent(part_id)}/retry`)
export async function getDiscovered(): Promise<Found[]> {
  const r = await request('/discovered'); if (!r.ok) await fail(r); return r.json()
}
export async function getCatalog(): Promise<CatalogItem[]> {
  const r = await request('/catalog'); if (!r.ok) await fail(r); return r.json()
}
export const startFlow = (handler: string) => post<Step>('/flows', { handler })
export const submitFlow = (id: string, data: Record<string, unknown>) => post<Step>(`/flows/${encodeURIComponent(id)}`, data)
export async function getFlow(id: string): Promise<Step> {
  const r = await request(`/flows/${encodeURIComponent(id)}`); if (!r.ok) await fail(r); return r.json()
}
export async function cancelFlow(id: string) { await request(`/flows/${encodeURIComponent(id)}`, { method: 'DELETE' }) }

export async function getHome(): Promise<Home> {
  const r = await request('/home'); if (!r.ok) await fail(r); return r.json()
}
export async function setLook(look: Partial<Look>): Promise<Look> {
  const r = await request('/look', { method: 'POST', headers: json, body: JSON.stringify(look) }); if (!r.ok) await fail(r); return r.json()
}
export async function getAmbient(): Promise<Ambient> {
  const r = await request('/ambient'); if (!r.ok) await fail(r); return r.json()
}
export async function searchPlaces(q: string): Promise<Place[]> {
  const r = await request(`/geo/search?q=${encodeURIComponent(q)}`); if (!r.ok) await fail(r); return r.json()
}
export async function autoLocate(): Promise<Place> {
  const r = await request('/geo/auto'); if (!r.ok) await fail(r); return r.json()
}
export async function placeName(lat: number, lon: number): Promise<Place> {
  const r = await request(`/geo/reverse?lat=${lat}&lon=${lon}`); if (!r.ok) await fail(r); return r.json()
}
export async function saveLocation(p: Place): Promise<{ ok: boolean; weather: string | null }> {
  const r = await request('/location', { method: 'POST', headers: json, body: JSON.stringify(p) }); if (!r.ok) await fail(r); return r.json()
}
export type Rules = Record<string, [string, string, Record<string, unknown>][]>
export async function getScenes(): Promise<Rules> {
  const r = await request('/scenes'); if (!r.ok) await fail(r); return r.json()
}
export async function getEvents(limit = 40): Promise<Event[]> {
  const r = await request(`/events?limit=${limit}`); if (!r.ok) await fail(r); return r.json()
}
/** What one thing has done, newest first: the foot of its opened pane. The log has always been able
    to answer this; nothing until now had a reason to ask. */
export async function getDeviceEvents(id: string, limit = 8): Promise<Event[]> {
  const r = await request(`/events?limit=${limit}&subject=${encodeURIComponent(id)}`); if (!r.ok) await fail(r); return r.json()
}
/** The last few times a room was set, held or shadowed, each with the rule's reasons. */
export async function getWhy(roomId: string, limit = 6): Promise<Event[]> {
  const r = await request(`/rooms/${encodeURIComponent(roomId)}/why?limit=${limit}`); if (!r.ok) await fail(r); return r.json()
}
/* Routines: the brain's rules.json. A routine is kept, changed and taken away one at a time, always from the card
   that reads it back (design/routines/). `until` and `after` are its end: when it comes and what is undone then. */
export type Outcome = Record<string, any>
export type Routine = { id: string; name: string; room: string | string[]; when: Record<string, any>; if?: any[][]; then: Outcome | Outcome[]; enabled?: boolean; by?: string; said?: string; why?: string; noticed?: string; created?: number
  until?: Record<string, any>; after?: Outcome | Outcome[]; once?: string }
/** The house's bedtime: every routine "at bedtime" and the TV's night face follow it. `set` is false until somebody said one. */
export type Bedtime = { at: string; set: boolean }
/* A routine's rooms and outcomes, always as lists. `room` is one id, "home", "entry" or several ids; `then`
   is one outcome or several run in order. Everything on the panel reads them through these two, so a rule
   that names three rooms is not a shape each caller has to remember to handle. */
export const roomsOf = (r: Routine): string[] => Array.isArray(r.room) ? r.room : [r.room]
export const outcomesOf = (r: Routine): Outcome[] => Array.isArray(r.then) ? r.then : r.then ? [r.then] : []
export type Unrunnable = { name?: string; n?: number }
export type RoutineFile = { rules: Routine[]; drafts?: Routine[]; valid: boolean; errors: string[]; unreadable?: boolean; broken?: Unrunnable[]; bedtime?: Bedtime }
type Kept = { routine: Omit<Routine, 'id'> & { id?: string }; bedtime?: string }
export const addRoutine = (k: Kept) => post<Routine>('/rules/new', k)
export async function changeRoutine(id: string, k: Kept): Promise<Routine> {
  const r = await request(`/rules/${encodeURIComponent(id)}`, { method: 'PUT', headers: json, body: JSON.stringify(k) }); if (!r.ok) await fail(r); return r.json()
}
export async function removeRoutine(id: string): Promise<{ removed: Routine }> {
  const r = await request(`/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json()
}
export const setBedtime = (at: string) => post<Bedtime>('/rules/bedtime', { at })
export async function getRoutines(): Promise<RoutineFile> {
  const r = await request('/rules'); if (!r.ok) await fail(r); return r.json()
}
export const requestUpdate = () => post<Update>('/update')
/** Somebody opened This hub: look for a newer build now rather than at the hub's next look. Throttled on the brain. */
export const checkForUpdate = () => post<Update>('/update/check')
/** Whether the hub installs updates in the night on its own. */
export const setAutoUpdate = (auto: boolean) => post<Update>('/update/auto', { auto })
/* Turning it off and on again. Every word of the sheet is the brain's, the same way Needs a look's
   buttons are: what stops, what keeps working and how long it takes are all facts about THIS house
   and this hub, and a panel that wrote them itself would be guessing at all three. `rung` is the
   ladder in docs/restart.md -- the panel never picks one, it draws the one the hub chose and, once
   the hub says the same rung has stopped helping, the harder one underneath. */
export type Rung = 'hub' | 'everything' | 'machine'
export type RestartAsk = {
  rung: Rung; title: string; yes: string
  keeps: string          // what is still true while it is away -- the first line, and the one people are asking about
  stops: string[]        // ...and what is not, said only where it is true of this house
  flight: string[]       // what is half-done right now and will not survive
  seconds: number; how_long: string
  blocked: string | null // an update or a restore is running: no button, and this is why
  busy: boolean          // one is already going
  lately: number         // how many restarts somebody has asked for in the past hour
  harder: Rung | null    // the next rung up, once this one has stopped being the answer
  again: string | null   // somebody is back within half an hour of the last restart they asked for, and the hub stepped up (design/restart/, A)
  smaller: { rung: Rung; yes: string } | null   // ...and the one they tried, beside it, as "Quick restart again"
  owed: Owed | null      // the machine has a change waiting for it to start again
  weary: string | null
  warn: string | null    // away, and about to restart the machine nobody is there to unplug
  may: boolean           // whether THIS phone may go through with it
}
/** What the Restart row says in place of its own line while a change waits for the machine to start again. */
export type Owed = { why: 'update' | 'change'; text: string; more: string }
/** What a restart at this rung would cost, in this house, right now. Open: a sheet that wanted the
    code before it would say what the button does is a sheet nobody reads. No rung is the door, and the
    hub picks which. */
export async function askRestart(rung?: Rung): Promise<RestartAsk> {
  const r = await request(rung ? `/restart?rung=${rung}` : '/restart'); if (!r.ok) await fail(r); return r.json()
}
/** Go. `understood` answers the one extra question an away phone is asked before the machine. */
export const doRestart = (rung: Rung, understood = false) =>
  post<{ rung: Rung; seconds: number; how_long: string }>('/restart', { rung, understood })

export type UpdateAsk = {
  version: string | null; title: string; yes: string
  what: string[]         // why this one, in the release's own words
  seconds: number; how_long: string
  dark_seconds: number; dark_how_long: string
  keeps: string          // the line an update may say more generously than a restart: downloading is not a blackout
  stops: string[]; flight: string[]
  blocked: string | null
  warn: string | null    // away, and nobody is home if it does not come back
  auto: boolean
}
/** What installing this update would cost, in this house, right now. Open, like the restart sheet. */
export async function askUpdate(): Promise<UpdateAsk> {
  const r = await request('/update/ask'); if (!r.ok) await fail(r); return r.json()
}
/** This build's notes and every release before it the image carries. */
export async function getUpdateNotes(): Promise<UpdateNotes> {
  const r = await request('/update/notes'); if (!r.ok) await fail(r); return r.json()
}
/** Somebody has read what's new; the card does not come back. */
export const markNotesRead = () => post<Update>('/update/notes/seen')
/** The house as one file, fetched with the code and handed to the browser as a download. */
export async function downloadBackup(): Promise<void> {
  const r = await request('/backup'); if (!r.ok) await fail(r)
  const name = /filename\*?=(?:UTF-8'')?"?([^";]+)/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'home-hub-backup.tar.gz'
  const url = URL.createObjectURL(await r.blob())
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export async function restoreBackup(file: File): Promise<{ ok: boolean; manifest: { home?: string; owner?: string; made?: number; version?: string } }> {
  const r = await request('/restore', { method: 'POST', headers: { 'Content-Type': 'application/gzip' }, body: file }); if (!r.ok) await fail(r); return r.json()
}
export async function getHealth(): Promise<{ notes: Note[] }> {
  const r = await request('/health'); if (!r.ok) await fail(r); return r.json()
}
/* What happened while nobody was watching. Every word of this is the brain's, headings included:
   "Still on" is wrong over a door that is still unlocked, and the panel cannot know which it has.
   A finding is a SPAN -- "on for 10 hours" -- which is why there is no timestamp to format here. */
export type HappenedAct = { do: string; act: 'device' | 'room' | 'cameras'; to: string; arg?: string }
export type HappenedItem = {
  kind: 'still' | 'over' | 'phone' | 'cameras'; subject: string; text: string; when: string; ts: number
  where?: string        // which room and what sort of thing: enough to walk to it
  seconds?: number      // how long it has been that way; the sort order, already applied
  word?: string         // on | open | unlocked -- what the group heading was built from; hub for the hub starting a part of itself
  acts: HappenedAct[] } // empty on anything already over: there is nothing left to do about it
export type HappenedGroup = { id: 'still' | 'over' | 'people'; label: string; items: HappenedItem[] }
export type Happened = {
  lede: string; since: number; hint: string; empty: boolean
  away: { from?: number; to?: number | null }
  groups: HappenedGroup[] }
export async function getHappened(): Promise<Happened> {
  const r = await request('/happened'); if (!r.ok) await fail(r); return r.json()
}
/* Who changed what: behind the code, so `request` prompts for it on the 401 the way it does anywhere
   else. `named` is false when the house could not tell who it was -- never a guess. */
export type Change = { who: string; text: string; ts: number; named: boolean; when: string; kind: string; subject: string }
export type Changes = {
  rows: Change[]; coded_since: number | null; coded_when: string | null
  more: boolean }      // there is more behind this page: a list that stops at the limit looks like one that ended
export async function getChanges(limit = 200): Promise<Changes> {
  const r = await request(`/happened/changes?limit=${limit}`); if (!r.ok) await fail(r); return r.json()
}
export const setEntry = (rooms: string[]) => post<{ entry: string[] }>('/home/entry', { rooms })
/* What the lights tell you (brain/hub/signals.py, design/signal/). A signal is one of four motions along
   the lights -- a run, a breath, a fill, one end -- that MEANS something and is over. The house has four of
   its own; a household's own come from routines. `rgb` is the EMITTER color the strip is sent, which the
   page draws its preview in too: it is not a screen color and never a palette token. */
export type SignalKind = 'way' | 'call' | 'fill' | 'end'
export type Tried = { line: string; ok: boolean; at: number }
export type SignalRow = { id: string; name: string; kind: SignalKind; toward?: 'house' | 'out' | null; rgb: number[]; on: boolean; available: boolean; hint?: string; lights: string[]; tried?: Tried }
export type OwnSignal = { id: string; key: string; name: string; kind: SignalKind; toward?: 'house' | 'out' | null; rgb: number[]; on: boolean; tried?: Tried }
export type StepState = 'ok' | 'no' | 'wait' | 'skip'
export type TryStep = { key: string; state: StepState; text: string; sub?: string; at?: number }
export type Trying = { id: string; of: string; name: string; how: 'now' | 'watch'; state: 'running' | 'watching' | 'passed' | 'failed' | 'stopped'; started: number; ends: number; ended?: number; steps: TryStep[] }
/* What every panel hears about a try, for the band: enough to say one is on and to open it. */
export type TryBrief = { of: string; name: string; state: Trying['state']; ends: number }
export type SignalStrip = { id: string; online: boolean; house_end: 'plug' | 'far' | null; device: string | null }
export type SignalsPage = { meanings: SignalRow[]; own: OwnSignal[]; strips: SignalStrip[]; trying: Trying | null }
export async function getSignals(): Promise<SignalsPage> {
  const r = await request('/signals'); if (!r.ok) await fail(r); return r.json()
}
export const trySignal = (of: string, how: 'now' | 'watch') => post<Trying>('/signals/try', { of, how })
export const stopTrying = () => post('/signals/try/stop')
export const setSignalOn = (id: string, on: boolean) => post<SignalsPage>(`/signals/${encodeURIComponent(id)}/on`, { on })
export const showEnd = (strip: string) => post('/signals/ends/show', { strip })
export const setHouseEnd = (strip: string, house: 'plug' | 'far') => post<SignalsPage>('/signals/ends', { strip, house })
export const enableRoutine = (id: string, enabled: boolean) => post<{ ok: boolean; enabled: boolean }>(`/rules/${encodeURIComponent(id)}/enable`, { enabled })
/* The assistant: it writes drafts and explains from the log. It has no call that changes a device. */
export type Assistant = { available: boolean; configured: boolean; source: 'panel' | 'env' | null; model: string }
export async function getAssistant(): Promise<Assistant> {
  const r = await request('/assistant'); if (!r.ok) await fail(r); return r.json()
}
export const setAssistantKey = (key: string) => post<Assistant>('/assistant/key', { key })
/** What the assistant hands back for a one-off request: one device, one action, confirmed by a person before it runs. */
export type Proposal = { kind: 'action'; device: string; device_name: string; action: string; data: Record<string, unknown>; name: string; said: string }
export const draftRoutine = (text: string) => post<Routine | Proposal>('/drafts', { text })
export type Sound = { id: string; name: string; ready: boolean }
export async function getSounds(): Promise<{ sounds: Sound[]; folder: string }> {
  const r = await request('/sounds'); if (!r.ok) await fail(r); return r.json()
}
/* Music in every room (hub/music.py, design/music/). */
export type MusicRoom = { id: string; name: string; here: boolean; playing: string | null }
export type MusicCatalog = { ready: boolean; again: MusicItem[]; radio: MusicItem[]; own: MusicItem[]; rooms: MusicRoom[]; again_by_room: Record<string, MusicItem[]> }
/** The household's photos for a TV at rest, newest first (hub/photos.py, design/rest-tv/, A). */
export async function getPhotos(): Promise<import('./restTv').Photo[]> {
  const r = await request('/photos'); if (!r.ok) await fail(r); return (await r.json()).photos
}
export const photoUrl = (id: string) => pictured(`/photos/${encodeURIComponent(id)}`)
/** A painting from the hub's set (hub/art.py, design/tv-art/): `focus` is where the close look opens, as fractions. */
export type Painting = { id: string; title: string; painter: string; year: string; museum: string; line: string; w: number; h: number; focus: [number, number] | null }
export type ArtState = { paintings: Painting[]; have: number; of: number; bytes: number; getting: boolean; failed: boolean }
export async function getArt(): Promise<ArtState> {
  const r = await request('/art'); if (!r.ok) await fail(r); return r.json()
}
export const paintingUrl = (id: string) => pictured(`/art/${encodeURIComponent(id)}`)
/* What the cameras saw (hub/recording.py, design/camera-recording/, B with C's line). `on` is false on a hub that keeps
   nothing, and the Cameras tab is then the live pictures alone. A moment is one camera's overlapping sightings. */
export type MomentDay = 'today' | 'yesterday' | 'week'
export type Moment = {
  id: string; events: string[]; camera: string; labels: string[]; what: string
  at: number; seconds: number; when: string; kept: boolean; new: boolean; rang: boolean; going: boolean }
export async function getMoments(day: MomentDay): Promise<Moments> {
  const r = await request(`/cameras/moments?day=${day}`); if (!r.ok) await fail(r); return r.json()
}
/* Turning recording on (hub/recording.py, design/recording-on/, A). Every change asks for the passcode on the way. */
export type RecordDrive = { serial: string; model: string; bytes: number; free: number; writable: boolean; recording: boolean }
export type RecordCamera = { id: string; name: string; room: string; can: boolean; maker: string | null; on: boolean }
export type RecordOffer = {
  can: boolean; on: boolean; plugged: boolean; drive: RecordDrive | null; drives: RecordDrive[]
  days: number; offered: number[]; cameras: RecordCamera[]; declined: boolean; busy: boolean; refused: string | null }
export async function getRecording(): Promise<RecordOffer> {
  const r = await request('/cameras/recording'); if (!r.ok) await fail(r); return r.json()
}
export const startRecording = (serial: string, days: number, off: string[], erase: boolean) =>
  post<RecordOffer>('/cameras/recording', { serial, days, off, erase })
export const changeRecording = (set: { days?: number; cameras?: Record<string, boolean> }) => post<RecordOffer>('/cameras/recording/settings', set)
export async function stopRecording(): Promise<RecordOffer> {
  const r = await request('/cameras/recording', { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json()
}
export const clearRecordings = () => post<RecordOffer>('/cameras/recording/clear')
export const recordLater = () => post<{ declined: boolean }>('/cameras/recording/later')
export type Moments = { on: boolean; day: MomentDay; moments: Moment[]; cameras: string[]; trouble?: boolean; unplugged?: boolean }
export const momentPicture = (id: string) => pictured(`/cameras/moments/${encodeURIComponent(id)}/picture`)
export const momentClip = (id: string) => pictured(`/cameras/moments/${encodeURIComponent(id)}/clip`)
export const keepMoment = (m: Moment, keep: boolean) => post<{ kept: boolean }>(`/cameras/moments/${encodeURIComponent(m.id)}/keep`, { events: m.events, keep })
export const sawMoment = (m: Moment) => post(`/cameras/moments/${encodeURIComponent(m.id)}/seen`, { events: m.events })
/** The family board: notes and countdowns left for the screens (hub/board.py, design/tv-moments/). */
export type BoardNote = { id: string; text: string; by: string | null; added: number; until: number | null }
export type Countdown = { id: string; what: string; date: string; next: string; yearly: boolean; by: string | null; added: number }
export async function getBoard(): Promise<{ notes: BoardNote[]; countdowns: Countdown[]; mornings?: MorningLine[] }> {
  const r = await request('/board'); if (!r.ok) await fail(r); return r.json()
}
export async function leaveNote(text: string, until: number | null): Promise<BoardNote> {
  const r = await request('/board/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, until }) }); if (!r.ok) await fail(r); return r.json()
}
export async function addCountdown(what: string, date: string): Promise<Countdown> {
  const r = await request('/board/countdowns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ what, date }) }); if (!r.ok) await fail(r); return r.json()
}
export type MorningLine = { id: string; text: string; day: string; by: string | null; added: number }
export async function leaveMorning(text: string, day: string): Promise<MorningLine> {
  const r = await request('/board/mornings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, day }) }); if (!r.ok) await fail(r); return r.json()
}
/** The morning's line and the evening's for a screen's own day (hub/words.py). */
export type DayWords = { day: string; morning: string | null; evening: string | null; facts?: string[][]; trivia?: string[][]; jokes?: string[][]; quotes?: string[][] }
export async function getWords(day: string): Promise<DayWords> {
  const r = await request(`/words/today?day=${encodeURIComponent(day)}`); if (!r.ok) await fail(r); return r.json()
}
export async function takeDown(id: string) {
  const r = await request(`/board/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r)
}
/** One of the house's screens, as it said what it is (hub/screens.py, design/which-tv/). */
export type ShownScreen = { id: string; room: string | null; room_name?: string | null; tv: boolean; by: 'screen' | 'person' | null; photos: boolean; play?: 'each' | 'days'; shows?: 'photos' | 'board' | 'art'; notes?: boolean; lines?: boolean; today?: boolean; facts?: boolean; jokes?: boolean; quotes?: boolean; art?: boolean }
export async function getPhotosPage(): Promise<{ photos: import('./restTv').Photo[]; screens: ShownScreen[] }> {
  const r = await request('/photos'); if (!r.ok) await fail(r); return r.json()
}
export async function sayScreen(body: { id: string; room: string | null; tv: boolean; by: 'screen' | 'person' }): Promise<ShownScreen> {
  const r = await request('/screens/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) await fail(r); return r.json()
}
export async function showOnScreen(id: string, set: { on?: boolean; play?: 'each' | 'days'; shows?: 'photos' | 'board' | 'art'; notes?: boolean; lines?: boolean; today?: boolean; facts?: boolean; jokes?: boolean; quotes?: boolean; art?: boolean }): Promise<ShownScreen> {
  const r = await request(`/photos/screens/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(set) }); if (!r.ok) await fail(r); return r.json()
}
/** One photo, already redrawn on the phone (photos.ts): its size and when it was taken travel beside it. */
export async function sendPhoto(p: { blob: Blob; w: number; h: number; taken: number | null }): Promise<import('./restTv').Photo> {
  const headers: Record<string, string> = { 'Content-Type': 'image/jpeg', 'X-Width': String(p.w), 'X-Height': String(p.h) }
  if (p.taken) headers['X-Taken'] = String(Math.round(p.taken))
  const r = await request('/photos', { method: 'POST', headers, body: p.blob }); if (!r.ok) await fail(r); return r.json()
}
export async function removePhoto(id: string) {
  const r = await request(`/photos/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r)
}
export async function getMusic(room?: string | null): Promise<MusicCatalog> {
  const r = await request(`/music${room ? `?room=${encodeURIComponent(room)}` : ''}`); if (!r.ok) await fail(r); return r.json()
}
export async function findMusic(q: string): Promise<MusicItem[]> {
  const r = await request(`/music/find?q=${encodeURIComponent(q)}`); if (!r.ok) await fail(r); return (await r.json()).items
}
export const playMusic = (item: MusicItem, rooms: string[], everywhere = false) => post<{ ok: true; rooms: string[] }>('/music/play', { item, rooms, everywhere })
export const joinMusic = (room: string, into: string) => post('/music/join', { room, into })
export const leaveMusic = (room: string) => post('/music/leave', { room })
export const stopMusic = (rooms: string[]) => post('/music/stop', { rooms })
export const approveDraft = (id: string) => post<Routine>(`/drafts/${encodeURIComponent(id)}/approve`)
export async function discardDraft(id: string) {
  const r = await request(`/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r)
}
export const explainRoom = (roomId: string, question: string) => post<{ question: string; answer: string }>(`/rooms/${encodeURIComponent(roomId)}/explain`, { question })
export async function act(id: string, action: string, data?: Record<string, unknown>) {
  const r = await request(`/devices/${encodeURIComponent(id)}/${action}`, { method: 'POST', headers: json, body: data ? JSON.stringify(data) : undefined })
  if (!r.ok) await fail(r)
}
/** A key pressed on a remote plugged into the hub, counted to learn which keys get used (brain/hub/boxes.py Pressed).
    A count that does not arrive is not worth anybody's attention. */
export function countPress(key: string, on: 'box' | 'house') {
  request('/remote/pressed', { method: 'POST', headers: json, body: JSON.stringify({ key, on }) }).catch(() => {})
}
/** A remote's key for the streaming box on the TV (brain/hub/boxes.py KEYS). */
export async function pressKey(id: string, key: string) {
  const r = await request(`/devices/${encodeURIComponent(id)}/key`, { method: 'POST', headers: json, body: JSON.stringify({ key }) })
  if (!r.ok) await fail(r)
}
/* A color somebody matched against this room's own lamps, kept so it is one tap next time.
   Per room rather than per lamp: it was tuned against the bulbs in there, and the bulb beside
   it is the same make more often than not. */
export async function keepColor(roomId: string, hue: number, amount: number): Promise<number[][]> {
  const r = await request(`/rooms/${encodeURIComponent(roomId)}/colors`, { method: 'POST', headers: json, body: JSON.stringify({ hue, amount }) })
  if (!r.ok) await fail(r)
  return (await r.json()).colors
}
export async function setIntent(roomId: string, state: string) {
  const r = await request(`/rooms/${encodeURIComponent(roomId)}/intent/${state}`, { method: 'POST' })
  if (!r.ok) await fail(r)
}
export async function setHomeIntent(state: string) {
  const r = await request(`/home/intent/${state}`, { method: 'POST' })
  if (!r.ok) await fail(r)
}
/** What a player is showing. `shown` is the picture it says it has, so the address changes only with the song. */
export const imageUrl = (id: string, shown?: string) => pictured(`/devices/${encodeURIComponent(id)}/image?t=${shown ? tagOf(shown) : Date.now()}`)
const tagOf = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36) }

/** A doorbell pressed: the camera in the same unit, and when, in the hub's seconds. */
export type Ring = { camera: string; at: number }

let live: WebSocket | null = null
/** Drop the live link so it reconnects through whichever door is right now (door.ts): home, or the relay. */
export function kickStream() { live?.close() }

/** Live updates from the brain. Reconnects with backoff; reports link state. */
export function connect(on: { device: (d: Device) => void; home: (h: Home) => void; ambient: (a: Ambient) => void; status: (s: Status) => void; intent: (i: Intent) => void; drafts: (d: Routine[]) => void; presence: (p: Presence) => void; phones: () => void; elyir?: () => void; share: () => void; rest?: () => void; signals: (t: TryBrief | null) => void; roofline?: (r: Roofline) => void; printers?: (p: Printers) => void; power?: (p: Power | null) => void; note?: (m: Message) => void; ring?: (r: Ring) => void; link: (up: boolean) => void }) {
  let delay = 1000, ws: WebSocket | null = null, closed = false
  const open = () => {
    ws = live = socket('/stream')   // the token rides as a subprotocol, never in the URL (door.ts)
    ws.onopen = () => { delay = 1000; on.link(true) }
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.type === 'device') on.device(m.device)
      else if (m.type === 'home') on.home(m.home)
      else if (m.type === 'ambient') on.ambient(m.ambient)
      else if (m.type === 'status') on.status(m.status)
      else if (m.type === 'intent') on.intent(m)
      else if (m.type === 'drafts') on.drafts(m.drafts)
      else if (m.type === 'presence') on.presence(m.presence)
      else if (m.type === 'phones') on.phones()   // a nudge, not the roster: what this phone may see is /phones' answer to ask for
      else if (m.type === 'elyir') on.elyir?.()   // who the house belongs to changed: each screen asks /elyir for what it may see
      else if (m.type === 'share') on.share()    // the same shape: what is shared, and who holds it, is /share's answer to give
      else if (m.type === 'rest') on.rest?.()    // photos, the board, the paintings or what a screen shows: each screen asks for its own
      else if (m.type === 'signals') on.signals(m.trying ?? null)   // a try moved on, or a row was switched; the brief is for the band
      else if (m.type === 'roofline') on.roofline?.(m.roofline)   // its evenings, its look, the way round, a box gone dark
      else if (m.type === 'printers') on.printers?.(m.printers)   // the whole printer status: what each is doing, found, asking
      else if (m.type === 'ring') on.ring?.(m.ring)   // somebody pressed a doorbell: its camera, and when (design/tv-doorbell/, A)
      else if (m.type === 'power') on.power?.(m.power)   // the sun, the battery and the grid: at once when the band changes, else every ten seconds
      else if (m.type === 'message' && m.class === 'house') on.note?.(m)   // a rule's note, for now; the band's classes come with docs/messages.md step 3
    }
    ws.onclose = () => { on.link(false); if (!closed) setTimeout(open, delay = Math.min(delay * 2, 15000)) }
    ws.onerror = () => ws?.close()
  }
  open()
  return () => { closed = true; ws?.close() }
}
/* The command box: one sentence in, one answer out. done and answer already happened (the grammar ran them, the way a tap
   does); action and rule are the assistant's proposals and have not. Driving the house never needs the code. */
export type Said = ({ kind: 'done'; text: string; said: string; count?: number } | { kind: 'answer'; text: string; said: string }
  | { kind: 'explain'; question: string; answer: string; said: string } | (Proposal & { said: string })
  /* A look for the roofline, said rather than chosen, and playing on the roof now as a draft: kept only
     when told (design/roofline/SaidC.dc.html). */
  | { kind: 'look'; occasion: string | null; occasion_name: string | null; colors: string[]; motion: string; pace: string; words: string; text: string; said: string } | (Routine & { kind: 'rule'; said: string })
  /* A sentence with a time in it, read back as a routine and not done now: kept only from the card (design/routines/). */
  | { kind: 'routine'; routine: Routine; bedtime: Bedtime; text: string; said: string }
  /* The house was not sure which thing was meant and asks rather than acting ("Did you mean ...?"), or asks once more
     after a no ("OK, what did you mean?") or a yes to several ("Which one?"). Each option is what saying yes would do. */
  | { kind: 'ask' | 'again'; text: string; options: Meant[]; said: string }) & Answered
export type Meant = { id: string; name: string; label: string }
/* What the house would say out loud, and the clip on the hub that says it. Present only when the sentence
   ARRIVED by microphone and the room is awake — the route decides, not the kind (docs/voice.md). `spoken`
   is the sentence either way, which is what makes it something a test can read without an engine running. */
export type Spoken = { url: string; text: string }
type Answered = { spoken?: string; speak?: Spoken }
/** One spoken sentence to the hub, its words back; '' where nobody spoke. Only a hub that says it hears has this. */
export async function hear(recording: ArrayBuffer, signal?: AbortSignal): Promise<string> {
  const r = await request('/say/audio', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: recording, signal })
  if (!r.ok) await fail(r)
  return String((await r.json()).said ?? '')
}
/* What the house heard said to it today and yesterday (design/listening/): the spoken sentences only, newest first. */
export type HeardRow = { at: number; said: string; understood: boolean; text: string | null; who: string | null; room: string | null }
export async function getHeard(): Promise<HeardRow[]> {
  const r = await request('/say/heard'); if (!r.ok) await fail(r)
  return (await r.json()).heard ?? []
}
/** After "Did you mean ...?": `meant` runs the sentence on the thing tapped; `answering` sends a spoken yes, no or name. */
export type SayAfter = { meant: string } | { answering: { said: string; options: string[] } }
export const say = (text: string, room?: string | null, spoken = false, after?: SayAfter) =>
  post<Said>('/say', { text, room: room ?? undefined, ...(spoken ? { spoken: true } : {}), ...after })
/* What the sentence being typed could finish as, in the house's words: the wall keyboard's row above its letters
   (design/keyboard/, C). Read-only; every sentence is one the grammar runs. */
export async function complete(text: string, room?: string | null): Promise<string[]> {
  const q = new URLSearchParams({ text, ...(room ? { room } : {}) })
  const r = await request(`/say/complete?${q}`); if (!r.ok) return []
  return (await r.json()).sentences ?? []
}
/* A few sentences to show as examples, each one this house runs now, the room on screen first. */
export async function examples(room?: string | null): Promise<string[]> {
  const r = await request(`/say/examples${room ? `?${new URLSearchParams({ room })}` : ''}`); if (!r.ok) return []
  return (await r.json()).sentences ?? []
}
/* Names and rooms for things under New devices: proposed by the house, then the assistant; nothing moves until Use is tapped. */
export type Suggestion = { id: string; name: string; room: string; why: string; source: 'house' | 'assistant' }
export async function getSuggestions(): Promise<{ items: Suggestion[]; assistant: boolean }> {
  const r = await request('/suggestions'); if (!r.ok) await fail(r); return r.json()
}
export async function getPhone(): Promise<{ ip: string }> {
  const r = await request('/phone'); if (!r.ok) await fail(r); return r.json()
}
export const qrUrl = (text: string) => pictured(`/qr.svg?text=${encodeURIComponent(text)}`)

/* The phones that belong to the house, once it has a code. A phone gets in by typing the code, or by asking and being
   allowed from a screen that is already in; the hub keeps a hash and the phone a cookie, so removing one is instant. */
export type Phone = { id: string; name: string; kind: 'wall' | 'phone' | 'screen' | null; joined: number; expires: number | null; remote: boolean; last_seen: number | null; how: 'code' | 'wall' | 'setup' | 'plugged in' | 'account' | 'open'; account?: { email: string; role: 'owner' | 'change' | 'use' } | null; me: boolean; moved?: boolean; in_app?: boolean; room?: string | null; push?: boolean }
export type Ask = { id: string; name: string; kind: string | null; asked: number; via?: 'app' | null }
export type Me = { locked: boolean; paired: boolean; home: string; phone: Phone | null; away?: boolean; lan?: string | null; address?: string | null
  plugged_in?: boolean }   // this is the screen plugged into the hub itself
export async function getMe(): Promise<Me> { const r = await send('/phones/me', { headers: withToken(new Headers()) }); if (!r.ok) await fail(r); return r.json() }
/** Moving this phone to the house's own name (design/away/, C): a one-time code minted here, at home. */
export const startMove = () => post<{ code: string; url: string; ttl: number }>('/phones/move')
/** ...and picked up on the other side, where the page has nothing yet but the code. */
export async function claimMove(code: string): Promise<{ token: string; phone: Phone; lan: string | null }> {
  const r = await send('/phones/move/claim', { method: 'POST', headers: json, body: JSON.stringify({ code }) }); if (!r.ok) await fail(r); return r.json()
}
export const letOut = (id: string, remote: boolean) => post<Phone>(`/phones/${encodeURIComponent(id)}/remote`, { remote })
export async function getPhones(): Promise<{ phones: Phone[]; asks: Ask[] }> { const r = await request('/phones'); if (!r.ok) await fail(r); return r.json() }
export const askToJoin = (name: string, kind?: 'screen') => post<Ask>('/phones/ask', { name, kind })
export async function claimJoin(id: string): Promise<{ state: 'waiting' | 'allowed' | 'gone'; phone?: Phone; token?: string; lan?: string | null }> { const r = await send(`/phones/claim/${encodeURIComponent(id)}`); if (!r.ok) await fail(r); return r.json() }
/** The screen plugged into the hub joins without the passcode (design/tv-join/, C). */
export const joinPluggedIn = () => post<{ ok: boolean; phone: Phone }>('/phones/plugged-in')
export const joinWithCode = (code: string, name: string, kind?: 'screen') => post<{ ok: boolean; phone: Phone; token?: string; lan?: string | null }>('/phones/code', { code, name, kind })
/** The household's answer: two speakers playing the same song in a room are one pair, or two (design/speaker-pair/, B). */
/** The light behind the TV (design/tv-glow/, A): the strips in a room that could follow the picture, and telling one to. */
export type GlowTarget = { host: string; port: number; key: string; run: number }
export type GlowChoice = { strip: string; run: number; light: string; name: string; lights: number; reachable: boolean }
export async function getGlow(room?: string | null): Promise<{ glow: Record<string, unknown>; choices: GlowChoice[]; target: GlowTarget | null }> {
  const r = await request(`/glow${room ? `?room=${encodeURIComponent(room)}` : ''}`); if (!r.ok) await fail(r); return r.json()
}
export const stopFollowing = () => post<{ glow: Record<string, unknown> }>('/glow', { on: false })
/** Where the TV is in the camera's view, and the way the strip runs when it is said (the TV finding itself, or a phone marking it). */
export const glowCorners = (body: { corners: number[][]; start?: string; first?: string; bottom?: boolean }) => post<{ path: string[] }>('/glow/corners', body)
export const glowChase = (stop = false) => post<{ ok: boolean }>('/glow/chase', stop ? { stop: true } : {})
export const glowStill = () => `/glow/still?t=${Date.now()}`
export const followTV = (strip: string, run: number) => post<{ glow: Record<string, unknown>; target: GlowTarget | null }>('/glow', { strip, run })
export const pairSpeakers = (speakers: [string, string], pair: boolean) => post<{ pairs: unknown[] }>('/speakers/pair', { speakers, pair })
export const placeScreen = (room: string) => post<{ room: string; phone: Phone | null }>('/phones/me/room', { room })
export const allowPhone = (id: string, span: 'day' | 'weekend' | 'keep') => post<Phone>(`/phones/asks/${encodeURIComponent(id)}/allow`, { span })
export async function denyPhone(id: string) { const r = await request(`/phones/asks/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r) }
export async function removePhone(id: string) { const r = await request(`/phones/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) await fail(r) }

/* Sharing the house outward, so Apple Home, Google Home and Alexa can see it: docs/matter.md.
   `offer` is the list of kinds this hub can publish, computed there and never typed here -- a panel
   that knows a kind the hub does not must not offer it, and one that does not know a kind the hub has
   must not hide it. `locks` is its own switch for its own reason, and is not in `kinds`. */
export type Holder = { index: number; name: string }
export type Share = {
  ready: boolean            // the installer left this hub a sharing key; without one there is nothing to switch on
  on: boolean
  kinds: string[]
  locks: boolean
  offer: string[]
  shared: number
  candidates: number       // what WOULD go out, so the off state can say something concrete
  left_out: string[]       // the ids the owner has kept home; the panel tests one device against it
  left_out_now: number     // how many of those are actually holding something back right now
  preview: { name: string; kind: string }[]   // a few of them by name, for the map at the top of the page
  holders: Holder[]
  open: boolean             // the door is open for an app to be added right now
  seconds_left: number | null
  code: string | null       // the printed code beside the QR, while the door is open
  bridge: { running?: boolean; commissioned?: boolean; stale?: boolean; error?: string | null } | null
}
export async function getShare(): Promise<Share> { const r = await request('/share'); if (!r.ok) await fail(r); return r.json() }
export const setShare = (body: { on?: boolean; kinds?: string[]; locks?: boolean }) => post<Share>('/share', body)
export const openShareWindow = () => post<Share>('/share/window', {})
/* One thing in or out by hand, from its own pane. Leaving a lamp out of the other apps is a change
   to the house, so it asks for the code the same way renaming and moving do. */
export const setDeviceShared = (id: string, shared: boolean) => post<Share>(`/devices/${encodeURIComponent(id)}/share`, { shared })
/* Its own route, not qrUrl(): that one carries an http address and checks it is one, and a Matter
   payload is MT:… . The cache-buster is because the code changes every time the door opens again. */
export const shareQrUrl = (n: number) => pictured(`/share/qr.svg?v=${n}`)

/* Away from home (brain/hub/address.py; design/one-address/, B). `offer` is whether the panel may ask for it at all:
   closed until a household can actually pay, because a service nobody can pay for is a promise the house cannot keep.
   `by_hand` is the maker's own hub, carried before then. The house's name underneath is the hub's, never shown. */
export type Offer = { open: boolean; price: string | null; pay: string | null; by_hand?: boolean }
export type AddressState = {
  offer: Offer; house: string | null
  address?: string; want?: 'on' | 'off'; on?: boolean; waiting?: boolean
  carried?: boolean; held_until?: number | null; entitled_until?: number | null; lost?: boolean
  /** Who pays from their Elyir account (the email, masked), how much, and until when. Null until somebody has. */
  paid?: Paid | null
  /** Only in the answer to setting it up: the payment page the wall's code opens, with a code that runs out. */
  pay?: string | null
}
export type Paid = { payer: string | null; price: string | null; paid_until: number | null; cancels: boolean }
export async function getAddress(): Promise<AddressState> { const r = await request('/address'); if (!r.ok) await fail(r); return r.json() }
/** Set the house up to work away from home, under a name the hub makes up. */
export const claimAddress = () => post<AddressState>('/address', {})
/** Not now, before anybody paid: the hub gives the name back rather than keep one nobody wants. */
export async function forgetAddress(): Promise<AddressState> { const r = await request('/address', { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json() }
export const turnAddress = (on: boolean) => post<AddressState>(`/address/${on ? 'on' : 'off'}`)
export const payLink = () => post<{ pay: string }>('/address/pay').then(r => r.pay)

/* For working on the hub (design/developer/, B): what this hub follows, SSH, and the screens in the house.
   `shown` is the brain's answer to whether the page is on This house's list -- by default exactly when the hub
   is not on releases. A brain older than the page answers 404, and then there is no page. */
export type DevKey = { name: string; type: string; fingerprint: string; added: number; source: string }
export type DevScreen = { id: string; name: string; host: string; ip: string; version: string; commit: string; channel: string
  landed: boolean; current: boolean | null; seen: number | null; updating: boolean }
export type Developer = { shown: boolean; channel: string; version: string; commit: string; landed: string | null; behind: number | null
  ssh: { on: boolean; user: string; host: string; ip: string; keys: DevKey[]; pending: boolean }
  screens: DevScreen[]; requested: { channel: string | null }
  restart?: DevRestart }
/** For the Restart card (design/restart/, C). `up_since` is when the machine started; `last` is the last restart
    anybody asked for, the hub itself included; `how_long` is each rung as this hub has measured it. */
export type DevRestart = { up_since: number | null; last: { at: number; rung: Rung; source: string; who: string | null } | null
  how_long: Record<Rung, string> }
export type GithubKey = { line: string; type: string; fingerprint: string; name: string }
export async function getDeveloper(): Promise<Developer | null> {
  const r = await request('/developer'); if (r.status === 404) return null; if (!r.ok) await fail(r); return r.json()
}
export const showDeveloper = () => post<Developer>('/developer/show')
export const hideDeveloper = () => post<Developer>('/developer/hide')
export const followChannel = (channel: string) => post<Developer>('/developer/channel', { channel })
export async function githubKeys(user: string): Promise<GithubKey[]> {
  const r = await request(`/developer/github-keys?user=${encodeURIComponent(user)}`); if (!r.ok) await fail(r); return (await r.json()).keys
}
export const allowKeys = (keys: string[], source: string) => post<Developer>('/developer/ssh/keys', { keys, source })
export async function removeKey(fingerprint: string): Promise<Developer> {
  const r = await request(`/developer/ssh/keys/${encodeURIComponent(fingerprint)}`, { method: 'DELETE' }); if (!r.ok) await fail(r); return r.json()
}
export const turnSsh = (on: boolean) => post<Developer>('/developer/ssh', { on })
export const updateScreen = (id: string) => post<Developer>(`/developer/screens/${encodeURIComponent(id)}/update`)
export const updateScreens = () => post<Developer>('/developer/screens/update')

/** Room backgrounds are hub-local files, separate from the photos shown on resting screens. */
export async function sendBackground(target: string, blob: Blob): Promise<import('./backgrounds').Backgrounds> {
  const r = await request(`/backgrounds/${encodeURIComponent(target)}`, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob })
  if (!r.ok) await fail(r)
  return r.json()
}
export async function removeBackground(target: string): Promise<import('./backgrounds').Backgrounds> {
  const r = await request(`/backgrounds/${encodeURIComponent(target)}`, { method: 'DELETE' })
  if (!r.ok) await fail(r)
  return r.json()
}

/** A built-in picture the household chose for Home or a room: a kind, 'plain', or null to follow the name. */
export async function choosePicture(target: string, picture: string | null): Promise<import('./roomPictures').Pictures> {
  const r = await request(`/backgrounds/${encodeURIComponent(target)}/picture`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ picture }) })
  if (!r.ok) await fail(r)
  return r.json()
}

export async function readBackground(id: string): Promise<Blob | null> {
  const r = await request(`/backgrounds/photos/${encodeURIComponent(id)}`)
  if (r.status === 404) return null
  if (!r.ok) await fail(r)
  return r.blob()
}
