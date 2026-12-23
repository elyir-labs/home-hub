// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Which houses are carried, and under what name: relay/service/registry.py on D1, with its rules unchanged.

   A house claims a name and is handed a secret once, in the answer to the claim; only its hash is kept. Being carried
   needs an entitlement: a grant by the operator (tools/cli.mjs), an invite brought with or after the claim, a payer's
   ticket, or a carried sibling vouching. A claim nobody is carried for is let go after a day. registry.py's docstring
   is the long form of why each is the way it is. */
import { Fail, b64url, hmac, same, sha256, token, unb64url, type Clock } from './lib'

export const DAY = 24 * 3600
const HOLD = DAY
export const ALWAYS = 4102444800
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/
const INVITE_KEEP = 30 * DAY
export const TICKET_REACH = 45 * DAY
export const VOUCH_CAP = 10
export const INVITE_LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'

export const RESERVED = new Set(`
  api relay www mail smtp imap pop ftp ns ns1 ns2 dns home lan local localhost admin root operator
  status help support billing pay account accounts login signin auth app apps elyir hub hubs test
  selftest staging dev _acme-challenge printers nearby houses cloud cloud-staging printers-staging
  bench bench-box elyir-bench api-next
`.split(/\s+/).filter(Boolean))

export type House = {
  name: string; secret_hash: string; claimed: number; held_until: number | null; entitled_until: number | null
  note: string; last_ip: string | null; seen_at: number | null; vouched_by: string | null
}
type Invite = {
  code_hash: string; hint: string; made: number; use_by: number; until: number; note: string
  used_by: string | null; used_at: number | null
}
export type Status = { carried: boolean; held_until: number | null; entitled_until: number | null }

/** A secret that isn't the name's: a guess or a typo, which the service counts, never a rule. */
export class WrongKey extends Error {}
/** Refused for a reason the house can show. */
export class Refused extends Error {}
export class Taken extends Error {}
export class Bad extends Error {}

export function inviteCode(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function problem(label: string): string | null {
  if (!label) return 'A name is needed.'
  if (label.length > 30) return 'That is longer than 30 letters.'
  if (!LABEL.test(label)) return 'Letters, numbers and dashes only, not starting or ending with a dash.'
  if (RESERVED.has(label)) return 'That one is kept for the service itself.'
  return null
}

export function clean(text: string): string {
  let t = text.trim().toLowerCase().replace(/['’]/g, '')
  t = t.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return t.slice(0, 30).replace(/^-+|-+$/g, '')
}

export class Registry {
  constructor(readonly db: D1Database, readonly zone: string, readonly now: Clock) {}

  private async sweep() {
    await this.db.prepare('DELETE FROM houses WHERE entitled_until IS NULL AND held_until < ?').bind(this.now()).run()
  }

  async row(label: string): Promise<House | null> {
    await this.sweep()
    return this.db.prepare('SELECT * FROM houses WHERE name = ?').bind(label).first<House>()
  }

  async taken(label: string): Promise<boolean> {
    return (await this.row(label)) !== null
  }

  async suggest(label: string, hints: string[] = [], n = 3): Promise<string[]> {
    const base = clean(label)
    const hinted = hints.map(clean).filter(Boolean)
    const tried = [`${base}s-house`, `${base}-house`, ...hinted.map(h => `${base}-${h}`), ...hinted.map(h => `${h}-home`),
      `${base}-home`, ...Array.from({ length: 28 }, (_, i) => `${base}${i + 2}`)]
    const out: string[] = []
    for (const t of new Set(tried)) {
      if (t !== base && !problem(t) && !(await this.taken(t))) out.push(t)
      if (out.length === n) break
    }
    return out
  }

  async look(raw: string, hints: string[] = []) {
    const label = raw.trim().toLowerCase()
    const why = problem(label)
    if (why) return { name: label, free: false, why, suggestions: clean(label) ? await this.suggest(label, hints) : [] }
    if (await this.taken(label)) return { name: label, free: false, why: 'taken', suggestions: await this.suggest(label, hints) }
    return { name: label, free: true, address: `${label}.${this.zone}` }
  }

  async status(label: string): Promise<Status> {
    const r = await this.row(label)
    if (!r) return { carried: false, held_until: null, entitled_until: null }
    return { carried: !!(r.entitled_until && r.entitled_until > this.now()), held_until: r.held_until, entitled_until: r.entitled_until }
  }

  async holder(label: string, secret: string): Promise<boolean> {
    if (!label || !secret) return false
    const r = await this.row(label)
    return !!r && same(r.secret_hash, await sha256(secret))
  }

  /** Take a name. The secret is in this answer and nowhere else. A code that is no good refuses the whole claim. */
  async claim(raw: string, invite: string | null = null) {
    const label = raw.trim().toLowerCase()
    const why = problem(label)
    if (why) throw new Bad(why)
    await this.sweep()
    let code: Invite | null = null
    if (invite !== null) {
      const bad = await this.inviteProblem(invite)
      if (bad) throw new Refused(bad)
      code = await this.inviteRow(invite)
    }
    const secret = token(32)
    const now = this.now()
    try {
      await this.db.prepare('INSERT INTO houses (name, secret_hash, claimed, held_until) VALUES (?, ?, ?, ?)')
        .bind(label, await sha256(secret), now, now + HOLD).run()
    } catch {
      throw new Taken('taken')
    }
    if (code) {
      try { await this.use(label, code) } catch (e) {
        await this.db.prepare('DELETE FROM houses WHERE name = ?').bind(label).run()
        throw e
      }
    }
    return { name: label, address: `${label}.${this.zone}`, secret, ...(await this.status(label)) }
  }

  async release(label: string) {
    await this.db.prepare('DELETE FROM houses WHERE name = ?').bind(label).run()
  }

  async grant(label: string, until: number, note = '') {
    const r = await this.db.prepare('UPDATE houses SET entitled_until = ?, held_until = NULL, note = ?, vouched_by = NULL WHERE name = ?')
      .bind(until, note, label).run()
    if (!r.meta.changes) throw new Fail(404, label)
  }

  async rotate(label: string): Promise<string> {
    const secret = token(32)
    const r = await this.db.prepare('UPDATE houses SET secret_hash = ? WHERE name = ?').bind(await sha256(secret), label).run()
    if (!r.meta.changes) throw new Fail(404, label)
    return secret
  }

  /** Carried until then, unless it is carried longer already. */
  async carry(label: string, until: number, note = '', vouchedBy: string | null = null) {
    const r = await this.row(label)
    if (!r) throw new Fail(404, label)
    if ((r.entitled_until || 0) >= until) return
    await this.db.prepare('UPDATE houses SET entitled_until = ?, held_until = NULL, note = ?, vouched_by = ? WHERE name = ?')
      .bind(until, note, vouchedBy, label).run()
  }

  async vouch(label: string, by: string, secret: string) {
    if (by === label) throw new Refused("A name can't vouch for itself.")
    if (!(await this.holder(by, secret))) throw new WrongKey("The name vouching doesn't hold that key.")
    const voucher = (await this.row(by))!
    if (!(await this.status(by)).carried) throw new Refused("The name vouching isn't carried, so it can't carry another.")
    if (voucher.vouched_by) throw new Refused('The name vouching was vouched for itself. Only a name carried on its own can vouch.')
    const brought = await this.db.prepare('SELECT count(*) AS n FROM houses WHERE vouched_by = ? AND name != ?').bind(by, label).first<{ n: number }>()
    if ((brought?.n || 0) >= VOUCH_CAP) throw new Refused(`The name vouching has vouched for ${VOUCH_CAP} already.`)
    await this.carry(label, voucher.entitled_until!, `vouched by ${by}`, by)
  }

  // ---- invites ----
  async invite(until: number, note = '', keep = INVITE_KEEP): Promise<string> {
    const pick = () => {
      const limit = Math.floor(0x100000000 / INVITE_LETTERS.length) * INVITE_LETTERS.length
      for (;;) {
        const v = crypto.getRandomValues(new Uint32Array(1))[0]
        if (v < limit) return INVITE_LETTERS[v % INVITE_LETTERS.length]
      }
    }
    const code = Array.from({ length: 12 }, pick).join('')
    const now = this.now()
    await this.db.prepare('INSERT INTO invites (code_hash, hint, made, use_by, until, note) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(await sha256(code), code.slice(-4), now, now + keep, until, note).run()
    return [0, 4, 8].map(i => code.slice(i, i + 4)).join('-')
  }

  private async inviteRow(code: string): Promise<Invite | null> {
    return this.db.prepare('SELECT * FROM invites WHERE code_hash = ?').bind(await sha256(inviteCode(code))).first<Invite>()
  }

  async inviteProblem(code: string): Promise<string | null> {
    const r = await this.inviteRow(code)
    if (!r) return "That invite code isn't one of ours. Check it for a typo."
    if (r.used_by) return 'That invite code was used already.'
    if (r.use_by < this.now()) return 'That invite code ran out. Ask for a new one.'
    return null
  }

  private async use(label: string, code: Invite) {
    const house = await this.row(label)
    if (!house) throw new Fail(404, label)
    if ((house.entitled_until || 0) >= code.until)
      throw new Refused('This name is carried that long already, so the code was kept for somebody else.')
    const r = await this.db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code_hash = ? AND used_by IS NULL')
      .bind(label, this.now(), code.code_hash).run()
    if (!r.meta.changes) throw new Refused('That invite code was used already.')
    await this.grant(label, code.until, `invite ${code.hint}: ${code.note}`.replace(/[: ]+$/, ''))
  }

  async redeem(label: string, code: string) {
    const bad = await this.inviteProblem(code)
    if (bad) throw new Refused(bad)
    await this.use(label, (await this.inviteRow(code))!)
  }

  async invites(): Promise<Invite[]> {
    return (await this.db.prepare('SELECT * FROM invites ORDER BY made').all<Invite>()).results
  }

  async uninvite(hint: string) {
    const r = await this.db.prepare('DELETE FROM invites WHERE hint = ? AND used_by IS NULL').bind(inviteCode(hint)).run()
    if (!r.meta.changes) throw new Fail(404, hint)
  }

  // ---- who is behind the same router ----
  async seen(label: string, address: string) {
    await this.db.prepare('UPDATE houses SET last_ip = ?, seen_at = ? WHERE name = ?').bind(address || null, this.now(), label).run()
  }

  async nearby(address: string): Promise<string[]> {
    if (!address) return []
    const rows = await this.db.prepare('SELECT name FROM houses WHERE last_ip = ? AND entitled_until > ? ORDER BY name')
      .bind(address, this.now()).all<{ name: string }>()
    return rows.results.map(r => r.name).filter(n => !RESERVED.has(n))
  }

  async counts() {
    await this.sweep()
    const now = this.now()
    const rows = (await this.db.prepare('SELECT name, entitled_until, seen_at FROM houses').all<House>()).results.filter(r => !RESERVED.has(r.name))
    const dialed = (days: number) => rows.filter(r => r.seen_at && now - r.seen_at < days * DAY).length
    const open = await this.db.prepare('SELECT count(*) AS n FROM invites WHERE used_by IS NULL AND use_by > ?').bind(now).first<{ n: number }>()
    return {
      names: rows.length, carried: rows.filter(r => r.entitled_until && r.entitled_until > now).length,
      dialed_in_day: dialed(1), dialed_in_week: dialed(7), invites_open: open?.n || 0,
    }
  }

  async houses(): Promise<House[]> {
    await this.sweep()
    return (await this.db.prepare('SELECT * FROM houses ORDER BY name').all<House>()).results
  }
}

/** The payers whose tickets carry a house: "name=key,..." (the box's RELAY_PAYERS, and its payers file folded in). */
export function payers(raw = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of raw.split(',')) {
    const at = part.indexOf('=')
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim()
  }
  return out
}

export async function signTicket(key: string, payer: string, name: string, until: number, expires: number, house = '') {
  const body = b64url(new TextEncoder().encode(JSON.stringify({ p: payer, n: name, u: until, e: expires, h: house })))
  return `${body}.${b64url(await hmac(key, body))}`
}

/** [until, note] if this ticket carries this name now; Refused saying why not otherwise. */
export async function readTicket(ticket: string, name: string, keys: Record<string, string>, now: number): Promise<[number, string]> {
  let body: string, sig: string, claims: Record<string, unknown>, payer: string, until: number, expires: number
  try {
    const parts = ticket.split('.')
    if (parts.length !== 2) throw new Error()
    ;[body, sig] = parts
    claims = JSON.parse(new TextDecoder().decode(unb64url(body)))
    payer = String(claims.p); until = Number(claims.u); expires = Number(claims.e)
    if (claims.p === undefined || !Number.isFinite(until) || !Number.isFinite(expires)) throw new Error()
  } catch {
    throw new Refused("That isn't a ticket.")
  }
  const key = Object.hasOwn(keys, payer) ? keys[payer] : ''
  const want = key ? b64url(await hmac(key, body)) : ''
  if (!key || !same(want, sig)) throw new Refused("That ticket isn't signed by anyone this relay knows.")
  if (claims.n !== name) throw new Refused('That ticket is for another name.')
  if (expires < now) throw new Refused('That ticket ran out. Ask for a new one.')
  return [Math.min(until, now + TICKET_REACH), `${payer} ${claims.h || ''}`.trim()]
}
