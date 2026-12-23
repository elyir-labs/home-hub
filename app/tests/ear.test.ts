// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Where a spoken sentence comes from.

   The first thing asserted here is the DEGRADATION, because it is what most panels run: where nothing
   can listen the orb answers no, and Say.vue falls back to the line it has always had. Then when the
   hub's ear is offered, and the preview, which move 6 is drawn against. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canListen, hubHears, listen } from '../src/ear'
import { door } from '../src/door'

const at = (search: string) => vi.stubGlobal('location', { ...window.location, search })
const heard: string[] = []
const listener = {
  heard: (said: string) => heard.push(said),
  ended: () => heard.push('(ended)'),
  failed: (why: string) => heard.push(`(failed) ${why}`),
}
const hooks = () => window as unknown as { __hear?: (s: string) => void; __ended?: () => void }

afterEach(() => {
  heard.length = 0
  hubHears(false)
  door.token = ''; door.lan = ''; door.base = ''
  delete hooks().__hear
  delete hooks().__ended
  vi.unstubAllGlobals()
})

describe('a house with nothing to listen with', () => {
  it('says so, so the tap can stay the way into the box', () => {
    at('')
    expect(canListen()).toBe(false)
    expect(listen(listener)).toBeNull()
  })

  it('leaves no hook on the window for anything to find', () => {
    at('')
    listen(listener)
    expect(hooks().__hear).toBeUndefined()
  })
})

describe('the preview, which is what move 6 is drawn against', () => {
  it('hears a whole sentence, once', () => {
    at('?listen=1')
    expect(canListen()).toBe(true)
    const ear = listen(listener)!
    expect(ear).not.toBeNull()
    hooks().__hear!('kitchen lights off')
    expect(heard).toEqual(['kitchen lights off'])
  })

  it('is done after that sentence: a turn of listening is one sentence long', () => {
    at('?listen=1')
    listen(listener)
    hooks().__hear!('kitchen lights off')
    expect(hooks().__hear).toBeUndefined()
    expect(heard).toEqual(['kitchen lights off'])
  })

  it('ends without one when the endpointer gives up', () => {
    at('?listen=1')
    listen(listener)
    hooks().__ended!()
    expect(heard).toEqual(['(ended)'])
  })

  it('says nothing back when the person stops it themselves', () => {
    /* a second tap is the stop, and the hand that did it has already taken the orb down -- an
       `ended` on top of that would be the panel telling somebody what they just did */
    at('?listen=1')
    const ear = listen(listener)!
    ear.stop()
    expect(heard).toEqual([])
    expect(hooks().__hear).toBeUndefined()
  })

  it('cannot be stopped twice into an answer', () => {
    at('?listen=1')
    const ear = listen(listener)!
    ear.stop()
    ear.stop()
    expect(heard).toEqual([])
  })
})

/* The browser's own recognizer, which is shape 1's engine and is behind `?listen=browser` because
   docs/voice.md will not have it shipped: a browser that recognizes in a cloud breaks *works with
   the internet down*. What is checked here is that it stays behind that flag, that it says WHY when
   it cannot listen rather than going quiet, and that a browser with no Web Speech API at all --
   which is the WebView on the wall, and the whole reason the wall's voice went to the hub -- is
   simply answered no. */
class FakeSpeech {
  static last: FakeSpeech | null = null
  lang = ''
  continuous = false
  interimResults = false
  maxAlternatives = 0
  started = false
  aborted = false
  stopped = false
  processLocally?: boolean
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeSpeech.last = this
  }
  start() {
    this.started = true
  }
  abort() {
    this.aborted = true
  }
  stop() {
    this.stopped = true
  }
}

/** Results pile up across an utterance, so a sentence is a LIST of them, not one. */
const said = (...parts: string[]) => ({
  results: Object.assign(
    parts.map((transcript) => ({ isFinal: true, 0: { transcript } })),
    { length: parts.length },
  ),
})

describe('a browser that can hear, behind the flag', () => {
  beforeEach(() => {
    FakeSpeech.last = null
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('SpeechRecognition', FakeSpeech)
  })
  afterEach(() => vi.useRealTimers())

  /** nobody has said anything for long enough that the house decides the sentence is over */
  const silence = () => vi.advanceTimersByTime(1600)

  it('stays behind the flag: a house without it is still a house that cannot listen', () => {
    at('')
    expect(canListen()).toBe(false)
    expect(listen(listener)).toBeNull()
  })

  it('starts listening, and hears a sentence', () => {
    at('?listen=browser')
    expect(canListen()).toBe(true)
    expect(listen(listener)).not.toBeNull()
    expect(FakeSpeech.last!.started).toBe(true)
    FakeSpeech.last!.onresult!(said('  kitchen lights off  '))
    expect(heard, 'it answered before the sentence was over').toEqual([])
    silence()
    expect(heard).toEqual(['kitchen lights off'])
    expect(FakeSpeech.last!.stopped, 'it was cut off rather than let finish').toBe(true)
  })

  it('does not end the sentence at the first breath', () => {
    /* the bug this was reported as: "set thermostat to seventy two degrees" came back as "set",
       because Chrome's own endpointer ends the turn at the first pause. The house waits instead. */
    at('?listen=browser')
    listen(listener)
    const r = FakeSpeech.last!
    r.onresult!(said('set'))
    vi.advanceTimersByTime(1000) // a breath, not the end of a sentence
    expect(heard, 'it gave up mid-sentence').toEqual([])
    r.onresult!(said('set', ' thermostat to seventy two degrees'))
    vi.advanceTimersByTime(1000)
    expect(heard).toEqual([])
    silence()
    expect(heard).toEqual(['set thermostat to seventy two degrees'])
  })

  it('waits for you to start, because a tap is not a promise to speak at once', () => {
    at('?listen=browser')
    listen(listener)
    vi.advanceTimersByTime(4000) // crossing the room, or thinking
    expect(heard, 'it gave up before anybody had said anything').toEqual([])
    FakeSpeech.last!.onresult!(said('good night'))
    silence()
    expect(heard).toEqual(['good night'])
  })

  it('does eventually stop listening to a room that never says anything', () => {
    at('?listen=browser')
    listen(listener)
    vi.advanceTimersByTime(6500)
    expect(heard).toEqual(['(ended)'])
  })

  it('shows the words as they arrive, so a long sentence keeps the house visibly listening', () => {
    at('?listen=browser')
    const sofar: string[] = []
    listen({ ...listener, hearing: (s: string) => sofar.push(s) })
    FakeSpeech.last!.onresult!(said('set thermostat'))
    FakeSpeech.last!.onresult!(said('set thermostat', ' to seventy two'))
    expect(sofar).toEqual(['set thermostat', 'set thermostat to seventy two'])
  })

  it('ignores a browser saying no-speech while the house is still waiting', () => {
    at('?listen=browser')
    listen(listener)
    FakeSpeech.last!.onerror!({ error: 'no-speech' })
    expect(heard, 'a quiet moment was treated as an answer').toEqual([])
    FakeSpeech.last!.onresult!(said('lock up'))
    silence()
    expect(heard).toEqual(['lock up'])
  })

  it('takes what there is when the browser gives up before the house does', () => {
    at('?listen=browser')
    listen(listener)
    FakeSpeech.last!.onresult!(said('good night'))
    FakeSpeech.last!.onend!()
    expect(heard).toEqual(['good night'])
  })

  it('says why in words a person can act on, rather than going quiet', () => {
    at('?listen=browser')
    listen(listener)
    FakeSpeech.last!.onerror!({ error: 'not-allowed' })
    expect(heard[0]).toMatch(/Allow the microphone/)
  })

  it('names the cloud when a recognizer goes looking for one', () => {
    /* the error docs/voice.md cares about most: it means the audio was leaving the house */
    at('?listen=browser')
    listen(listener)
    FakeSpeech.last!.onerror!({ error: 'network' })
    expect(heard[0]).toMatch(/sends speech over the internet/)
  })

  it('does not scold somebody for stopping it', () => {
    at('?listen=browser')
    listen(listener)
    FakeSpeech.last!.onerror!({ error: 'aborted' })
    expect(heard).toEqual(['(ended)'])
  })

  it('falls back once when there is no on-device model, and says the audio is leaving', () => {
    /* Chrome offers `processLocally` and then refuses it until the model has been fetched, which on
       a machine that has never used this API is every time. Without the second go the flag is
       useless on the machine most likely to be running it. */
    at('?listen=browser')
    listen(listener)
    const asked = FakeSpeech.last!
    expect(asked.processLocally).toBe(true)
    asked.onerror!({ error: 'language-not-supported' })
    expect(FakeSpeech.last, 'it did not try again').not.toBe(asked)
    expect(FakeSpeech.last!.started).toBe(true)
    expect(FakeSpeech.last!.processLocally).toBeUndefined()
    expect(heard, 'it gave up instead of falling back').toEqual([])
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/LEAVING THIS MACHINE/))
    FakeSpeech.last!.onresult!(said('lock up'))
    silence()
    expect(heard).toEqual(['lock up'])
  })

  it('will not fall back when the cloud has been refused outright', () => {
    at('?listen=browser-local')
    listen(listener)
    const asked = FakeSpeech.last!
    asked.onerror!({ error: 'language-not-supported' })
    expect(FakeSpeech.last, 'it went to the cloud anyway').toBe(asked)
    expect(heard[0]).toMatch(/no on-device model/)
  })

  it('answers no where there is no Web Speech API at all, which is the wall', () => {
    at('?listen=browser')
    vi.stubGlobal('SpeechRecognition', undefined)
    vi.stubGlobal('webkitSpeechRecognition', undefined)
    expect(canListen()).toBe(false)
    expect(listen(listener)).toBeNull()
  })
})

/* The hub's ear is offered only where all three hold: the hub has a speech model, this page may open
   a microphone, and the phone is in the house. Anywhere else the tap types, as it always has. */
describe("the hub's ear", () => {
  const microphone = (secure = true) => {
    vi.stubGlobal('isSecureContext', secure)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } })
    vi.stubGlobal('AudioContext', class {})
    vi.stubGlobal('AudioWorkletNode', class {})
  }

  it('listens on a screen with a microphone when the hub can hear', () => {
    at(''); microphone(); hubHears(true)
    expect(canListen()).toBe(true)
  })

  it('types when the hub has no speech model', () => {
    at(''); microphone()
    expect(canListen()).toBe(false)
  })

  it('types on a page the browser will not give a microphone to', () => {
    at(''); microphone(false); hubHears(true)
    expect(canListen()).toBe(false)
    expect(listen(listener)).toBeNull()
  })

  it('types away from home, and listens once the hub answers at home', () => {
    microphone(); hubHears(true)
    vi.stubGlobal('location', { ...window.location, search: '', protocol: 'https:', hostname: 'maple-court.elyir.app' })
    door.token = 't'; door.lan = '192-168-1-53.maple-court.home.elyir.app'
    expect(canListen()).toBe(false)
    door.base = `https://${door.lan}`
    expect(canListen()).toBe(true)
  })

  it('says so in plain words when the microphone is refused', async () => {
    at(''); microphone(); hubHears(true)
    ;(navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    expect(listen(listener)).not.toBeNull()
    await vi.waitFor(() => expect(heard).toEqual(['(failed) This screen is not allowed to use its microphone. Allow it and try again, or type instead.']))
  })
})

/* The words as they are said (design/listening/, C, step 3): the same sound goes to the hub a tenth of a second at a
   time while somebody talks, and the words that come back are only drawn. The sentence itself still goes whole to the
   hub when it ends, whatever happened to the live words. */
describe('the words as they are said', () => {
  type Sock = { url: string; sent: (ArrayBuffer | string)[]; readyState: number; onopen: (() => void) | null; onmessage: ((e: { data: string }) => void) | null; close(): void }
  let socks: Sock[]
  let tap: { port: { onmessage: ((e: { data: Float32Array }) => void) | null } }
  const words: string[] = []
  const talker = { ...listener, hearing: (s: string) => words.push(s) }

  beforeEach(() => {
    socks = []; words.length = 0
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop() {} }] }) } })
    vi.stubGlobal('AudioContext', class {
      sampleRate = 16000
      destination = {}
      audioWorklet = { addModule: async () => {} }
      createMediaStreamSource() { return { connect() {} } }
      close() { return Promise.resolve() }
    })
    vi.stubGlobal('AudioWorkletNode', class { port = { onmessage: null }; constructor() { tap = this as never } connect() {} })
    vi.stubGlobal('WebSocket', Object.assign(class {
      sent: (ArrayBuffer | string)[] = []; readyState = 0; onopen: (() => void) | null = null; onmessage = null; binaryType = ''
      constructor(public url: string) { socks.push(this as never) }
      send(m: ArrayBuffer | string) { this.sent.push(m) }
      close() { this.readyState = 3 }
    }, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ said: 'Kitchen lights off.' }), { headers: { 'Content-Type': 'application/json' } })))
    URL.createObjectURL = () => 'blob:tap'
    URL.revokeObjectURL = () => {}
    at('')
  })

  const frames = (n: number, loud: number) => { for (let i = 0; i < n; i++) tap.port.onmessage?.({ data: new Float32Array(320).map((_, k) => (k % 2 ? loud : -loud) + 0.001 * Math.sin(k)) }) }
  const started = () => vi.waitFor(() => expect(tap?.port.onmessage).toBeTruthy())

  it('sends the sound as it comes, draws the words that come back, and still hears the whole sentence', async () => {
    hubHears(true, true)
    listen(talker)
    await started()
    const ws = socks[0]
    expect(ws.url).toMatch(/\/say\/live$/)
    frames(10, 0.001)
    ws.readyState = 1; ws.onopen?.()
    frames(50, 0.3)
    const sound = ws.sent.filter((m) => m instanceof ArrayBuffer) as ArrayBuffer[]
    expect(sound.length).toBeGreaterThan(5)
    expect(sound[1].byteLength).toBe(1600 * 2)    // a tenth of a second at 16 kHz, 16-bit
    ws.onmessage?.({ data: JSON.stringify({ sofar: 'kitchen lights' }) })
    expect(words).toEqual(['kitchen lights'])
    frames(60, 0)
    expect(ws.sent.at(-1)).toBe('end')
    await vi.waitFor(() => expect(heard).toEqual(['Kitchen lights off.']))
    expect(ws.readyState).toBe(3)
    ws.onmessage?.({ data: JSON.stringify({ sofar: 'too late' }) })
    expect(words).toEqual(['kitchen lights'])
  })

  it('opens nothing on a hub that cannot show them, and the sentence is heard as before', async () => {
    hubHears(true)
    listen(talker)
    await started()
    frames(10, 0.001); frames(50, 0.3); frames(60, 0)
    await vi.waitFor(() => expect(heard).toEqual(['Kitchen lights off.']))
    expect(socks).toEqual([])
  })

  it('a hub that never answers on the live words still hears the sentence', async () => {
    hubHears(true, true)
    listen(talker)
    await started()
    frames(10, 0.001); frames(50, 0.3); frames(60, 0)
    await vi.waitFor(() => expect(heard).toEqual(['Kitchen lights off.']))
    expect(socks[0].sent).toEqual([])
    expect(words).toEqual([])
  })
})
