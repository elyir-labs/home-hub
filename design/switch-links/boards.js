/* The drawings for design/switch-links/: each board is the built Light switches sheet (design/switch-reach/) on the
   mock house, with that board's lines or list drawn into it, so every color, size and position is the panel's own.
   app/mock/switch-links-shots.mjs opens the sheet, runs draw(id) here, and keeps the picture. Which switches hear
   each other is made up for the mock house: no hub can say it yet. */
window.LINKS = {
  draw(id) {
    const css = document.createElement('style')
    css.textContent = STYLE
    document.head.append(css)
    BOARDS[id]?.()
  },
}

const STYLE = `
.sl-line { stroke: rgba(var(--wash-rgb), .3); stroke-width: 1.5; }
.sl-line.dim { stroke: rgba(var(--wash-rgb), .1); }
.sl-line.own { stroke: var(--lamp); stroke-width: 2.5; }
.sl-line.way { stroke: var(--ink); stroke-width: 2.5; }
.sl-line.wifi { stroke: var(--lamp); stroke-width: 2; stroke-dasharray: 2 6; stroke-linecap: round; }
.sl-hub { fill: rgb(22, 24, 30); stroke: var(--lamp); stroke-width: 1.5; }
.sr-map.sl-quiet .sr-dot:not(.sl-on) { opacity: .35; }
.sl-legend { list-style: none; margin: 0 0 18px; padding: 0; display: grid; gap: 9px; font-size: 14px; color: var(--ink-2); }
.sl-legend li { display: grid; grid-template-columns: 34px 1fr; gap: 10px; align-items: center; }
.sl-legend svg { display: block; }
.sl-tree { list-style: none; margin: 0; padding: 0; font-size: 15.5px; }
.sl-tree ul { list-style: none; margin: 0; padding: 0 0 0 30px; border-left: 1.5px solid rgba(var(--wash-rgb), .16); margin-left: 9px; }
.sl-tree li > div { display: grid; grid-template-columns: 18px 1fr auto; gap: 12px; align-items: center; padding: 9px 0; }
.sl-tree i { width: 10px; height: 10px; border-radius: 50%; background: var(--live); justify-self: center; }
.sl-tree i.slow { background: var(--lamp); }
.sl-tree i.none { background: none; border: 1.5px dashed var(--danger); }
.sl-tree i.box { width: 16px; height: 16px; border-radius: 5px; background: rgba(var(--lamp-rgb), .16); border: 1.5px solid var(--lamp); }
.sl-tree b { font-weight: 500; }
.sl-tree em { font-style: normal; color: var(--ink-2); }
.sl-tree small { font-size: 13px; color: var(--muted); }
.sl-tree small.slow { color: var(--lamp-text); }
.sl-tree small.none { color: var(--danger-text); }
.sl-cols { display: grid; grid-template-columns: 1fr 430px; gap: 40px; align-items: start; }
`

/* Who hears whom on the mock house. 0020 is the switch the bridge talks to. */
const HEARS = [['0020', '0021'], ['0020', '0022'], ['0020', '0023'], ['0020', '0024'], ['0021', '0023'], ['0021', '0025'],
  ['0022', '0025'], ['0022', '0026'], ['0023', '0026'], ['0024', '0027']]
const HUB = { x: 62, y: 492 }, BRIDGE = { x: 350, y: 270 }

const map = () => document.querySelector('.sr-map')
const at = (id) => { const c = map().querySelector(`.sr-dot[data-switch="${id}"] circle:not(.hit):not(.picked)`); return { x: +c.getAttribute('cx'), y: +c.getAttribute('cy') } }
const line = (a, b, cls = '') => `<line class="sl-line ${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`
function under(svg) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  g.innerHTML = svg
  map().insertBefore(g, map().querySelector('.hub'))
}
/* The part every direction keeps: the hub, its Wi-Fi to the bridge, and the bridge's own link to one switch. */
function chain(cls = 'own') {
  under(line(HUB, BRIDGE, 'wifi') + line(BRIDGE, at('0020'), cls))
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  g.innerHTML = `<rect class="sl-hub" x="${HUB.x - 13}" y="${HUB.y - 13}" width="26" height="26" rx="8"/>
    <text x="${HUB.x + 24}" y="${HUB.y + 5}">The hub</text><text x="186" y="372" class="sub">Wi‑Fi</text>`
  map().append(g)
}
const swatch = (cls) => `<svg width="34" height="10" viewBox="0 0 34 10"><line class="sl-line ${cls}" x1="1" y1="5" x2="33" y2="5"/></svg>`
const legend = (...rows) => `<ul class="sl-legend">${rows.map(([cls, text]) => `<li>${swatch(cls)}<span>${text}</span></li>`).join('')}</ul>`
const side = () => document.querySelector('.sr-side')
const how = (html) => { side().querySelector('.sr-how').outerHTML = html }

const BOARDS = {
  today() {},

  /* A: every line there is, all the time. */
  a() {
    under(HEARS.map(([a, b]) => line(at(a), at(b))).join(''))
    chain()
    how(legend(['wifi', 'The hub reaches the bridge over Wi‑Fi'], ['own', 'The bridge talks to this one switch'], ['', 'These two switches hear each other']) +
      '<p class="sr-how">A message can take any line, and takes several at once. No single line is its route.</p>')
  },

  /* B: the lines of one switch, when it is tapped, and one way its messages can get home. */
  b() {
    map().classList.add('sl-quiet')
    for (const id of ['0027', '0024', '0020']) map().querySelector(`.sr-dot[data-switch="${id}"]`).classList.add('sl-on')
    under(line(at('0027'), at('0024'), 'way') + line(at('0024'), at('0020'), 'way'))
    chain('way')
    side().querySelector('.sr-card').innerHTML = `<h3>Front door · Porch</h3>
      <p>It gets through, but not every time.</p>
      <dl><dt>Last answered</dt><dd>just now, on the third try</dd>
        <dt>Hears directly</dt><dd>Office · Ceiling, and no other switch</dd>
        <dt>A way to the hub</dt><dd>Office · Ceiling, then Living room · Ceiling, then the bridge</dd></dl>
      <p>Everything from this switch goes through Office · Ceiling. If that one loses power, this one drops out with it. A bridge nearer the front door would give it a second way.</p>`
    side().querySelector('.sr-key').remove()
  },
  'b-all'() {
    chain()
    how(legend(['wifi', 'The hub reaches the bridge over Wi‑Fi'], ['own', 'The bridge talks to this one switch']) +
      '<p class="sr-how">Tap a switch to see which switches it hears, and a way its messages get to the hub.</p>')
  },
  'b-phone'() {
    document.querySelector('.sr-groups').remove()
    side().querySelector('.sr-card').outerHTML = `<div class="sr-card"><h3>Front door · Porch</h3>
      <p>It gets through, but not every time.</p>
      <dl><dt>Last answered</dt><dd>just now, on the third try</dd>
        <dt>Hears directly</dt><dd>Office · Ceiling, and no other switch</dd>
        <dt>A way to the hub</dt><dd>Office · Ceiling, then Living room · Ceiling, then the bridge</dd></dl>
      <p>Everything from this switch goes through Office · Ceiling. If that one loses power, this one drops out with it. A bridge nearer the front door would give it a second way.</p></div>`
  },

  /* C: no rings. The house as a chain you read downward. */
  c() {
    const row = (name, light, word = 'Answering', cls = '') => `<div><i class="${cls}"></i><span><b>${name}</b>${light ? ` <em>· ${light}</em>` : ''}</span><small class="${cls}">${word}</small></div>`
    const say = side().querySelector('.sr-say').outerHTML, card = side().querySelector('.sr-card').outerHTML, foot = side().querySelector('.sr-foot').outerHTML
    document.querySelector('.sr-two').outerHTML = `<div class="sl-cols"><ul class="sl-tree">
      <li>${row('The hub', '', 'Wi‑Fi to the bridge', 'box')}<ul>
        <li>${row('The bridge', 'Living room', 'Talks to one switch', 'box')}<ul>
          <li>${row('Living room', 'Ceiling')}<ul>
            <li>${row('Kitchen', 'Counter')}<ul><li>${row('Bathroom', 'Ceiling')}</li></ul></li>
            <li>${row('Living room', 'Lamps')}<ul><li>${row('Bedroom', 'Ceiling')}</li></ul></li>
            <li>${row('Kitchen', 'Ceiling')}</li>
            <li>${row('Office', 'Ceiling')}<ul><li>${row('Front door', 'Porch', 'Not every time', 'slow')}</li></ul></li>
          </ul></li></ul></li></ul></li>
      <li>${row('Garage', 'Ceiling', 'No answer', 'none')}</li></ul>
      <div>${say}${card}<p class="sr-how">Each switch is under the nearest switch that hears it. Most hear more than one, so this is one way through, not the only one.</p>${foot}</div></div>`
  },
}
