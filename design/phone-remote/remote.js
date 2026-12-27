/* What a tap does on these boards. <i data-i="name"> draws the panel's own icon (app/src/Icon.vue). [data-key] is a
   remote's button: it lights and says what the TV was sent. A .pad reads a swipe as a move and a tap as OK, and its
   edges step once. [data-power] wakes the TV: everything marked data-when="off" gives way to data-when="on".
   [data-show] and [data-hide] open and close a part of the board by id. */
(function () {
  const P = {
    home: 'M3.5 11l8.5-7.5 8.5 7.5M5.5 9.5v10h13v-10', back: 'M14.5 5.5l-6.5 6.5 6.5 6.5', close: 'M6 6l12 12M18 6L6 18',
    keyboard: 'M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
    play: 'M8 5.5l10 6.5-10 6.5z', pause: 'M7.5 5h3.5v14H7.5zM13 5h3.5v14H13z', playpause: 'M4 5.5l8 6.5-8 6.5zM14 5h2.6v14H14zM18.4 5H21v14h-2.6z',
    next: 'M6 5.5l9 6.5-9 6.5zM17 5v14', prev: 'M18 5.5l-9 6.5 9 6.5zM7 5v14',
    power: 'M12 3.5v8.5M6.6 6.6a7.6 7.6 0 1 0 10.8 0', volume: 'M4 9.5v5h3.5l5 4v-13l-5 4zM16 9a4.5 4.5 0 0 1 0 6',
    mute: 'M4 9.5v5h3.5l5 4v-13l-5 4zM16.5 9.5l4 5M20.5 9.5l-4 5', plus: 'M12 5.5v13M5.5 12h13', minus: 'M5.5 12h13',
    sparkle: 'M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8zM5 17.5l.7 1.8 1.8.7-1.8.7L5 22.5l-.7-1.8-1.8-.7 1.8-.7z',
    edit: 'M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3zM13.5 8.5l2 2', search: 'M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15.5 15.5l5 5',
    rooms: 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z', menu: 'M4 7h16M4 12h16M4 17h10',
    camera: 'M4 8h3l2-2.5h6L17 8h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', chevron: 'M9 5l7 7-7 7',
    remote: 'M8.5 2.5h7A1.5 1.5 0 0 1 17 4v16a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 20V4a1.5 1.5 0 0 1 1.5-1.5zM12 9.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10 13h.01M14 13h.01M10 16.5h.01M14 16.5h.01',
    up: 'M6 15l6-6 6 6', grip: 'M9 12h6',
  }
  const FILLED = new Set(['play', 'pause', 'next', 'prev', 'playpause'])
  document.querySelectorAll('i[data-i]').forEach((el) => {
    const n = el.dataset.i, s = el.dataset.s || 22
    el.outerHTML = `<svg class="i${FILLED.has(n) ? ' f' : ''}" viewBox="0 0 24 24" style="width:${s}px;height:${s}px"><path d="${P[n] || ''}"/></svg>`
  })
  document.querySelectorAll('.dock:empty').forEach((d) => {
    const ic = (n) => `<svg class="i" viewBox="0 0 24 24"><path d="${P[n]}"/></svg>`
    d.innerHTML = `<div class="orb"></div><div class="sep"></div><div class="tab">${ic('home')}Your evening</div><div class="tab">${ic('rooms')}Rooms</div>
      <div class="tab">${ic('camera')}Cameras</div><div class="sep"></div><div class="rt">${ic('plus')}</div><div class="rt">${ic('menu')}</div>`
  })

  const shot = document.querySelector('.phone')
  const toast = document.createElement('div'); toast.className = 'toast'; shot.appendChild(toast)
  let tt
  const say = (s) => { toast.textContent = s; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 1800) }
  const flash = (el) => { el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 180) }

  const when = (v) => shot.querySelectorAll('[data-when]').forEach((el) => { el.style.display = el.dataset.when === v ? '' : 'none' })
  if (shot.querySelector('[data-when]')) when(shot.dataset.start || 'off')

  shot.addEventListener('click', (e) => {
    const k = e.target.closest('[data-key]'), pw = e.target.closest('[data-power]'), sh = e.target.closest('[data-show]'), hd = e.target.closest('[data-hide]')
    if (pw) { say(pw.dataset.power || 'Waking the Living room TV'); setTimeout(() => when('on'), 700); return }
    if (sh) { document.getElementById(sh.dataset.show).style.display = ''; return }
    if (hd) { document.getElementById(hd.dataset.hide).style.display = 'none'; return }
    if (k) { flash(k); say(k.dataset.key) }
  })

  shot.querySelectorAll('.pad').forEach((pad) => {
    const dot = document.createElement('div'); dot.className = 'dot'; pad.appendChild(dot)
    let x0, y0
    const at = (e) => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, r] }
    pad.addEventListener('pointerdown', (e) => { const [x, y] = at(e); x0 = x; y0 = y; dot.style.left = x + 'px'; dot.style.top = y + 'px'; dot.style.opacity = 1 })
    pad.addEventListener('pointermove', (e) => { if (x0 == null) return; const [x, y] = at(e); dot.style.left = x + 'px'; dot.style.top = y + 'px' })
    pad.addEventListener('pointerup', (e) => {
      const [x, y, r] = at(e), dx = x - x0, dy = y - y0; dot.style.opacity = 0
      if (Math.hypot(dx, dy) > 24) say(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'Right' : 'Left') : (dy > 0 ? 'Down' : 'Up'))
      else say(x < 48 ? 'Left, one step' : x > r.width - 48 ? 'Right, one step' : y < 48 ? 'Up, one step' : y > r.height - 70 ? 'Down, one step' : 'OK')
      x0 = null
    })
  })
})()
