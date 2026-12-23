// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/* While the Elyir Home app is served from both Pages and the relay box (docs/cloudflare.md, step 1), the two must
   promise the same thing, or the app behaves differently depending on which address a phone opened. */

const pages = readFileSync('houses/public/_headers', 'utf8')
const caddy = readFileSync('../relay/terraform/cloud-init.yaml.tftpl', 'utf8')
const site = caddy.slice(caddy.indexOf('houses.${zone}:9443'))

const fromPages = (name: string) => pages.match(new RegExp(`^\\s+${name}: (.+)$`, 'm'))?.[1]
const fromCaddy = (name: string) =>
  site.match(new RegExp(`^\\s+${name} ["\`](.+)["\`]$`, 'm'))?.[1].replaceAll('${zone}', 'elyir.app')

describe("the Elyir Home app's headers", () => {
  for (const name of ['Content-Security-Policy', 'Permissions-Policy', 'X-Content-Type-Options', 'Referrer-Policy']) {
    it(`say the same ${name} on Pages as on the relay box`, () => {
      const box = fromCaddy(name) ?? site.match(new RegExp(`^\\s+${name} (\\S+)$`, 'm'))?.[1]
      expect(box).toBeTruthy()
      expect(fromPages(name)).toBe(box)
    })
  }
  it('never let the app be framed or run a script it did not ship', () => {
    expect(fromPages('Content-Security-Policy')).toContain("frame-ancestors 'none'")
    expect(fromPages('Content-Security-Policy')).toContain("script-src 'self';")
  })
  it('keep hashed files for good and nothing else', () => {
    expect(pages).toMatch(/^\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable$/m)
    expect(pages.match(/Cache-Control/g)).toHaveLength(1)
  })
})
