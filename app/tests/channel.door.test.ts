// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The phone's end of the direct connection against the hub's real one: door/ (Go, Pion) with a stand-in for the
   house's door on Cloudflare and a stand-in brain, started by door/rig_test.go. WebRTC in Node is libdatachannel's
   (node-datachannel), so this checks the two ends speak the same messages, not how a browser behaves.

   It needs Go; CI's door job runs it (DOOR_INTEROP=1). */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Channel, Unreached } from '../src/channel'

const run = process.env.DOOR_INTEROP ? describe : describe.skip

run('the channel against door', () => {
  let rig: ChildProcess
  let api = '', fingerprint = ''
  let RTC: typeof RTCPeerConnection

  beforeAll(async () => {
    RTC = (await import('node-datachannel/polyfill')).RTCPeerConnection as unknown as typeof RTCPeerConnection
    // Built first and run by hand: `go test` doesn't pass its stdin on, and the rig lives until stdin closes.
    const bin = join(mkdtempSync(join(tmpdir(), 'door-rig-')), 'rig')
    execFileSync('go', ['test', '-c', '-o', bin, '.'], { cwd: resolve(__dirname, '../../door'), stdio: 'inherit' })
    rig = spawn(bin, ['-test.run', 'TestServeRigForTheApp', '-test.v'], {
      env: { ...process.env, DOOR_RIG: '1' }, stdio: ['pipe', 'pipe', 'inherit'],
    })
    await new Promise<void>((done, fail) => {
      let out = ''
      rig.stdout!.on('data', (b: Buffer) => {
        out += b
        const m = /RIG (\S+) (sha-256 \S+)/.exec(out)
        if (m) { api = m[1]; fingerprint = m[2]; done() }
      })
      rig.on('exit', code => fail(new Error(`the rig ended (${code}): ${out}`)))
    })
  }, 240_000)

  afterAll(() => { rig?.stdin?.end(); rig?.kill() })

  const channel = (over: Partial<ConstructorParameters<typeof Channel>[0]> = {}) =>
    new Channel({ house: 'maple', api, token: 'rig-pass', fingerprint, ...over }, { rtc: RTC })

  it('knocks with a real proof, checks the certificate, and carries a request', async () => {
    const c = channel()
    const r = await c.fetch('/home', { headers: { Authorization: 'Bearer rig-pass' } })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('application/json')
    expect(await r.json()).toEqual({ rooms: 3 })
    const up = await c.fetch('/upload', { method: 'POST', body: 'y'.repeat(100_000) })
    expect(await up.json()).toEqual({ got: 100_000 })
    const big = await c.fetch('/big')
    expect((await big.arrayBuffer()).byteLength).toBe(3 << 20)
    c.close()
  }, 60_000)

  it('pins the first certificate it is shown, and refuses another', async () => {
    const first = channel({ fingerprint: null })
    let pinned = ''
    first.onpinned = fp => { pinned = fp }
    await first.ready()
    expect(pinned).toBe(fingerprint)
    first.close()
    const fooled = channel({ fingerprint: 'sha-256 ' + 'AB:'.repeat(31) + 'AB' })
    await expect(fooled.ready()).rejects.toMatchObject({ why: 'impostor' })
  }, 60_000)

  it("is refused with a pass the house doesn't know", async () => {
    await expect(channel({ token: 'not-ours' }).ready()).rejects.toBeInstanceOf(Unreached)
  }, 30_000)

  it('streams events until the phone lets go', async () => {
    const c = channel()
    const r = await c.fetch('/events')
    const reader = r.body!.getReader()
    let text = ''
    while (!text.includes('data: 2')) text += new TextDecoder().decode((await reader.read()).value)
    await reader.cancel()
    expect(text.startsWith('data: 0\n\ndata: 1')).toBe(true)
    c.close()
  }, 60_000)

  it("opens the brain's websockets as a socket the panel already knows how to use", async () => {
    const c = channel()
    const ws = c.socket('/stream', ['hub', 'rig-pass'])
    ws.binaryType = 'arraybuffer'
    const got: unknown[] = []
    await new Promise<void>((done, fail) => {
      ws.onopen = () => { ws.send('hello'); ws.send(new Uint8Array([1, 2, 3])) }
      ws.onmessage = e => { got.push(e.data); if (got.length === 3) done() }
      ws.onerror = () => fail(new Error('socket'))
    })
    expect(ws.protocol).toBe('hub')
    expect(JSON.parse(got[0] as string)).toMatchObject({ origin: '' })
    expect(got[1]).toBe('echo:hello')
    expect([...new Uint8Array(got[2] as ArrayBuffer)]).toEqual([...new TextEncoder().encode('echo:'), 1, 2, 3])
    const closed = new Promise(done => { ws.onclose = done })
    ws.close()
    await closed
    expect(ws.readyState).toBe(3)
    c.close()
  }, 60_000)
})
