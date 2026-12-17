// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A source file as tests that read it for its words expect to see it: each `t('area.key'` and
   `k="area.key"` becomes the catalog's words, quoted, and the rest of the call is left as it was. The
   words live in src/words/, so a test that pins a phrase to a component still pins it there. */
import { readFileSync } from 'node:fs'
import { entry, type WordKey } from '../src/words'

/* a counted entry shows every form, so a test can find any of them */
const words = (key: string) => { const e = entry(key as WordKey); return 'text' in e ? e.text : [e.zero, e.one, e.other].filter(Boolean).join(' | ') }

export function withWords(code: string): string {
  return code
    .replace(/\bt\(\s*(['"])(\w+\.\w+)\1/g, (_, q, key) => `${q}${words(key)}${q}`)
    .replace(/\bk="(\w+\.\w+)"/g, (_, key) => `k="${words(key)}"`)
}

export const readSource = (p: string) => withWords(readFileSync(p, 'utf8'))
