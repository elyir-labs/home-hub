// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import { atHome, door } from '../src/door'

const on = (protocol: string, hostname: string) => vi.stubGlobal('location', { ...window.location, protocol, hostname })

describe('atHome', () => {
  afterEach(() => { vi.unstubAllGlobals(); door.token = ''; door.lan = ''; door.base = '' })

  it('is at home on hub.local', () => {
    on('http:', 'hub.local')
    expect(atHome()).toBe(true)
  })

  it('is away on the house’s web address until the hub answers at home', () => {
    on('https:', 'maple-court.elyir.app')
    door.token = 't'; door.lan = '192-168-1-53.maple-court.home.elyir.app'
    expect(atHome()).toBe(false)
    door.base = `https://${door.lan}`
    expect(atHome()).toBe(true)
  })
})
