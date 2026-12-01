// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Reading the square of dots on a switch, on whatever phone was picked up.
 *
 * Chrome on Android reads one itself. Safari does not, and neither does the web view inside the
 * iPhone app, so a phone that had a camera and every permission was once sent back to the wall's
 * "this screen has no camera". Where the browser cannot read a code, the panel brings its own
 * reader, fetched only then.
 */
export type Reader = (from: HTMLVideoElement) => Promise<string | null>

async function builtIn(): Promise<Reader | null> {
  const BD = (globalThis as any).BarcodeDetector
  if (!BD) return null
  try {
    const kinds: string[] = await BD.getSupportedFormats()
    if (!kinds.includes('qr_code')) return null
    const detector = new BD({ formats: ['qr_code'] })
    return async from => (await detector.detect(from))[0]?.rawValue || null
  } catch { return null }
}

/* Widest side of the frame handed to our own reader: a phone's full frame takes it longer than the
   gap between looks, and the code fills most of the picture anyway. */
const WIDEST = 720

async function ours(): Promise<Reader | null> {
  try {
    const { default: jsQR } = await import('jsqr')
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    return async from => {
      const w = from.videoWidth, h = from.videoHeight
      if (!w || !h) return null
      const scale = Math.min(1, WIDEST / Math.max(w, h))
      canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale)
      ctx.drawImage(from, 0, 0, canvas.width, canvas.height)
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      return jsQR(data, canvas.width, canvas.height)?.data || null
    }
  } catch { return null }
}

export async function codeReader(): Promise<Reader | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null
  return await builtIn() ?? await ours()
}

/* One picture instead of a live camera: a phone that refuses the page its camera still lets it ask
   for a single photograph. A photograph is far larger than the code needs, and a reader that finds
   nothing at one size often finds it at another, so it is tried at a few. */
export async function readPicture(picture: Blob): Promise<string | null> {
  try {
    const { default: jsQR } = await import('jsqr')
    const image = await createImageBitmap(picture)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    for (const widest of [1280, 800, 2000]) {
      const scale = Math.min(1, widest / Math.max(image.width, image.height))
      canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const code = jsQR(data, canvas.width, canvas.height)?.data
      if (code) return code
      if (scale === 1) break
    }
    return null
  } catch { return null }
}

/* Where the wall's code sends a phone to read a switch's code. A browser gives a live camera only to
   a page it reached over https, and at home the hub answers over plain http, so a house that has a
   web address of its own hands the phone that. A house without one hands its name on the Wi-Fi, and
   the phone takes a picture instead. */
type Here = Pick<Location, 'protocol' | 'host' | 'hostname'>
export function phoneOpens(address: string | null | undefined, here: Here = location): string {
  const home = here.hostname.endsWith('.local') || /^\d+\.\d+\.\d+\.\d+$/.test(here.hostname)
    ? `${here.protocol}//${here.host}` : 'http://hub.local'
  const own = address && /^https:\/\/[a-z0-9.-]+$/.test(address) ? address : ''
  return `${own || home}/?add=switch`
}
