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
const CHECK_MS = 4000, LINKS_MS = 6000
let started = 0, checked = Date.now() - 4 * 60000, looking = 0, found = Date.now() - 5 * 60000

function card(room, name, step, state, id) {
  const label = `${room} · ${name}`, there = `the ${room.toLowerCase()}`
  if (state === 'waiting') return { title: label, rows: [], text: ['Asking it now.'] }
  if (state === 'none') return { title: `${label} isn’t reaching the hub`, bad: true, rows: [], text: ['No answer since Tuesday.',
    `It may have no power, or be too far from the other switches for them to pass its messages on. If its light works from the wall, a bridge nearer ${there} would bring it in.`],
    remove: { button: 'Remove it from the house', text: `If this switch is gone, or was added again under a new name, take it out. Its light leaves ${there} and the hub stops waiting for it.` },
    removed: { title: `${label} was removed`, button: 'Put it back', text: [`Just now. Its light is out of ${there}, and the hub no longer waits for it.`,
      'A switch still on the wall keeps working its light by hand. To use it from the hub, add it again.'] } }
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
  const switches = HOUSE.filter(([id]) => !out.has(id)).map(([id, room, name, step, state], i) => {
    const now = i >= done ? 'waiting' : state
    return { switch: id, room, name, state: now, step: now === 'none' ? null : step ?? null, hears: now === 'none' ? [] : hears(id), way: now === 'none' ? [] : WAY[id] ?? [], card: card(room, name, step, now, id) }
  })
  const mins = Math.round((Date.now() - checked) / 60000)
  const part = looking ? (Date.now() - looking) / LINKS_MS : 1, round = Math.floor(part * 8)
  if (looking && part >= 1) { found = looking + LINKS_MS; looking = 0 }
  const was = Math.round((Date.now() - found) / 60000)
  const links = looking
    ? { running: { title: 'Finding which switches hear each other', part: Math.round(part * 100) / 100,
        text: `About ${['a minute', 'a minute', 'two minutes', 'three minutes', 'four minutes', 'five minutes'][Math.ceil((1 - part) * 5)]} left. No light changes, and every switch works as usual. You can close this; it carries on.` } }
    : { found: `Which switches hear each other was found ${was < 2 ? 'just now' : `${was} minutes ago`}.` }
  const silent = switches.filter((s) => s.state === 'none')
  const gone = { title: silent.length ? '1 switch isn’t reaching the hub' : 'All the rest are reaching the hub', remove: 'Remove', removed: 'Removed just now', back: 'Put it back', all: null,
    text: 'One that answered before may have lost power. One that never has is most likely gone, or was added again as another switch.',
    rows: silent.map((s) => ({ switch: s.switch, label: `${s.room} · ${s.name}`, since: 'No answer since Tuesday' })) }
  return { can: true, checking, links, gone, tone: checking || looking ? 'busy' : silent.length ? 'look' : 'ok',
    say: looking ? `Asking each switch in turn. ${round} of 8 done.` : checking ? `Asking each switch. ${done} of 9 have answered.` : silent.length ? '8 of 9 switches are reaching the hub.' : 'All 8 switches are reaching the hub.',
    checked: mins < 2 ? 'just now' : `${mins} minutes ago`, switches }
}
export function findSwitchLinks() { looking = Date.now(); return switchReach() }
const out = new Set()
export function removeSwitches(ids) { for (const id of ids) out.add(id); return switchReach() }
export function restoreSwitches(ids) { for (const id of ids) out.delete(id); return switchReach() }
/* The sheet before anybody has looked: no lines, and the offer in the brain's words. The boards and the e2e ask for it. */
export const OFFER = { title: 'See what each switch talks through', button: 'Find out', text: [
  'The hub can ask each switch in turn to call out while the others listen. Then tapping a switch shows which switches it hears, and a way its messages get to the hub.',
  'It takes about five minutes for 8 switches. No light changes, and every switch works as usual.'] }
export const neverLooked = (reach) => ({ ...reach, links: reach.links?.running ? reach.links : { offer: OFFER },
  switches: reach.switches.map((s) => ({ ...s, hears: [], way: [], card: { ...s.card, rows: s.card.rows.filter(([k]) => k !== 'Hears directly' && k !== 'A way to the hub'),
    ...(s.card.after?.startsWith('Everything') ? { after: 'It is at the edge of reach. A bridge nearer the front door would steady it.' } : {}) } })) })
export function checkSwitches() { started = Date.now(); return switchReach() }

/* The same house with three switches the hub has never heard, for design/switch-remove/ and its e2e: `gone` is the
   ids already taken out. */
const NEVER = [['0031', 'Kitchen', 'Under cabinet'], ['0032', 'Dining room', 'Ceiling'], ['0033', null, 'A switch']]
export function leftovers(reach, gone = new Set()) {
  const more = NEVER.filter(([id]) => !gone.has(id)).map(([id, room, name]) => {
    const label = room ? `${room} · ${name}` : name, there = room ? `the ${room.toLowerCase()}` : 'the house'
    return { switch: id, room, name, state: 'none', step: null, hears: [], way: [], card: { title: `${label} isn’t reaching the hub`, bad: true, rows: [],
      text: ['It has not answered.', 'It may have no power, or be too far from the other switches for them to pass its messages on. If its light works from the wall, a bridge nearer would bring it in.'],
      remove: { button: 'Remove it from the house', text: `If this switch is gone, or was added again under a new name, take it out. Its light leaves ${there} and the hub stops waiting for it.` },
      removed: { title: `${label} was removed`, button: 'Put it back', text: [`Just now. Its light is out of ${there}, and the hub no longer waits for it.`,
        'A switch still on the wall keeps working its light by hand. To use it from the hub, add it again.'] } } }
  })
  const rows = [...reach.gone.rows, ...more.map((s) => ({ switch: s.switch, label: s.room ? `${s.room} · ${s.name}` : s.name, since: 'Has never answered' }))]
  const n = reach.switches.length + more.length
  return { ...reach, switches: [...reach.switches.filter((s) => s.state !== 'none'), ...more, ...reach.switches.filter((s) => s.state === 'none')],
    say: `8 of ${n} switches are reaching the hub.`,
    gone: { ...reach.gone, rows, title: rows.length === 1 ? '1 switch isn’t reaching the hub' : `${rows.length} switches aren’t reaching the hub`,
      all: more.length > 1 ? { button: `Remove the ${more.length} that never answered`, switches: more.map((s) => s.switch) } : null } }
}
