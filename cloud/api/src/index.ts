// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The registration service as a Worker (docs/away-direct.md): relay/service/app.py's routes and answers on D1, so a
   hub needs nothing new to keep its name, and each house's door (door.ts) beside them.

   Gone with the box, so not here: /frps (the tunnel server's question), /acme/* (certificates for the at-home names)
   and the box's own numbers in /alive. The limits the service counted in memory are counted in D1 (tries), since
   every request may meet a different copy of the Worker. */
import { Door, type Env as DoorEnv } from './door'
import { Fail, bearer, body, clock, failed, field, from, json, sha256, same, type Clock } from './lib'
import { Apns, problem as pushProblem, type Push } from './push'
import { Bad, DAY, RESERVED, Refused, Registry, Taken, WrongKey, payers, readTicket } from './registry'
import { mint, type TurnEnv } from './turn'

export { Door }

export type Env = DoorEnv & TurnEnv & {
  DB: D1Database
  ZONE: string
  NEARBY_ORIGINS?: string
  RELAY_ADDR?: string
  RELAY_FRPS_TOKEN?: string
  RELAY_PAYERS?: string
  OFFER_OPEN?: string
  PRICE?: string
  PAY_URL?: string
  APNS_KEY?: string
  APNS_KEY_ID?: string
  APNS_TEAM_ID?: string
}
export type Deps = { now: Clock; fetch: typeof fetch }

const CLAIMS_PER_DAY = 5
const WRONG_INVITES_PER_DAY = 10
const WRONG_VOUCHES_PER_DAY = 10
const PUSH_PER_MINUTE = 10, PUSH_PER_HOUR = 60
const CALLS_PER_MINUTE = 30
const NOT_HELD = 'No house by that name holds that key.'

/** The maker's watcher's key, derived from the relay token as the box derived it: sha256("watch:<token>"). */
export const watchKey = (token: string) => (token ? sha256(`watch:${token}`) : Promise.resolve(''))

class Tries {
  constructor(private db: D1Database, private now: Clock) {}
  async count(kind: string, who: string, within: number): Promise<number> {
    const r = await this.db.prepare('SELECT count(*) AS n FROM tries WHERE kind = ? AND who = ? AND at > ?')
      .bind(kind, who, this.now() - within).first<{ n: number }>()
    return r?.n || 0
  }
  async add(kind: string, who: string) {
    await this.db.batch([
      this.db.prepare('INSERT INTO tries (kind, who, at) VALUES (?, ?, ?)').bind(kind, who, this.now()),
      this.db.prepare('DELETE FROM tries WHERE at < ?').bind(this.now() - DAY),
    ])
  }
}

async function tally(db: D1Database, name: string) {
  await db.prepare('INSERT INTO tally (name, n) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET n = n + 1').bind(name).run()
}

const CALL = /^\/houses\/[^/]+\/call$/

/** Who a browser may knock from: a page on any of the houses' own names (the panel, at home or away), Elyir Home,
 *  and a developer's own machine. The knock proves itself, so this only keeps other sites' pages from asking. */
export function knockFrom(origin: string, zone: string): Record<string, string> | null {
  const ours = new RegExp(`^https://([a-z0-9-]+\\.)+${zone.replace(/\./g, '\\.')}$`).test(origin) ||
    origin === 'https://home.elyir.com' || /^http:\/\/localhost:\d+$/.test(origin)
  if (!ours) return null
  return {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600', Vary: 'Origin',
  }
}

export async function handle(request: Request, env: Env, deps: Deps = { now: clock, fetch: (...a) => fetch(...a) }): Promise<Response> {
  if (!CALL.test(new URL(request.url).pathname)) return route(request, env, deps)
  const cors = knockFrom(request.headers.get('Origin') || '', env.ZONE || 'elyir.app')
  if (request.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} })
  const r = await route(request, env, deps)
  if (!cors) return r
  const out = new Response(r.body, r)
  for (const [k, v] of Object.entries(cors)) out.headers.set(k, v)
  return out
}

async function route(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname, method = request.method
  const registry = new Registry(env.DB, env.ZONE || 'elyir.app', deps.now)
  const tries = new Tries(env.DB, deps.now)
  const relay = { addr: env.RELAY_ADDR || `relay.${registry.zone}`, token: env.RELAY_FRPS_TOKEN || '' }
  const where = async (name: string) => ({ name, address: `${name}.${registry.zone}`, ...(await registry.status(name)), relay })

  const owner = async (name: string) => {
    if (!(await registry.holder(name, bearer(request)))) throw new Fail(404, NOT_HELD)
  }

  try {
    if (method === 'GET' && path === '/alive') {
      const key = bearer(request), watcher = await watchKey(env.RELAY_FRPS_TOKEN || '')
      if (!(watcher && key && same(key, watcher))) return json({ ok: true })
      const counted = (await env.DB.prepare('SELECT name, n FROM tally').all<{ name: string; n: number }>()).results
      return json({ ok: true, houses: await registry.counts(), since_start: Object.fromEntries(counted.map(r => [r.name, r.n])) })
    }

    if (method === 'GET' && path === '/offer')
      return json({ open: env.OFFER_OPEN === '1', price: env.PRICE || null, pay: env.PAY_URL || null })

    if (method === 'GET' && path === '/nearby') {
      const origin = request.headers.get('Origin') || ''
      const allowed = (env.NEARBY_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean)
      const headers: Record<string, string> = { 'Cache-Control': 'no-store', Vary: 'Origin' }
      if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin
      return json({ names: await registry.nearby(from(request)) }, 200, headers)
    }

    let m = path.match(/^\/names\/([^/]+)$/)
    if (method === 'GET' && m) return json(await registry.look(decodeURIComponent(m[1]), url.searchParams.getAll('also').slice(0, 4)))

    if (method === 'POST' && path === '/houses') {
      const b = await body(request)
      const name = field(b, 'name'), invite = typeof b.invite === 'string' && b.invite ? b.invite : null
      const who = from(request)
      if ((await tries.count('claim', who, DAY)) >= CLAIMS_PER_DAY) throw new Fail(429, 'Too many names from here today. Try again tomorrow.')
      try {
        const out = await registry.claim(name, invite)
        await tries.add('claim', who)
        return json({ ...out, relay }, 201)
      } catch (e) {
        if (e instanceof Bad) throw new Fail(422, e.message)
        if (e instanceof Taken) throw new Fail(409, { why: 'taken', suggestions: await registry.suggest(name) })
        if (e instanceof Refused) { await tries.add('claim', who); throw new Fail(403, { why: 'invite', message: e.message }) }
        throw e
      }
    }

    if ((m = path.match(/^\/houses\/([^/]+)\/door$/)) && method === 'GET') {
      const name = decodeURIComponent(m[1])
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') throw new Fail(426, 'This is a WebSocket.')
      await owner(name)
      if (!(await registry.status(name)).carried) throw new Fail(403, { why: 'carried', message: "This address isn't being carried." })
      await registry.seen(name, from(request))
      return env.DOORS.get(env.DOORS.idFromName(name)).fetch('https://door/hub', { headers: { Upgrade: 'websocket' } })
    }

    if ((m = path.match(/^\/houses\/([^/]+)\/call$/)) && method === 'POST') {
      const name = decodeURIComponent(m[1])
      if (RESERVED.has(name) || !(await registry.status(name)).carried) throw new Fail(404, "No house by that name is carried.")
      const b = await body(request)
      if ((await tries.count('call', name, 60)) >= CALLS_PER_MINUTE) throw new Fail(429, 'Too many calls to this house just now.')
      await tries.add('call', name)
      const r = await env.DOORS.get(env.DOORS.idFromName(name)).fetch('https://door/call', {
        method: 'POST', body: JSON.stringify({ body: b, from: from(request) }),
      })
      if (!r.ok) return r
      const reply = await r.json<{ body: unknown; turn: boolean }>()
      const ice = reply.turn ? await mint(env, deps.now(), deps.fetch) : null
      return json(ice ? { answer: reply.body, ice } : { answer: reply.body })
    }

    if ((m = path.match(/^\/houses\/([^/]+)\/invite$/)) && method === 'POST') {
      const name = decodeURIComponent(m[1])
      await owner(name)
      const code = field(await body(request), 'code')
      if ((await tries.count('invite', name, DAY)) >= WRONG_INVITES_PER_DAY) throw new Fail(429, "Too many codes that didn't work today. Try again tomorrow.")
      try { await registry.redeem(name, code) } catch (e) {
        if (e instanceof Refused) { await tries.add('invite', name); throw new Fail(403, { why: 'invite', message: e.message }) }
        throw e
      }
      return json(await where(name))
    }

    if ((m = path.match(/^\/houses\/([^/]+)\/carry$/)) && method === 'POST') {
      const name = decodeURIComponent(m[1])
      await owner(name)
      const ticket = field(await body(request), 'ticket')
      try {
        const [until, note] = await readTicket(ticket, name, payers(env.RELAY_PAYERS), deps.now())
        await registry.carry(name, until, note)
      } catch (e) {
        if (e instanceof Refused) throw new Fail(403, { why: 'ticket', message: e.message })
        throw e
      }
      return json(await where(name))
    }

    if ((m = path.match(/^\/houses\/([^/]+)\/vouch$/)) && method === 'POST') {
      const name = decodeURIComponent(m[1])
      await owner(name)
      const b = await body(request)
      const by = field(b, 'by').trim().toLowerCase(), secret = field(b, 'secret')
      if ((await tries.count('vouch', name, DAY)) >= WRONG_VOUCHES_PER_DAY) throw new Fail(429, "Too many keys that didn't work today. Try again tomorrow.")
      try { await registry.vouch(name, by, secret) } catch (e) {
        if (e instanceof WrongKey) await tries.add('vouch', name)
        if (e instanceof WrongKey || e instanceof Refused) throw new Fail(403, { why: 'vouch', message: e.message })
        throw e
      }
      return json(await where(name))
    }

    if ((m = path.match(/^\/houses\/([^/]+)\/turn$/)) && method === 'POST') {
      const name = decodeURIComponent(m[1])
      await owner(name)
      if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) throw new Fail(503, "The video relay isn't running.")
      if (!(await registry.status(name)).carried) throw new Fail(403, { why: 'carried', message: "This address isn't being carried." })
      const ice = await mint(env, deps.now(), deps.fetch)
      if (!ice) throw new Fail(503, "The video relay isn't running.")
      return json(ice)
    }

    if ((m = path.match(/^\/houses\/([^/]+)$/))) {
      const name = decodeURIComponent(m[1])
      if (method === 'GET') { await owner(name); return json(await where(name)) }
      if (method === 'DELETE') { await owner(name); await registry.release(name); return json(null, 204) }
    }

    if (method === 'POST' && path === '/push') {
      const b = await body(request)
      const house = String(b.house ?? '')
      if (RESERVED.has(house)) throw new Fail(404, NOT_HELD)
      await owner(house)
      if (!(await registry.status(house)).carried) throw new Fail(403, "This house isn't carried by the relay.")
      const why = pushProblem(b)
      if (why) throw new Fail(422, why)
      const apns = await Apns.from(env, env.DB, deps.now, deps.fetch)
      if (!apns) throw new Fail(503, "The sender isn't set up yet.")
      if ((await tries.count('push', house, 60)) >= PUSH_PER_MINUTE || (await tries.count('push', house, 3600)) >= PUSH_PER_HOUR)
        throw new Fail(429, 'Too many from this house just now.')
      await tries.add('push', house)
      const sent: Push = { house, token: String(b.token), env: String(b.env), sealed: String(b.sealed), urgency: String(b.urgency),
        collapse: String(b.collapse), ttl: b.ttl as number, ...(typeof b.sound === 'boolean' ? { sound: b.sound } : {}) }
      const status = await apns.send(house, sent)
      await tally(env.DB, status === 200 ? 'pushes_sent' : 'pushes_failed')
      if (status === 200) return json({ sent: true })
      if (status === 410) return json({ gone: true }, 410)
      if (status === 429) throw new Fail(429, 'Apple asked for a pause.')
      throw new Fail(502, "Apple didn't take it just now.")
    }

    throw new Fail(404, 'Not Found')
  } catch (e) {
    if (e instanceof Fail) return failed(e)
    throw e
  }
}

export default {
  fetch: (request: Request, env: Env) => handle(request, env),
} satisfies ExportedHandler<Env>
