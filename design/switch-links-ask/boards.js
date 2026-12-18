/* The drawings for design/switch-links-ask/: each board is the built Light switches sheet on the mock house, with
   that board's way of starting the look drawn into it, so every color, size and position is the panel's own.
   app/mock/switch-links-ask-shots.mjs opens the sheet, runs draw(id) here, and keeps the picture. */
window.ASK = {
  draw(id) {
    const css = document.createElement('style')
    css.textContent = STYLE
    document.head.append(css)
    BOARDS[id]?.()
  },
}

const STYLE = `
.sa-foot { display: grid; gap: 12px; margin-top: 20px; }
.sa-foot div { display: flex; gap: 10px; align-items: center; }
.sa-foot span, .sa-note { font-size: 13.5px; color: var(--muted); }
.sa-note { margin: 14px 0 0; }
.sa-note u { text-decoration: none; color: var(--ink-2); border-bottom: 1px solid rgba(var(--wash-rgb), .3); }
.sa-ask { margin: 0 0 4px; }
.sa-ask .button { margin-top: 14px; }
.sa-bar { height: 4px; border-radius: 2px; background: rgba(var(--wash-rgb), .14); margin: 14px 0 12px; overflow: hidden; }
.sa-bar b { display: block; height: 100%; width: 33%; background: var(--lamp); border-radius: 2px; }
`

const side = () => document.querySelector('.sr-side')
const how = (html) => { side().querySelector('.sr-how').outerHTML = html }
const say = (text) => { side().querySelector('.sr-say').innerHTML = `<span class="pulse-dot"></span>${text}`; side().querySelector('.sr-say').className = 'sr-say busy' }
const foot = (html) => { side().querySelector('.sr-foot').outerHTML = html }

const BOARDS = {
  today() {},

  /* A: a second button beside Check them now. Tapping it starts. */
  a() {
    foot(`<div class="sa-foot"><div><button class="button small">Check them now</button><button class="button small ghost">See which hear each other</button></div>
      <span>Checking asks each switch. Seeing which hear each other takes about six minutes. No light changes.</span></div>`)
  },

  /* B: the sheet offers it once, in words, where the lines will be explained. */
  b() {
    how(`<div class="sr-card sa-ask"><h3>See what each switch talks through</h3>
      <p>The hub can ask each switch in turn to call out while the others listen. Then tapping a switch shows which switches it hears, and a way its messages get to the hub.</p>
      <p>It takes about six minutes for 9 switches. No light changes, and every switch works as usual.</p>
      <button class="button small">Find out</button></div>`)
  },
  'b-running'() {
    say('Asking each switch in turn. 3 of 9 done.')
    how(`<div class="sr-card sa-ask"><h3>Finding which switches hear each other</h3>
      <div class="sa-bar"><b></b></div>
      <p>About four minutes left. No light changes, and every switch works as usual. You can close this; it carries on.</p></div>`)
    side().querySelector('.sr-foot .button').disabled = true
  },
  'b-after'() {
    side().querySelector('.sr-foot').insertAdjacentHTML('afterend', '<p class="sa-note">Which switches hear each other was found 5 minutes ago. <u>Look again</u></p>')
  },

  /* C: nobody starts it. The hub looks at night, and says when it did. */
  c() {
    side().querySelector('.sr-foot').insertAdjacentHTML('afterend', '<p class="sa-note">The hub found which switches hear each other last night at 3:10. It looks again the night after a switch is added.</p>')
  },
  'c-first'() {
    how('<p class="sr-how">Switches pass messages along to each other, so one far from the bridge still reaches the hub. Tonight the hub will find which switches hear each other, and tomorrow tapping a switch will show it.</p>')
  },
}
