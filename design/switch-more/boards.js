/* The drawings for design/switch-more/: each board is the shipped panel on the mock house (NAMES=plain) at the wall's
   size, on a light that two switches work or on the step of setting a switch up where the other one is asked about,
   with that board's change drawn in, so every color, size and radius is panel.css's own.
   app/mock/switch-more-shots.mjs opens the screen, runs draw(id) here, and keeps the picture. */
window.MORE = {
  draw(id) {
    const css = document.createElement('style')
    css.textContent = STYLE
    document.head.append(css)
    BOARDS[id]?.()
  },
}

const STYLE = `
.sm-head { display: flex; align-items: baseline; justify-content: space-between; }
.sm-add { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 14.5px; letter-spacing: 0; text-transform: none; color: var(--ink-2);
  background: none; border: 0; padding: 0; text-decoration: underline; text-underline-offset: 4px; text-decoration-color: var(--edge); cursor: pointer; }
.sm-gap { margin-top: 22px; }
`
const PLUS = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
const SWITCH = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="3.5" width="10" height="17" rx="2.5"/><path d="M12 8v3.5"/></svg>'
const BULB = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-1 1.200-1 2H9.500c0-.8-.4-1.500-1-2z"/></svg>'

/* Where a third switch is asked for: on the list's own heading line, so the list costs the pane no more height. */
function addLink() {
  const head = document.querySelector('.pane-pair-head')
  head.classList.add('sm-head')
  head.innerHTML = `<span>${head.textContent}</span><button class="sm-add">${PLUS}Add another switch</button>`
}
const pick = (icon, text, sub) => `<button class="sw-pick"><span class="sw-pi">${icon}</span><span>${text}<small>${sub}</small></span></button>`

function third() {
  const rows = document.querySelectorAll('.pane-pair-row')
  const row = rows[rows.length - 1].cloneNode(true)
  row.querySelector('.pane-pair-name').textContent = 'By the back door'
  const saw = row.querySelector('.pane-pair-saw'); if (saw) { saw.textContent = 'Added just now'; saw.classList.remove('now') }
  rows[rows.length - 1].after(row)
}
function joined(count, said) {
  const flow = document.querySelector('.adding')
  const saids = flow.querySelectorAll('.sw-said b'); saids[saids.length - 1].textContent = said
  flow.querySelector('.sw-ask').textContent = `${count} switches work this light now.`
  const desc = [...flow.querySelectorAll('.flow-desc')].find((e) => e.offsetParent)
  desc.textContent = 'Try each one on your way past.'
  desc.insertAdjacentHTML('afterend', `<h3 class="sw-ask small sm-gap">Is there one more for this light?</h3><div class="sw-picks">
    ${pick(PLUS, 'Yes, there’s another', 'Add it now, from here')}
    ${pick('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>', 'No, that’s all of them', 'Next, what the light does when someone walks in')}</div>`)
  ;[...flow.querySelectorAll('.flow-actions button')].forEach((b) => { if (b.textContent.trim() === 'Next') b.remove() })
}

const BOARDS = {
  'today-light'() {},
  'today-setup'() {},
  'a-light'() {
    addLink()
  },
  'a-add'() {
    const flow = document.querySelector('.adding')
    flow.querySelector('.flow-title').textContent = 'Another switch for Kitchen lights'
    const desc = [...flow.querySelectorAll('.flow-desc')].find((e) => e.offsetParent)
    if (desc) desc.textContent = 'Go to the switch. Pull its small tab out, push it back in, then hold a finger flat on it until it blinks.'
  },
  'a-done'() {
    third()
    addLink()
  },
  'b-setup'() { joined('Two', 'the other end, just added') },
  'b-setup-3'() { joined('Three', 'two, just added') },
  'c-pick'() {
    const flow = document.querySelector('.adding')
    flow.querySelector('.sw-ask').textContent = 'Which light does it work?'
    const desc = [...flow.querySelectorAll('.flow-desc')].find((e) => e.offsetParent)
    desc.textContent = 'This switch has no light of its own, so it works one that another switch has.'
    flow.querySelectorAll('.sw-live, .sheet-status').forEach((e) => { if (e.offsetParent) e.remove() })
    flow.querySelector('.sw-picks').innerHTML =
      pick(BULB, 'Kitchen lights', 'Kitchen · two switches work it already') +
      pick(BULB, 'Stairway light', 'Hallway · one switch') +
      pick(BULB, 'Porch light', 'Outside · one switch') +
      pick(SWITCH, 'I’d rather press its switch', 'Go and press the switch that has the light')
    ;[...flow.querySelectorAll('.flow-actions button')].forEach((b) => { if (/Listen again/.test(b.textContent)) b.remove() })
  },
}
