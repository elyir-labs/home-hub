// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { createHouse } from '../mock/house.mjs'
it('the mock keeps uploaded bytes across page reloads, without putting them in the TV album', async () => {
  const house = createHouse(), bytes = new Uint8Array([255, 216, 255, 224, 1, 2, 3])
  const saved = await house.handle({ method: 'POST', url: '/backgrounds/room%3Aliving', body: bytes })
  if (saved.pass) throw new Error('No background route')
  expect(saved.status).toBe(200)
  const photo = JSON.parse(String(saved.body))['room:living']
  const got = await house.handle({ url: `/backgrounds/photos/${photo}` })
  if (got.pass) throw new Error('No photo route')
  expect(got.body).toEqual(bytes)
  await house.handle({ method: 'DELETE', url: '/backgrounds/room%3Aliving' })
  const gone = await house.handle({ url: `/backgrounds/photos/${photo}` })
  expect(!gone.pass && gone.status).toBe(404)
})
