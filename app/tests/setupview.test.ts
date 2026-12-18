// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Setting up a hub from the phone beside it, screen by screen (design/app-setup/, A): found, the label typed, the
   house's Wi-Fi chosen and tried, and the hub home; a wrong label and a wrong password each said in place. The hub
   here is a pretend one speaking the real handshake, so the screens are pinned to the protocol, not to a mock of it. */
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, reactive } from 'vue'
import SetupView from '../houses/src/SetupView.vue'
import { Joiner, firstMessage, hex, keys, passwordScalar, pieces, sealing, sharedPoint, transcript, unhex,
  type Bridge, type Looking, type Sealing } from '../houses/src/nearby'
import { p256 } from '@noble/curves/p256'

const P = p256.ProjectivePoint
const M = P.fromHex('02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f')
const N = P.fromHex('03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49')
const enc = new TextEncoder(), dec = new TextDecoder()
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))

/** A hub on no network with the label K7Q2 M9XF, answering as brain/hub/nearby.py does. */
function pretendHub(opts: { router: 'on' | 'password' }) {
  const handlers: Record<string, ((d: any) => void)[]> = {}
  const fire = (e: string, d: any) => (handlers[e] ?? []).forEach(f => f(d))
  const joiner = new Joiner()
  let sealed: Sealing | null = null, cA: Uint8Array | null = null, ke: Uint8Array | null = null
  const joined: [string, string][] = []
  const say = async (m: unknown, seal = !!sealed) => {
    const data = seal ? await sealed!.seal(m) : enc.encode(JSON.stringify(m))
    pieces(data, 185).forEach(p => fire('houses:nearby-data', { id: 'h1', data: b64(p) }))
  }
  async function take(msg: Uint8Array) {
    if (sealed) {
      const m = await sealed.open(msg)
      if (m.t === 'scan') return say({ t: 'networks', list: [{ ssid: 'Bluebell', signal: 'strong', secure: true }, { ssid: 'Bluebell Guest', signal: 'ok', secure: true }], can_change: true })
      if (m.t === 'join') {
        joined.push([m.ssid, m.password])
        await say({ t: 'trying', ssid: m.ssid })
        setTimeout(() => say(opts.router === 'on' && m.password === 'right'
          ? { t: 'on', ssid: m.ssid, name: 'hub', ip: '192.168.1.20' } : { t: 'no-join', ssid: m.ssid, why: 'password' }), 5)
      }
      return
    }
    const m = JSON.parse(dec.decode(msg))
    if (m.t === 'hello') {
      const w = await passwordScalar('K7Q2M9XF'), y = 0xfeedn
      const pa = unhex(m.pA), pb = firstMessage(w, y, N)
      const k = await keys(transcript(enc.encode('elyir home'), enc.encode('elyir hub'), pa, pb, sharedPoint(w, y, pa, M), w))
      cA = k.ca; ke = k.ke
      return say({ t: 'pB', pB: hex(pb), cB: hex(k.cb), name: 'Elyir Hub 4F2A' }, false)
    }
    if (m.t === 'cA') {
      if (m.cA !== hex(cA!)) return say({ t: 'no', why: 'code' }, false)
      sealed = await sealing(ke!, 'hub')
      return say({ t: 'ready', name: 'Elyir Hub 4F2A' })
    }
  }
  const bridge: Bridge = {
    post(m) {
      if (m.type === 'nearby:connect') setTimeout(() => fire('houses:nearby-link', { id: 'h1', state: 'open', mtu: 185 }), 1)
      if (m.type === 'nearby:write') {
        const whole = joiner.add(Uint8Array.from(atob(m.data), c => c.charCodeAt(0)))
        if (whole) take(whole)
      }
      return true
    },
    on(e, f) { (handlers[e] ??= []).push(f as any); return () => { handlers[e] = handlers[e].filter(x => x !== f) } },
  }
  return { bridge, joined }
}

let root: HTMLElement, app: ReturnType<typeof createApp> | null = null
afterEach(() => { app?.unmount(); root?.remove(); app = null })

async function show(bridge: Bridge) {
  root = document.createElement('div'); document.body.append(root)
  const looking = reactive<Looking>({ found: [], denied: false, off: false, since: Date.now() })
  app = createApp(SetupView, { bridge, looking, hub: { id: 'h1', name: 'Hub 4F2A', via: 'bluetooth', rssi: -50 } })
  app.mount(root)
  await nextTick()
}
const text = () => root.textContent ?? ''
const button = (words: string) => [...root.querySelectorAll('button')].find(b => b.textContent?.includes(words))!
const until = async (words: string, ms = 3000) => {
  const end = Date.now() + ms
  while (!text().includes(words)) { if (Date.now() > end) throw new Error(`never said "${words}": ${text()}`); await new Promise(r => setTimeout(r, 10)) }
}
async function type(value: string, into = 'input') {
  const input = root.querySelector(into) as HTMLInputElement
  input.value = value; input.dispatchEvent(new Event('input')); await nextTick()
}

describe('setting up a hub from the phone beside it', () => {
  it('goes from the hub found to the hub on the house’s Wi-Fi', async () => {
    const hub = pretendHub({ router: 'on' })
    await show(hub.bridge)
    expect(text()).toContain('A new hub is here')
    expect(text()).toContain('Elyir Hub 4F2A, as on its label')
    button('Set it up').click()
    await until('Point at the code on the hub')
    button('Type the code under it instead').click(); await nextTick()
    await type('k7q2 m9xf')
    button('Carry on').click()
    await until('Which Wi‑Fi is yours?')
    await until('Bluebell Guest')
    button('Bluebell').click(); await nextTick()
    expect(text()).toContain('Bluebell’s password')
    await type('right')
    button('Join').click()
    await until('Your hub is on Bluebell')
    expect(hub.joined).toEqual([['Bluebell', 'right']])
  })

  it('says a wrong label in place, and asks the hub nothing', async () => {
    const hub = pretendHub({ router: 'on' })
    await show(hub.bridge)
    button('Set it up').click()
    await until('Type the code under it instead')
    button('Type the code under it instead').click(); await nextTick()
    await type('K7Q2 M9XE')
    button('Carry on').click()
    await until('That code isn’t this hub’s')
    expect(hub.joined).toEqual([])
  })

  it('says a wrong Wi-Fi password in the router’s words, and lets it be tried again', async () => {
    const hub = pretendHub({ router: 'password' })
    await show(hub.bridge)
    button('Set it up').click()
    await until('Type the code under it instead')
    button('Type the code under it instead').click(); await nextTick()
    await type('K7Q2M9XF')
    button('Carry on').click()
    await until('Bluebell Guest')
    button('Bluebell').click(); await nextTick()
    await type('wrong')
    button('Join').click()
    await until('Bluebell said no to that password')
    expect(button('Try again')).toBeTruthy()
  })
})
