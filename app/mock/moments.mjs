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
  ['f2', ['person'], 'Somebody at the front door', 18, 24, { rang: true, new: true }],
  ['g1', ['car'], 'A car at the garage', 105, 41],
  ['y1', ['dog'], 'A dog in the backyard', 177, 72],
  ['f2', ['person'], 'Somebody at the front door', 236, 16],
  ['g1', ['person', 'car'], 'Somebody and a car at the garage', 280, 38],
  ['f2', ['person'], 'Somebody at the front door', 318, 12],
  ['g1', ['car'], 'A car at the garage', 345, 20],
  ['f2', ['cat'], 'A cat at the front door', 372, 9],
]
const YESTERDAY = [
  ['y1', ['person'], 'Somebody in the backyard', 20 * 60, 51],
  ['f2', ['person'], 'Somebody at the front door', 22 * 60, 30],
]

export function momentsRoute(req, res, p, url, env) {
  if (!p.startsWith('/cameras/moments')) return false
  const on = env.RECORDING !== '0' && env.PRETEND !== '1'
  const send = (body, type = 'application/json') => { res.writeHead(200, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body) }
  const now = Date.now() / 1000
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0)
  const all = [
    ...TODAY.map(([cam, labels, what, mins, seconds, more], i) => ({ cam, labels, what, at: now - mins * 60, seconds, more, i })),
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
