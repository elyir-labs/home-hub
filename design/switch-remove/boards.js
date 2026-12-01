/* The drawings for design/switch-remove/: each board is the built Light switches sheet on the mock house, given
   three switches the hub has never heard, with that board's way of taking one out drawn into it, so every color,
   size and position is the panel's own. app/mock/switch-remove-shots.mjs opens the sheet, runs draw(id) here,
   and keeps the picture. */
window.GONE = {
  draw(id) {
    const css = document.createElement('style')
    css.textContent = STYLE
    document.head.append(css)
    BOARDS[id]?.()
  },
}

const STYLE = `
.sx-act { display: flex; gap: 10px; align-items: center; margin-top: 16px; }
.sx-act span { font-size: 13.5px; color: var(--muted); }
.sx-done h3, .sx-done p { color: var(--muted); }
.sx-list { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 2px; }
.sx-list li { display: grid; grid-template-columns: 1fr auto; gap: 2px 14px; align-items: center; padding: 9px 0; border-top: 1px solid rgba(var(--wash-rgb), .1); }
.sx-list b { font-weight: 500; font-size: 15px; }
.sx-list small { grid-column: 1; font-size: 13px; color: var(--muted); }
.sx-list .button { grid-column: 2; grid-row: 1 / span 2; }
.sx-list li.gone b { color: var(--muted); }
.sx-all { margin-top: 18px; }
.sx-plan { margin-top: 12px; padding-top: 12px; border-top: 1px solid rgba(var(--wash-rgb), .1); }
`

const side = () => document.querySelector('.sr-side')
const card = () => side().querySelector('.sr-card')
const say = (text) => { side().querySelector('.sr-say').lastChild.textContent = text }
const NEVER = [['Kitchen · Under cabinet', 'Has never answered'], ['Dining room · Ceiling', 'Has never answered'], ['A switch', 'Has never answered']]

const BOARDS = {
  today() {},

  /* A: the card of a switch that isn't reaching the hub can take it out. One at a time, where the reason is read. */
  a() {
    card().insertAdjacentHTML('beforeend', `<p>If this switch is gone, or was added again under a new name, take it out. Its light leaves the kitchen and the hub stops waiting for it.</p>
      <div class="sx-act"><button class="button small">Remove it from the house</button><button class="button small ghost">Check this one</button></div>`)
  },
  'a-after'() {
    const c = card()
    c.className = 'sr-card sx-done'
    c.innerHTML = `<h3>Kitchen · Under cabinet was removed</h3><p>Just now. Its light is out of the kitchen, and the hub no longer waits for it.</p>
      <p>A switch still on the wall keeps working its light by hand. To use it from the hub, add it again.</p>
      <div class="sx-act"><button class="button small ghost">Put it back</button></div>`
    say('8 of 11 switches are reaching the hub.')
  },

  /* B: every switch that isn't answering in one list, each with since when, and one button for the ones the hub never heard. */
  b() {
    const c = card()
    c.className = 'sr-card bad'
    c.innerHTML = `<h3>4 switches aren’t reaching the hub</h3>
      <p>One that answered before may have lost power. One that never has is most likely gone, or was added again as another switch.</p>
      <ul class="sx-list">
        <li><b>Garage · Ceiling</b><small>No answer since Tuesday</small><button class="button small ghost">Remove</button></li>
        ${NEVER.map(([n, w]) => `<li><b>${n}</b><small>${w}</small><button class="button small ghost">Remove</button></li>`).join('')}
      </ul>
      <button class="button small sx-all">Remove the 3 that never answered</button>`
    side().querySelector('.sr-key')?.remove()
    side().querySelector('.sr-legend')?.remove()
  },
  'b-after'() {
    BOARDS.b()
    const c = card()
    c.querySelector('h3').textContent = '1 switch isn’t reaching the hub'
    c.querySelectorAll('.sx-list li').forEach((li, i) => {
      if (!i) return
      li.className = 'gone'
      li.querySelector('small').textContent = 'Removed just now'
      li.querySelector('.button').textContent = 'Put it back'
    })
    c.querySelector('.sx-all').remove()
    say('8 of 9 switches are reaching the hub.')
  },

  /* C: nobody is asked. The hub takes out a switch it has never heard after a week, and says so first. */
  c() {
    const c = card()
    c.querySelector('p').textContent = 'The hub has never heard it.'
    c.insertAdjacentHTML('beforeend', `<p class="sx-plan">The hub will take it out of the house on Sunday unless it answers before then. 2 more are the same.</p>
      <div class="sx-act"><button class="button small ghost">Keep them</button></div>`)
  },
}
