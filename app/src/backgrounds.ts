// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Glass uses the room somebody opened, then the room assigned to this screen,
   then the chosen house image. A room with no photo never borrows another room's.
   Without a photo, or with one that can't be read, the room's built-in picture shows
   (roomPictures.ts). design/glass-background/, D, chosen December 6, 2026. */
import { ref, watch, type Ref } from 'vue'
import { readBackground } from './api'
export type Backgrounds = Record<string, string>

export function backgroundFor(photos: Backgrounds | undefined, opened: string | null, assigned: string | null): string | null {
  const room = opened ?? assigned
  const id = photos?.[room ? `room:${room}` : 'home']
  return id && /^[a-f0-9]{16}$/.test(id) ? id : null
}

/** Fetch through the panel's normal connection, including paired remote screens and the
 * browser-only pretend house. Never let a late image paint over the next room. */
export function useBackgroundPhoto(id: Ref<string | null | undefined>, failed = ref(false)) {
  const src = ref<string | null>(null)
  watch(id, (value, _was, cleanup) => {
    src.value = null
    failed.value = false
    if (!value || !/^[a-f0-9]{16}$/.test(value)) return
    let current = true, url: string | null = null
    const image = new Image()
    cleanup(() => { current = false; image.onload = null; image.src = ''; if (url) URL.revokeObjectURL(url) })
    void readBackground(value).then(blob => {
      if (!current) return
      if (!blob) { failed.value = true; return }
      url = URL.createObjectURL(blob)
      image.onload = () => { if (current) src.value = url }
      image.onerror = () => { if (current) failed.value = true }
      image.src = url
    }).catch(() => { if (current) failed.value = true })
  }, { immediate: true })
  return src
}
