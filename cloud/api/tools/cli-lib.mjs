// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The operator's hands (relay/service/cli.py), for a Mac now: the same words in and out, against D1 through whatever
   `io` is given. tools/cli.mjs gives it wrangler; the tests give it the test database. */

export const USAGE = 'usage: cli.mjs list | grant <name> <YYYY-MM-DD> [note] | stop <name> | rotate <name> | release <name>\n' +
  '       | invite <YYYY-MM-DD> [note] | invites | uninvite <last four>'
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
const when = t => (t == null ? '-' : new Date(t * 1000).toISOString().slice(0, 10))
const day = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) throw new Error(`time data '${s}' does not match format '%Y-%m-%d'`)
  return Date.parse(`${s}T00:00:00Z`) / 1000
}
const pick = () => {
  const limit = Math.floor(0x100000000 / LETTERS.length) * LETTERS.length
  for (;;) { const v = crypto.getRandomValues(new Uint32Array(1))[0]; if (v < limit) return LETTERS[v % LETTERS.length] }
}
const secret = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')

/** io: { all(sql, args) -> rows, run(sql, args) -> changes, now() -> seconds, out(line) } */
export async function run(argv, io) {
  if (!argv.length) { io.out(USAGE); return 2 }
  const [cmd, ...args] = argv
  const none = name => { io.out(`No house called ${name}.`); return 1 }
  try {
    if (cmd === 'list') {
      for (const h of await io.all('SELECT * FROM houses ORDER BY name', [])) {
        const state = h.entitled_until ? `carried until ${when(h.entitled_until)}` : `held until ${when(h.held_until)}`
        io.out(`${h.name.padEnd(30)} ${state.padEnd(26)} ${h.note}`)
      }
      return 0
    }
    if (cmd === 'grant' && args.length >= 2) {
      const n = await io.run('UPDATE houses SET entitled_until = ?, held_until = NULL, note = ?, vouched_by = NULL WHERE name = ?',
        [day(args[1]), args.slice(2).join(' '), args[0]])
      if (!n) return none(args[0])
      io.out(`${args[0]} is carried until ${args[1]}.`)
      return 0
    }
    if (cmd === 'stop' && args.length === 1) {
      const n = await io.run("UPDATE houses SET entitled_until = ?, held_until = NULL, note = 'stopped by hand', vouched_by = NULL WHERE name = ?",
        [io.now() - 1, args[0]])
      if (!n) return none(args[0])
      io.out(`${args[0]} keeps its name and is not carried. A phone already talking to it carries on until it hangs up.`)
      return 0
    }
    if (cmd === 'rotate' && args.length === 1) {
      const s = secret()
      if (!(await io.run('UPDATE houses SET secret_hash = ? WHERE name = ?', [await sha256(s), args[0]]))) return none(args[0])
      io.out(s)
      return 0
    }
    if (cmd === 'release' && args.length === 1) {
      await io.run('DELETE FROM houses WHERE name = ?', [args[0]])
      io.out(`${args[0]} is free for anyone again.`)
      return 0
    }
    if (cmd === 'invite' && args.length >= 1) {
      const until = day(args[0])
      if (until <= io.now()) { io.out('That date has passed.'); return 2 }
      const code = Array.from({ length: 12 }, pick).join('')
      await io.run('INSERT INTO invites (code_hash, hint, made, use_by, until, note) VALUES (?, ?, ?, ?, ?, ?)',
        [await sha256(code), code.slice(-4), io.now(), io.now() + 30 * 86400, until, args.slice(1).join(' ')])
      io.out([0, 4, 8].map(i => code.slice(i, i + 4)).join('-'))
      io.out(`Carries whoever brings it until ${args[0]}. Works once, for 30 days; this is the only time it is shown.`)
      return 0
    }
    if (cmd === 'invites') {
      for (const i of await io.all('SELECT * FROM invites ORDER BY made', [])) {
        const state = i.used_by ? `used by ${i.used_by} ${when(i.used_at)}`
          : i.use_by < io.now() ? `ran out ${when(i.use_by)}` : `unused, good until ${when(i.use_by)}`
        io.out(`…${i.hint}  carries until ${when(i.until)}  ${state.padEnd(34)} ${i.note}`)
      }
      return 0
    }
    if (cmd === 'uninvite' && args.length === 1) {
      const hint = args[0].toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!(await io.run('DELETE FROM invites WHERE hint = ? AND used_by IS NULL', [hint]))) { io.out(`No unused code ends in ${args[0]}.`); return 1 }
      io.out(`The code ending in ${args[0].toUpperCase()} carries nobody now.`)
      return 0
    }
  } catch (e) {
    io.out(e.message); return 2
  }
  io.out(USAGE)
  return 2
}

/** A value as a SQL literal: `wrangler d1 execute --command` takes no parameters, so every value is written in. */
export function inline(sql, args = []) {
  const quote = v => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
  const parts = sql.split('?')
  if (parts.length - 1 !== args.length) throw new Error(`${parts.length - 1} places for ${args.length} values: ${sql}`)
  return parts.reduce((out, part, i) => out + quote(args[i - 1]) + part)
}
