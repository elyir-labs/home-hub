// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The words catalog: the lookup, and that every entry says where it shows and is used somewhere. */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fill, makeWords, pick } from '../src/words/make'
import { AREAS } from '../src/words'
import { AREAS as HOUSES } from '../houses/src/words'

describe('the lookup', () => {
  const { t } = makeWords({
    a: { about: '', words: {
      plain: { text: 'Hello {name}.', where: '' },
      count: { one: '1 thing', other: '{n} things', zero: 'Nothing', where: '' },
      bare: { one: '1 room', other: '{n} rooms', where: '' },
    } },
  })

  it('fills holes and leaves a missing one showing', () => {
    expect(t('a.plain', { name: 'Ada' })).toBe('Hello Ada.')
    expect(t('a.plain')).toBe('Hello {name}.')
    expect(fill('{a} and {b}', { a: 1 })).toBe('1 and {b}')
  })

  it('picks the form for the count', () => {
    expect(t('a.count', { n: 0 })).toBe('Nothing')
    expect(t('a.count', { n: 1 })).toBe('1 thing')
    expect(t('a.count', { n: 4 })).toBe('4 things')
    expect(t('a.bare', { n: 0 })).toBe('0 rooms')
    expect(pick({ one: 'x', other: 'y', where: '' })).toBe('y')
  })

  it('refuses a key it does not have', () => {
    expect(() => t('a.nope' as 'a.plain')).toThrow(/No words for a\.nope/)
  })
})

const ROOT = path.resolve(__dirname, '..')
const sources = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name)
  if (e.isDirectory()) return sources(p)
  return /\.(ts|vue)$/.test(e.name) && !path.relative(ROOT, p).split(path.sep).includes('words') ? [fs.readFileSync(p, 'utf8')] : []
})

for (const [name, areas, dir] of [['panel', AREAS, 'src'], ['Houses app', HOUSES, 'houses/src']] as const) {
  describe(`the ${name}'s catalog`, () => {
    const code = sources(path.join(ROOT, dir)).join('\n')
    const all = Object.entries(areas).flatMap(([area, a]) => Object.entries(a.words).map(([k, e]) => ({ key: `${area}.${k}`, e: e as Record<string, string>, about: a.about })))

    it('says what every area is and where every entry shows', () => {
      for (const [area, a] of Object.entries(areas)) expect(a.about, area).toMatch(/\w/)
      for (const { key, e } of all) {
        expect(e.where, key).toMatch(/\w/)
        expect('text' in e || ('one' in e && 'other' in e), key).toBe(true)
      }
    })

    it('has no entry nothing uses', () => {
      // keys are always written out in full at the call site, so a search finds every use
      const unused = all.filter(({ key }) => !code.includes(`'${key}'`) && !code.includes(`"${key}"`)).map((x) => x.key)
      expect(unused).toEqual([])
    })
  })
}

/* Words typed straight into a template are words the sheet never shows and nobody reviews, which is how a
   branch drifts from docs/copy.md without anyone noticing. What is left are names printed on a thing: the
   remote's keys, the word typed to erase a drive, the hub's address. */
const PRINTED = new Set(['OK', 'Back', 'erase', 'hub.local'])
const vueFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? vueFiles(path.join(dir, e.name)) : e.name.endsWith('.vue') ? [path.join(dir, e.name)] : [])

function inlineWords(source: string): string[] {
  const tpl = (source.match(/<template>([\s\S]*)<\/template>/)?.[1] ?? '')
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<(svg|style)\b[\s\S]*?<\/\1>/g, '')
  const text = [...tpl.replace(/\{\{[\s\S]*?\}\}/g, ' ').matchAll(/>([^<>]*)</g)]
    .map((m) => m[1].replace(/&[a-z]+;|&#\d+;/g, ' ').trim())
  const attrs = [...tpl.matchAll(/\s(?:aria-label|title|placeholder|alt|label)="([^"]*)"/g)].map((m) => m[1].trim())
  return [...text, ...attrs].filter((s) => /[A-Za-z]{2,}/.test(s) && !PRINTED.has(s))
}

describe('words written into a screen', () => {
  it('finds a sentence in a template and leaves t() and the printed names alone', () => {
    expect(inlineWords('<template><p>Not now</p><b>{{ t(\'a.b\') }}</b><kbd>OK</kbd><i aria-label="Close" /></template>')).toEqual(['Not now', 'Close'])
  })

  for (const dir of ['src', 'houses/src']) it(`are none in ${dir}: they go in a catalog`, () => {
    const found = vueFiles(path.join(ROOT, dir)).flatMap((f) => inlineWords(fs.readFileSync(f, 'utf8')).map((s) => `${path.relative(ROOT, f)}: ${s}`))
    expect(found).toEqual([])
  })
})
