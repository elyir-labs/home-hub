/* The drawings for design/adding-wait/: each board is the shipped panel on the mock house (NAMES=plain) at the wall's
   size, on Add › A switch on the wall with the switch being let in, and that board's middle drawn into the sheet, so
   every color, size and radius is panel.css's own. app/mock/adding-wait-shots.mjs opens the step, runs draw(id) here,
   and keeps the picture. */
window.WAITING = {
  draw(id) {
    const css = document.createElement('style')
    css.textContent = STYLE
    document.head.append(css)
    BOARDS[id]?.()
  },
}

const STYLE = `
.aw-steps { max-width: 560px; margin-top: 4px; }
.aw-steps li { align-items: start; }
.aw-steps li > span:last-child { display: grid; gap: 2px; padding-top: 2px; }
.aw-steps small { font-size: 13.5px; color: var(--ink-2); }
.aw-steps li.stopped { color: var(--ink); }
.aw-steps li.stopped .bridge-tick { border-color: var(--danger); color: var(--danger-text); font-size: 13px; font-weight: 600; }
.aw-steps li.stopped small { color: var(--danger-text); }
.aw-now { display: flex; align-items: center; gap: 10px; margin: 0 2px 18px; font-size: 15px; color: var(--ink); }
.aw-run i { margin-left: 34%; background: linear-gradient(90deg, transparent, var(--lamp) 35%, var(--lamp) 65%, transparent); }
`
const TICK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
const step = (state, text, sub = '') =>
  `<li class="${state}"><span class="bridge-tick">${state === 'done' ? TICK : state === 'live' ? '<span class="pulse-dot"></span>' : state === 'stopped' ? '!' : ''}</span><span>${text}${sub ? `<small>${sub}</small>` : ''}</span></li>`

const flow = () => document.querySelector('.adding .flow')
const title = (t) => { flow().querySelector('.flow-title').textContent = t }
const bar = () => flow().querySelector('.bridge-bar')
const line = () => [...flow().querySelectorAll('.sheet-status')].find((e) => e.offsetParent)   // the piece keeps a hidden one of its own
function steps(...rows) {
  bar().outerHTML = `<ul class="bridge-steps aw-steps">${rows.join('')}</ul>`
}
function buttons(...labels) {
  const row = flow().querySelector('.flow-actions')
  row.innerHTML = labels.map((l, i) => `<button class="button${i === labels.length - 1 ? ' ghost' : ''}">${l}</button>`).join('')
}

const BOARDS = {
  today() {},
  a() {
    bar().querySelector('i').style.width = '68%'
    line().outerHTML = '<p class="aw-now"><span class="pulse-dot"></span>It’s on the house. Setting it up to work its light…</p>'
  },
  b() {
    steps(step('done', 'Found your switch'), step('done', 'It joined the house'),
          step('live', 'Setting it up to work its light'), step('', 'Finding its light'))
  },
  'b-slow'() {
    steps(step('done', 'Found your switch'), step('done', 'It joined the house'),
          step('live', 'Setting it up to work its light', 'Taking longer than usual. It’s still working, and there’s nothing you need to do.'),
          step('', 'Finding its light'))
    line().textContent = 'Up to two minutes more. You can put your phone down.'
  },
  'b-stopped'() {
    title('It joined, but it isn’t set up yet.')
    steps(step('done', 'Found your switch'), step('done', 'It joined the house'),
          step('stopped', 'Setting it up to work its light', 'The switch stopped answering.'), step('', 'Finding its light'))
    line().textContent = 'Nothing is lost. Try again carries on from here; the switch doesn’t need to blink again.'
    buttons('Try again', 'Not now')
  },
  c() {
    bar().classList.add('aw-run')
    bar().querySelector('i').style.width = '30%'
    line().outerHTML = '<p class="aw-now">It’s on the house. Setting it up to work its light…</p><p class="sheet-status">This takes between twenty seconds and two minutes. You can put your phone down.</p>'
  },
}
