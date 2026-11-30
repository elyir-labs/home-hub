# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Draws design/roofline-early/*.dc.html: `python3 design/roofline-early/draw.py design/roofline-early`.
The shared pane is one template so it stays the same on every board; each board brings its look card,
marks, flips and logic."""
import pathlib, sys

OUT = pathlib.Path(sys.argv[1])

HEAD = r'''<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@200;300;400;500;600&display=swap">
  <style>
    /* The Roofline's pane as it opens on a 1440x900 wall, in the values the shipped panel computes
       (app/src/panes/RoofPane.vue and panel.css, measured from the running mock at ?roofline=none and
       ?roofline=christmas, 7:40 PM, 28 November 2026). ink-2 and muted are what the pane resolves them to. */
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Plus Jakarta Sans", -apple-system, "SF Pro Text", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      --bg: #0c0d10; --surface: rgba(26,28,34,.68);
      --edge: rgba(255,255,255,.1); --edge-hi: rgba(255,255,255,.18);
      --ink: #f1eee8; --ink-2: oklch(.76 .006 269); --muted: oklch(.594 .01 269);
      --lamp-rgb: 233,184,114; --lamp: rgb(var(--lamp-rgb)); --lamp-ink: #2a1c07;
      --live-rgb: 116,198,157; --live: rgb(var(--live-rgb));
      --danger-rgb: 224,138,138; --danger: rgb(var(--danger-rgb));
      --tint-rgb: 255,120,90; --tint: rgb(var(--tint-rgb)); --tint-ink: oklch(.24 .06 33.9);
    }
    p { margin: 0; }
    .wall { position: relative; width: 1440px; height: 900px; overflow: hidden; background: var(--bg); color: var(--ink); font-size: 17px; line-height: 1.4; }
    .phone { position: relative; width: 390px; height: 844px; overflow: hidden; background: var(--bg); color: var(--ink); font-size: 17px; line-height: 1.4; }
    .dsp { font-weight: 400; letter-spacing: -.03em; }
    .lbl { font-size: 12.5px; letter-spacing: 1.5px; text-transform: uppercase; color: var(--muted); line-height: 17.5px; }
    .abs { position: absolute; }
    .round { display: grid; place-items: center; border-radius: 50%; background: var(--surface); border: 1px solid var(--edge-hi); color: var(--ink-2); }
    .ava { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; color: #f1eee8; border: 1.5px solid rgba(12,13,16,.9); margin-left: -6px; }

    /* the pane, risen from the bottom (.opened-panel) */
    .panel { position: absolute; left: 0; top: 225px; width: 1440px; height: 675px; border-radius: 34px 34px 0 0; overflow: hidden;
             background: linear-gradient(rgba(26,28,34,.8), rgba(16,17,21,.94));
             box-shadow: inset 0 1.4px 0 rgba(255,255,255,.5), 0 -18px 40px -14px rgba(9,10,16,.62);
             backdrop-filter: blur(30px) saturate(1.25); }
    .panel-glow { position: absolute; inset: 0; background: radial-gradient(38% 58% at 6% 4%, rgba(var(--tint-rgb),.10), transparent 70%); }
    .pane-close { position: absolute; left: 1366px; top: 260px; width: 44px; height: 44px; z-index: 6; }
    .room { position: absolute; left: 49px; top: 270px; font-size: 15px; color: var(--ink-2); line-height: 21px; }
    .name { position: absolute; left: 49px; top: 295px; margin: 0; font-size: 56px; font-weight: 400; letter-spacing: -1.68px; line-height: 58.24px; }
    .acts { position: absolute; left: 49px; top: 379px; display: flex; gap: 12px; }
    .ctl { width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,255,255,.08); color: var(--ink-2); }
    .ctl.primary { background: var(--tint); color: var(--tint-ink); }
    .big { position: absolute; left: 49px; top: 475px; font-size: 76px; font-weight: 250; letter-spacing: -3.04px; line-height: 76px; }
    .why { position: absolute; left: 49px; top: 566px; width: 480px; font-size: 16px; line-height: 23px; color: var(--ink-2); }

    /* the look and the evenings (.roof-card) */
    .rc { position: absolute; border-radius: 24px; border: 1px solid var(--edge); background: rgba(255,255,255,.05); padding: 20px 22px; display: flex; flex-direction: column; }
    .rc-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
    .rc-name { display: block; font-size: 19px; line-height: 26.6px; }
    .rc-when { flex: 0 0 auto; font-size: 14px; color: var(--muted); }
    .rc-words { margin-top: 2px; font-size: 15px; line-height: 21px; color: var(--ink-2); }
    .rc-sub { display: block; margin-top: 2px; font-size: 14px; line-height: 19.6px; color: var(--muted); }
    .rc-since { margin-top: 6px; font-size: 14px; line-height: 19.6px; color: var(--muted); }
    .rc-foot { margin-top: auto; padding-top: 14px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; }
    .chips { display: flex; gap: 8px; flex-wrap: wrap; }
    .chip { display: inline-flex; align-items: center; gap: 7px; height: 40px; padding: 0 15px; border-radius: 999px; font-size: 14.5px; line-height: 20.3px; white-space: nowrap;
            background: rgba(26,28,34,.68); border: 1px solid var(--edge); color: var(--ink); cursor: pointer; }
    .chip.on { background: #f1eee8; color: #0c0d10; border-color: transparent; font-weight: 500; }
    /* the one a finger just touched, drained: it says what it now is and when, and is the undo */
    .chip.drained { background: rgba(255,255,255,.035); border-style: dashed; border-color: rgba(255,255,255,.16); color: var(--ink-2); }
    .chip.drained u { text-decoration: none; color: var(--ink); border-bottom: 1px solid rgba(255,255,255,.3); }
    .say { padding: 0 0 2px; border-bottom: 1px solid rgba(255,255,255,.18); font-size: 14.5px; line-height: 20.3px; color: var(--ink-2); white-space: nowrap; }
    .link { color: var(--ink-2); border-bottom: 1px solid rgba(255,255,255,.18); padding-bottom: 1px; }
    /* two lights of the occasion, its own colors as the roof is asked for them */
    .swatch { position: relative; width: 14px; height: 12px; flex: 0 0 auto; }
    .swatch i { position: absolute; top: 2.5px; width: 7px; height: 7px; border-radius: 50%; }

    /* colors by hand: the roof's own eleven, as dots of the emitter color; a ring and its place in the look when in it */
    .sws { display: flex; gap: 7px; margin-top: 12px; }
    .sw { position: relative; width: 22px; height: 22px; border-radius: 50%; background: var(--c); box-shadow: inset 0 -2px 5px rgba(0,0,0,.25); cursor: pointer; flex: 0 0 auto; }
    .sw.on { box-shadow: 0 0 0 2px #1b1d23, 0 0 0 3.5px #f1eee8, 0 0 8px 1px var(--c); }
    .sw b { position: absolute; right: -5px; top: -7px; min-width: 13px; height: 13px; padding: 0 3px; border-radius: 7px; background: #f1eee8; color: #0c0d10; font-size: 9.5px; line-height: 13px; font-weight: 600; text-align: center; }
    .sw b.none { display: none; }

    /* the brightness bar along the top (.rig-col.roof-bar) */
    .bar { position: absolute; left: 643px; top: 298px; width: 748px; height: 72px; border-radius: 36px; overflow: hidden; background: rgba(255,255,255,.06); border: 1px solid var(--edge); }

    /* the roof, drawn across the floor (RoofPlate.vue) */
    .plate { position: absolute; left: 49px; width: 1342px; height: 320px; border-radius: 32px; border: 1px solid var(--edge); background: rgba(255,255,255,.035); }

    /* LEDs. Emitter colors, not screen colors (AGENTS.md section 4): roofline.py's LED, saturated. */
    .px { position: absolute; border-radius: 50%; background: var(--c1); box-shadow: 0 0 6px 1px var(--c1); }
    .px.off { background: rgba(255,255,255,.13); box-shadow: none; animation: none !important; }
    @keyframes ch2 { 0%, 49.9% { background: var(--c1); box-shadow: 0 0 6px 1px var(--c1); } 50%, 100% { background: var(--c2); box-shadow: 0 0 6px 1px var(--c2); } }
    @keyframes fl { 0%, 100% { opacity: 1; } 30% { opacity: .55; } 55% { opacity: .9; } 70% { opacity: .4; } }

    /* the command box, raised with its answer (.say.open, .say-look) */
    .sbox { position: absolute; left: 400px; top: 578px; width: 560px; height: 56px; border-radius: 999px; padding: 0 8px 0 6px; display: flex; align-items: center; gap: 12px;
            background: rgba(255,255,255,.04); box-shadow: inset 0 -46px 56px -48px rgba(14,15,20,.9), 0 28px 64px -26px rgba(9,10,16,.7), 0 2px 10px rgba(9,10,16,.3); backdrop-filter: blur(26px) saturate(1.7) brightness(1.06); border: 1px solid rgba(255,255,255,.12); z-index: 7; }
    .orb { width: 42px; height: 42px; border-radius: 50%; flex: 0 0 auto; background: radial-gradient(closest-side at 32% 30%, rgb(139,123,255), transparent 72%), radial-gradient(closest-side at 72% 34%, rgb(87,224,208), transparent 70%), radial-gradient(closest-side at 36% 72%, rgb(255,143,196), transparent 70%), rgb(23,19,61); box-shadow: inset 0 0 0 1.2px rgba(255,255,255,.34), 0 6px 18px -4px rgba(80,40,180,.6); }
    .go { margin-left: auto; height: 36px; padding: 8px 14px; border-radius: 999px; background: #f1eee8; color: #0c0d10; font-size: 14px; line-height: 19.6px; font-weight: 500; }
    .slook { position: absolute; left: 400px; top: 648px; width: 640px; border-radius: 28px; padding: 20px 22px; background: rgba(26,28,34,.68); border: 1px solid rgba(var(--lamp-rgb),.32); backdrop-filter: blur(26px); z-index: 7; }
    .slook-for { font-size: 12px; line-height: 16.8px; letter-spacing: 1.44px; text-transform: uppercase; color: #7f7d77; }
    .slook-words { margin-top: 15px; display: flex; align-items: center; gap: 8px; font-size: 22px; line-height: 30.8px; letter-spacing: -.22px; }
    .slook-word { padding: 4px 12px; border-radius: 12px; background: rgba(255,255,255,.08); }
    .slook-word.on { background: rgba(var(--lamp-rgb),.16); box-shadow: inset 0 0 0 1px rgba(var(--lamp-rgb),.5); color: var(--lamp); }
    .slook-note { margin-top: 12px; font-size: 13.5px; line-height: 20.25px; color: #b9b5ad; }
    .btn { display: inline-flex; align-items: center; height: 38px; padding: 8px 14px; border-radius: 999px; font-size: 14px; line-height: 19.6px; font-weight: 500; background: #f1eee8; color: #0c0d10; }
    .btn.ghost { background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.1); color: #f1eee8; }

    /* the room's own cards behind (C's first state), as the Backyard draws them */
    .tile { position: absolute; border-radius: 26px; border: 1px solid rgba(255,255,255,.14); background: linear-gradient(160deg, rgba(40,42,52,.7), rgba(20,21,27,.8)); }
    .tile-name { position: absolute; left: 22px; font-size: 19px; line-height: 24px; }
    .tile-sub { position: absolute; left: 22px; font-size: 15px; color: var(--ink-2); }

    /* the board's own controls -- not the panel: these flip what the drawing shows */
    .try { position: absolute; right: 48px; top: 176px; display: flex; align-items: center; gap: 6px; z-index: 9; }
    .try .lbl { margin: 0 6px 0 10px; font-size: 11.5px; }
    .flip { font-size: 12.5px; padding: 5px 11px; border-radius: 999px; border: 1px dashed rgba(255,255,255,.22); color: var(--ink-2); cursor: pointer; white-space: nowrap; background: rgba(12,13,16,.6); }
    .flip.on { border-style: solid; border-color: rgba(var(--lamp-rgb),.7); color: var(--lamp); background: rgba(var(--lamp-rgb),.08); }
    .mark { position: absolute; border: 2px dashed rgba(var(--lamp-rgb),.85); border-radius: 30px; z-index: 8; pointer-events: none; }
    .mark-tag { position: absolute; display: inline-flex; align-items: center; gap: 8px; padding: 4px 12px 4px 4px; border-radius: 999px; background: #16171b; border: 1px dashed rgba(var(--lamp-rgb),.85); color: var(--lamp); font-size: 13px; white-space: nowrap; z-index: 8; }
    .mark-tag b { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; background: var(--lamp); color: var(--lamp-ink); font-size: 12px; font-weight: 600; }
  </style>
</helmet>
'''

ICON = {
    'power': '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v8.5M6.6 6.6a7.6 7.6 0 1 0 10.8 0"/></svg>',
    'spark': '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8zM5 17.5l.7 1.8 1.8.7-1.8.7L5 22.5l-.7-1.8-1.8-.7 1.8-.7z"/></svg>',
    'pen': '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3zM13.5 8.5l2 2"/></svg>',
    'x': '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    'back': '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5.5l-6.5 6.5 6.5 6.5"/></svg>',
    'moon': '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>',
    'sun': '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>',
    'turn': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5"/></svg>',
}

# The Backyard behind, as the shipped wall draws its top: the time and date, Connected, who is home.
ROOM_TOP = '''  <div class="abs" style="inset: 0; background: linear-gradient(180deg, #11131c 0%, #141621 40%, #171823 100%);"></div>
  <div class="abs" style="left: 40px; top: 26px; display: flex; align-items: baseline; gap: 12px;"><span class="dsp" style="font-size: 28px; font-weight: 300; line-height: 32px;">{{time}}</span><span style="font-size: 14px; color: var(--ink-2);">{{date}}</span></div>
  <div class="abs" style="left: 986px; top: 33px; display: flex; align-items: center; gap: 8px; font-size: 12.5px; letter-spacing: 1.1px; color: var(--muted);"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--live);"></span>CONNECTED</div>
  <div class="abs" style="left: 1101px; top: 31px; font-size: 14px; color: var(--ink-2);">Jordan and Alex are home</div>
  <div class="abs" style="left: 1288px; top: 26px; display: flex;"><span class="ava" style="background: #6e5a45;">J</span><span class="ava" style="background: #5b4637;">S</span><span class="ava" style="background: #3f5a52;">A</span><span class="ava" style="background: #2a2c34; color: var(--ink-2);">+</span></div>
  <div class="round abs" style="left: 40px; top: 113px; width: 42px; height: 42px;">''' + ICON['back'] + '''</div>
  <div class="dsp abs" style="left: 98px; top: 100px; font-size: 62px; line-height: 66px;">Backyard</div>
  <div class="abs" style="left: 98px; top: 172px; font-size: 19px; color: var(--ink-2);">2 lights on &middot; Motion &middot; Recording</div>
  <div class="round abs" style="left: 1356px; top: 113px; width: 42px; height: 42px;">''' + ICON['pen'] + '''</div>
'''

PANE = '''  <div class="abs" style="inset: 0; background: rgba(8,9,12,.5);"></div>
  <div class="panel"><div class="panel-glow"></div></div>
  <div class="round pane-close">''' + ICON['x'] + '''</div>
  <div class="room">Backyard</div>
  <h2 class="name dsp">Roofline</h2>
  <div class="acts"><span class="{{powerCls}}">''' + ICON['power'] + '''</span><span class="ctl">''' + ICON['spark'] + '''</span><span class="ctl">''' + ICON['pen'] + '''</span></div>
  <div class="big">{{big}}</div>
  <p class="why">{{why}}</p>
  <div class="bar">
    <sc-if value="{{lit}}"><span class="abs" style="inset: 0; background: linear-gradient(90deg, oklab(.596 .116 .078), oklab(.830 .088 .059));"></span>
    <span class="abs" style="right: 12px; top: 18px; width: 3px; height: 34px; border-radius: 2px; background: rgba(255,255,255,.6);"></span></sc-if>
    <span class="abs" style="left: 18px; top: 26px; color: {{barInk}};">''' + ICON['moon'] + '''</span>
    <span class="abs" style="left: 66px; top: 23px; font-size: 12.5px; letter-spacing: 1.5px; text-transform: uppercase; color: {{barLbl}}; line-height: 26px;">Brightness</span>
    <span class="abs" style="right: 26px; top: 25px; color: {{barInk}};">''' + ICON['sun'] + '''</span>
  </div>
'''

EVENINGS = '''  <div class="rc" style="left: 1024px; top: 390px; width: 367px; height: 200px;">
    <span class="rc-name">On at dusk, off at 11 PM</span>
    <span class="rc-sub">{{evSub}}</span>
    <div class="rc-foot"><div class="chips"><sc-for list="{{evChips}}" as="e"><span class="{{e.cls}}" onClick="{{e.go}}">{{e.label}}</span></sc-for></div></div>
  </div>
'''

def plate(footer='', header=''):
    head = header or '''      <span><span class="lbl">Round the house, left to right</span><span style="margin-left: 14px; font-size: 14px; color: var(--muted);">Three controllers, four strips &middot; 412 lights</span></span>
'''
    return '''  <div class="plate" style="top: {{plateTop}}px;">
    <div class="abs" style="left: 28px; right: 22px; top: 18px; display: flex; justify-content: space-between; align-items: center;">
''' + head + '''      <span class="chip">''' + ICON['turn'] + '''<span>Which way round</span></span>
    </div>
    <sc-for list="{{arrows}}" as="a"><span class="abs" style="left: {{a.x}}px; top: 90px; width: 40px; height: 12px;"><span class="abs" style="left: 2px; right: 2px; top: 5px; height: 1.5px; border-radius: 1px; background: rgba(255,255,255,.3);"></span><span class="abs" style="left: {{a.hx}}px; top: 2px; width: 7px; height: 7px; border: solid rgba(255,255,255,.3); border-width: {{a.bw}}; transform: rotate(45deg);"></span></span></sc-for>
    <sc-for list="{{roof}}" as="p"><span class="{{p.cls}}" style="left: {{p.x}}px; top: 128px; width: 4.4px; height: 4.4px; margin: -2.2px 0 0 -2.2px; --c1: {{p.c1}}; --c2: {{p.c2}}; animation: {{p.an}};"></span></sc-for>
    <sc-for list="{{boxes}}" as="b">
      <span class="abs" style="left: {{b.x}}px; top: 128px; width: 22px; height: 12px; margin: -6px 0 0 -11px; border-radius: 3px; background: #2e313b; box-shadow: inset 0 0 0 1px rgba(255,255,255,.3);"></span>
      <span class="abs" style="left: {{b.lx}}px; top: 152px; width: 260px; text-align: {{b.align}};">
        <span style="display: block; font-size: 17px; line-height: 23px;">{{b.place}}</span>
        <span style="display: inline-flex; align-items: center; gap: 7px; font-size: 14px; color: var(--muted);"><span style="width: 8px; height: 8px; border-radius: 50%; background: var(--live);"></span>Fine</span>
      </span>
    </sc-for>
''' + (footer or '''    <p class="abs" style="right: 34px; top: 212px; text-align: right; font-size: 15px; line-height: 21px; color: var(--muted);">All three are working.</p>
''') + '''  </div>
'''

TRY = '''  <div class="try"><sc-for list="{{flipGroups}}" as="g"><span class="lbl">{{g.label}}</span><sc-for list="{{g.flips}}" as="f"><span class="{{f.cls}}" onClick="{{f.go}}">{{f.label}}</span></sc-for></sc-for></div>
'''

# What every board's logic shares: the mock house's roof (app/src/controller.ts previewRoofline), the
# looks as roofline.py draws them, and the flips.
JS_COMMON = r'''
const Q = new URLSearchParams(location.search)
/* roofline.py's LED, by name: what the strip is asked for, never the panel's pastels. The order is the
   swatch row's: the household's eleven, the same names the command box takes. */
const LED = { red: '#ff2d24', green: '#14d860', white: '#fff1dc', warm: '#ffc775', gold: '#ffb21e', orange: '#ff7410',
              pink: '#ff7fc0', purple: '#9a45ff', lilac: '#a98cff', blue: '#2a63ff', mint: '#5ff0b8' }
const flipsOf = (list, cur, set) => list.map(v => ({ label: v, cls: v === cur ? 'flip on' : 'flip', go: set(v) }))
const chipsOf = (list, cur, set) => list.map(v => ({ label: v, cls: v === cur ? 'chip on' : 'chip', go: set(v) }))

/* The looks as roofline.py draws them (OCCASIONS): colors by name, the occasion's own motion, and how
   many lights in a row share a color. */
const LOOK = {
  warm: { colors: ['warm'], motion: 'still', block: 1 },
  christmas: { colors: ['red', 'green'], motion: 'chase', block: 4 },
  halloween: { colors: ['orange', 'orange', 'purple'], motion: 'flicker', block: 1 },
}
/* One light at its place round the roof, in a look. A chase hands each light the next color along, a
   little behind the one before it, so the colors travel; a flicker is unsteady; still is still. */
function led(p, look, x) {
  const o = { cls: 'px', x: x.toFixed(1), c1: LED.warm, c2: LED.warm, an: 'none' }
  if (look === 'off') { o.cls = 'px off'; return o }
  const L = typeof look === 'string' ? LOOK[look] : look
  const n = L.colors.length, at = Math.floor(p / (L.block || 1)) % n
  o.c1 = LED[L.colors[at]]; o.c2 = o.c1
  if (L.motion === 'chase') {
    const D = 2.8, P = 2 * (L.block || 1), d = ((p % P) / P) * D - D
    o.c2 = LED[L.colors[(at + 1) % n]]; o.an = 'ch2 ' + D + 's linear ' + d.toFixed(3) + 's infinite'
  } else if (L.motion === 'flicker') {
    o.an = 'fl ' + (1.2 + (p * 7 % 9) / 10).toFixed(2) + 's ease-in-out ' + (-(p * 13 % 17) / 10).toFixed(2) + 's infinite'
  }
  return o
}
/* Colors in the house's own words, as roofline.py's said_look reads them back: "Red, white and gold". */
const andOf = (w) => { w = [...new Set(w)]; const s = w.length < 2 ? w[0] : w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1]; return s[0].toUpperCase() + s.slice(1) }
const MOTION_WORD = { still: 'still', chase: 'chasing', flicker: 'flickering', drift: 'drifting', twinkle: 'twinkling' }
/* The swatch row: every color the roof can be asked for, the ones in the look ringed in the order tapped. */
function swatchesOf(self, cols) {
  return Object.keys(LED).map(name => {
    const i = cols.indexOf(name)
    return { name, c: LED[name], cls: i < 0 ? 'sw' : 'sw on', n: i < 0 ? '' : String(i + 1), bc: i < 0 ? 'none' : '',
             go: () => { const now = i < 0 ? [...cols, name] : cols.filter(x => x !== name); now.length && self.setState({ cols: now.join(',') }) } }
  })
}
/* The runs in the order round, each as long as its lights; two leave their box against the way round. */
const ORDER = [{ id: 'A1', n: 110, against: false }, { id: 'B1', n: 110, against: true },
               { id: 'B2', n: 96, against: false }, { id: 'C1', n: 96, against: true }]
const X0 = 46, X1 = 1296, BOXW = 22, SEAM = 10, PITCH = 2
function drawRoof(look) {
  const lights = ORDER.reduce((s, r) => s + r.n, 0)
  const k = (X1 - X0 - 88) / lights
  let x = X0 + BOXW / 2 + 8, p = 0
  const roof = [], arrows = [], segs = {}
  ORDER.forEach((r, i) => {
    const w = r.n * k
    segs[r.id] = { x, w }
    for (let j = 0; j < r.n; j += PITCH) roof.push(led(p++, look, x + (j + 0.5) * k))
    arrows.push({ x: (x + w / 2 - 20).toFixed(1), hx: r.against ? 2 : 29, bw: r.against ? '0 0 1.5px 1.5px' : '1.5px 1.5px 0 0' })
    x += w + (i === 1 ? BOXW + 8 : i === 3 ? 0 : SEAM)
  })
  const bx = segs.B2.x - BOXW / 2 - 4
  const boxes = [
    { x: X0, lx: X0 - 11, align: 'left', place: 'Left corner' },
    { x: bx.toFixed(1), lx: (bx - 130).toFixed(1), align: 'center', place: 'Right of the door' },
    { x: X1, lx: X1 + 11 - 260, align: 'right', place: 'Garage end' },
  ]
  return { roof, arrows, boxes }
}
/* The pane's left column and bar, on or off. */
function lamp(on) {
  return on ? { powerCls: 'ctl primary', big: '100%', lit: true, barInk: 'rgba(42,28,7,.5)', barLbl: 'rgba(42,28,7,.62)' }
            : { powerCls: 'ctl', big: 'Off', lit: false, barInk: 'var(--muted)', barLbl: 'var(--muted)' }
}
const EVENINGS = ['Every evening', 'Only for occasions', 'Not by itself']
function evenings(self, cur) {
  return { evSub: cur === 'Every evening' ? 'Every evening, like a porch light' : 'Only for occasions',
           evChips: chipsOf(EVENINGS, cur, (x) => () => x !== 'Not by itself' && self.setState({ ev: x })) }
}
const DONE = ' – '
'''


def board(body, js, props='{}'):
    return HEAD + '\n' + body + '\n</x-dc>\n<script data-dc-script data-props=\'' + props + '\'>\n' + JS_COMMON + js + '\n</script>\n</body>\n</html>\n'


# ------------------------------------------------------------------ Today
TODAY = '''<!-- TODAY. The Roofline's pane as shipped, on Saturday 28 November: no occasion is showing, so the roof
     is in its everyday warm white, and nothing on the pane says Christmas is three days off or lets it
     start. Flip to Dec 1 and it changes by itself, with nobody asked. -->
<div class="wall">
''' + ROOM_TOP + PANE + '''  <div class="rc" style="left: 643px; top: 390px; width: 367px; height: 200px;">
    <div class="rc-head"><span class="rc-name">{{lookName}}</span><span class="rc-when">{{lookWhen}}</span></div>
    <div class="rc-words">{{lookWords}}</div>
    <div class="rc-foot">
      <sc-if value="{{occ}}"><div class="chips"><span class="chip on">Moving</span><span class="chip">Hold it still</span></div></sc-if>
      <span class="say">Say another look</span>
    </div>
  </div>
''' + EVENINGS + plate() + '''  <div class="mark" style="left: 635px; top: 382px; width: 383px; height: 216px;"></div>
  <span class="mark-tag" style="left: 660px; top: 598px;"><b>1</b>{{tag}}</span>
''' + TRY + '''</div>
'''
TODAY_JS = r'''
class Component extends DCLogic {
  renderVals() {
    const day = this.state.d || Q.get('day') || 'Nov 28'
    const occ = day === 'Dec 1'
    const ev = this.state.ev || 'Every evening'
    return {
      time: '7:40 PM', date: occ ? 'Tuesday, December 1' : 'Saturday, November 28',
      ...lamp(true), ...drawRoof(occ ? 'christmas' : 'warm'), ...evenings(this, ev),
      occ, lookName: occ ? 'Christmas' : 'Its everyday light', lookWhen: occ ? 'Dec 1' + DONE + 'Jan 6' : '',
      lookWords: occ ? 'Red and green, chasing each other slowly' : 'Warm white. No occasion, no colors.',
      why: occ ? 'On at dusk because it keeps evenings.' : 'On at dusk because it keeps evenings, in its everyday warm white.',
      plateTop: occ ? 610 : 632,
      tag: occ ? 'Christmas came by the date, with nobody asked' : 'Nothing here says Christmas is three days off, or lets it start',
      flipGroups: [{ label: 'The day', flips: flipsOf(['Nov 28', 'Dec 1'], day, (x) => () => this.setState({ d: x })) }],
    }
  }
}
'''

# ------------------------------------------------------------------ A
OFFER_CARD = '''  <div class="rc" style="left: 643px; top: 390px; width: 367px; height: 200px;">
    <div class="rc-head"><span class="rc-name">{{lookName}}</span><span class="rc-when">{{lookWhen}}</span></div>
    <div class="rc-words">{{lookWords}}</div>
    <sc-if value="{{since}}"><div class="rc-since">Started early, on Nov 28 &middot; <span class="link">Back to the dates</span></div></sc-if>
    <div class="rc-foot">
      <sc-if value="{{offer}}"><span class="chip"><span class="swatch"><i style="left: 0; background: #ff2d24; box-shadow: 0 0 5px #ff2d24;"></i><i style="left: 6px; background: #14d860; box-shadow: 0 0 5px #14d860;"></i></span>Start Christmas now</span></sc-if>
      <sc-if value="{{drained}}"><span class="chip drained">Started 7:40 PM &middot; <u>Undo</u></span></sc-if>
      <sc-if value="{{moving}}"><div class="chips"><span class="chip on">Moving</span><span class="chip">Hold it still</span></div></sc-if>
      <span class="say">Say another look</span>
    </div>
  </div>
'''
OFFER = '''<!-- A -- THE CARD OFFERS WHAT IS COMING. In the four weeks before an occasion, and only then, the look
     card says when it starts and offers it now. Tapped, the chip stays where it was, drained, and is the
     undo; by the next evening the card says it was started early and keeps a way back to the dates. -->
<div class="wall">
''' + ROOM_TOP + PANE + OFFER_CARD + EVENINGS + plate() + '''  <sc-if value="{{markOffer}}"><div class="mark" style="left: 657px; top: 520px; width: {{ringW}}px; height: 58px;"></div>
  <span class="mark-tag" style="left: 660px; top: 600px;"><b>1</b>Only in the four weeks before it, and never during another</span></sc-if>
  <sc-if value="{{drained}}"><div class="mark" style="left: 657px; top: 520px; width: {{ringW}}px; height: 58px;"></div>
  <span class="mark-tag" style="left: 660px; top: 600px;"><b>1</b>Stays under the finger, and is the undo, until the wall rests</span></sc-if>
  <sc-if value="{{since}}"><div class="mark" style="left: 657px; top: 466px; width: 340px; height: 34px;"></div>
  <span class="mark-tag" style="left: 660px; top: 600px;"><b>1</b>Until Jan 6, its own end, then the dates again</span></sc-if>
''' + TRY + '''</div>
'''
OFFER_JS = r'''
class Component extends DCLogic {
  renderVals() {
    const step = this.state.s || Q.get('step') || 'Nov 28'
    const ev = this.state.ev || Q.get('ev') || 'Every evening'
    const started = step !== 'Nov 28', only = ev === 'Only for occasions'
    /* "Only for occasions" counts a Christmas started early as Christmas: it comes on at dusk tonight. */
    const on = started || !only
    const why = !on ? 'Off tonight. Its evenings are only for occasions, and Christmas starts Dec 1.'
      : !started ? 'On at dusk because it keeps evenings, in its everyday warm white.'
      : only ? 'On at dusk, because Christmas has started, and its evenings are for occasions.'
      : 'On at dusk because it keeps evenings. Christmas started early, so that is how it looks.'
    return {
      time: '7:40 PM', date: step === 'Nov 29' ? 'Sunday, November 29' : 'Saturday, November 28',
      ...lamp(on), ...drawRoof(!on ? 'off' : started ? 'christmas' : 'warm'), ...evenings(this, ev),
      lookName: started ? 'Christmas' : 'Its everyday light',
      lookWhen: step === 'Just started' ? 'Now' + DONE + 'Jan 6' : step === 'Nov 29' ? 'until Jan 6' : '',
      lookWords: started ? 'Red and green, chasing each other slowly' : 'Warm white until Christmas starts on Dec 1.',
      offer: step === 'Nov 28', drained: step === 'Just started', since: step === 'Nov 29', moving: step === 'Nov 29',
      markOffer: step === 'Nov 28', ringW: step === 'Nov 28' ? 208 : 210,
      why, plateTop: why.length > 58 ? 632 : 610,
      flipGroups: [
        { label: 'The moment', flips: flipsOf(['Nov 28', 'Just started', 'Nov 29'], step, (x) => () => this.setState({ s: x })) },
        { label: 'Evenings', flips: flipsOf(['Every evening', 'Only for occasions'], ev, (x) => () => this.setState({ ev: x })) },
      ],
    }
  }
}
'''

# ------------------------------------------------------------------ B
PICK_HEAD = '''      <span style="display: flex; align-items: center; gap: 8px;"><span class="lbl" style="margin-right: 8px;">Showing</span><sc-for list="{{pick}}" as="c"><span class="{{c.cls}}" onClick="{{c.go}}">{{c.label}}</span></sc-for></span>
'''
PICK_FOOT = '''    <p class="abs" style="left: 28px; top: 214px; font-size: 14px; line-height: 21px; color: var(--muted);"><span class="lbl">Round the house, left to right</span><span style="margin-left: 14px;">Three controllers, four strips &middot; 412 lights</span></p>
    <p class="abs" style="right: 34px; top: 212px; text-align: right; font-size: 15px; line-height: 21px; color: var(--muted);">All three are working.</p>
'''
HAND_CARD = '''  <div class="rc" style="left: 643px; top: 390px; width: 367px; min-height: 200px;">
    <div class="rc-head"><span class="rc-name">{{lookName}}</span><span class="rc-when">{{lookWhen}}</span></div>
    <div class="rc-words">{{lookWords}}</div>
    <sc-if value="{{since}}"><div class="rc-since">Started early, on Nov 28 &middot; <span class="link">Back to the dates</span></div></sc-if>
    <div class="sws"><sc-for list="{{swatches}}" as="w"><span class="{{w.cls}}" style="--c: {{w.c}};" title="{{w.name}}" onClick="{{w.go}}"><b class="{{w.bc}}">{{w.n}}</b></span></sc-for></div>
    <div class="rc-foot" style="padding-top: 12px;">
      <sc-if value="{{offer}}"><span class="chip"><span class="swatch"><i style="left: 0; background: #ff2d24; box-shadow: 0 0 5px #ff2d24;"></i><i style="left: 6px; background: #14d860; box-shadow: 0 0 5px #14d860;"></i></span>Start Christmas now</span></sc-if>
      <sc-if value="{{drained}}"><span class="chip drained">Started 7:40 PM &middot; <u>Undo</u></span></sc-if>
      <sc-if value="{{moving}}"><div class="chips"><sc-for list="{{motion}}" as="m"><span class="{{m.cls}}" onClick="{{m.go}}">{{m.label}}</span></sc-for></div></sc-if>
      <span class="say">{{footLink}}</span>
    </div>
  </div>
'''
# The look as the pane now holds it: an occasion's own (`ours`) or the household's colors, tapped.
HAND_JS = r'''
const OURS_WORDS = { warm: 'Warm white. No occasion, no colors.', christmas: 'Red and green, chasing each other slowly',
                     halloween: 'Orange and purple, unsteady like embers' }
function handLook(self, base) {
  const ours = LOOK[base]
  const cols = self.state.cols ? self.state.cols.split(',') : (Q.get('cols') ? Q.get('cols').split(',') : ours.colors)
  const mine = cols.join(',') !== ours.colors.join(',')
  const still = base === 'warm' || (self.state.still ?? Q.get('still') === '1')
  const motion = still ? 'still' : ours.motion
  const n = cols.length
  const block = still ? Math.max(mine ? (n >= 3 ? 3 : 4) : ours.block, 3) : mine ? (motion === 'flicker' ? 1 : n >= 3 ? 3 : 4) : ours.block
  const words = !mine ? (still && base !== 'warm' ? andOf(ours.colors) + ', held still' : OURS_WORDS[base])
    : base === 'warm' ? andOf(cols) + ', still. No occasion.'
    : andOf(cols) + ', ' + (still ? 'held still' : MOTION_WORD[motion] + ' slowly')
  return {
    look: { colors: cols, motion, block }, mine, lookWords: words,
    swatches: swatchesOf(self, cols),
    motion: chipsOf(['Moving', 'Hold it still'], still ? 'Hold it still' : 'Moving', (x) => () => self.setState({ still: x === 'Hold it still' })),
    footLink: mine ? 'Back to ours' : 'Say another look',
  }
}
'''

PICK = '''<!-- B -- THE LOOK IS SET ON THE PANE. Two things by hand, where the roof is drawn. Across the top of the
     drawing, what it is showing: By the date, which is what it always did, or any one of the four, any day.
     On the look card, its colors: the roof's own eleven, tapped in the order they go round. The motion stays
     the occasion's, and Hold it still is still the one control over it. -->
<div class="wall">
''' + ROOM_TOP + PANE + HAND_CARD + EVENINGS + plate(PICK_FOOT, PICK_HEAD) + '''  <div class="mark" style="left: 66px; top: {{markTop}}px; width: {{ringW}}px; height: 56px;"></div>
  <span class="mark-tag" style="left: 712px; top: {{tagTop}}px;"><b>1</b>{{tag}}</span>
  <div class="mark" style="left: 655px; top: 468px; width: 343px; height: 42px;"></div>
  <span class="mark-tag" style="left: 660px; top: 598px;"><b>2</b>{{tag2}}</span>
''' + TRY + '''</div>
'''
PICK_JS = HAND_JS + r'''
const PICKS = ['By the date', 'Christmas', 'Halloween', 'Easter', 'July 4th']
const PICKED = {
  'By the date': ['Its everyday light', '', 'warm'],
  Christmas: ['Christmas', 'until Jan 6', 'christmas'],
  Halloween: ['Halloween', 'until Dec 1', 'halloween'],
}
class Component extends DCLogic {
  renderVals() {
    const pick = this.state.p || Q.get('pick') || 'By the date'
    const ev = this.state.ev || 'Every evening'
    const [lookName, lookWhen, base] = PICKED[pick] || PICKED['By the date']
    const h = handLook(this, base)
    const why = pick === 'By the date' ? (h.mine ? 'On at dusk because it keeps evenings, in the colors set for every day.' : 'On at dusk because it keeps evenings, in its everyday warm white.')
      : `On at dusk because it keeps evenings. ${pick} was picked, so that is how it looks.`
    const plateTop = why.length > 58 ? 632 : 610
    const set = (k) => (x) => () => this.setState({ [k]: x, cols: null, still: false })
    return {
      time: '7:40 PM', date: 'Saturday, November 28',
      ...lamp(true), ...drawRoof(h.look), ...evenings(this, ev), ...h,
      since: false, offer: false, drained: false, moving: pick !== 'By the date',
      lookName, lookWhen, why, plateTop,
      pick: chipsOf(PICKS, pick, (x) => PICKED[x] ? set('p')(x) : () => {}),
      markTop: plateTop + 10, tagTop: plateTop + 23, ringW: 632,
      tag: pick === 'Halloween' ? 'Out of season, a pick holds until the next one’s dates begin'
        : pick === 'Christmas' ? 'Holds until Jan 6, then By the date again'
        : 'Every occasion, any day of the year, one tap',
      tag2: h.mine ? 'Kept for ' + (pick === 'By the date' ? 'every day' : pick) + ', played on the roof as it is tapped' : 'Its colors by hand: tap them in the order they go round',
      flipGroups: [
        { label: 'Picked', flips: flipsOf(['By the date', 'Christmas', 'Halloween'], pick, set('p')) },
        { label: 'Colors', flips: flipsOf(['Ours', 'By hand'], h.mine ? 'By hand' : 'Ours', (x) => () => this.setState({ cols: x === 'Ours' ? LOOK[base].colors.join(',') : base === 'warm' ? 'gold' : base === 'halloween' ? 'orange,green,purple' : 'red,white,gold' })) },
      ],
    }
  }
}
'''

# ------------------------------------------------------------------ A, with B's colors: the recommendation
AB = '''<!-- A WITH B'S COLORS. A's card, which offers the next occasion in the four weeks before it and says when
     it was started early, carrying B's swatch row: the colors by hand, on the card that already holds the
     look, Moving and Hold it still. No row of occasions: only the coming one is ever offered. -->
<div class="wall">
''' + ROOM_TOP + PANE + HAND_CARD + EVENINGS + plate() + '''  <div class="mark" style="left: 655px; top: {{swTop}}px; width: 343px; height: 42px;"></div>
  <span class="mark-tag" style="left: 660px; top: 600px;"><b>1</b>{{tag}}</span>
''' + TRY + '''</div>
'''
AB_JS = HAND_JS + r'''
class Component extends DCLogic {
  renderVals() {
    const step = this.state.s || Q.get('step') || 'Nov 28'
    const ev = this.state.ev || 'Every evening'
    const started = step !== 'Nov 28'
    const h = handLook(this, started ? 'christmas' : 'warm')
    const why = !started ? (h.mine ? 'On at dusk because it keeps evenings, in the colors set for every day.' : 'On at dusk because it keeps evenings, in its everyday warm white.')
      : 'On at dusk because it keeps evenings. Christmas started early, so that is how it looks.'
    return {
      time: '7:40 PM', date: step === 'Nov 29' ? 'Sunday, November 29' : 'Saturday, November 28',
      ...lamp(true), ...drawRoof(h.look), ...evenings(this, ev), ...h,
      lookName: started ? 'Christmas' : 'Its everyday light',
      lookWhen: step === 'Just started' ? 'Now' + DONE + 'Jan 6' : step === 'Nov 29' ? 'until Jan 6' : '',
      lookWords: started || h.mine ? h.lookWords : 'Warm white until Christmas starts on Dec 1.',
      offer: step === 'Nov 28', drained: step === 'Just started', since: step === 'Nov 29', moving: step === 'Nov 29',
      why, plateTop: 632, swTop: step === 'Nov 29' ? 495 : 468,
      tag: h.mine ? 'Kept for ' + (started ? 'Christmas' : 'every day') + '; Back to ours undoes it' : 'The colors by hand, on the card that holds the look',
      flipGroups: [
        { label: 'The moment', flips: flipsOf(['Nov 28', 'Just started', 'Nov 29'], step, (x) => () => this.setState({ s: x, cols: null, still: false })) },
        { label: 'Colors', flips: flipsOf(['Ours', 'By hand'], h.mine ? 'By hand' : 'Ours', (x) => () => this.setState({ cols: x === 'Ours' ? null : started ? 'red,white,gold' : 'gold' })) },
      ],
    }
  }
}
'''

# ------------------------------------------------------------------ C
ROOM_TILES = '''  <div class="tile" style="left: 41px; top: 223px; width: 315px; height: 207px; background: linear-gradient(160deg, rgba(170,82,62,.75), rgba(96,44,40,.85)); border-color: rgba(255,170,150,.35);">
    <span class="tile-name" style="top: 124px;">Roofline</span><span class="tile-sub" style="top: 150px;">On</span>
    <span class="abs" style="left: 22px; right: 22px; top: 180px; height: 3px; border-radius: 2px; background: #ff7a5c;"></span>
    <span class="abs" style="left: 22px; right: 22px; top: 44px; height: 6px; background: repeating-linear-gradient(90deg, #ff2d24 0 6px, transparent 6px 9px, #14d860 9px 15px, transparent 15px 18px); filter: drop-shadow(0 0 4px rgba(255,80,60,.6)); border-radius: 3px; opacity: .9;"></span>
  </div>
  <div class="tile" style="left: 41px; top: 448px; width: 315px; height: 94px; background: linear-gradient(160deg, rgba(122,92,46,.8), rgba(80,62,34,.85));"><span class="tile-name" style="top: 18px; left: 47px;">Walkway Pathlight</span><span class="tile-sub" style="top: 58px;">On &middot; Motion</span></div>
  <div class="tile" style="left: 378px; top: 223px; width: 315px; height: 319px;"><span class="lbl abs" style="left: 22px; top: 22px;">In the Backyard</span><div class="abs" style="left: 22px; top: 56px; width: 269px; height: 63px; border-radius: 16px; border: 1px solid rgba(255,255,255,.14); background: linear-gradient(160deg, rgba(48,51,62,.8), rgba(26,28,35,.85));"><span class="abs" style="left: 18px; top: 21px; color: var(--ink-2);"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z"/></svg></span><span class="abs" style="left: 48px; top: 10px; font-size: 16px; line-height: 22px;">Guests</span><span class="abs" style="left: 48px; top: 32px; font-size: 13px; color: var(--muted);">Lights up bright</span></div><div class="abs" style="left: 22px; top: 131px; width: 269px; height: 63px; border-radius: 16px; border: 1px solid rgba(255,255,255,.14); background: linear-gradient(160deg, rgba(48,51,62,.8), rgba(26,28,35,.85));"><span class="abs" style="left: 18px; top: 21px; color: var(--ink-2);"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg></span><span class="abs" style="left: 48px; top: 10px; font-size: 16px; line-height: 22px;">Sleep</span><span class="abs" style="left: 48px; top: 32px; font-size: 13px; color: var(--muted);">Lights off</span></div><div class="abs" style="left: 22px; top: 205px; width: 269px; height: 63px; border-radius: 16px; border: 1px solid rgba(255,255,255,.14); background: linear-gradient(160deg, rgba(48,51,62,.8), rgba(26,28,35,.85));"><span class="abs" style="left: 18px; top: 21px; color: var(--ink-2);"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v8.5M6.6 6.6a7.6 7.6 0 1 0 10.8 0"/></svg></span><span class="abs" style="left: 48px; top: 10px; font-size: 16px; line-height: 22px;">All off</span><span class="abs" style="left: 48px; top: 32px; font-size: 13px; color: var(--muted);">Lights off</span></div></div>
  <div class="tile" style="left: 715px; top: 223px; width: 314px; height: 176px; background: linear-gradient(180deg, rgba(36,74,46,.85), rgba(16,22,20,.9));"><span class="abs" style="right: 14px; top: 14px; padding: 3px 9px; border-radius: 999px; background: #74c69d; color: #0c2a1b; font-size: 11.5px; letter-spacing: 1.2px; font-weight: 600;">RECORDING</span><span class="tile-name" style="top: 136px; left: 56px;">Backyard cam</span></div>
  <div class="tile" style="left: 1051px; top: 223px; width: 315px; height: 94px;"><span class="tile-name" style="top: 16px; left: 47px;">Backyard cam Light</span><span class="tile-sub" style="top: 58px;">Off</span></div>
  <div class="tile" style="left: 715px; top: 448px; width: 314px; height: 94px;"><span class="tile-name" style="top: 16px; left: 47px;">Robot mower</span><span class="tile-sub" style="top: 58px;">At its dock</span></div>
'''
SAY_BODY = '''  <sc-if value="{{saying}}">
''' + ROOM_TILES + '''  <div class="sbox"><span class="orb"></span><span style="font-size: 16px; color: var(--ink);">start christmas<span style="display: inline-block; width: 2px; height: 20px; margin-left: 2px; vertical-align: -4px; background: var(--lamp);"></span></span><span class="go">Go</span></div>
  <div class="slook">
    <div class="slook-for">On the roofline, from now</div>
    <div class="slook-words"><span class="slook-word on">Christmas</span><span style="color: #7f7d77;">,</span><span class="slook-word">until Jan 6</span></div>
    <p class="slook-note"><span style="color: var(--live);">&#9679;</span> On the roof now: red and green, chasing each other slowly. By the dates it would have started on Dec 1.</p>
    <div style="margin-top: 16px; display: flex; gap: 8px;"><span class="btn ghost">Back to the dates</span></div>
  </div>
  <div class="mark-tag" style="left: 1060px; top: 660px; flex-direction: column; align-items: flex-start; gap: 6px; padding: 12px 16px; border-radius: 18px; white-space: normal; width: 330px;">
    <span style="display: inline-flex; gap: 8px; align-items: center;"><b>1</b>What the grammar takes, and nothing else</span>
    <span style="color: var(--ink-2); line-height: 20px;">&ldquo;start Christmas&rdquo;, &ldquo;Christmas now&rdquo;, &ldquo;Halloween early&rdquo; to begin one; &ldquo;no more Christmas&rdquo; to end it; &ldquo;back to the dates&rdquo; to undo either</span>
  </div>
  </sc-if>
  <sc-if value="{{pane}}">
''' + PANE + '''  <div class="rc" style="left: 643px; top: 390px; width: 367px; height: 200px;">
    <div class="rc-head"><span class="rc-name">{{lookName}}</span><span class="rc-when">{{lookWhen}}</span></div>
    <div class="rc-words">{{lookWords}}</div>
    <sc-if value="{{since}}"><div class="rc-since">Started early, on Nov 28 &middot; <span class="link">Back to the dates</span></div></sc-if>
    <div class="rc-foot">
      <sc-if value="{{since}}"><div class="chips"><span class="chip on">Moving</span><span class="chip">Hold it still</span></div></sc-if>
      <span class="say">Say another look</span>
    </div>
  </div>
''' + EVENINGS + plate() + '''  <div class="mark" style="left: 657px; top: {{markTop}}px; width: 340px; height: {{markH}}px;"></div>
  <span class="mark-tag" style="left: 660px; top: 600px;"><b>1</b>{{tag}}</span>
  </sc-if>
'''
SAY = '''<!-- C -- SAID IN THE COMMAND BOX. Nothing new on the pane to tap: "start Christmas" in the box the
     roofline's looks are already said in, from the fixed grammar, and it begins at once and is kept. The
     pane hints at the sentence before, and says it was started early after, with the way back. -->
<div class="wall">
''' + ROOM_TOP + SAY_BODY + TRY + '''</div>
'''
SAY_JS = r'''
class Component extends DCLogic {
  renderVals() {
    const step = this.state.s || Q.get('step') || 'Nov 28'
    const ev = this.state.ev || 'Every evening'
    const started = step !== 'Nov 28'
    const why = started ? 'On at dusk because it keeps evenings. Christmas started early, so that is how it looks.'
      : 'On at dusk because it keeps evenings, in its everyday warm white.'
    return {
      time: '7:40 PM', date: step === 'Nov 29' ? 'Sunday, November 29' : 'Saturday, November 28',
      saying: step === 'Saying it', pane: step !== 'Saying it',
      ...lamp(true), ...drawRoof(started ? 'christmas' : 'warm'), ...evenings(this, ev),
      lookName: started ? 'Christmas' : 'Its everyday light', lookWhen: started ? 'until Jan 6' : '',
      lookWords: started ? 'Red and green, chasing each other slowly' : 'Warm white. Christmas from Dec 1, or say “start Christmas”.',
      since: step === 'Nov 29', why, plateTop: 632,
      markTop: started ? 466 : 437, markH: started ? 34 : 54,
      tag: started ? 'The same words A’s card ends on, with the way back' : 'The only sign the sentence exists',
      flipGroups: [{ label: 'The moment', flips: flipsOf(['Nov 28', 'Saying it', 'Nov 29'], step, (x) => () => this.setState({ s: x })) }],
    }
  }
}
'''

# ------------------------------------------------------------------ A, on a phone
PHONE = '''<!-- A, ON A PHONE. The same card, one column: the offer is a chip at the foot of the look, where the
     phone already puts Moving and Hold it still, and Say another look drops under it. -->
<div class="phone">
  <div class="abs" style="inset: 0; background: linear-gradient(180deg, #11131c, #151722);"></div>
  <div class="abs" style="left: 16px; top: 40px; display: flex; align-items: center; gap: 8px; font-size: 12.5px; letter-spacing: 1.5px; color: var(--muted);"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--live);"></span>CONNECTED</div>
  <div class="abs" style="left: 262px; top: 32px; display: flex;"><span class="ava" style="background: #6e5a45;">J</span><span class="ava" style="background: #5b4637;">S</span><span class="ava" style="background: #3f5a52;">A</span><span class="ava" style="background: #2a2c34; color: var(--ink-2);">+</span></div>
  <div class="dsp abs" style="left: 76px; top: 100px; font-size: 44px; line-height: 50px; color: var(--ink-2);">Backyard</div>
  <div class="abs" style="inset: 0; background: rgba(9,10,16,.46);"></div>
  <div class="abs" style="left: 12px; top: 135px; width: 366px; height: 609px; border-radius: 34px; overflow: hidden; background: linear-gradient(rgba(26,28,34,.8), rgba(16,17,21,.94)); box-shadow: inset 0 1.4px 0 rgba(255,255,255,.5), 0 -18px 40px -14px rgba(9,10,16,.62); backdrop-filter: blur(30px) saturate(1.25);">
    <div class="round abs" style="left: 291px; top: 35px; width: 44px; height: 44px;">''' + ICON['x'] + '''</div>
    <div class="abs" style="left: 25px; top: 31px; font-size: 15px; line-height: 21px; color: var(--ink-2);">Backyard</div>
    <div class="dsp abs" style="left: 25px; top: 56px; font-size: 34px; line-height: 35.36px; letter-spacing: -.85px;">Roofline</div>
    <div class="abs" style="left: 25px; top: 117px; display: flex; gap: 12px;"><span class="{{powerCls}}">''' + ICON['power'] + '''</span><span class="ctl">''' + ICON['spark'] + '''</span><span class="ctl">''' + ICON['pen'] + '''</span></div>
    <div class="dsp abs" style="left: 25px; top: 213px; font-size: 44px; line-height: 44px; letter-spacing: -1.54px;">{{big}}</div>
    <p class="abs" style="left: 25px; top: 272px; width: 316px; font-size: 16px; line-height: 23px; color: var(--ink-2);">{{why}}</p>
    <div class="abs" style="left: 25px; top: {{barTop}}px; width: 316px; height: 72px; border-radius: 36px; overflow: hidden; background: rgba(255,255,255,.06); border: 1px solid var(--edge);">
      <span class="abs" style="inset: 0; background: linear-gradient(90deg, oklab(.596 .116 .078), oklab(.830 .088 .059));"></span>
      <span class="abs" style="right: 12px; top: 18px; width: 3px; height: 34px; border-radius: 2px; background: rgba(255,255,255,.6);"></span>
      <span class="abs" style="left: 18px; top: 26px; color: rgba(42,28,7,.5);">''' + ICON['moon'] + '''</span>
      <span class="abs" style="left: 66px; top: 23px; font-size: 12.5px; letter-spacing: 1.5px; text-transform: uppercase; color: rgba(42,28,7,.62); line-height: 26px;">Brightness</span>
      <span class="abs" style="right: 26px; top: 25px; color: rgba(42,28,7,.5);">''' + ICON['sun'] + '''</span>
    </div>
    <div class="rc" style="left: 25px; top: {{cardTop}}px; width: 316px;">
      <div class="rc-head"><span class="rc-name">{{lookName}}</span><span class="rc-when">{{lookWhen}}</span></div>
      <div class="rc-words">{{lookWords}}</div>
      <sc-if value="{{since}}"><div class="rc-since">Started early, on Nov 28 &middot; <span class="link">Back to the dates</span></div></sc-if>
      <div style="padding-top: 14px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px;">
        <sc-if value="{{offer}}"><span class="chip"><span class="swatch"><i style="left: 0; background: #ff2d24; box-shadow: 0 0 5px #ff2d24;"></i><i style="left: 6px; background: #14d860; box-shadow: 0 0 5px #14d860;"></i></span>Start Christmas now</span></sc-if>
        <sc-if value="{{drained}}"><span class="chip drained">Started 7:40 PM &middot; <u>Undo</u></span></sc-if>
        <sc-if value="{{moving}}"><div class="chips"><span class="chip on">Moving</span><span class="chip">Hold it still</span></div></sc-if>
        <span class="say">Say another look</span>
      </div>
    </div>
  </div>
  <div class="abs" style="left: 12px; top: 766px; width: 366px; height: 68px; border-radius: 34px; background: rgba(26,28,34,.8); border: 1px solid var(--edge-hi); display: flex; align-items: center; padding: 0 10px; gap: 4px; font-size: 12px; color: var(--ink-2);">
    <span class="orb" style="width: 46px; height: 46px;"></span>
    <span style="flex: 1; text-align: center;">Your evening</span><span style="flex: 1; text-align: center;">Rooms</span><span style="flex: 1; text-align: center;">Cameras</span>
  </div>
  <div class="abs" style="left: 12px; right: 12px; top: 92px; display: flex; gap: 5px; justify-content: flex-end; z-index: 9;"><sc-for list="{{flips}}" as="f"><span class="{{f.cls}}" onClick="{{f.go}}">{{f.label}}</span></sc-for></div>
</div>
'''
PHONE_JS = r'''
class Component extends DCLogic {
  renderVals() {
    const step = this.state.s || Q.get('step') || 'Nov 28'
    const started = step !== 'Nov 28'
    const why = started ? 'On at dusk. Christmas started early, so that is how it looks.' : 'On at dusk because it keeps evenings, in its everyday warm white.'
    const two = why.length > 40
    return {
      ...lamp(true), why, barTop: two ? 338 : 315, cardTop: two ? 430 : 407,
      lookName: started ? 'Christmas' : 'Its everyday light',
      lookWhen: step === 'Just started' ? 'Now' + DONE + 'Jan 6' : step === 'Nov 29' ? 'until Jan 6' : '',
      lookWords: started ? 'Red and green, chasing each other slowly' : 'Warm white until Christmas starts on Dec 1.',
      offer: step === 'Nov 28', drained: step === 'Just started', since: step === 'Nov 29', moving: step === 'Nov 29',
      flips: flipsOf(['Nov 28', 'Just started', 'Nov 29'], step, (x) => () => this.setState({ s: x })),
    }
  }
}
'''

OUT.mkdir(parents=True, exist_ok=True)
(OUT / 'Today.dc.html').write_text(board(TODAY, TODAY_JS))
(OUT / 'OfferA.dc.html').write_text(board(OFFER, OFFER_JS))
(OUT / 'PickB.dc.html').write_text(board(PICK, PICK_JS))
(OUT / 'SayC.dc.html').write_text(board(SAY, SAY_JS))
(OUT / 'OfferAPhone.dc.html').write_text(board(PHONE, PHONE_JS))
(OUT / 'OfferAHandB.dc.html').write_text(board(AB, AB_JS))
print('ok')
