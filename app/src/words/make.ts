// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The lookup behind every word on screen. The words themselves are in the JSON files beside this one,
 * one file per area, each entry with a note on where it shows. docs/voice.md says how to write them.
 *
 * Not a translation layer: there is one language. Keeping the words out of the components is so they
 * can be read, reviewed and rewritten in one sitting, and `npm run words-sheet` lays them all out.
 */

export type Vars = Record<string, string | number>
type Text = { text: string; where: string; note?: string }
type Counted = { one: string; other: string; zero?: string; where: string; note?: string }
export type Entry = Text | Counted
export type Area = { about: string; words: Record<string, Entry> }

export type KeysOf<A extends Record<string, { words: object }>> =
  { [K in keyof A & string]: `${K}.${keyof A[K]['words'] & string}` }[keyof A & string]

const plural = new Intl.PluralRules('en-US')

/** Puts each `{name}` in `text` from `vars`. A hole with no value is left showing, so it is seen and fixed. */
export function fill(text: string, vars?: Vars): string {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (hole, name) => (name in vars ? String(vars[name]) : hole))
}

/** The entry's words before filling: a counted entry picks its form from `vars.n`. */
export function pick(entry: Entry, vars?: Vars): string {
  if ('text' in entry) return entry.text
  const n = Number(vars?.n ?? 0)
  if (n === 0 && entry.zero != null) return entry.zero
  return plural.select(n) === 'one' ? entry.one : entry.other
}

export function makeWords<A extends Record<string, Area>>(areas: A) {
  type Key = KeysOf<A>
  function entry(key: Key): Entry {
    const dot = key.indexOf('.')
    const found = areas[key.slice(0, dot)]?.words[key.slice(dot + 1)]
    if (!found) throw new Error(`No words for ${key}`)
    return found
  }
  /** The words for `key`, with its holes filled. */
  function t(key: Key, vars?: Vars): string {
    return fill(pick(entry(key), vars), vars)
  }
  return { t, entry, areas }
}
