// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A source file as tests that read it for its words expect to see it: each `t('area.key'` and
   `k="area.key"` becomes the catalog's words, quoted; a call with holes keeps the rest of its arguments. The
   words live in src/words/, so a test that pins a phrase to a component still pins it there. */
import { readFileSync, readdirSync } from 'node:fs'
import { entry, type WordKey } from '../src/words'

/* a counted entry shows every form, so a test can find any of them */
const words = (key: string) => { const e = entry(key as WordKey); return 'text' in e ? e.text : [e.zero, e.one, e.other].filter(Boolean).join(' | ') }

/* the hub's catalog, for its Python modules: wording("module.key", …) */
const HUB = '../brain/hub/words'
const hub = Object.fromEntries(readdirSync(HUB).filter((f) => f.endsWith('.json'))
  .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(`${HUB}/${f}`, 'utf8')).words]))
const hubWords = (key: string) => { const [a, k] = key.split('.'); const e = hub[a]?.[k]; return !e ? key : e.text ?? [e.zero, e.one, e.other].filter(Boolean).join(' | ') }

export function withWords(code: string): string {
  return code
    .replace(/\bwording\(\s*(['"])(\w+\.\w+)\1(\s*\))?/g, (_, q, key) => `${q}${hubWords(key)}${q}`)
    .replace(/\bt\(\s*(['"])(\w+\.\w+)\1(\s*\))?/g, (_, q, key) => `${q}${words(key)}${q}`)
    .replace(/\bk="(\w+\.\w+)"/g, (_, key) => `k="${words(key)}"`)
}

export const readSource = (p: string) => withWords(readFileSync(p, 'utf8'))
