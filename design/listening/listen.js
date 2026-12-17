// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* One turn of talking to the house, played on a loop so every board in this collection moves the same
 * way at the same moments: a tap, a pause before speaking, the sentence arriving word by word, the
 * quiet that ends it, the hub working it out, and the answer. Each board draws that turn its own way
 * through `Turn.start(draw)`.
 *
 * The timings are the panel's own: OPENING and QUIET from app/src/hearing.ts, and about 1.1 s for
 * the hub's speech model on the NUC (docs/voice.md, measured). The voice level is made up, shaped
 * like syllables, because a board cannot ask for a microphone inside the viewer.
 */
(() => {
  const TURNS = {
    lights: {
      label: 'Kitchen lights',
      words: [[800, 'turn'], [1150, 'turn the'], [1550, 'turn the kitchen'], [2000, 'turn the kitchen lights'], [2400, 'turn the kitchen lights of']],
      final: 'turn the kitchen lights off',
      syllables: [800, 1150, 1480, 1640, 2000, 2400],
      answer: { ok: true, did: 'Kitchen lights off.' },
    },
    missed: {
      label: "Didn't catch",
      words: [[900, 'dim the'], [1400, 'dim the den'], [1900, 'dim the den land']],
      final: 'dim the den land',
      syllables: [900, 1100, 1400, 1900, 2150],
      answer: { ok: false, did: "I didn't catch that." },
    },
  }
  /* When things happen, in ms from the tap. Speech ends at the last syllable; the panel then waits
     QUIET (900) before it calls the sentence over, and the hub takes about 1100 to give the words. */
  const TAP = 1000, END = 2650, QUIET = 900, HUB = 1100, HOLD = 4200, AFTER = 1600
  const T_THINK = END + QUIET, T_DONE = T_THINK + HUB, T_BACK = T_DONE + HOLD, LOOP = TAP + T_BACK + AFTER

  const STATES = ['rest', 'listening', 'thinking', 'done']
  let turn = TURNS.lights, hold = null, reduced = false, sound = false, t0 = performance.now(), last = -1
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)')
  reduced = reducedQuery.matches

  /* Where the turn is, from the time since the loop began. */
  function at(ms) {
    const s = ms - TAP
    if (s < 0) return { state: 'rest', since: ms }
    if (s < T_THINK) return { state: 'listening', since: s }
    if (s < T_DONE) return { state: 'thinking', since: s - T_THINK }
    if (s < T_BACK) return { state: 'done', since: s - T_DONE }
    return { state: 'rest', since: s - T_BACK, after: true }
  }
  const HOLDS = { listening: TAP + 1900, thinking: TAP + T_THINK + 500, done: TAP + T_DONE + 1500, typing: TAP + 1900 }

  function level(s, anim) {
    if (s < 0) return 0
    let v = 0
    for (const y of turn.syllables) v += Math.exp(-(((s - y) / 95) ** 2)) * (0.62 + 0.38 * Math.sin(y))
    const breath = s < turn.syllables[0] - 150 || s > END ? 0.04 : 0.12
    return Math.min(1, v + breath * (0.6 + 0.4 * Math.sin(anim / 90)))
  }
  function words(s) {
    if (s >= T_THINK) return { final: turn.final, tail: '' }
    let w = ''
    for (const [when, text] of turn.words) if (s >= when) w = text
    /* the last word stays soft until the sentence is over: the hub may still change it */
    const cut = w.lastIndexOf(' ')
    return { final: cut < 0 ? '' : w.slice(0, cut + 1), tail: cut < 0 ? w : w.slice(cut + 1) }
  }

  /* ---------- the tones ----------
     Three, each under a quarter of a second, made from sine and a soft attack so they sit under a
     conversation rather than over it. Nothing plays until the board is clicked: a browser will not
     let a page make a sound before that, which is the same rule the iPhone holds the panel to. */
  let ac = null
  function tone(notes) {
    if (!sound) return
    ac = ac || new AudioContext()
    const now = ac.currentTime
    notes.forEach(([f, at, len, g]) => {
      const o = ac.createOscillator(), v = ac.createGain(), o2 = ac.createOscillator(), v2 = ac.createGain()
      o.type = 'sine'; o.frequency.value = f
      o2.type = 'sine'; o2.frequency.value = f * 2; v2.gain.value = 0.18
      v.gain.setValueAtTime(0, now + at)
      v.gain.linearRampToValueAtTime(g, now + at + 0.012)
      v.gain.exponentialRampToValueAtTime(0.0001, now + at + len)
      o.connect(v); o2.connect(v2); v2.connect(v); v.connect(ac.destination)
      o.start(now + at); o2.start(now + at); o.stop(now + at + len + 0.05); o2.stop(now + at + len + 0.05)
    })
  }
  const TONES = {
    listening: [[659.25, 0, 0.16, 0.11], [987.77, 0.075, 0.22, 0.09]], // rising: go ahead
    thinking: [[1174.66, 0, 0.18, 0.07]],                             // one soft tick: got it
    missed: [[783.99, 0, 0.16, 0.09], [523.25, 0.09, 0.24, 0.08]],    // falling: say it again
  }

  /* ---------- the waveform, for the boards that draw one ---------- */
  const PALETTE = ['#8b7bff', '#57e0d0', '#ff8fc4', '#ffc98a']
  function wave(ctx, w, h, f, o = {}) {
    const mid = h / 2, light = !!o.light
    ctx.clearRect(0, 0, w, h)
    let lv = f.level, amp
    if (f.state === 'listening') amp = 0.1 + lv * 0.9
    else if (f.state === 'thinking') amp = 0.12
    else if (f.state === 'done') amp = Math.max(0, 0.12 * (1 - f.since / 500))
    else amp = 0
    if (f.reduced) amp = 0
    const height = (o.height ?? 0.42) * h
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter'
    PALETTE.forEach((c, i) => {
      const freq = (o.freq ?? 1) * [1.6, 2.3, 1.15, 2.9][i] * Math.PI * 2 / w
      const speed = [0.0021, -0.0017, 0.0013, -0.0025][i] * (f.state === 'thinking' ? 2.2 : 1)
      const a = height * amp * [1, 0.78, 0.9, 0.62][i]
      ctx.beginPath()
      for (let x = 0; x <= w; x += 4) {
        const env = Math.pow(Math.sin(Math.PI * x / w), o.taper ?? 2.2)
        const y = mid + a * env * Math.sin(x * freq + f.anim * speed + i * 1.7)
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
      }
      for (let x = w; x >= 0; x -= 4) {
        const env = Math.pow(Math.sin(Math.PI * x / w), o.taper ?? 2.2)
        const y = mid - a * env * 0.35 * Math.sin(x * freq * 0.8 + f.anim * speed * 1.3 + i)
        ctx.lineTo(x, y)
      }
      ctx.closePath()
      const g = ctx.createLinearGradient(0, mid - height, 0, mid + height)
      const al = light ? 0.42 : 0.55
      g.addColorStop(0, hexA(c, 0)); g.addColorStop(0.5, hexA(c, al)); g.addColorStop(1, hexA(c, 0))
      ctx.fillStyle = g; ctx.fill()
    })
    /* the line the wave rests on, which is what is left at rest and under reduced motion */
    const on = f.state === 'listening' || f.state === 'thinking' || (f.state === 'done' && f.since < 600)
    if (on || o.always) {
      const fade = f.state === 'done' ? Math.max(0, 1 - f.since / 600) : 1
      const lg = ctx.createLinearGradient(0, 0, w, 0)
      PALETTE.forEach((c, i) => lg.addColorStop(i / 3, hexA(c, (f.reduced ? 0.35 + 0.65 * f.level : 0.85) * fade)))
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = lg
      const th = o.line ?? 2
      ctx.fillRect(w * 0.04, mid - th / 2, w * 0.92, th)
      /* working it out: one light moving along the line, and only then */
      if (f.state === 'thinking' && !f.reduced) {
        const p = ((f.anim % 1100) / 1100) * 1.3 - 0.15
        const rg = ctx.createRadialGradient(p * w, mid, 0, p * w, mid, w * 0.12)
        rg.addColorStop(0, light ? 'rgba(90,70,200,.55)' : 'rgba(255,255,255,.9)'); rg.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.globalCompositeOperation = light ? 'source-over' : 'lighter'
        ctx.fillStyle = rg; ctx.fillRect(p * w - w * 0.12, mid - 18, w * 0.24, 36)
      }
      if (f.state === 'thinking' && f.reduced) {
        ctx.fillStyle = hexA('#ffffff', 0.25 + 0.2 * Math.round((f.anim % 1200) / 1200))
        ctx.fillRect(w * 0.04, mid - th / 2, w * 0.92, th)
      }
    }
    ctx.globalCompositeOperation = 'source-over'
  }
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16)
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
  }

  /* ---------- the controls on the board ---------- */
  function controls(root, extra, onChange) {
    const ctl = document.createElement('div')
    ctl.className = 'ctl'
    root.appendChild(ctl)
    const draw = () => {
      const chip = (label, on, go) => `<span class="${on ? 'on' : ''}" data-go="${go}">${label}</span>`
      ctl.innerHTML =
        `<b>Turn</b>` + Object.entries(TURNS).map(([k, v]) => chip(v.label, turn === v, 'turn:' + k)).join('') +
        `<b>Hold</b>` + chip('Play', !hold, 'hold:') + ['listening', 'thinking', 'done', ...extra].map((s) => chip(s[0].toUpperCase() + s.slice(1), hold === s, 'hold:' + s)).join('') +
        `<b>See</b>` + chip('Sound', sound, 'sound') + chip('Reduced motion', reduced, 'reduced')
    }
    ctl.addEventListener('click', (e) => {
      const go = e.target.dataset?.go
      if (!go) return
      if (go.startsWith('turn:')) { turn = TURNS[go.slice(5)]; t0 = performance.now(); hold = null }
      else if (go.startsWith('hold:')) { hold = go.slice(5) || null; if (!hold) t0 = performance.now() }
      else if (go === 'sound') { sound = !sound; ac = ac || new AudioContext(); ac.resume(); if (sound) tone(TONES.listening) }
      else if (go === 'reduced') reduced = !reduced
      last = -1
      draw(); onChange?.()
    })
    draw()
  }

  window.Turn = {
    wave,
    /* `extra` adds states a board has of its own, held like the others: C's Typing. */
    start(drawFrame, { root = document.querySelector('.screen'), extra = [] } = {}) {
      controls(root, extra)
      let prev = 'rest'
      const tick = (now) => {
        const anim = now
        const ms = hold ? HOLDS[hold] : (now - t0) % LOOP
        const where = at(ms)
        const s = ms - TAP
        const f = { ...where, anim, reduced, level: where.state === 'listening' ? level(hold ? 800 + ((anim % 1700)) : s, anim) : 0,
          words: where.state === 'listening' || where.state === 'thinking' || where.state === 'done'
            ? (hold === 'listening' || hold === 'typing' ? words(1900) : words(s)) : { final: '', tail: '' },
          heard: turn.final, answer: turn.answer, rested: !!where.after, typing: hold === 'typing' }
        if (f.state !== prev && !hold) {
          if (f.state === 'listening') tone(TONES.listening)
          if (f.state === 'thinking') tone(TONES.thinking)
          if (f.state === 'done' && !turn.answer.ok) tone(TONES.missed)
          prev = f.state
        }
        drawFrame(f)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
  }
})()
