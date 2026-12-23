// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What the cameras saw, for the mock house (brain/hub/recording.py, design/camera-recording/, B with C's line). The
   moments are the board's: eight today on the three cameras, the newest a doorbell press eighteen minutes ago. Their
   pictures are drawn here, so no real house is on them, and this file runs in a browser too (src/try.ts); there is no
   clip, so the viewer shows the picture. RECORDING=0 is a hub that keeps nothing, which draws the Cameras tab as it
   was before, and so is the pretend house, which is a Hub, not a Hub Plus. */
const scene = (sky, ground, figure) => `<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'><defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${sky}'/><stop offset='1' stop-color='${ground}'/></linearGradient></defs><rect width='640' height='360' fill='url(#s)'/><rect y='250' width='640' height='110' fill='rgba(0,0,0,.28)'/>${figure}</svg>`
const PERSON = `<circle cx='330' cy='150' r='20' fill='rgba(20,22,26,.85)'/><rect x='308' y='172' width='44' height='92' rx='18' fill='rgba(20,22,26,.85)'/>`
const CAR = `<rect x='220' y='200' width='220' height='62' rx='22' fill='rgba(20,22,26,.85)'/><rect x='262' y='170' width='130' height='44' rx='16' fill='rgba(20,22,26,.85)'/>`
const DOG = `<rect x='300' y='230' width='70' height='26' rx='12' fill='rgba(20,22,26,.85)'/><circle cx='378' cy='226' r='13' fill='rgba(20,22,26,.85)'/>`
const SCENE = {
  f2: scene('#4a5a6e', '#1f2733', PERSON), g1: scene('#3d3732', '#16120f', CAR), y1: scene('#3f6343', '#152017', DOG) }

const TODAY = [
  ['f2', ['person'], 'Someone at the front door', 18, 24, { rang: true, new: true }],
  ['g1', ['car'], 'A car at the garage', 105, 41],
  ['y1', ['dog'], 'A dog in the backyard', 177, 72],
  ['f2', ['person'], 'Someone at the front door', 236, 16],
  ['g1', ['person', 'car'], 'Someone and a car at the garage', 280, 38],
  ['f2', ['person'], 'Someone at the front door', 318, 12],
  ['g1', ['car'], 'A car at the garage', 345, 20],
  ['f2', ['cat'], 'A cat at the front door', 372, 9],
]
const YESTERDAY = [
  ['y1', ['person'], 'Someone in the backyard', 20 * 60, 51],
  ['f2', ['person'], 'Someone at the front door', 22 * 60, 30],
]

export function momentsRoute(req, res, p, url, env) {
  if (!p.startsWith('/cameras/moments')) return false
  const on = (rec.on ?? env.RECORDING !== '0') && env.PRETEND !== '1' && !(rec.since && Date.now() - rec.since < 3000)
  const send = (body, type = 'application/json') => { res.writeHead(200, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body) }
  const now = Date.now() / 1000
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0)
  // Just after midnight the board's spacing would put the morning's moments on yesterday, so they close up, in order.
  const close = Math.max(0, Math.min(1, (now - midnight.getTime() / 1000 - 60) / (TODAY.at(-1)[3] * 60)))
  const all = [
    ...TODAY.map(([cam, labels, what, mins, seconds, more], i) => ({ cam, labels, what, at: now - mins * 60 * close, seconds, more, i })),
    ...YESTERDAY.map(([cam, labels, what, mins, seconds], i) => ({ cam, labels, what, at: midnight.getTime() / 1000 - mins * 60, seconds, i: 100 + i })),
  ]
  const moment = m => ({
    id: `${Math.floor(m.at)}.000000-mock${m.i}`, events: [`${Math.floor(m.at)}.000000-mock${m.i}`], camera: m.cam, labels: m.labels,
    what: m.what, at: m.at, seconds: m.seconds, when: '', kept: !!state.kept[m.i], new: !!m.more?.new && !state.seen[m.i],
    rang: !!m.more?.rang, going: false })
  const find = id => all.find(m => id.endsWith(`-mock${m.i}`))

  if (p === '/cameras/moments') {
    const day = ['today', 'yesterday', 'week'].includes(url.searchParams.get('day')) ? url.searchParams.get('day') : 'today'
    if (!on) return send({ on: false, day, moments: [], cameras: [] }), true
    const start = midnight.getTime() / 1000
    const pick = all.filter(m => day === 'today' ? m.at >= start : day === 'yesterday' ? m.at < start && m.at >= start - 86400 : true)
    return send({ on: true, day, moments: pick.sort((a, b) => b.at - a.at).map(moment), cameras: ['f2', 'g1', 'y1'] }), true
  }
  const [, id, what] = p.match(/^\/cameras\/moments\/([^/]+)\/(picture|clip|keep|seen)$/) || []
  const m = id && find(decodeURIComponent(id))
  if (!m) { res.writeHead(404); res.end(); return true }
  if (what === 'picture') return send(SCENE[m.cam], 'image/svg+xml'), true
  if (what === 'clip') { res.writeHead(404); res.end(); return true }
  let b = ''; req.on('data', c => (b += c)); req.on('end', () => {
    let v = {}; try { v = JSON.parse(b || '{}') } catch {}
    if (what === 'keep') { state.kept[m.i] = v.keep !== false; return send({ kept: state.kept[m.i] }) }
    state.seen[m.i] = true; send({ seen: true })
  })
  return true
}

const state = { kept: {}, seen: {} }

/* Turning recording on (brain/hub/recording.py, design/recording-on/, A). RECORDING=0 is a Hub Plus that isn't recording
   yet; REC_DRIVE says what is plugged in: none (the default), one (a SanDisk with room), two (that and one the hub can't write
   to) or old (only that one). RING=1 adds the Ring camera the offer can't record. Starting takes three seconds, as a real
   hub mounting a drive and starting its recorder does, and then the mock records. */
const SANDISK = { serial: 'SN1', model: 'SanDisk Extreme', bytes: 1000204886016, free: 931e9, writable: true, recording: false }
const OLD = { serial: 'SN2', model: 'Old drive', bytes: 500107862016, free: 0, writable: false, recording: false }
const rec = { on: null, days: 14, off: [], declined: false, since: 0, drive: null }
export function recordRoute(req, res, p, env) {
  if (!p.startsWith('/cameras/recording')) return false
  const send = (body, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (rec.on === null) rec.on = env.RECORDING !== '0'
  const can = env.PRETEND !== '1'
  const drives = ({ one: [SANDISK], two: [SANDISK, OLD], old: [OLD] })[env.REC_DRIVE] || []
  const cameras = [['f2', 'Doorbell', 'Front door'], ['g1', 'Garage View', 'Garage'], ['y1', 'Backyard cam', 'Backyard']]
    .map(([id, name, room]) => ({ id, name, room, can: true, maker: null, on: !rec.off.includes(id) }))
  if (env.RING === '1') cameras.push({ id: 'y5', name: 'Side gate', room: 'Backyard', can: false, maker: 'Ring', on: false })
  const busy = rec.since && Date.now() - rec.since < 3000
  const state = () => ({
    can, on: rec.on && !busy, plugged: rec.on, days: rec.days, offered: [7, 14, 30], cameras, declined: rec.declined, busy: !!busy, refused: null,
    drive: rec.on ? { ...(rec.drive || SANDISK), free: 912e9, recording: true } : null,
    drives: rec.on ? drives.filter(d => d.serial !== (rec.drive || SANDISK).serial) : drives })
  if (req.method === 'GET') return send(state()), true
  let b = ''; req.on('data', c => (b += c)); req.on('end', () => {
    let v = {}; try { v = JSON.parse(b || '{}') } catch {}
    if (p === '/cameras/recording/later') { rec.declined = true; return send({ declined: true }) }
    if (p === '/cameras/recording' && req.method === 'DELETE') { rec.on = false; return send(state()) }
    if (p === '/cameras/recording/clear') return send(state())
    if (p === '/cameras/recording/settings') {
      if (v.days) rec.days = v.days
      for (const [id, on] of Object.entries(v.cameras || {})) rec.off = on ? rec.off.filter(x => x !== id) : [...rec.off, id]
      return send(state())
    }
    const d = drives.find(x => x.serial === v.serial)
    if (!d) return send({ detail: 'That drive isn’t plugged into the hub now.' }, 409)
    if (!d.writable && !v.erase) return send({ detail: 'The hub can’t write to that drive as it is.' }, 409)
    Object.assign(rec, { on: true, days: v.days || 14, off: v.off || [], declined: false, since: Date.now(), drive: d })
    send({ ...state(), busy: true })
  })
  return true
}
