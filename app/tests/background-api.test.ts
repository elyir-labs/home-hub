// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, expect, it, vi } from 'vitest'
vi.mock('../src/code', () => ({ request: vi.fn(), plainError: (message: string) => new Error(message) }))
import { request } from '../src/code'
import { readBackground, removeBackground, sendBackground } from '../src/api'
afterEach(() => vi.mocked(request).mockReset())

it('sends only the prepared image, and returns the hub’s saved assignments', async () => {
  const blob = new Blob(['image'], { type: 'image/jpeg' }), choices = { 'room:living': '1111111111111111' }
  vi.mocked(request).mockResolvedValue(new Response(JSON.stringify(choices)))
  expect(await sendBackground('room:living', blob)).toEqual(choices)
  expect(request).toHaveBeenCalledWith('/backgrounds/room%3Aliving', expect.objectContaining({ method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } }))
})
it('a refused upload reports the hub’s words instead of claiming it saved', async () => {
  vi.mocked(request).mockResolvedValue(new Response(JSON.stringify({ detail: 'That photo is too large to keep.' }), { status: 413 }))
  await expect(sendBackground('home', new Blob())).rejects.toThrow('too large')
})
it('a removal returns the saved assignments, or reports its failure', async () => {
  vi.mocked(request).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Try again.' }), { status: 503 }))
  expect(await removeBackground('home')).toEqual({})
  await expect(removeBackground('home')).rejects.toThrow('Try again')
})
it('keeps bytes for Undo, distinguishes a missing photo from a failed read', async () => {
  vi.mocked(request).mockResolvedValueOnce(new Response('a photo', { headers: { 'Content-Type': 'image/jpeg' } }))
    .mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Hub unreachable.' }), { status: 503 }))
  expect(await (await readBackground('1111111111111111'))!.text()).toBe('a photo')
  expect(await readBackground('1111111111111111')).toBeNull()
  await expect(readBackground('1111111111111111')).rejects.toThrow('Hub unreachable')
})
