// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* On an iPhone a Home Screen app opens one status bar short, and iOS grows it to the whole screen only when the
   page's root asks for 100vh (17 December). Extending layers past the short height does not help: iOS clips them. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const homeScreen = (css: string) => {
  const at = css.indexOf('@media (display-mode: standalone), (display-mode: fullscreen)')
  expect(at, 'a rule for the Home Screen app').toBeGreaterThan(-1)
  return css.slice(at, css.indexOf('\n}', at) + 2)
}

describe('a Home Screen app on an iPhone asks for the whole screen', () => {
  it('in the Houses app, whose root is 100vh there and 100% everywhere else', () => {
    const css = read('houses', 'houses.css')
    expect(homeScreen(css)).toMatch(/html, body \{ height: 100vh; \}/)
    expect(css).toMatch(/html, body \{ margin: 0; height: 100%;/)
  })

  it('in the panel on its own, whose root and shell are 100vh there', () => {
    const rule = homeScreen(read('src', 'panel.css'))
    expect(rule).toMatch(/html,\s*body \{\s*height: 100vh;/)
    expect(rule).toMatch(/:root \{\s*--app-h: 100vh;/)
  })
})
