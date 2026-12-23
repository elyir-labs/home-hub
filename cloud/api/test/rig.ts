// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What every test starts from: D1 emptied with the schema in place, a clock that only moves when told, and Apple and
   Cloudflare's TURN stood in by a fetch that answers what the test says and keeps what it was asked. */
import { env } from 'cloudflare:test'
import schema from '../schema.sql?raw'
import { handle, type Env } from '../src/index'

export async function fresh() {
  const sql = schema.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
  const stmts = sql.split(';').map(s => s.trim()).filter(Boolean)
  await env.DB.batch(stmts.map(s => env.DB.prepare(s)))
  const tables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(m => m[1])
  await env.DB.batch(tables.map(t => env.DB.prepare(`DELETE FROM ${t}`)))
}

export const BASE = 'https://api.elyir.app'
export const HOME = '203.0.113.7'

export class Clock {
  t = 1_800_000_000
  now = () => this.t
}

type Asked = { url: string; init: RequestInit & { headers: Record<string, string> } }

export class Rig {
  clock = new Clock()
  asked: Asked[] = []
  answer: (url: string) => Response = () => new Response('{}', { status: 200 })
  env: Env = { ...(env as unknown as Env), RELAY_FRPS_TOKEN: 'frps-token', RELAY_PAYERS: 'bench=payer-key' }

  constructor(extra: Partial<Env> = {}) {
    Object.assign(this.env, extra)
  }

  fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    this.asked.push({ url: String(input), init: init as Asked['init'] })
    return this.answer(String(input))
  }) as typeof fetch

  async call(method: string, path: string, opts: { json?: unknown; key?: string; ip?: string; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? HOME, ...(opts.headers || {}) }
    if (opts.key) headers.Authorization = `Bearer ${opts.key}`
    if (opts.json !== undefined) headers['Content-Type'] = 'application/json'
    const r = await handle(new Request(BASE + path, { method, headers, body: opts.json === undefined ? undefined : JSON.stringify(opts.json) }),
      this.env, { now: this.clock.now, fetch: this.fetch })
    const text = r.status === 101 ? '' : await r.text()
    return { status: r.status, body: text ? JSON.parse(text) : null, headers: r.headers, ws: r.webSocket }
  }

  /** A house with a name, and the secret it was handed. */
  async house(name = 'jordan', carried = true) {
    const r = await this.call('POST', '/houses', { json: { name }, ip: `198.51.100.${Math.floor(Math.random() * 250)}` })
    if (r.status !== 201) throw new Error(`claim ${name}: ${r.status} ${JSON.stringify(r.body)}`)
    if (carried) await env.DB.prepare('UPDATE houses SET entitled_until = ?, held_until = NULL WHERE name = ?').bind(this.clock.t + 30 * 86400, name).run()
    return r.body.secret as string
  }
}
