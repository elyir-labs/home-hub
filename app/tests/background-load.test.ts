// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
vi.mock('../src/api', () => ({ readBackground: vi.fn() }))
import { readBackground } from '../src/api'
import { useBackgroundPhoto } from '../src/backgrounds'
let images: { src: string; onload: (() => void) | null }[] = []
let scope = effectScope()
beforeEach(() => {
  scope = effectScope(); images = []
  vi.stubGlobal('Image', class { src = ''; onload = null; constructor() { images.push(this) } })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:room')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})
afterEach(() => { scope.stop(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.mocked(readBackground).mockReset() })
const flush = async () => { await Promise.resolve(); await Promise.resolve() }

it('keeps the fallback until the image loads and releases its bytes when it leaves', async () => {
  vi.mocked(readBackground).mockResolvedValue(new Blob(['photo']))
  const src = scope.run(() => useBackgroundPhoto(ref('1111111111111111')))!
  await flush(); expect(src.value).toBeNull()
  images[0]!.onload!(); expect(src.value).toBe('blob:room')
  scope.stop(); expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:room')
})
it('a late response from the previous room cannot replace the current one', async () => {
  let old!: (blob: Blob) => void
  vi.mocked(readBackground).mockReturnValueOnce(new Promise(resolve => { old = resolve }))
    .mockResolvedValueOnce(new Blob(['new']))
  const id = ref<string | null>('1111111111111111'), src = scope.run(() => useBackgroundPhoto(id))!
  id.value = '2222222222222222'; await nextTick(); await flush()
  images[1]!.onload!(); old(new Blob(['old'])); await flush()
  expect(src.value).toBe('blob:room'); expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
  id.value = null; await nextTick(); expect(src.value).toBeNull()
})
it('missing and unreachable photographs leave the fallback', async () => {
  vi.mocked(readBackground).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
  const id = ref('1111111111111111'), src = scope.run(() => useBackgroundPhoto(id))!
  await flush(); expect(src.value).toBeNull()
  id.value = '2222222222222222'; await nextTick(); await flush(); expect(src.value).toBeNull()
})
it('never fetches an external URL supplied as an image ID', () => {
  expect(scope.run(() => useBackgroundPhoto(ref('https://example.com/photo')))!.value).toBeNull()
  expect(readBackground).not.toHaveBeenCalled()
})
