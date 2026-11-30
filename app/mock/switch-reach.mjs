/* The mock house's nine wall switches and how each reaches the hub, in the brain's own shape and words
   (brain/hub/switch_reach.py), so design/switch-reach/ can be looked at without a bridge. A check takes four seconds
   and the switches answer one at a time. */
const HOUSE = [
  ['0020', 'Living room', 'Ceiling', 0, 'ok'], ['0021', 'Kitchen', 'Counter', 1, 'ok'], ['0022', 'Living room', 'Lamps', 1, 'ok'],
  ['0023', 'Kitchen', 'Ceiling', 1, 'ok'], ['0024', 'Office', 'Ceiling', 1, 'ok'], ['0025', 'Bathroom', 'Ceiling', 2, 'ok'],
  ['0026', 'Bedroom', 'Ceiling', 2, 'ok'], ['0027', 'Front door', 'Porch', 2, 'slow'], ['0028', 'Garage', 'Ceiling', null, 'none'],
]
/* Who hears whom (design/switch-links/). 0020 is the switch the bridge talks to; the front door hears only the office. */
const HEARS = [['0020', '0021'], ['0020', '0022'], ['0020', '0023'], ['0020', '0024'], ['0021', '0023'], ['0021', '0025'],
  ['0022', '0025'], ['0022', '0026'], ['0023', '0026'], ['0024', '0027']]
const WAY = { '0021': ['0020'], '0022': ['0020'], '0023': ['0020'], '0024': ['0020'], '0025': ['0021', '0020'], '0026': ['0022', '0020'], '0027': ['0024', '0020'] }
const hears = (id) => HEARS.filter((p) => p.includes(id)).map((p) => p.find((x) => x !== id)).sort()
const labelOf = (id) => { const h = HOUSE.find((r) => r[0] === id); return `${h[1]} · ${h[2]}` }
const STEPS = ['the bridge talks to it directly', 'through one other switch', 'through two other switches']
const CHECK_MS = 4000
let started = 0, checked = Date.now() - 4 * 60000

function card(room, name, step, state, id) {
  const label = `${room} · ${name}`, there = `the ${room.toLowerCase()}`
  if (state === 'waiting') return { title: label, rows: [], text: ['Asking it now.'] }
  if (state === 'none') return { title: `${label} isn’t reaching the hub`, bad: true, rows: [], text: ['No answer since Tuesday.',
    `It may have no power, or be too far from the other switches for them to pass its messages on. If its light works from the wall, a bridge nearer ${there} would bring it in.`] }
  const rows = [['Last answered', state === 'slow' ? 'just now, on the third try' : 'just now'], ['Reaches the hub', STEPS[step]]]
  const near = hears(id).map(labelOf), way = WAY[id] ?? []
  rows.push(['Hears directly', near.length === 1 ? `${near[0]}, and no other switch` : near.join(', ')])
  if (way.length) rows.push(['A way to the hub', [...way.map(labelOf), 'the bridge'].join(', then ')])
  const leans = near.length === 1 && way.length ? `Everything from this switch goes through ${near[0]}. If that one loses power, this one drops out with it. A bridge nearer ${there} would give it a second way.` : null
  return state === 'slow' ? { title: label, rows, text: ['It gets through, but not every time.'], after: leans ?? `It is at the edge of reach. A bridge nearer ${there} would steady it.` }
    : { title: label, rows, text: ['It is reaching the hub.'], ...(leans ? { after: leans } : {}) }
}

export function switchReach() {
  const since = Date.now() - started, checking = since < CHECK_MS
  if (started && !checking && checked < started) checked = started + CHECK_MS
  const done = checking ? Math.floor((since / CHECK_MS) * HOUSE.length) : HOUSE.length
  const switches = HOUSE.map(([id, room, name, step, state], i) => {
    const now = i >= done ? 'waiting' : state
    return { switch: id, room, name, state: now, step: now === 'none' ? null : step ?? null, hears: now === 'none' ? [] : hears(id), way: now === 'none' ? [] : WAY[id] ?? [], card: card(room, name, step, now, id) }
  })
  const mins = Math.round((Date.now() - checked) / 60000)
  return { can: true, checking, tone: checking ? 'busy' : 'look',
    say: checking ? `Asking each switch. ${done} of 9 have answered.` : '8 of 9 switches are reaching the hub.',
    checked: mins < 2 ? 'just now' : `${mins} minutes ago`, switches }
}
export function checkSwitches() { started = Date.now(); return switchReach() }
