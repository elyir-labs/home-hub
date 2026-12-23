#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The operator's commands (relay/service/cli.py on the box), from a Mac, against the live D1 through wrangler:

     cloud/api/deploy.sh cli list | grant jordan 2027-10-01 "Jordan, by hand" | stop jordan | rotate jordan
       | release jordan | invite 2027-10-05 "a tester" | invites | uninvite 9HTF

   ELYIR_API_CONFIG is the wrangler config the deploy script writes (with the database's real id). */
import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { USAGE, inline, run } from './cli-lib.mjs'

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const config = process.env.ELYIR_API_CONFIG
if (!config) { console.error('Set ELYIR_API_CONFIG to the wrangler config the deploy wrote, or run it as deploy.sh cli.'); process.exit(2) }

// Arguments go to wrangler as a list, never through a shell, so nothing in a value is ever run.
const d1 = sql => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'elyir-api', '--remote', '--json', '--command', sql, '-c', resolve(config)],
  { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 }))[0]

const code = await run(process.argv.slice(2), {
  all: async (sql, args) => d1(inline(sql, args)).results,
  run: async (sql, args) => d1(inline(sql, args)).meta.changes,
  now: () => Date.now() / 1000,
  out: line => console.log(line),
})
if (code === 2 && !process.argv[2]) console.error(USAGE)
process.exit(code)
