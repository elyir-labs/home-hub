/* The drawings for design/switch-reach/: each board is the shipped panel on the mock house (NAMES=plain) on The hub,
   with that board's sheet drawn over it from the panel's own classes, so every color, size and radius is panel.css's.
   app/mock/switch-reach-shots.mjs opens the page, runs draw(id) here, and keeps the picture. */
window.REACH = {
  draw(id) {
    const css = document.createElement('style')
    css.textContent = STYLE
    document.head.append(css)
    BOARDS[id]?.()
  },
}

const STYLE = `
.sheet.sr { width: min(100%, 720px); }
.sheet.sr.sr-wide { width: min(100%, 1180px); }
.sr-say { display: flex; align-items: center; gap: 10px; margin: 0 0 18px; font-size: 17px; color: var(--ink); }
.sr-say i { width: 10px; height: 10px; border-radius: 50%; background: var(--lamp); flex: 0 0 auto; }
.sr-foot { display: flex; align-items: center; gap: 12px; margin-top: 20px; }
.sr-foot span { font-size: 13.5px; color: var(--muted); }

.sr-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 0 32px; }
.sr-list li { display: grid; grid-template-columns: 24px 1fr auto; gap: 12px; align-items: center; padding: 11px 0; border-bottom: 1px solid var(--edge); font-size: 15px; }
.sr-list b, .sr-groups b, .sr-week b { font-weight: 500; }
.sr-list em, .sr-groups em, .sr-week em { font-style: normal; color: var(--ink-2); }
.sr-list small { font-size: 13.5px; color: var(--ink-2); }
.sr-list .bridge-tick { font-size: 13px; font-weight: 600; }
.sr-list li.ok .bridge-tick { background: var(--live); border-color: var(--live); color: #0b2216; }
.sr-list li.slow .bridge-tick { border-color: var(--lamp); color: var(--lamp-text); }
.sr-list li.slow small { color: var(--lamp-text); }
.sr-list li.none .bridge-tick { border-color: var(--danger); color: var(--danger-text); }
.sr-list li.none small { color: var(--danger-text); }

.sr-two { display: grid; grid-template-columns: 700px 1fr; gap: 28px; align-items: start; }
.sr-map { display: block; width: 700px; height: 560px; }
.sr-map .ring { fill: none; stroke: rgba(var(--wash-rgb), .13); stroke-width: 1.5; }
.sr-map .ring.r1 { fill: rgba(var(--live-rgb), .05); }
.sr-map text { font-family: inherit; fill: var(--ink); font-size: 14px; font-weight: 500; }
.sr-map text.sub { fill: var(--ink-2); font-size: 12.5px; font-weight: 400; }
.sr-map .ok { fill: var(--live); }
.sr-map .slow { fill: var(--lamp); }
.sr-map .none { fill: rgb(22, 24, 30); stroke: var(--danger); stroke-width: 2; stroke-dasharray: 3 3; }
.sr-map .wait { fill: rgb(22, 24, 30); stroke: var(--muted); stroke-width: 1.5; }
.sr-map .picked { fill: none; stroke: var(--ink); stroke-width: 1.5; }
.sr-map .hub { fill: rgba(var(--lamp-rgb), .16); stroke: var(--lamp); stroke-width: 1.5; }
.sr-map .core { fill: var(--lamp); }
.sr-key { list-style: none; margin: 0 0 18px; padding: 0; display: grid; gap: 10px; }
.sr-key li { display: grid; grid-template-columns: 26px 1fr auto; gap: 10px; align-items: center; font-size: 14.5px; color: var(--ink-2); }
.sr-key li b { color: var(--ink); font-weight: 500; }
.sr-key svg { display: block; }
.sr-card { padding: 14px 16px; border-radius: var(--r-md); background: var(--surface); border: 1px solid var(--edge); margin-bottom: 14px; }
.sr-card.bad { border-color: rgba(var(--danger-rgb), .35); background: linear-gradient(rgba(var(--danger-rgb), .07), rgba(var(--danger-rgb), .07)), var(--surface); }
.sr-card.last { margin: 18px 0 0; }
.sr-card h3 { margin: 0 0 4px; font-size: 15.5px; font-weight: 500; }
.sr-card p { margin: 0; font-size: 13.5px; color: var(--ink-2); }
.sr-card p + p, .sr-card dl + p { margin-top: 8px; }
.sr-card dl { margin: 10px 0 0; display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; font-size: 13.5px; }
.sr-card dt { color: var(--muted); }
.sr-card dd { margin: 0; color: var(--ink); }
.sr-how { font-size: 13.5px; color: var(--muted); margin: 0; }

.sr-groups h3 { margin: 18px 0 2px; font-size: 12px; font-weight: 500; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); display: flex; align-items: center; gap: 8px; }
.sr-groups ul { list-style: none; margin: 0; padding: 0; }
.sr-groups li { display: grid; grid-template-columns: 12px 1fr auto; gap: 12px; align-items: center; padding: 11px 0; border-bottom: 1px solid var(--edge); font-size: 15px; }
.sr-groups li i { width: 10px; height: 10px; border-radius: 50%; background: var(--live); }
.sr-groups li.slow i { background: var(--lamp); }
.sr-groups li small { font-size: 13px; color: var(--ink-2); }
.sr-groups li.slow small { color: var(--lamp-text); }

.sr-week { display: grid; grid-template-columns: 190px 1fr 190px; gap: 9px 18px; align-items: center; font-size: 15px; }
.sr-week small { font-size: 13.5px; color: var(--ink-2); text-align: right; }
.sr-week small.slow { color: var(--lamp-text); }
.sr-week small.none { color: var(--danger-text); }
.sr-bars { display: grid; grid-template-columns: repeat(56, 1fr); gap: 2px; height: 22px; }
.sr-bars i { border-radius: 2px; background: rgba(var(--live-rgb), .6); }
.sr-bars i.miss { background: rgba(var(--danger-rgb), .75); }
.sr-bars i.some { background: rgba(var(--lamp-rgb), .8); }
.sr-days { display: grid; grid-template-columns: repeat(7, 1fr); font-size: 12px; color: var(--muted); }
`

const CLOSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
const TICK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'

function sheet(title, body, wide = false) {
  const back = document.createElement('div')
  back.className = 'sheet-back'
  back.innerHTML = `<div class="sheet sr${wide ? ' sr-wide' : ''}" role="dialog"><div class="sheet-head"><h2 class="display">${title}</h2>
    <button class="round sheet-close" aria-label="Close">${CLOSE}</button></div><div class="sheet-body">${body}</div></div>`
  document.querySelector('.shell, #app > *').append(back)
}

/* The mock house's nine switches. `step` is how many other switches pass a message on before the bridge hears it. */
const SWITCHES = [
  { room: 'Living room', light: 'Ceiling', step: 0, at: [-150, 'end'] },
  { room: 'Kitchen', light: 'Counter', step: 1, at: [-95, 'above'] },
  { room: 'Living room', light: 'Lamps', step: 1, at: [12, 'start'] },
  { room: 'Kitchen', light: 'Ceiling', step: 1, at: [95, 'below'] },
  { room: 'Office', light: 'Ceiling', step: 1, at: [168, 'end'] },
  { room: 'Bathroom', light: 'Ceiling', step: 2, at: [-52, 'start'] },
  { room: 'Bedroom', light: 'Ceiling', step: 2, at: [38, 'start'] },
  { room: 'Front door', light: 'Porch', step: 2, at: [197, 'end'], state: 'slow' },
  { room: 'Garage', light: 'Ceiling', step: null, state: 'none' },
]
const name = (s) => `<b>${s.room}</b> <em>· ${s.light}</em>`

function map(picked, waiting = []) {
  const cx = 350, cy = 270, R = [86, 158, 230]
  let out = R.slice().reverse().map((r, i) => `<circle class="ring r${3 - i}" cx="${cx}" cy="${cy}" r="${r}"/>`).join('')
  out += `<circle class="hub" cx="${cx}" cy="${cy}" r="26"/><circle class="core" cx="${cx}" cy="${cy}" r="7"/>
    <text x="${cx}" y="${cy + 46}" text-anchor="middle" class="sub">The bridge</text>`
  for (const s of SWITCHES) {
    let x, y, side
    if (s.step === null) { x = 640; y = 520; side = 'end' }
    else { const a = s.at[0] * Math.PI / 180; x = cx + R[s.step] * Math.cos(a); y = cy + R[s.step] * Math.sin(a); side = s.at[1] }
    const [tx, ty, anchor] = side === 'start' ? [x + 22, y - 2, 'start'] : side === 'end' ? [x - 22, y - 2, 'end']
      : side === 'above' ? [x, y - 32, 'middle'] : [x, y + 26, 'middle']
    if (picked === s.room) out += `<circle class="picked" cx="${x}" cy="${y}" r="15"/>`
    out += `<circle class="${waiting.includes(s.room + s.light) ? 'wait' : s.state ?? 'ok'}" cx="${x}" cy="${y}" r="8"/>
      <text x="${tx}" y="${ty}" text-anchor="${anchor}">${s.room}</text><text x="${tx}" y="${ty + 16}" text-anchor="${anchor}" class="sub">${s.light}</text>`
  }
  return `<svg class="sr-map" viewBox="0 0 700 560" aria-hidden="true">${out}</svg>`
}
const glyph = (n) => `<svg width="26" height="26" viewBox="0 0 26 26" fill="none">${[4, 8, 12].map((r, i) =>
  `<circle cx="13" cy="13" r="${r}" stroke="${i === n ? 'var(--ink)' : 'rgba(var(--wash-rgb), .22)'}" stroke-width="${i === n ? 2 : 1.2}"/>`).join('')}</svg>`
const KEY = `<ul class="sr-key">
  <li>${glyph(0)}<span><b>The bridge talks to it directly</b></span><span>1</span></li>
  <li>${glyph(1)}<span><b>One switch passes it on</b></span><span>4</span></li>
  <li>${glyph(2)}<span><b>Two switches pass it on</b></span><span>3</span></li></ul>`
const HOW = '<p class="sr-how">Switches pass messages along to each other, so one far from the bridge still reaches the hub. The nearer the middle, the fewer hands a message goes through.</p>'
const garage = (cls = '') => `<div class="sr-card bad ${cls}"><h3>Garage · Ceiling isn’t reaching the hub</h3>
  <p>No answer since Tuesday, 6:10 pm. It still works on the wall.</p>
  <p>It may have no power, or be too far from the other switches for them to pass its messages on. If its light works from the wall, a bridge nearer the garage would bring it in.</p></div>`

const BOARDS = {
  today() {},

  /* A: a check you run, and a list that answers. */
  a() {
    const row = (s, cls, mark, word) => `<li class="${cls}"><span class="bridge-tick">${mark}</span><span>${name(s)}</span><small>${word}</small></li>`
    const said = (s) => s.state === 'none' ? row(s, 'none', '!', 'No answer')
      : s.state === 'slow' ? row(s, 'slow', TICK, 'On the third try') : row(s, 'ok', TICK, 'Answered')
    sheet('Light switches', `
      <p class="sr-say"><i></i>8 of 9 switches answered just now.</p>
      <ul class="sr-list">${SWITCHES.map(said).join('')}</ul>
      ${garage('last')}
      <div class="sr-foot"><button class="button small">Check again</button><span>The hub asks each switch and waits for its answer. No light changes.</span></div>`)
  },

  /* B: the picture. The bridge in the middle, every switch as far out as the number of switches that pass it on. */
  b() {
    sheet('Light switches', `<div class="sr-two">${map()}<div>
      <p class="sr-say"><i></i>8 of 9 switches are reaching the hub.</p>
      ${garage()}${KEY}${HOW}
      <div class="sr-foot"><button class="button small">Check them now</button><span>Checked 4 minutes ago</span></div></div></div>`, true)
  },
  'b-checking'() {
    sheet('Light switches', `<div class="sr-two">${map(null, ['BathroomCeiling', 'BedroomCeiling', 'Front doorPorch', 'GarageCeiling'])}<div>
      <p class="sr-say"><span class="pulse-dot"></span>Asking each switch. 5 of 9 have answered.</p>
      ${KEY}${HOW}
      <div class="sr-foot"><button class="button small busy">Checking</button><span>No light changes.</span></div></div></div>`, true)
  },
  'b-one'() {
    sheet('Light switches', `<div class="sr-two">${map('Front door')}<div>
      <p class="sr-say"><i></i>8 of 9 switches are reaching the hub.</p>
      <div class="sr-card"><h3>Front door · Porch</h3>
        <p>It gets through, but not every time.</p>
        <dl><dt>Last answered</dt><dd>4 minutes ago, on the third try</dd>
          <dt>Reaches the hub</dt><dd>through two other switches</dd></dl>
        <p>It is at the edge of reach. Moving the bridge one room nearer the front door would steady it.</p></div>
      ${KEY}
      <div class="sr-foot"><button class="button small">Check this one</button><button class="button small ghost">Back to all</button></div></div></div>`, true)
  },
  'b-phone'() {
    const li = (s, word) => `<li class="${s.state ?? ''}"><i></i><span>${name(s)}</span><small>${word}</small></li>`
    const group = (n, title) => `<h3>${glyph(n)}${title}</h3><ul>${SWITCHES.filter((s) => s.step === n).map((s) =>
      li(s, s.state === 'slow' ? 'Not every time' : 'Answering')).join('')}</ul>`
    sheet('Light switches', `
      <p class="sr-say"><i></i>8 of 9 switches are reaching the hub.</p>
      ${garage()}
      <div class="sr-groups">${group(0, 'The bridge talks to it directly')}${group(1, 'One switch passes it on')}${group(2, 'Two switches pass it on')}</div>
      <div class="sr-foot"><button class="button small">Check them now</button><span>Checked 4 minutes ago</span></div>`)
  },

  /* C: no check to run. The hub asks every hour and keeps the week. */
  c() {
    const bars = (s, i) => Array.from({ length: 56 }, (_, n) => {
      if (s.state === 'none') return n >= 14 ? 'miss' : ''
      if (s.state === 'slow') return [5, 6, 13, 21, 22, 29, 37, 45, 46].includes(n) ? 'some' : ''
      return i === 6 && n === 30 ? 'some' : ''
    }).map((c) => `<i class="${c}"></i>`).join('')
    const word = (s, i) => s.state === 'none' ? '<small class="none">Nothing since Tuesday</small>'
      : s.state === 'slow' ? '<small class="slow">Missed 9, mostly at night</small>' : i === 6 ? '<small>Missed 1 on Thursday</small>' : '<small>Every time</small>'
    sheet('Light switches', `
      <p class="sr-say"><i></i>8 of 9 switches are reaching the hub.</p>
      <div class="sr-week"><span></span><div class="sr-days">${['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Today'].map((d) => `<span>${d}</span>`).join('')}</div><span></span>
        ${SWITCHES.map((s, i) => `<span>${name(s)}</span><div class="sr-bars">${bars(s, i)}</div>${word(s, i)}`).join('')}</div>
      ${garage('last')}
      <div class="sr-foot"><span>The hub asks every switch once an hour and keeps a week of answers. No light changes.</span></div>`, true)
  },
}
