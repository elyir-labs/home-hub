/* Writes the screen for whichever board this is: the same house at 7:00 PM in every direction, so a
   difference between two boards is a difference in the look and nothing else. */
(() => {
  const b = document.body.dataset, dir = b.dir, shape = b.shape, board = b.board || 'home', kit = b.kit || (b.board === 'sheet' ? 'sheet' : '')
  const lvlInState = ['glass', 'midnight', 'porcelain', 'ember', 'lime', 'neon'].includes(kit)
  const depth = !!b.depth
  const P = {
    bulb: '<circle cx="12" cy="9.5" r="5"/><path d="M9.5 16h5M10.5 19h3"/>',
    fan: '<circle cx="12" cy="12" r="1.8"/><path d="M12 10.2C11 6 12.5 3.5 15 4.2s1.6 4-1.4 6.6M13.6 12.9c3.6 1.7 5.6 4 4 5.8s-4.3-.2-5.2-3.9M10.4 12.6c-3.9.4-6.6-1-6-3.3s4-2.2 6.3.4"/>',
    blind: '<rect x="4.5" y="4" width="15" height="16" rx="2"/><path d="M4.5 8.5h15M4.5 12.5h15"/>',
    thermo: '<path d="M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    moon: '<path d="M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z"/>',
    power: '<path d="M12 3.5v7.5M6.6 7.4a7.5 7.5 0 1 0 10.8 0"/>',
    home: '<path d="M4 11l8-6.5 8 6.5V20H4z"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    cam: '<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 11l5-3v8l-5-3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    menu: '<path d="M5 8h14M5 12h14M5 16h9"/>',
    chev: '<path d="M10 7l5 5-5 5"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.01"/>',
  }
  const ic = (n) => `<svg class="i" viewBox="0 0 24 24">${P[n]}</svg>`
  const pause = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><rect x="3.5" y="2.5" width="3" height="11" rx="1"/><rect x="9.5" y="2.5" width="3" height="11" rx="1"/></svg>'
  const cloud = (s = 1) => `<svg width="${200 * s}" height="${150 * s}" viewBox="0 0 200 150"><defs>
    <radialGradient id="m" cx=".4" cy=".35"><stop offset="0" stop-color="#fff6dc"/><stop offset="1" stop-color="#d8cfb6"/></radialGradient>
    <linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9dde8"/><stop offset="1" stop-color="#8f96a8"/></linearGradient></defs>
    <path d="M140 16a30 30 0 1 0 22 50A26 26 0 1 1 140 16z" fill="url(#m)" opacity=".92"/>
    <path d="M44 118a28 28 0 0 1 4-55.7A36 36 0 0 1 116 56a26 26 0 0 1 22 62z" fill="url(#c)"/></svg>`

  const people = `<div class="faces"><span class="face" style="background:#7a6248">J</span><span class="face away" style="background:#5c5a66">S</span><span class="face" style="background:#3f6a5c">A</span></div>`
  const remind = (btn = 'Set one') => `<div class="remind">${ic('lock')}<span><b>Set a passcode</b> so only your household can change things</span><span class="btn">${btn}</span></div>`
  const scenes = `<div class="scenes"><span class="scene">${ic('moon')}Bedtime</span><span class="scene">${ic('power')}Everything off</span></div>`

  /* what is on at 7:00 PM, from the mock house */
  const ON = [
    { n: 'Ceiling light', r: 'Living room', s: '', lvl: '35%', v: 35, i: 'bulb', on: true },
    { n: 'Floor lamp', r: 'Living room', s: '', lvl: '24%', v: 24, i: 'bulb', on: true },
    { n: 'Kitchen lights', r: 'Kitchen', s: '', lvl: '80%', v: 80, i: 'bulb', on: true },
    { n: 'Desk lamp', r: 'Office', s: '', lvl: 'On', v: 100, i: 'bulb', on: true },
    { n: 'Ceiling fan', r: 'Bedroom', s: '', lvl: 'Low', v: 40, i: 'fan', on: true },
    { n: 'Blinds', r: 'Living room', s: 'Open', lvl: '70%', v: 70, i: 'blind', on: false, pos: true },
  ]
  const stateOf = (d) => lvlInState ? `${d.r} · ${d.lvl}${d.pos ? ' open' : ''}` : `${d.r}${d.s ? ` · ${d.s}` : ''}`
  const small = (d, k = '') => `<div class="t small ${d.on ? 'on' : 'off'} k-${d.i} ${k}">
      <span class="chip">${ic(d.i)}</span>
      <span class="txt"><span class="name">${d.n}</span><span class="state">${stateOf(d)}</span></span>
      <span class="lvl">${d.lvl}</span>
      ${d.pos ? '' : `<span class="tg ${d.on ? 'on' : ''}"><i></i></span>`}
      ${dir === 'b' || kit ? `<span class="bar"><i style="width:${d.v}%"></i></span>` : ''}
    </div>`
  const limeWeather = (area) => `<div class="t win weather lime-wx" style="grid-area:${area}">
      <svg class="lw-blob" viewBox="0 0 328 330" preserveAspectRatio="none"><path d="M0 0H328V236C306 262 276 300 236 286C196 272 214 222 170 214C120 205 96 262 52 252C22 245 10 226 0 214Z"/></svg>
      <i class="bub" style="left:262px;top:350px;width:16px;height:16px"></i><i class="bub" style="left:296px;top:380px;width:9px;height:9px"></i><i class="bub" style="left:206px;top:44px;width:20px;height:20px"></i><i class="bub" style="left:240px;top:24px;width:8px;height:8px"></i>
      <div class="lw-ring"><svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="34" class="rt"/><circle cx="42" cy="42" r="34" class="ra" pathLength="100" stroke-dasharray="48 100" transform="rotate(-90 42 42)"/></svg><b>48%</b><small>Humid</small></div>
      <div class="lw-dial"><svg viewBox="0 0 220 220"><defs><mask id="lwm"><circle cx="110" cy="110" r="98" fill="none" stroke="#fff" stroke-width="12" pathLength="100" stroke-dasharray="34 100" transform="rotate(-90 110 110)"/></mask></defs>
          <circle cx="110" cy="110" r="98" class="dots"/><circle cx="110" cy="110" r="98" class="dots w" mask="url(#lwm)"/></svg>
        <div class="lw-in"><span class="lw-c">Partly cloudy</span><span class="lw-d">78°</span><span class="lw-c">Low 61° tonight</span></div></div>
      <div class="more">Sunrise 7:24 AM · Clear by midnight</div>
      <div class="hours"><span>8 PM<b>76°</b></span><span>9 PM<b>73°</b></span><span>10 PM<b>70°</b></span><span>11 PM<b>67°</b></span></div>
    </div>`
  const weather = (area) => kit === 'lime' ? limeWeather(area) : `<div class="t win weather" style="grid-area:${area}">
      <div class="art">${cloud()}</div>
      <div class="deg">78°</div><div class="cond">Partly cloudy</div><div class="more">Low 61° tonight · Sunrise 7:24 AM</div>
      <div class="hours"><span>8 PM<b>76°</b></span><span>9 PM<b>73°</b></span><span>10 PM<b>70°</b></span><span>11 PM<b>67°</b></span></div>
    </div>`
  const play = (area = '', ph = shape === 'phone') => `<div class="t win play" style="grid-area:${area}">
      <div class="art"></div>
      <div class="body"><div class="title">The Bear</div><div class="sub">Season 3, Episode 4${ph ? '' : ' · Disney+'}</div>
        <div class="ctl"><span class="pp">${pause}</span><span style="flex:1;display:flex;flex-direction:column;gap:8px"><span class="track"><i></i></span><span class="where">${ph ? 'Living room TV' : 'Living room TV · 38 min left'}</span></span></div></div>
    </div>`
  const cam = (area = '', ph = shape === 'phone') => `<div class="t win cam" style="grid-area:${area}">
      <div class="scene-art"></div><div class="door-shape"></div><span class="live">Live</span>
      <div class="label"><div class="name">Front door</div><div class="state">${ph ? 'Nobody there' : 'Nobody there · last ring 6:12 PM'}</div></div>
    </div>`
  const dial = `<svg class="dial" viewBox="0 0 120 120"><circle class="dt" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="75 100" transform="rotate(135 60 60)"/>
      <circle class="da" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="36 100" transform="rotate(135 60 60)"/><circle class="dk" cx="55.3" cy="10.2" r="6"/></svg>`
  const clim = (area = '') => `<div class="t win clim ${kit ? 'hasdial' : ''}" style="grid-area:${area}">
      ${kit ? dial : ''}<div class="lbl">${ic('thermo')}Inside</div>
      <div class="read"><span class="deg">71°</span></div>
      <div class="what"><b>Cooling</b>${shape === 'phone' || kit ? ' · 74° now' : ' to 71° · 74° now'}</div>
      <div class="pm"><span>−</span><span>+</span></div>
    </div>`

  const dock = () => `<div class="dock"><span class="orb"></span>
      <span class="tab on">${ic('home')}Your evening</span><span class="tab">${ic('grid')}Rooms</span><span class="tab">${ic('cam')}Cameras</span>
      <span class="sep"></span><span class="door">${ic('plus')}<i class="dot"></i></span><span class="door">${ic('menu')}</span></div>`
  const phDock = () => `<div class="ph-fade"></div><div class="ph-dock"><span class="orb"></span>
      <span class="tab on">${ic('home')}Your evening</span><span class="tab">${ic('grid')}Rooms</span><span class="tab">${ic('cam')}Cameras</span>
      <span class="sep"></span><span class="door">${ic('plus')}<i class="dot"></i></span><span class="door">${ic('menu')}</span></div>`

  const head = () => `<div class="head"><div class="clock">7:00<small>PM</small><span class="date">Thursday, December 3</span></div>
      <div class="who">Jordan and Alex are home ${people}</div></div>`

  function wallTiles() {
    const row2 = b.trying ? `<div class="row2" style="justify-content:flex-end">${scenes}</div><div class="trying">Trying <b style="font-weight:500">${b.trying}</b><span class="left">0:42</span><span class="keep">Keep it</span><span class="back">Go back</span></div>`
      : `<div class="row2">${remind()}${scenes}</div>`
    return `${head()}${row2}
      <div class="grid" style="grid-template-areas:'w p c a' 'w p c b' 'w d e x' 'w d f y'">
        ${weather('w')}${play('p')}${clim('c')}${cam('d')}
        ${['a', 'b', 'e', 'f', 'x', 'y'].map((a, n) => small(ON[[2, 3, 0, 1, 4, 5][n]]).replace('class="t small', `style="grid-area:${a}" class="t small`)).join('')}
      </div>${dock()}`
  }

  function phoneTiles() {
    return `<div class="ph"><div class="ph-top">${people}<span class="q">7:00 PM · 78° Partly cloudy</span></div>
      <div class="ph-hello">Good evening</div><div class="ph-sub">Lights are on in 4 rooms.</div>
      ${remind('Set')}${scenes}
      <div class="ph-grid">${play()}${clim()}${cam()}${ON.map((d) => small(d)).join('')}</div></div>${phDock()}`
  }

  const ROOMS = [
    { n: 'Living room', s: '<span class="w">Ceiling light, Floor lamp</span> · The Bear playing · 74°', on: true },
    { n: 'Kitchen', s: '<span class="w">Lights at 80%</span>', on: true },
    { n: 'Bedroom', s: '<span class="w">Ceiling fan</span> · Blinds closed · 70°', on: true },
    { n: 'Office', s: '<span class="w">Desk lamp</span>', on: true },
    { n: 'Bathroom', s: 'Off', on: false },
    { n: 'Garage', s: 'Off · Door closed', on: false },
  ]
  const rows = (list) => list.map((r) => `<div class="pc-row ${r.on ? '' : 'off'}"><div><div class="rn">${r.n}</div><div class="rs">${r.s}</div></div>
      <div class="go"><span class="sw ${r.on ? 'on' : ''}"></span></div></div>`).join('')
  const pcCards = () => `<div class="pc-now">
      <div class="pc-card" style="background:linear-gradient(160deg,#7a3a22,#4c2418 55%,#26140f)"><div class="label" style="background:linear-gradient(transparent,rgba(0,0,0,.55))"><div class="name">The Bear</div><div class="state">${shape === 'phone' ? 'Living room TV' : 'Living room TV · 38 min left'}</div></div><span class="pp">${pause}</span></div>
      <div class="pc-card t cam" style="padding:0"><div class="scene-art"></div><div class="door-shape"></div><span class="live">Live</span><div class="label"><div class="name">Front door</div><div class="state">${shape === 'phone' ? 'Nobody there' : 'Nobody there · last ring 6:12 PM'}</div></div></div>
    </div>`

  function wallPage() {
    return `<div class="head"><div class="clock">7:00<small>PM</small><span class="date">Thursday, December 3</span></div></div>
      <div class="pc-weather"><div><div class="deg">78°</div><div class="cond">Partly cloudy · Low 61°</div></div>${cloud(.42)}<span style="width:18px"></span>${people}</div>
      <div class="pc-remind">${ic('lock')}<span>Anyone on your Wi-Fi can change the house. <u>Set a passcode</u></span></div>
      <div class="pc-left"><div class="pc-hello">Good evening.</div>
        <div class="pc-say"><b>Jordan and Alex are home.</b> Lights are on in four rooms, The Bear is on in the living room, and it’s <b>cooling to 71°</b>.</div>
        ${pcCards()}</div>
      <div class="pc-right"><div class="pc-h">Rooms<span>4 of 6 on</span></div>${rows(ROOMS)}<div style="margin-top:22px">${scenes}</div></div>${dock()}`
  }
  function phonePage() {
    return `<div class="ph"><div class="ph-top">${people}<span class="q">7:00 PM · 78° Partly cloudy</span></div>
      <div class="pc-hello">Good evening.</div>
      <div class="pc-say"><b>Jordan and Alex are home.</b> Lights are on in four rooms, and it’s cooling to 71°.</div>
      <div class="pc-remind">${ic('lock')}<span><u>Set a passcode</u> so only your household can change things</span></div>
      ${pcCards()}<div class="pc-h">Rooms<span>4 of 6 on</span></div>${rows(ROOMS)}</div>${phDock()}`
  }

  /* ---------- the kits ---------- */
  const KIT = {
    a: { h: 'A · One glass', lede: 'Refine what is there. Every card is the same frosted glass; the warm lamp color is the only thing that says “on”.',
      rules: ['<b>One material.</b> Every card is the same glass, the same radius, the same edge. No card has a color of its own.',
        '<b>On is the lamp.</b> The icon fills warm and the level glows. Off is the same card, quiet.',
        '<b>Pictures only where there is a picture:</b> the film, the camera, the weather. Lights get an icon, not an illustration.'] },
    b: { h: 'B · Lit tiles', lede: 'What is on is lit. From across the room you can count the bright cards and know what the house is doing.',
      rules: ['<b>Lit means on.</b> A light, fan or plug that is on is a warm paper card with dark ink. Off is the glass.',
        '<b>The level is the foot.</b> A bar along the bottom of a lit card says how bright, how fast, how open.',
        '<b>Windows stay glass.</b> The film, the camera, the thermostat and the weather show a picture or a number, so they are never lit.'] },
    c: { h: 'C · Fewer boxes', lede: 'Home is a page you read, not a board of cards. A sentence says what is happening; rooms are a list with a switch each.',
      rules: ['<b>Say it, then show it.</b> One sentence in the serif says who is home and what is on. The cards follow it.',
        '<b>Cards are for pictures.</b> The film and the door are cards because they are pictures. Everything else is a line.',
        '<b>A room is a row with a switch.</b> Tap the switch for the room’s lights; tap the row to go in.'] },
  }
  const SHARED = ['<b>Nothing cut off.</b> Home ends flush on one screen; if there is more, a room holds it. No card is clipped at the edge, no sentence ends in “…”.',
    '<b>Quiet when all is well.</b> No “Connected” in the corner. The screen speaks only when something is wrong, and says it once.',
    '<b>One reminder, in one place.</b> The most important one sits under the clock; the rest wait on This house.',
    '<b>Sentence case everywhere.</b> No labels in small capitals, no maker names on a card, no version numbers on a headline.']

  function kitPage() {
    const k = KIT[dir]
    const five = dir === 'c'
      ? `<div class="states rows">${rows([
          { n: 'Ceiling light', s: '<span class="w">On, 100%</span>', on: true },
          { n: 'Floor lamp', s: '<span class="w">On, 24%</span>', on: true },
          { n: 'Desk lamp', s: 'Off', on: false },
          { n: 'Porch light', s: 'Not answering · since 4:10 PM', on: false },
          { n: 'Hallway switch', s: '<span style="color:var(--danger)">Needs a look · tap to see why</span>', on: false }])}</div>`
      : `<div class="states">
          ${stateTile({ n: 'Desk lamp', s: 'Off', v: 0, on: false }, 'off', 'Off')}
          ${stateTile({ n: 'Desk lamp', s: 'On', v: 100, on: true }, 'on', 'On')}
          ${stateTile({ n: 'Floor lamp', s: 'On, 24%', v: 24, on: true }, 'on', 'Dimmed')}
          ${stateTile({ n: 'Porch light', s: 'Not answering', v: 0, on: false }, 'off gone', 'Not answering')}
          ${stateTile({ n: 'Hallway', s: 'Needs a look', v: 0, on: false, i: 'alert' }, 'off ask', 'Needs a look')}
        </div>`
    return `<div class="kit"><div>
        <h1>${k.h}</h1><div class="lede">${k.lede}</div>
        <ol>${k.rules.map((r) => `<li>${r}</li>`).join('')}${SHARED.map((r) => `<li>${r}</li>`).join('')}</ol>
      </div><div>
        <div class="sec"><h2>A light, five ways</h2>${five}</div>
        <div class="sec"><h2>Words<span>one family, four sizes, sentence case</span></h2>
          <div class="type">
            <div><span style="font-size:${dir === 'c' ? '64px;font-family:var(--serif)' : '64px;font-weight:200;letter-spacing:-.04em'};line-height:1">${dir === 'c' ? 'Good evening.' : '71°'}</span><small>Display</small></div>
            <div><span style="font-size:28px;font-weight:500;letter-spacing:-.02em">Living room</span><small>Title</small></div>
            <div><span style="font-size:18px;font-weight:500">Ceiling light</span><small>Name</small></div>
            <div><span style="font-size:14px;color:var(--ink-2)">On, 35%</span><small>Detail</small></div>
          </div></div>
        <div class="sec"><h2>Color<span>these, and nothing a device brings with it</span></h2>
          <div class="swatches">
            <span class="sw8"><i style="background:${dir === 'b' ? 'linear-gradient(#f8efdf,#eedcbc)' : 'var(--lamp)'}"></i>${dir === 'b' ? 'Lit' : 'On'}</span>
            <span class="sw8"><i style="background:var(--cool)"></i>Cooling</span>
            <span class="sw8"><i style="background:var(--lamp-deep)"></i>Heating</span>
            <span class="sw8"><i style="background:var(--danger)"></i>Needs a look</span>
            <span class="sw8"><i style="background:rgba(24,27,36,.9)"></i>Glass</span>
            <span class="sw8"><i style="background:var(--ink)"></i>Ink</span>
          </div></div>
        <div class="sec"><h2>The same rules, on a settings page</h2>
          <div class="ba">
            <div><div class="k">Today, The hub</div><div class="was"><span class="caps">SOFTWARE</span>v0.3.0<br><span class="caps">NETWORK</span>On a cable. Your 11 bridges were given Upstairs. The hub can’t check that one from a cable, so it takes your word for it.</div></div>
            <div><div class="k">After</div><div class="now">Up to date<br><span>Checked this morning. Updates install when you say so.</span><br><br>Connected by cable<br><span>One light switch isn’t reaching the hub. <u>See which</u></span></div></div>
          </div></div>
      </div></div>`
  }
  function stateTile(d, cls, cap) {
    return `<div><div class="t ${cls}"><span class="chip">${ic(d.i || 'bulb')}</span><span class="name">${d.n}</span><span class="state">${d.s}</span>
      ${dir === 'b' && d.v ? `<span class="bar"><i style="width:${d.v}%"></i></span>` : ''}</div><div class="cap">${cap}</div></div>`
  }

  const KITS = [
    { id: 'sky', n: 'Sky', h: 'The evening sky behind it, and what’s on lights up.' },
    { id: 'glass', n: 'Glass', h: 'Frosted panes, bright and crisp.' },
    { id: 'clay', n: 'Clay', h: 'Soft, rounded and playful.' },
    { id: 'midnight', n: 'Midnight', h: 'Dark and quiet, with a violet glow.' },
    { id: 'porcelain', n: 'Porcelain', h: 'White and sculpted, with lit displays.' },
  ]
  const DEPTH = [
    { id: 'ember', n: 'Ember', h: 'Black, with an orange layer the house sits under.' },
    { id: 'lime', n: 'Lime', h: 'Dark gray, a splash of lime, the readings as dials.' },
    { id: 'neon', n: 'Neon', h: 'Dark glass with glowing edges. What’s on glows brightest.' },
  ]
  /* the layers a depth style lays behind the cards: shapes with edges and shadows, never content */
  function deco(k, where) {
    const ph = where === 'phone', col = where === 'col'
    if (k === 'ember') return `
      <svg class="dl em-top" viewBox="0 0 1440 220" preserveAspectRatio="none"><defs><linearGradient id="eo${where}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffa33a"/><stop offset="1" stop-color="#ef7410"/></linearGradient></defs>
        <path d="${ph || col ? 'M0 0H1440V200C1180 270 900 170 640 214S200 290 0 236Z' : 'M0 0H1440V150C1340 196 1250 118 1130 146S900 210 760 164 520 104 380 152 130 206 0 160Z'}" fill="url(#eo${where})"/></svg>
      ${col ? '' : `<svg class="dl em-low" viewBox="0 0 1440 300" preserveAspectRatio="none">
        <path d="M0 60C180 20 300 110 480 70S800 10 980 60 1280 124 1440 50V300H0Z" fill="#18181a"/>
        <path class="edge" d="M0 60C180 20 300 110 480 70S800 10 980 60 1280 124 1440 50"/>
        <path d="M0 170C200 130 360 214 560 166S900 108 1100 170 1340 214 1440 160V300H0Z" fill="#212124"/>
        <path class="edge" d="M0 170C200 130 360 214 560 166S900 108 1100 170 1340 214 1440 160"/></svg>`}`
    if (k === 'lime') return `
      <svg class="dl li-blob" viewBox="0 0 520 240" preserveAspectRatio="none"><path d="M520 0V196C488 238 430 168 372 186C312 204 300 132 240 120C172 106 166 52 104 40C62 32 44 12 34 0Z"/></svg>
      ${col ? '' : `<i class="bub dl" style="right:${ph ? 64 : 470}px;top:${ph ? 150 : 70}px;width:${ph ? 12 : 14}px;height:${ph ? 12 : 14}px"></i>
      <i class="bub dl" style="right:${ph ? 36 : 430}px;top:${ph ? 170 : 128}px;width:${ph ? 7 : 22}px;height:${ph ? 7 : 22}px"></i>
      <i class="bub dl" style="right:${ph ? 92 : 330}px;top:${ph ? 176 : 196}px;width:${ph ? 5 : 10}px;height:${ph ? 5 : 10}px"></i>`}`
    if (k === 'neon') return `<div class="dl ne-bloom a"></div><div class="dl ne-bloom b"></div>`
    return ''
  }
  function layers() {
    return `<div class="lyr-page"><div class="lyr-h"><h1>Ember, taken apart</h1><p>Three layers and the cards. Each layer is one shape with one shadow, drawn behind everything that can be touched.</p></div>
      <div class="lyr-stack">
        <div class="lyr" style="--z:0px"><svg viewBox="0 0 1440 900" preserveAspectRatio="none"><rect width="1440" height="900" fill="#0e0e0f"/>
          <path d="M0 660C180 620 300 710 480 670S800 610 980 660 1280 724 1440 650V900H0Z" fill="#18181a"/><path class="edge" d="M0 660C180 620 300 710 480 670S800 610 980 660 1280 724 1440 650"/>
          <path d="M0 770C200 730 360 814 560 766S900 708 1100 770 1340 814 1440 760V900H0Z" fill="#212124"/><path class="edge" d="M0 770C200 730 360 814 560 766S900 708 1100 770 1340 814 1440 760"/></svg></div>
        <div class="lyr cards" style="--z:80px">${[0, 1, 2, 3].map((c) => [0, 1].map((r) => `<i style="left:${((40 + c * 344) / 14.4).toFixed(2)}%;top:${((168 + r * 316) / 9).toFixed(2)}%"></i>`).join('')).join('')}</div>
        <div class="lyr" style="--z:160px"><svg viewBox="0 0 1440 900" preserveAspectRatio="none"><path d="M0 0H1440V150C1340 196 1250 118 1130 146S900 210 760 164 520 104 380 152 130 206 0 160Z" fill="#f2841c"/></svg></div>
      </div>
      <div class="lyr-k" style="top:224px">1 · The orange layer: the clock, who’s home, the reminder and the scenes sit on it. Its shadow falls on the cards.</div>
      <div class="lyr-k" style="top:404px">2 · The cards, exactly as in every other style. Nothing here knows about the layers.</div>
      <div class="lyr-k" style="top:584px">3 · The floor: two dark steps with a lit edge, seen in the gaps and around the bar.</div>
    </div>`
  }
  function sheet() {
    const lamp = (on, v) => small({ n: 'Floor lamp', r: 'Living room', s: on ? '' : 'Off', lvl: on ? `${v}%` : 'Off', v: on ? v : 0, i: 'bulb', on })
    const list = b.sheet === 'depth' ? DEPTH : KITS
    const ask = b.sheet === 'depth' ? `<div class="t small off ask"><span class="chip">${ic('alert')}</span><span class="txt"><span class="name">Hallway switch</span><span class="state">Needs a look</span></span></div>` : ''
    return `<div class="sheet5 ${b.sheet === 'depth' ? 'three' : ''}">${list.map((k) => `<div class="col" data-kit="${k.id}" style="background:var(--kbg)">
        ${b.sheet === 'depth' ? deco(k.id, 'col') : ''}
        <div class="kn">${k.n}</div><div class="kh">${k.h}</div>
        ${lamp(false, 0)}${lamp(true, 60)}${ask}
        <div class="row"><span class="tg"><i></i></span><span class="tg on"><i></i></span><span class="cap" style="margin-left:6px">Off · On</span></div>
        <div class="row"><span class="btn">Set one</span><span class="scene">${ic('moon')}Bedtime</span></div>
        ${clim()}
        <div class="row"><span class="tab on">${ic('home')}Your evening</span><span class="tab">${ic('grid')}Rooms</span></div>
      </div>`).join('')}</div>`
  }
  function picker() {
    const chosen = b.chosen || 'sky'
    return `${head()}<div class="pick"><span class="x"><svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></span>
      <h1>Style</h1><div class="lede">How this screen looks. Tap one to try it here for a minute before you keep it.</div>
      <div class="kits">${KITS.map((k) => `<div class="kc ${k.id === chosen ? 'on' : ''}">
          <div class="pv"><iframe src="Kit-${k.id[0].toUpperCase() + k.id.slice(1)}.dc.html" scrolling="no" style="transform:scale(var(--s))"></iframe></div>
          <div class="kn">${k.n}${k.id === chosen ? `<span class="tick"><svg class="i" viewBox="0 0 24 24" style="width:13px;height:13px;stroke-width:2.4"><path d="M5 12.5l4.5 4.5L19 7"/></svg></span>` : ''}</div>
          <div class="kh">${k.h}</div></div>`).join('')}</div>
      <div class="rows">
        <div class="pr"><div>Every screen in the house<div class="s">Phones and other wall screens use this style too, unless they pick their own.</div></div><div class="seg"><span class="on">Yes</span><span>Just this one</span></div></div>
        <div class="pr"><div>At night<div class="s">Light styles dim after sunset; the sky follows the hour on its own.</div></div><div class="seg"><span class="on">Dim</span><span>Stay as is</span></div></div>
      </div></div>${dock()}`
  }

  const screen = document.querySelector('.screen')
  const sky = '<div class="stars"></div><div class="hills"></div>'
  screen.innerHTML = sky + (depth && board === 'home' ? deco(kit, shape) : '') + (board === 'layers' ? layers() : board === 'sheet' ? sheet() : board === 'pick' ? picker() : board === 'kit' ? kitPage()
    : dir === 'c' ? (shape === 'phone' ? phonePage() : wallPage())
    : (shape === 'phone' ? phoneTiles() : wallTiles()))
})()
document.querySelectorAll('.pv').forEach((pv) => pv.style.setProperty('--s', pv.clientWidth / 1440))
