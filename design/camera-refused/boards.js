/* The drawings for design/camera-refused/: each board is the shipped panel on the mock house (NAMES=plain, light,
   1:00 PM) at a phone's size, on Add › A switch on the wall with the camera refused, and that board's middle drawn
   into the sheet, so every color, size and radius is panel.css's own. app/mock/camera-refused-shots.mjs opens the
   step, runs draw(id) here, and keeps the picture. */
window.REFUSED = {
  draw(id) {
    const css = document.createElement('style')
    css.textContent = STYLE
    document.head.append(css)
    BOARDS[id]?.()
  },
}

const STYLE = `
.cr-card { display: grid; justify-items: center; text-align: center; gap: 6px; }
.cr-card .bridge-icon { margin-bottom: 6px; }
.cr-card .bridge-sub { line-height: 1.5; max-width: 30ch; }
.cr-card .button { margin-top: 12px; }
.cr-quiet { margin-top: 12px; font-size: 13px; line-height: 1.5; color: var(--muted); max-width: 32ch; }
.cr-quiet b { color: var(--lamp-text); font-weight: 500; }
.cr-missed { color: var(--danger); font-size: 13.5px; font-weight: 500; }
`

const svg = (d) => `<span class="bridge-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg></span>`
const CAMERA = '<path d="M4 8.5a2 2 0 0 1 2-2h1.6l1.2-1.8h6.4l1.2 1.8H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.6" r="3.2"/>'
const CAMERA_OFF = CAMERA + '<path d="M4 4l16 16"/>'
const SWITCH = '<rect x="7" y="3.5" width="10" height="17" rx="2.5"/><path d="M12 8v3.5"/><path d="M3.5 9.5v5M20.5 9.5v5"/>'

function middle(desc, card) {
  document.querySelector('.adding .flow-desc').innerHTML = desc
  const box = document.querySelector('.handoff')
  box.classList.add('cr-card')
  box.innerHTML = card
}
/* The shell's own row of buttons under the step: keep only the ones this board has. */
function acts(...keep) {
  const row = [...document.querySelectorAll('.adding button')].filter((b) => /No code on the back|Not now/.test(b.textContent))
  row.forEach((b) => { if (!keep.some((k) => b.textContent.includes(k))) b.remove() })
}

const CODE = 'A switch carries its code on its back &mdash; a little square of dots. The house needs to see that code'

const BOARDS = {
  today() {},
  a() {
    middle(`${CODE}, and this phone’s camera isn’t allowed to look.`,
      `${svg(CAMERA_OFF)}<div class="bridge-name">The camera is turned off for the house</div>
       <p class="bridge-sub">Allow it, then point the phone at the code.</p>
       <button class="button">Try the camera again</button>
       <p class="cr-quiet">If your phone doesn’t ask, turn the camera on for this app in the phone’s Settings, then come back.</p>`)
  },
  b() {
    middle('This phone’s camera isn’t allowed to look at the code on the switch. The switch can show which one it is instead.',
      `${svg(SWITCH)}<div class="bridge-name">Let the switch blink</div>
       <p class="bridge-sub">The house finds the switch waiting nearby and makes it blink. You say whether it is the one in front of you.</p>
       <button class="button">Find it by its blink</button>
       <p class="cr-quiet">Rather show its code? <b>Try the camera again</b></p>`)
    acts('Not now')
  },
  c() {
    middle(`${CODE}. A picture of it will do.`,
      `${svg(CAMERA)}<div class="bridge-name">Take a picture of the code</div>
       <p class="bridge-sub">Your phone’s camera opens. Get close, so the square of dots fills the picture.</p>
       <button class="button">Take a picture</button>
       <p class="cr-quiet">Or allow the camera here and <b>try it again</b></p>`)
  },
  'c-missed'() {
    middle(`${CODE}. A picture of it will do.`,
      `${svg(CAMERA)}<div class="cr-missed">No code could be read in that picture</div>
       <p class="bridge-sub">Try again closer and in brighter light, with the whole square of dots in the picture.</p>
       <button class="button">Take another picture</button>
       <p class="cr-quiet">Or allow the camera here and <b>try it again</b></p>`)
  },
}
