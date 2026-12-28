<!-- SPDX-FileCopyrightText: 2026 Temitope Adeyeri -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Working in this repository

For coding agents, and for anyone configuring one. [`CONTRIBUTING.md`](CONTRIBUTING.md) is the
contract — the rules that do not change, what CI checks, how commits are written — and this file
does not repeat it. What follows is the part that is learned rather than documented: the order of
work, the instruments that lie, and the decisions already made that should not be reopened.

Run `tools/dev.sh` first, in any session. It prints where this checkout was left, what is
installed, and what is still listening on a port from yesterday.

---

## 1. A screen is drawn before it is built

**Anything that changes what the panel looks like starts as an artboard, and the artboard is
reviewed before a line of `app/src/` is touched.** Not a description of a screen, not a plan for a
screen — a drawing you can open, at the size of the real display.

This is the rule with the most history behind it. Work that skipped it has been rejected for
looking "basic" while having every part correct, because composition is not a list of parts and
cannot be reviewed as one. Work that followed it has been settled in a single message.

**How it is done here.** The boards live in `design/`, one directory per area, each with a
`canvas.json` that places every board and every note on a canvas:

```sh
tools/dev.sh design        # the contents of design/: search, each collection read in order or on its canvas
```

A board is a `.dc.html` file: the markup carries the design's real values — colors, sizes, spacing,
radii, shadows — and `canvas.json` gives it an `x`, a `y`, a `title`, and an annotation beside it
saying what it argues. Boards that need state extend `DCLogic` in a `<script data-dc-script>` and
interpolate `{{ dotted.paths }}`; `data-props` turns a value into a chip you can flip while looking
at it, which is how one board covers fifteen weather conditions instead of fifteen boards.

A collection's `canvas.json` also carries its `name` (unless an `index.html` gives one) and its
`areas` — the parts of the house it is about, `["Light strips"]` — which is how the viewer's contents
group it; `tools/artboards/lib.test.mjs` fails on a collection without them. When a direction is
picked, say so on the page it was picked on, either as `"decided": {"on": "2026-10-01", "chose": "A,
with B's row"}` or as a note headed `DECIDED 1 OCTOBER 2026`; the viewer reads either, puts it at the
top of the page, and opens the canvas on the board that won.

A collection drawn in another worktree is on the viewer's front page under **From other checkouts**
until its branch is merged, marked **Waiting for you** while nothing on it says what was picked. Ask
for a pick by the collection's folder name; search finds it by that, from any checkout.

The wall is **1440×900**. The phone is **390×844**. A board that argues about another screen says so
by being that size.

**The shape of a design change.** Every collection in `design/` follows it:

1. **`Today.dc.html`** — what the screen looks like *now*, drawn from the shipped panel. Without it
   there is nothing to compare against and every later board is an assertion.
2. **The directions** — two or three boards, each a whole answer, named for what they argue
   (`CapA`, `DemoteB`, `LeadC`). Never one proposal. If a visual note has to be repeated, that is
   the signal to stop re-reading the words and draw the variants instead: three pictures have
   settled in one message what two rounds of careful measurement got wrong, because measuring the
   wrong edge precisely is the failure mode, not sloppiness.
3. **The note beside each board** — the case for it, in prose, in `canvas.json`. A board with no
   argument is decoration.
4. **The user picks one.** Offer "something else — I'll describe it" as a real option; the intended
   answer has been outside the candidate set before.
5. **Then build it**, and pin the arrangement with a test that fails on purpose if it drifts
   (`app/tests/rooms.test.ts` is the model). The picture the user chose is the spec.
6. **Leave the rejected boards in place**, on their own canvas page, with their cases intact. They
   are the record of why the shipped thing is the shipped thing. Name that page after the one it
   lost on — `"Held dark, and why: not chosen"` — and the viewer folds it in at the end of that page.

**Changing a screen that already has boards means changing the artboard first, then the test, then
the code** — in that order. The alternative is a test that pins the panel to a drawing nobody
updated.

**When it is done, compare.** Screenshot the built panel at the board's exact size against the
board, and judge the composition, not the checklist: cards edge to edge, mixed sizes composed as
drawn, no dead space where something was removed, the whole thing one screen on a wall with nothing
to scroll.

Two design sheets are generated from code rather than drawn, and CI enforces it:
`design/Devices.dc.html` from `app/src/art.ts`, `design/Weather.dc.html` from `app/src/sky.ts`.
Change the drawing code and run `npm run art-sheet` / `npm run weather-sheet`.

---

## 2. Reach for the instrument that observes the real thing

A green from the wrong instrument is worse than no green, because it gets reported as verification.
Every one of these has already shipped a bug.

- **Typecheck the panel with `npx vue-tsc --noEmit -p tsconfig.app.json`**, or just `npm run build`.
  `-p tsconfig.json` exits 0 having checked nothing under `src/` — the root config is a solution
  file that only references the real projects. A fast, silent pass over a large source tree is the
  tell.
- **The e2e suite grades `app/dist`, not your working tree.** `playwright.config.ts` serves
  `../dist` on :8399. Rebuild first, or run with `BASE=http://localhost:<your vite port>`. A
  regression test has passed here with its fix deliberately removed.
- **`test-results/` is shared.** Two sessions running playwright in this checkout delete each
  other's traces, which surface as `ENOENT .playwright-artifacts-N/traces/...` and read exactly like
  real failures. Pass `--trace=off --output=<a private dir>`, and `--workers=1` if anyone else is
  running.
- **For motion and layout, trace frames — do not judge from screenshots.** A screenshot takes
  150–250 ms in playwright, longer than most of this panel's transitions, so it routinely misses
  what it is being asked about. Inject a rAF sampler with `page.addInitScript` that records computed
  styles, `getBoundingClientRect()` and `scrollLeft` each frame, and read it back. Then take one
  slowed-down screenshot to judge how it looks. Report the distinct positions you saw, not "it
  works".
- **Check the brain is not older than the code** before debugging a "the panel looks wrong" report:
  `ps -eo pid,lstart,command | grep [m]ain.py` against the mtime of the hub file involved. A hub
  started this morning serves the older shape of `/home` and the panel renders it without
  complaint, so a missing field reads as a missing feature. `tools/dev.sh` prints the age of
  everything listening.
- **Never start a second brain against a real house** to test something. It reads their live Home
  Assistant and will attempt driver provisioning. Use `HUB_PORT` and `HUB_DATA`, and say that you
  did.
- **To see a screen against real rooms, borrow a house's brain rather than standing one up.**
  `tools/dev.sh live [host]` serves the panel from this tree, hot reloaded, and hands every path the
  brain owns to a hub that is already running — nothing is started here and nothing is pushed there.
  It is the answer to the rule above, and it inverts the stale-brain trap: that hub follows released
  code, so a route you wrote this morning comes back 404 and draws as a missing feature. The mode
  prints how far this tree is past that brain before Vite starts, and you are expected to read it.
  Two things it cannot do: every tap is that house — their lights, their names, their Restart button
  — and the Advanced door and driver links point at your own machine, because they are built from
  `location.hostname`.

---

## 3. This checkout is shared

More than one session works in this tree at a time, and the git index is shared both ways.

- **Always `git commit -m "..." -- <paths>`.** Never bare. A bare commit ships whatever the other
  session has in flight under your message.
- A new file is untracked, so `commit -- path` refuses it. `git add` **only your own** new files
  first, then commit with the full path list.
- **A sweep can land half a change, and that reaches houses.** A commit once took an `api.py` edit
  without the `updates.py` edit it called into; the hub follows `main`, updated itself overnight,
  and every tap on Install answered 500. The update's own safety net passed it, because a build that
  is wrong on one route still answers `/alive`.
- After a change spanning files, prove each half landed: `git show HEAD:<file> | grep -c <marker>`
  for every file. A caller in `HEAD` with its callee still in your working tree is the dangerous
  shape.
- Diff a file you did not create before committing it, and re-read any file before editing if
  minutes have passed. If someone else's lines ride along, say so rather than letting it pass.
- Expect your own uncommitted work to disappear into their commits. Check `git log` before assuming
  an edit was lost.

- **Push a branch at its first commit** (`git push -u origin <branch>`, never with `development`
  as its upstream). A session ends and its worktree is forgotten; a commit on no remote is then one
  `rm` from gone. `tools/dev.sh` names any checkout or branch holding such work, `tools/dev.sh
  checkouts` lists them all, and `tools/dev.sh tidy` removes only what is merged and clean, after
  asking. Work a session leaves uncommitted when it ends is kept under `refs/wip/` by the
  `SessionEnd` hook in `.claude/settings.json` (`tools/wip-snapshot.sh`), without touching the files.

Branch off `development`; pull requests target `development`, not `main`.

**A session finishes its own pull request** (18 December 2026). Once its checks are green, the session that
opened it merges it, deletes the branch on the remote and locally, and removes the worktree it made
(`git worktree remove <path>`, then `git worktree prune`). A merged branch or a forgotten worktree left behind is
clutter that `tools/dev.sh` then has to report on every session. On red, fix it or say why it can't be fixed
there. The one wait is a pull request that is waiting on a person: boards with no pick yet, or a question still
open. Say that is why it is open. Push to a branch only while its pull request is still open
(`gh pr view <n> --json state`): once it is merged, a follow-up is a new branch and a new pull request.

---

## 4. Panel rules that nothing catches for you

- **`app/src/panel.css` is one flat global sheet with no scoping.** A class name that already exists
  does not conflict loudly — the later block silently wins and restyles the *other* component. Before
  adding a block, `grep -n "^\.name" src/panel.css` for every class in it. Afterwards, open one
  unrelated screen with a similar vocabulary and look at it. `npm run lint:css` now catches the
  duplicate itself, which tsc, eslint and e2e never did — both screens still render — but it cannot
  tell you which of the two blocks was the one you meant, so the looking still matters.
- **Colors the tokens have named are spelled with their name.** `--lamp`, `--live`, `--danger` and
  `--lamp-ink` each carry a `-rgb` companion, so a wash of one at any strength is
  `rgba(var(--lamp-rgb), .3)` rather than the channels written out. This is not tidiness: the accent
  had been spelled out by hand 71 times, and retuning it would have recolored some of the house and
  left the rest behind. `lint:css` fails on a literal from the palette. A shade the palette does not
  have is still yours to write — and the radius scale is three steps, so an off-scale radius is
  allowed too. Snapping either to a scale changes how the panel looks, which means an artboard
  first, per §1, not a lint fix.
- **Nothing vanishes under the finger that touched it.** A card or chip the person just acted on
  keeps its place, drained, saying what it now is and when — and doubles as the undo. It may only be
  taken away at a moment nobody is watching: the wall going to rest, the app going behind another,
  or a long backstop. Even a one-second fade is wrong; the trigger is not duration, it is that the
  person is still looking. This is the `done` map in `app/src/store.ts`, swept by `App.vue` — extend
  it rather than inventing a second per-screen timer. A scene ("Everything off") is the exception:
  the row emptying is its confirmation.
- **Emitter colors are not screen colors.** Never drive an LED with the panel's palette tokens.
  `--lamp`, `--live` and `--danger` are pastels chosen to read as ink on a dark field; an LED gives
  the eye no reference, so a pastel emitter reads as white. Indicator colors want the off-channels
  near zero. And write a WS2812 **only when the color changes** — it latches, and on the bridge
  puck's marginal data line, rewriting a steady color at 25 Hz turned one misread frame into
  twenty-five a second.
- **Preview panel states with query params** rather than clicking through: `?setup=1&page=rooms`,
  `?sheet=add`.

---

## 5. Product decisions already made

Do not reopen these, and do not propose around them.

- **Out of the box.** The box is for a non-technical person: plug it in, open `hub.local`, answer a
  few questions on screen. **No household should ever need to open Home Assistant's UI** — the
  Advanced door is a last-resort curiosity, not a path any task depends on. Home Assistant stays the
  rented engine; independence is from its UI, not its APIs. Prefer a conversation on screen over a
  config file, and never surface entity, YAML or Home Assistant vocabulary in the panel.
- **The host is not only a Pi.** A NUC or mini PC is the likely customer box; the Pi 5 is the floor,
  not the design point. Size heavy work (speech, models) to the detected host class, say which tier
  is running, design for the large tier and keep the small one working.
- **Away from home is pairing plus a maker-run relay plus a real certificate per hub on
  `elyir.app`.** Do not propose Tailscale, a VPN, or a cloud tunnel again — a second app and a
  vendor login make the hub feel inauthentic, and one app is the product. The LAN stays open when no
  code is set.
- **Everything the maker runs moves to Cloudflare, and away from home becomes the app's own connection**
  (22 December 2026, `docs/cloudflare.md`). No servers of our own: the apps' files on Pages, the account, Bench Cloud
  and the registration service as Workers on D1, the video relay as Cloudflare's TURN. Away from home is paused until
  somebody pays for it (the maker uses a VPN to their own gateway meanwhile). hub.elyir.com tells somebody who already runs a VPN into their home network that the app works through it, with its cautions (23 December 2026); nothing in the app or on a wall suggests one, then
  is a WebRTC connection from the app to the hub, introduced by a Durable Object and checked against the hub's key from
  pairing, so Cloudflare carries only encrypted bytes as the relay did. Not a Cloudflare Tunnel: it decrypts at the
  edge. Once that is built, the certificate per hub, the hidden names on `elyir.app` and the at-home nameserver go.
  Follow the order in that document; each step leaves everything working.
  **The registration service moves together with that connection, and the relay's box carries houses until it does**
  (23 December 2026, `docs/away-direct.md`, all four recommendations). The channel lives in the Elyir Home app's page,
  not in the shells, so a browser signed in to Elyir Home gets away too; it is used at home as well, so the at-home
  names and their nameserver go; the hub's end is `door`, a Go program (Pion) beside the brain, in place of `frpc`;
  the printers follow in astromech, and the box waits for them.
  **A phone loads the panel's files from Cloudflare, at the version its hub runs** (23 December 2026,
  `docs/away-direct.md`). CI publishes every panel build by commit; everything that is the house (requests, events,
  pictures, video) comes over the channel. This takes back "the panel always comes from the hub" for phones only: a wall
  and `hub.local` still load it from the hub. A hub can no longer put code on a phone.
- **Maker-run infrastructure is Terraform, always.** Never propose a Cloudflare dashboard click, a
  hand-made DNS record, or a manually created API token as a step. Runtime work (a house
  registering a name) belongs in a service that calls an API, not in Terraform state. Prefer the
  design that needs no per-house DNS write at all.
- **A typed command box came before voice, and the three-household field test is deferred
  indefinitely.** Do not schedule it. Simple commands stay deterministic — a fixed grammar, no model
  — and the model handles only the rest.
- **An arrival announces itself quietly, and takes a screen only where it was asked for**
  (22 September, `design/knock/`, direction C with A). A knock is one line in the band and a dot on the
  `+` door, exactly as a thing found on the network already is; it fills the page only when somebody is
  already on Add. The line is its own for an hour, then folds in with anything else waiting, and goes
  when the thing stops knocking; the dot stays. **Add is not a tab and must not become one** — the tab
  row is three (the time of day, Rooms, Cameras) and Add is its own round door in the bar, beside This
  house. And **Add is a thing you do**: it scans while it is open, which is the one moment when spending
  the radio is free, and is what lets the background scan be quietened. Built 22 September; the two
  rules are `stripSheetOpen()` and `waitingBand()` in `app/src/adding.ts`, pinned by
  `app/tests/adding.test.ts`, and the two speeds are `LOOK_EVERY`/`LOOK_HOLD` in `brain/hub/strip.py`.
- **The Rooms tab is the ranked bento**, direction A, with quiet rooms as an index of rows and the
  bento (not the index) ending flush. `RoomGrid.vue` still serves the Stack home, Rail home and Wall
  view unchanged.
- **A strip the controller holds dark says so where you reach for it** (1 October,
  `design/controller-panel/`, held: A with B's row). Its tile reads Staying off with the reason, the room
  gets a Why?, a tap opens the pane and never a switch that cannot work, and Needs a look carries its row
  first. Running hot and the 5 A hold are the light behaving and never change the tile. A second strip is
  asked once, with the strips as the picture, Part of this light first, and can be joined or split later
  from its line; how many wires a strip has is the controller's to find out, and a person is asked only
  when it says it could not tell. Pinned by `app/e2e/controller.spec.ts`; the words are
  `brain/hub/controller.py`'s.
- **Away from home is asked for when somebody wants it, and a house's name is never on a screen** (13 December 2026,
  `design/one-address/`, B; it replaces 1 October's address step, `design/address/` and `design/away/`). Setup has no
  step for it. The first time somebody sets a phone to Anywhere on People, the house says away from home isn't on
  yet, with the price in the open and stop any time, and a code to pay on a phone, never on the shared wall screen;
  until then that phone works at home. It is offered only when the service says it can be paid for (`/offer`).
  The hub's row is Away from home: On, or Off and how it turns on, with no button to turn it on. Underneath, each
  house still has a name of its own on `elyir.app`, made up by the hub (`hidden_name()`), never chosen and never
  shown: the relay carries by it without reading anything. Every phone switches to the Houses app once, and the
  app adds a house from its code alone. Pinned by `app/tests/address.test.ts`, `app/e2e/address.spec.ts` and
  `brain/tests/test_address.py`; the brain's half is `brain/hub/address.py`, the host's `driver-layer/host/away.sh`,
  the maker's `relay/service`.
- **A second screen joins the house's hub; it never builds a second house** (7 October, `design/companion/`, C).
  One home engine per house. A wall screen in a house that has a hub says whose house it found, asks for the
  passcode (or a yes from another screen), then asks which room it is in. It opens on that room and wakes to it.
  The shells open the panel with `?screen=1`. Pinned by `app/e2e/companion.spec.ts` and
  `brain/tests/test_api_screens.py`. Do not propose a screen that keeps a standby copy of the house running.
- **The roofline is one light that keeps its own evenings; the occasion only decides how it looks**
  (1 October, `design/roofline/`). Several controllers are one tile. Evenings are asked once at the end of an
  outside light's setup, like a porch light, and an occasion still turns nothing on. The occasion owns
  its motion and the only control is Hold it still -- there is no list of effects, and strips inside stay
  still. A household changes a look by saying it in the command box (a fixed grammar, five words of
  motion, no model), and it plays on the roof before it is kept. The way round is asked in the yard only
  once a chase is wanted. `brain/hub/roofline.py`, pinned by `brain/tests/test_roofline.py`.
  **Dates decide unless the household says otherwise** (28 November, `design/roofline-early/`, A with B's
  colors and C's sentences). In the four weeks before an occasion its look card offers Start it now; started,
  it is kept, ends on its own day, and Only for occasions counts it, with Back to the dates as the way back.
  The roof's eleven colors are a row on the same card, kept for the occasion showing (or every day) with the
  occasion's motion; Hold it still is still the only motion control, and Back to ours undoes them. "start
  Christmas", "no more Christmas" and "back to the dates" are in the fixed grammar. Pinned by `StartedEarly`
  and `ColorsByHand` in `brain/tests/test_roofline.py`, `app/tests/roof.test.ts` and
  `app/e2e/roofline-early.spec.ts`.
- **Every Elyir product with a screen starts the same way** (7 October, `design/boot/`, J). *elyir* is
  written by hand, the dot of the i lights like a lamp and breathes, slowly, then glides into the
  product's own mark (the hub's is the house) and breathes there until the product is ready. No logo
  card, no progress, no words but the name -- one sentence only if a start is slow. The name and the lamp
  are shared frame for frame; a product brings where the dot lands and when it is ready. `startup/`,
  pinned to the board by `startup/startup.test.mjs`.
- **The wall brings its own keyboard, shaped to the field** (7 October, `design/keyboard/`, C). The wall unit's
  Linux has none, so the panel draws one there and only there (worked out, not passed in: a wall screen in Chromium on Linux, `onWall` in `keys.ts`; `?wall=1` only forces it for previews); phones
  and tablets keep theirs. Docked along the bottom on the panel's glass, the page moving up just far enough: a
  keypad for digits, letters otherwise, and for the command box letters with the house's own completions above
  them -- every one a sentence the grammar runs, never a guess. `app/src/Keys.vue`, `keys.ts`,
  `Commands.complete`; pinned by `app/tests/keys.test.ts` and `app/e2e/keyboard.touch.spec.ts`.

- **The phone app is a native shell around the Houses app, never Capacitor and never a second panel** (19 October
  2026, `docs/apps.md`, Decided). Swift and Kotlin in `elyir-labs/home-hub-apps` under Apache-2.0, never in this
  tree; the panel always comes from the hub and is never bundled. One pretend house, run in the browser at
  `hub.elyir.com/try` (never a name on the shared `elyir.app`), serves the website, App Review and anyone without a box yet. What the stores require is listed
  there and settled before shell code. The address offer inside the app is `design/store-app/`, C: on the US
  storefront its button opens the payment page in the browser, on every other storefront setup has no such step.
  Pinned by `app/tests/storefront.test.ts` and `app/e2e/houses.spec.ts`.

- **A phone uses one app, Elyir Home, and the browser is only for a guest** (18 December 2026, `design/one-app/`, A).
  Every phone opens its houses in the store app, signed in with the Elyir account, and nowhere else: no Add to Home
  Screen, no hub.local icon, no move, no eight letters. hub.local on a phone offers the app, or Just use it now for a
  guest who installs nothing. A new phone at home asks to join the house on its Wi-Fi and a phone already in says yes
  (or the wall, with its passcode); somebody beside you scans a square on your phone; an invite is for somebody who is
  not there. Every house is in the app whether or not it pays for away; Anywhere is the paid switch, not the way in. The
  app finds a new hub on the first evening and sets it up (`design/setup-network/`'s B). Houses is renamed **Elyir
  Home**, beside Elyir Home Hub, at `home.elyir.com` (never on `elyir.app`; `home.elyir.app` holds the at-home names),
  and inside it the place is a home (`design/home-word/`, 23 December 2026). This takes back "nobody signs in to use the house" and "every phone switches to
  the web address once". Not built yet.
  **An old Home Screen app is left where it is** (22 December 2026, `design/home-move/`, A). An iPhone keeps a Home
  Screen app's houses, passes and notifications with the address it was added from, so `houses.elyir.app` keeps serving
  the same app and nothing inside it changes or asks anything. Everything else goes to `home.elyir.com`: links, the
  houses' own screens, a new Add to Home Screen and the store app; a browser tab at the old address hands its houses
  over and goes there. Both addresses are served by the relay, and hubs, the account and Bench Cloud accept either.
- **We watch our own services from the outside, and never the visitor or the house** (25 October 2026). Uptime, the
  relay's health and the site's traffic are read from what Cloudflare, Hetzner and GitHub already see, with no new
  vendor: `watch/`, a Worker that checks each service every minute and mails the operator, and reads the relay's numbers
  from `/alive` with a key derived from the relay token. The site counts page loads on the server, a number per page per day and nothing about who
  (`site/functions/_middleware.js`, said on its privacy page). No script on the site counts visitors, Cloudflare's own beacon included: `site/_headers` refuses any script
  or request to another site, so one added at the edge is blocked too. Nothing in a hub sends crash reports or
  analytics, and Home Assistant's own analytics are left off. When a hub misbehaves, the household sends a
  diagnostics bundle themselves (`docs/shipping.md`). The one line allowed out is the update check-in in
  `docs/updates.md`. Pinned by `site/site.test.mjs`, `tools/nothing-reports.test.mjs` and `brain/tests/test_ha_setup.py`.
- **The Brilliant work lives in a repository of its own, and public code never reaches into it**
  (5 October 2026). This repository is public and every hub clones it whole. The bridge puck here (`puck/`) is
  the hub's own device -- cable, finding the hub, updates, the ear, errands, its light -- and it is whole
  without the wall-switch mesh. That mesh, the Brilliant tools and their notes are in `home-hub-brilliant`,
  linked into a build as `puck/private` (gitignored) and read through `private/*.ini`; nothing in this tree
  may include, import or name a file there. Two kinds of image follow, `<n>` and `<n>+mesh`, and neither a
  hub nor a puck ever hands one to the other (`Bridges.kind()`, `fwupdate.cpp`). A house's own names, keys
  and network scans never come into this tree either: the secret scan in CI and `tools/hooks/pre-commit`
  are there for that.
  **Bluetooth Mesh as the standard defines it is public; what is Brilliant's stays private** (30 November 2026).
  Devices we make will join the same mesh, so the standard's own parts live here in `puck/lib/mesh/`: key
  derivation, the network and transport layers, the provisioner's handshake, each checked against the
  standard's sample data. The private module builds on that library. Brilliant's vendor model, its fields,
  how its switches are found and set up, and every note about them stay in `home-hub-brilliant`. The rule
  above is unchanged: nothing here includes, imports or names a file there. Moved so far: the crypto and the
  provisioner. Still to carve out of the private `mesh.cpp`: the proxy link and message handling.
- **There are two hubs, one image, and the house always comes first** (20 October, `docs/host-tiers.md`). **Hub**
  (CM5 or Pi 5) runs the house, the voice and music to the speakers. **Hub Plus** is an off-the-shelf N100/N150 mini
  PC, 16 GB and 512 GB, flashed with our image, with no ODM. It adds films, camera recording and the assistant. A box is
  offered what `driver-layer/host-tier.sh` measures (`HOST_CAN`), never what it is sold as. Films need a video
  encoder, so a Pi never gets them. Every extra runs under the `x-extra` caps in `driver-layer/docker-compose.yml`, and
  a light never waits on a film. Pinned by the tiers group in `driver-layer/host/tests.sh`.
- **What a screen is, and which way up, are set on the screen itself** (22 October, `design/this-screen/`, A with C's
  pill). A screen has a This screen page, and its door says what it is: "Hallway · shows Maple Court" or "runs the
  house". Which way up is any of four, each picture the panel turned that far from now, so the one that looks upright
  is the answer; the first thing a new screen shows carries one pill drawn the other way up. What it does is asked with
  both answers written out and changed only at the screen, with no passcode, for restarting's reason. The screen
  answers through `startup/screen-helper.py`, and `startup/role.sh` changes the unit by running first boot again.
  Pinned by `app/tests/thisScreen.test.ts`, `app/e2e/this-screen.spec.ts` and the `changing` group in
  `driver-layer/host/tests.sh`. A tall home is not designed yet: do not promise a tall wall until it is.
- **A screen that can't reach the hub says so before anyone taps** (9 October, `design/out-of-reach/`, C with
  B's card). An open live connection is not proof: the screen makes a fresh request every half minute, and two
  misses put a band along the foot ("Changes made here aren't reaching the hub", since when, the switches on the
  wall still work). The corner stops saying Connected. While cut off, a tap guesses nothing, and the card it
  touched says Still on rather than flipping back. A request that never arrived names the hub; only one the hub
  answered with a failure names the light. The band replaces the Reconnecting banner. Pinned by
  `app/tests/reach.test.ts` and `app/e2e/reach.spec.ts`; the rules and words are `app/src/reach.ts`.
- **A hub whose engine refuses it lets itself back in, and asks for a person only when it can't** (17 December 2026,
  `design/reconnecting/`, A). It signs in again with the password it made at setup and kept; if that is refused too,
  the host sets a new one with the engine's own command and starts the engine again (`host/rekey.sh`, whose request
  carries nothing), at most once an hour. Meanwhile every screen says only The hub is starting, and What happened keeps
  one line after. Only when both fail does a screen say The hub can't get back into its records, with Restart the hub
  (a full restart) and Start over. The corner never says Connected while the house behind the hub isn't working.
  `brain/hub/rekey.py`; pinned by `brain/tests/test_rekey.py`, `app/e2e/reconnecting.spec.ts`, `app/tests/reach.test.ts`
  and the `rekeying` group in `driver-layer/host/tests.sh`.
- **A hub with no cable makes a Wi-Fi of its own, and the code on its label joins it** (19 October,
  `design/setup-network/`, A now, B once there is an app). Only while it is on nothing, never without the password
  printed under it, and gone once it is online. The phone's sign-in sheet opens on the panel's own Wi-Fi step, where
  a card that can do both tries the house's Wi-Fi without dropping the phone. Holding the label's password lets a phone
  give the hub a Wi-Fi and nothing else. B (the same over Bluetooth, no network switch) waits for an app, because
  Safari has no Bluetooth. Pinned by `app/tests/wifi.test.ts`, `app/e2e/setup-wifi.spec.ts`, `brain/tests/test_setup_wifi.py` and the
  `setting_up` group in `driver-layer/host/tests.sh`; the host's half is `host/network.sh`.
  **A way in is on the screen only once it works** (21 November, `design/own-wifi/`, A). The first start offers the
  hub's own Wi-Fi only when `network.sh` has it up: in the modem, the cable alone until then; on nothing, the first
  start's own line until then, and "Plug the hub into your router" if the card couldn't make one. A card that lists
  hosting and joining at once and refuses the second interface hosts on its own. Pinned by the `offering` and
  `setting_up` groups and `startup/startup.test.mjs`.
- **A hub with a screen and no network asks which Wi-Fi on that screen** (22 October, `design/screen-wifi/`, C). The
  question is the phone's, before Welcome home, with the hub's own Wi-Fi as a code beside it; whichever is started
  first wins, and a phone on the hub's Wi-Fi gets the screen to step aside. A screen nobody can touch or point at shows
  only the code. Only the screen plugged into the hub is told the password (`network.setup-key`, Caddy's `screen`
  stamp, believed only from loopback). Pinned by `app/tests/wifi.test.ts`, `app/e2e/screen-wifi.spec.ts`,
  `brain/tests/test_setup_wifi.py` and the `setting_up` group in `driver-layer/host/tests.sh`.
- **A hub on its USB stick asks before it erases the drive beside it** (20 October, `design/move-to-drive/`, A with
  B's sheet). An empty drive is moved onto without asking; anything else only on the screen. First run opens on the
  question, naming the drive and what is on it, and erases only on the typed word; Keep is an answer, and This hub's
  first row offers the move again on a hold, behind the passcode. There is no band on Home for it. The move happens
  at the start of a boot with the disk read-only (`host/move-early.sh`), the host checks the drive's serial against
  the one the screen showed, and the stick is never written, so one stick sets up hub after hub. Pinned by
  `app/tests/drive.test.ts`, `app/e2e/move-to-drive.spec.ts`, `brain/tests/test_drive.py` and the `moving_in`,
  `moving` and `describing` groups in `driver-layer/host/tests.sh`.
  **The stick is never a hub, and the keys choose** (19 November, `design/move-to-drive/`, keys-2 A and C, stick-try A).
  The stick sets hubs up or holds one try. Every question on it lists its answers as cards, each with its own letter;
  the safe one starts highlighted, Up, Down, Tab or the wheel move the highlight, and Enter or the letter picks. Erase
  still goes to the box where Enter erases only once *erase* is typed. Beside a drive with something on it and nobody
  answering, a start becomes a try and restarts onto it. A try runs on an overlay over the stick's system, whose device
  is read-only before anything mounts it (`x86-image/try-premount.sh`, `try-root.sh`, `host/try.sh`); a move takes the
  try along and empties it. Pinned by the `trying`, `stick_root` and `growing` groups and by `x86-image/stick-e2e.sh`,
  which starts the image as a USB stick beside a drive on every change to it.
  **Done is said by the drive; a failed move says so** (21 November, `design/move-to-drive/`, after-move: C, and B).
  A hub just moved onto its drive starts there even with the stick left in, and its first start says the stick can
  come out while it is still plugged in. A move that stops asks whoever typed erase to try again or carry on from the
  stick, never saying the drive is unchanged, and keeps what the copy said with the try. Pinned by
  `startup/startup.test.mjs`, the `moving_in` group and the stick e2e's D.
- **Restart picks how deep, and believes the person sooner** (9 November, `design/restart/`, A with C's card). The
  door on The hub is one Restart and the hub chooses: the smallest, unless somebody asked for one in the past half
  hour and is back, when the next comes first with the one they tried beside it ("Full restart again"). A change the
  machine is waiting to start again for is said on the Restart row, and done at the hub's minute of the night if
  nobody does it. A full restart that did not bring the hub back is followed by the watchdog powering it off and on,
  at most once in six hours. All three, side by side, are only on For working on the hub. `brain/hub/restart.py`,
  `driver-layer/host/owed.sh`, `driver-layer/host/watchdog.sh`; pinned by `brain/tests/test_restart.py`,
  `app/e2e/restart.spec.ts` and the `watchdog` and `owing` groups in `driver-layer/host/tests.sh`.
- **Leaving a house: erasing is on The hub, handing over is on People** (1 November, `design/leaving/`, B). Start over
  is the last row of The hub: behind the passcode, refused outright on a hub with none, only in the house, and a hold.
  It erases everything that is the house, keeps what is the unit's (what it updates from, its name on the network, its
  own Wi-Fi), forgets the house's Wi-Fi, makes every secret again, gives the web address back and stops its payments,
  and opens on Welcome.
  Moving out, on People, hands the house to the next people: its rooms, lights, routines and screens stay, and the
  phones, passcode, people, history, Wi-Fi, sharing and the services signed in through the cloud go. A device such a
  service brought goes back to its old room and name when the next people sign in to the same service (`returning`). Taking the hub along is Start over with a backup,
  not a third answer. A hub with no screen and no code is switched off and on three times, then the label's code. Start
  over is `driver-layer/host/reset.sh` and `StartOverSheet.vue`; Moving out is `brain/hub/handover.py`, the same script's
  `people` mode and `HandOverSheet.vue`. Pinned by `app/e2e/start-over.spec.ts`, `app/e2e/handover.spec.ts`,
  `brain/tests/test_handover.py`, `brain/tests/test_api_lock.py` and the `starting_over` group in `driver-layer/host/tests.sh`.
- **The hub's front page is Elyir Bench's shape, with one line for a hub ready to plug in** (16 October,
  `design/site/`, D). It lives at `hub.elyir.com`, as Bench lives at `bench.elyir.com`; never under `elyir.app`, where
  names are houses' own. On a computer, Put it on a computer you have leads; on a phone, Try it live. Under the two
  buttons, one quiet email box for anyone who wants one ready to plug in, writing to the one Elyir waitlist. Further down
  it says what the hub does, what it works with (naming only makers the hub's own code knows) and answers the questions
  a buyer asks, all open, and the pretend house on a page of its own leads back (2 November, `design/site-more/`, D).
  Beside the pretend house, Set one up from the box opens a pretend hub's whole first run, Wi-Fi first, its bar saying
  what a real hub does off the screen (2 November, `design/try-setup/`, A; `?box` in `app/src/try.ts`). Its
  pictures are the panel on the pretend house with `NAMES=plain` (`npm run site-shots`), never somebody else's show or
  brand: the living room on the wall and the phone, then the wall through a day, each in the visitor's own light or dark
  (28 October, `design/site-pair/`, D). A shared link shows the light wall alone, no words (1 November,
  `design/link-preview/`, B). `site/`, pinned by `site/site.test.mjs`; made by `site/terraform/`, deployed by `.github/workflows/site.yml`.
- **Music lives on the speaker's card, and every hub plays it** (20 October, `design/music/`, A with C's sentences).
  A quiet speaker offers Play something and its last two things again; one pane chooses what (left) and which rooms
  (right, this room ticked); music in several rooms plays in step and is a row of rooms on the card; the command box
  plays by name ("play Dinner in the kitchen") from a fixed grammar, completing only what the house has played. The
  wall's tabs stay three. Music is on every hub, a Pi included; films are Hub Plus's (`design/media/`). Music has no
  lamps rule. A player is a room, a name and a kind, the kind is open, and the panel never branches on it. **Spotify
  plays only on speakers that have it built in**: the music engine's Spotify parts and AirPlay receiver are never
  switched on and nothing on screen offers them, until there is a partnership. Pinned by `app/tests/music.test.ts`,
  `app/e2e/music.spec.ts` and `brain/tests/test_music.py`; the engine and its setup are `brain/hub/music.py` and
  `docs/music.md`.
- **The Elyir account pays for a house's address, and the house belongs to it** (21 October, `design/account/`, B).
  It is the same account as Elyir Bench, at `account.elyir.com`. The code at the end of the address step opens it
  instead of a bare payment page, and it pays the relay as a ticket payer beside Bench Cloud, so the relay stays the
  only place that checks money. On the wall it is never called "Account", which is already the page for the services
  the house signed into; it is "Elyir account" in full.
  **Signing in opens the house; the code stays for anyone without an account** (12 December 2026,
  `design/account-signin/`, B; this takes back "nobody signs in to use the house"). In the Houses app, Continue with
  Apple, Google or email lists every house the person belongs to or was invited to, and Open asks the account for a
  pass good once for two minutes, which the house checks with the account before it lets the phone in. The account
  remembers houses and vouches for people; each house decides, keeps its own list, and drops an account's phone only
  on a list from the account, never on a failure to reach it. People says who the house belongs to and invites by
  email (uses it, or changes things too; at home only, or anywhere); a phone that came in that way is said at the top
  of People and in the band for an hour, with the way to take it out. Somebody who can change things skips the
  passcode on their own phone; the wall still asks. The wall never signs in, and a house added with a code works with
  no account at all. The account service is `bench-cloud`'s `cloud/hubs.py`; the hub's half is `brain/hub/elyir.py`,
  the panel's `app/src/elyir.ts` and `PeoplePage.vue`, the app's `app/houses/src/account.ts` and `mine.ts`. Pinned by
  `brain/tests/test_elyir.py` and `app/tests/signin.test.ts`.
  **Signing in names only the unlock the app says this phone has** (22 December 2026, `design/sign-in-unlock/`, A). A
  browser never tells a page whether a phone has Face ID, Touch ID or neither, so the account page never guesses from
  the browser: the Elyir Home app adds `unlock=` and `unlock_ready=` to every link to it, and told nothing, the page
  says passkey. Sign in with it shows only once this phone has made or used an Elyir passkey; a phone with no unlock,
  or one not set up, is offered nothing, and Signing in says where in Settings to set it up. The page is
  elyir-account's `web/app.js`, the links `Shell.outside` in home-hub-apps; `docs/apps.md` says what is sent.
- **A TV is worked from the sofa with a remote: rows on its own room, and the room as a band over the picture**
  (19 November, `design/living-room/`, B with C's band). A screen for the hub that nobody can touch is a TV (`onTV` in
  `tv.ts`; `?tv=1` previews it). It opens on its room in rows -- this room's things, its scenes, the other rooms, the
  cameras -- the arrows move a lamp-colored highlight, OK is a tap, holding OK is a hold, Back goes back. Resting (and,
  once films are built, playing one) OK raises the room as one band along the foot, where Up and Down are the level and
  the colored buttons are always the same four scenes. OK never unlocks a door. Nothing a person must read is under
  22px. Any screen plugged into a hub at its first start shows the panel, a mini PC's TV included (said 20 November). The
  TV's own remote arrives over HDMI-CEC as the same keys, through a Pulse-Eight USB adapter where the HDMI carries
  none (`startup/cec.sh`, `cec-keys.toml`). `app/src/tv.ts`, `levels.ts`, `views/TvView.vue`, `TvBand.vue`; pinned by
  `app/tests/tv.test.ts`, `app/e2e/tv.spec.ts` and the `becoming`, `speaking` and `remote` groups in
  `driver-layer/host/tests.sh`.
- **The screen plugged into the hub is already in the house; a TV on another box asks the phones and takes the
  passcode from its remote** (20 November, `design/tv-join/`, C with A's numbers and B's pad). The hub knows its own
  screen (`from_screen`), so it joins without the passcode, holds no keys, and is asked only its room; on a TV the rooms are one row that slides sideways, however many, and OK on a
  room is the answer. A TV on another box asks every phone as it comes up, and meanwhile the passcode goes in with the
  remote's numbers or a pad the arrows move on. The digits are never a press anywhere else, so the colors are F1 to F4
  over CEC. A TV never shows the upside-down pill. `Join.vue`, `ScreenRoom.vue`, `/phones/plugged-in`; pinned by
  `app/e2e/tv-join.spec.ts`, `app/tests/tv.test.ts` and `brain/tests/test_api_screens.py`.
- **Somebody at the door shows on the TV in a corner, and music in the TV's room is on its screen** (20 November,
  `design/tv-doorbell/`, A; `design/tv-music/`, A and B). A doorbell press (an `event` of class doorbell, or ring-mqtt's
  Ding) brings the camera in the same unit up in the corner over whatever is on, awake or resting: OK is the whole
  screen, Back lets it go, and it goes after a minute. Nothing on it opens the door. Music stays on the room's own
  speakers -- the hub never plays through the TV -- and the TV is its screen: awake, a Playing here row leads the room
  (OK plays or pauses, Up and Down are the volume, Hold OK opens the music pane); at rest, a room that plays shows the
  record, and OK raises Pause, Next and the volume. `brain/hub/doorbell.py`, `DoorCorner.vue`, `TvRecord.vue`,
  `musicIn` in `tv.ts`; pinned by `brain/tests/test_doorbell.py`, `app/tests/tv.test.ts` and `app/e2e/tv-door-music.spec.ts`.
- **The hub drives a streaming box; it never plays the services itself** (20 November, `design/tv-box/`, A). Netflix,
  Apple TV+, Disney+ and the rest stream in full only on devices they certify, so they stay on an Apple TV, Google TV,
  Roku or Fire TV beside the hub (or a TV with apps built in). With one in the TV's room, a Watch row comes above the room:
  what the box last had on, then its apps by name on a quiet tint, never a logo, the ones the house has seen used first.
  OK opens the app on the box and the TV switches over, after two seconds that say how to come back. **Coming back**
  (20 November, B falling back to A): an Apple TV doesn't say when Home is pressed, so a colored button on the TV's
  remote brings the house back where the screen's adapter hears a press meant for the box (`startup/cec-watch.py`),
  Input on the TV's remote where it can't, and the box going to sleep always; the app is then still lit, saying Just now. Music playing in the room still leads,
  Watch under it; a TV with no box opens on its room. Which integrations are boxes is the brain's (`BOXES` in
  `brain/hub/boxes.py`); the panel only sees a player with apps. The input is switched by the screen's helper over CEC
  (`/tv` in `startup/screen-helper.py`, `cec.sh tv show|box`, `cec-watch.py`). On the wall and the phone (20 November, `design/box-card/`, B) a
  sleeping box's card says Asleep, what was last on and Watch, in the TV card's own place; Watch opens its pane, the same
  choice as the TV's row (`panes/BoxWatch.vue`, `app/src/boxes.ts`), and the TV's screen follows an app opened there. Pinned by `brain/tests/test_boxes.py`,
  `app/tests/tv.test.ts`, `app/tests/boxes.test.ts`, `app/e2e/tv-box.spec.ts`, `app/e2e/box-card.spec.ts` and the `remote` and `changing` groups in `driver-layer/host/tests.sh`.
- **A TV at rest shows the household's photos, and the household picks which screens show them** (20 November,
  `design/rest-tv/`, A with C, B and E; `design/tv-photos/`, A with C; `design/which-tv/`, A with B's row, C's screens
  and Wall A). Resting, a TV shows the photos sent from phones on Photos (This house, under Every day), the sky with a
  code that opens Photos while there are none, the music while a speaker elsewhere plays (music in its own room is
  the record above), and Bedtime from 10:30 PM while anything is still on. Nothing holds still, and after 20 minutes
  it goes to standby over HDMI. Photos stay on the hub's drive and go with Moving out. A screen says whether it is a
  TV, This screen's What it is beats the guess, and each screen has a switch on Photos: a TV starts on, a wall screen
  off, and a wall switched on rests on the TV's photo face at its own size. `TvRest.vue`, `restTv.ts`, `PhotosPage.vue`,
  `photos.ts`, `brain/hub/photos.py`, `brain/hub/screens.py`, `screen-helper.py`'s `/sleep`; pinned by
  `app/tests/restTv.test.ts`, `app/tests/photos.test.ts`, `app/e2e/rest-tv.spec.ts`, `app/e2e/photos.spec.ts`,
  `app/e2e/which-tv.spec.ts`, `brain/tests/test_photos.py` and `brain/tests/test_screens.py`.
- **Between the photos, the house's own moments, each a switch per screen** (20 November, `design/tv-moments/`: photos A and
  B chosen per screen, cards A with the family board per screen, the morning card A, each screen's own list). Photos move
  each their own way, one after another or a day at a time after its title, with one from this day in an earlier year
  first. A note, a countdown, the house today, a fact or a trivia question (OK for the answer), a joke or a quote takes a
  turn after every fifth photo; a screen can rest on the family board instead. The first rest after first light is the
  morning card; Bedtime carries the evening's line and ends on it. The words are plain files in `brain/hub/words/`,
  read by a person before they ship, never fetched and never written by a model. Your screens on the phone holds it all.
  `restTv.ts`, `TvRest.vue`, `PhotosPage.vue`, `brain/hub/board.py`, `brain/hub/words.py`; pinned by `app/tests/restTv.test.ts`,
  `app/e2e/board.spec.ts`, `mornings.spec.ts`, `cards.spec.ts` and `brain/tests/test_board.py`.
- **A painting is a close look, then the whole, then what it is; and a screen can show nothing but paintings** (20 November,
  `design/tv-art/`, C and a channel too). Art is a switch beside the other cards, off to start, and What it shows gains Art,
  one painting at a time all day. Never cropped. The set is chosen by hand from museums' public-domain collections, each
  with one true line, listed in `brain/hub/paintings.json`; the pictures are on Elyir's own host (`site/terraform/art.tf`,
  filled by `tools/art/prepare.py --publish`), never in this repository and never fetched from a museum by a hub. A hub
  downloads them once when a screen turns art on, refuses bytes that are not the hash named, and frees them when no screen
  wants art. `brain/hub/art.py`, `TvPainting.vue`; pinned by `app/tests/restTv.test.ts`, `app/e2e/art.spec.ts` and
  `brain/tests/test_art.py`.
- **A hub on a cable into the modem answers nobody on the internet, and its Ready offers two ways in** (19 November,
  `design/modem-cable/`, C). A link with a public address takes no new connections (`driver-layer/host/public.sh`), and
  counts as online but never as the house's network, so the hub still makes its own Wi-Fi. Ready puts that Wi-Fi's code
  beside a picture of moving the cable to the router; whichever happens first wins. Pinned by `startup/startup.test.mjs`,
  `startup/look.sh` and the `shutting` and `setting_up` groups in `driver-layer/host/tests.sh`.
- **Words on the sky are measured, not judged, and a song is shown on its own cover** (20 November, `design/readable-rest/`,
  C and D; `design/speaker-card/`, A). At rest, words stand on a soft wash in the dark look, and the TV's record stands
  on its own cover, blurred and dimmed; a room's playing speaker is its cover beside the words on the same cover blurred,
  with the transport and the volume, and the sounds only on a quiet speaker. `app/e2e/readable.ts` reads every word
  against the pixels behind it (WCAG: 4.5, or 3 for large text) and `readable.spec.ts` holds the resting screens at four
  hours, both looks and a bright and a dark cover; use it for any screen whose words sit on a picture or the sky.
- **Two speakers in a room playing one song are asked once whether they are a pair** (20 November,
  `design/speaker-pair/`, B with C). Until answered, the first leads and the other is a line under it; One pair is one
  card for good whose buttons work both, Two speakers keeps two cards. Home says the song once. The answer is the
  brain's (`speaker_pairs`, `/speakers/pair`), the grouping `groupOf` in `app/src/music.ts`; pinned by
  `app/e2e/speaker-pair.spec.ts` and `brain/tests/test_music.py`. **Speakers that say they are a stereo pair are never
  asked** (22 November, the same collection's "told" page, A): two AirPlay speakers announcing one pair id are one card
  from the start, and their word outranks an earlier Two speakers. `brain/hub/stereo.py`, pinned by
  `brain/tests/test_stereo.py`.
- **A wall switch that joins is set up on its light, never just "Added."** (22 November, `design/switch-setup/`, C ending
  on B's page). The bridge finishes a switch it lets in, and the hub keeps the switch's own key beside the mesh keys, never
  on a screen. Then every question is what the person saw: a light came on or not; the house takes it slowly to almost
  off and back, because bulbs that can't dim only show it near the bottom, and every answer to that is final -- nobody is
  sent to the tab midway (dim test A, same day); and the other switch for the same light is found by pressing it. Walking in, the room and
  the name are the only things asked in words. The end is the switch's settings page, and a light with a wall switch opens
  the same page from its own screen. What the bulbs can do (found) is kept apart from what the switch does (chosen): a
  light that can dim may still be on and off only (dimming is your choice, A, same day). The other switch for a light is
  added from inside that step when it isn't on the house yet, from whichever end somebody starts at -- the one without a
  light is told its partner, and the setup carries on as the one with the light (two switches, B); both ends are set to dim
  or not together, because the far end's slider only reaches the light when it is set to dim too -- and a room that isn't
  on the house yet is made from the room step (New room, A). The hub speaks to the bridge in plain
  words (`setup`, `dims`, `pair`, `unpair`) and never knows a maker's settings. Pinned by `app/tests/switchSetup.test.ts`,
  `app/e2e/switch-setup.spec.ts` and `brain/tests/test_wallswitch.py`; the hub's half is `brain/hub/wallswitch.py`.
- **A room is renamed and removed under its own pencil** (22 November, `design/room-edit/`, A). The heading is the
  field; the room's way out is the last card, after its things. Removing asks where the things go (another room, or
  New devices) before anything moves, and says what follows: a screen that opened on it opens where the things went,
  and a routine that can't run without it goes with it, so rules.json always saves. The room's card stays on the Rooms
  tab, drained, as Bring it back, until the wall rests. `brain/hub/rooms.py`, `app/src/roomEdit.ts`; pinned by
  `brain/tests/test_rooms.py`, `app/tests/roomEdit.test.ts` and `app/e2e/room-edit.spec.ts`.
- **A door sensor we make is not added until its door has been seen open and shut** (30 November 2026,
  `design/door-sensor/`, B ending on its one line). It shows under Found nearby, one press on its button lets it in,
  the house asks which door rather than a name, and the last screen is the door itself, live, on a phone at the door.
  Finish later keeps it in its room saying Not on a door yet. The page ends by pointing at What the lights tell you
  and switches nothing on. Not built yet: there is no sensor to add.
- **Talking from a phone happens in the Houses app** (5 December, `design/orb-at-home/`, C). A browser never gives
  `http://hub.local` a microphone, so on such a page, in a house whose hub can hear, the orb says talking works in the
  Houses app and opens the switch already built; Type instead types. Only where the move is offered (never a wall, the
  app, or a house with no address). Do not propose moving phones to the long at-home address by themselves. Pinned by
  `app/tests/talkInApp.test.ts` and `app/e2e/orb-at-home.spec.ts`; the rule is `talkInApp()` in `app/src/move.ts`,
  the words `command.talkInApp` and its neighbors in `app/src/words/command.json`.
- **A house picks one of six styles, and a style restyles the house without rearranging it** (3 December 2026,
  `design/polish/`: Sky, Glass, Clay and Midnight from Styles to choose from; Neon and Ember from Styles with depth,
  Lime held). The Look page offers them in place of Calm, Daylight and Nightfall; a tap tries one on that screen for
  a minute (Keep it, Go back, or it goes back on its own). Keeping one asks who it is for (5 December, A style for
  just this screen, AskA): Every screen tells the hub; Just this screen keeps it in that screen's browser, never on the
  hub, and it stays when the house changes. The Look page then says first that this screen differs, with the way
  back beside it. Sky is the default and the only one that leaves light or dark to each screen.
  Glass, Clay and Ember dim after sunset under a warm veil that deepens to dusk, unless the house says Stay as is
  (At night, under the styles). Every
  style draws the same markup, from `app/src/styles.css` alone, keeps Connected where the reach decision put it,
  and leaves pictures unpainted; Ember's orange ends under the greeting, so cards are never read on it. A style
  added later is drawn on the kit sheet first. Pinned by `app/tests/style.test.ts` and `app/e2e/style.spec.ts`;
  the words are `app/src/style.ts`'s.
  **Warm joins the six, and starts new houses** (6 December 2026, `design/home-experience/`, B invitation and Warm).
  Existing house choices, screen overrides and older houses without a style remain as they were. Warm follows each
  screen's light/dark choice and dims its surfaces at night without a veil over text. Setup's ready page offers
  Choose a look without adding a required step or moving the address offer. The same picker is on Look later.
  Trying is local for a minute; cancel or timeout returns to ready without saving. Keeping asks Every screen or
  Just this screen, and never completes setup. A failed save stays in preview with an error and retry. The existing
  device order, three destinations, Add door and ranked Rooms stay. Pinned by `app/e2e/setup-look.spec.ts` and
  `brain/tests/test_settings.py`; the material kit is `design/home-experience/Warm-Kit.dc.html`.

  **Glass looks through to the room** (6 December 2026, `design/glass-background/`, D; photo controls A).
  An opened room uses its own optional photo; Home on an assigned wall uses that room's, and whole-house Home
  uses a chosen house photo. A room with no photo never borrows another room's. Photos stay still, use a pale readability veil (stronger on phones), and follow the existing night
  dimming timing. Background photos on How it looks uses compact room rows, optional uploads and Undo in place.
  Photos stay on the hub, separate from the resting-screen album, travel in backups and leave with the people
  at handover. `backgrounds.ts`, `BackgroundPhotos.vue`, `brain/hub/backgrounds.py`; pinned by the background
  unit/browser tests and `brain/tests/test_backgrounds.py`.
  **A room with no photo shows a built-in picture of its kind** (12 December 2026, `design/room-pictures/`, B,
  Soft clay). Twelve kinds of room, matched from the room's name, the most particular first, and the house for Home. They
  ship with the panel (`app/public/rooms/`), so they work without internet. A name that matches no kind, or a household that
  chose Plain background, keeps Architectural light. Other pictures, under the row on Background photos, changes the
  picture in place. Choosing the kind the name already matches goes back to following the name. The hub keeps only
  those choices (`room-pictures.json`), which stay with the rooms at Moving out. A picture never shows while a photo is
  loading, only instead of one. The kinds are `KINDS` in `brain/hub/backgrounds.py` and `app/src/roomPictures.ts`, held
  together by `app/tests/roomPictures.test.ts`. Pinned by that test, `app/e2e/room-pictures.spec.ts` and `brain/tests/test_backgrounds.py`.

- **A routine is said, built or set on its thing, and every way ends on one card** (18 December 2026, `design/routines/`,
  all three together, Tonight on Routines). A sentence with a time in it is never done now: the fixed grammar reads the
  time, the end, the days and any condition (`brain/hub/when.py`) and answers with a routine, read back on a card whose
  every changeable word is a tap, with the evening drawn under it; nothing is kept until Keep it, and the reply is the
  undo. Routines has the same box at the top, New routine (a common shape, then the thing), Tonight, on its own (the
  evening by the clock), and rows that open the same card in place; one removed keeps its row as Bring it back. A lamp's
  or a plug's pane says On its own (comes on, goes off, which days) and writes the same routine. A routine's end undoes
  only what its own start did. The house has one bedtime (10:30 PM until somebody sets another), which routines and the
  TV's night face follow. Only what says bedtime follows it: a time somebody set stays that time, near bedtime or not,
  and nothing is moved onto bedtime for them (the roofline's own 11 PM stays its own). The words are "At a specific time", never "At a time". `RoutineCard.vue`, `routine.ts`,
  `OnItsOwn.vue`, `brain/hub/rules.py`; pinned by `app/tests/routine.test.ts`, `app/e2e/routines.spec.ts` and
  `brain/tests/test_routines_said.py`.
- **Home says one reminder, in one place** (4 December 2026, `design/polish/`, One reminder, MoreC). On every screen what
  needs a person now keeps its own line in the band (a phone asking, the power out, the hub updating, a knock in its
  first hour, the strip controller, a signal being tried, Needs a look). Everything else -- news, things found nearby,
  and on a wall the passcode and where home is -- folds into one chip, "3 more"; with nothing that needs anybody, the
  first of them is the line. The chip opens the rest in place, not This house, because some of it has no row there,
  and it stays open until the screen looks away (`done`). This takes back design/band/'s "the wall keeps its band".
  `foldBand()` in `app/src/band.ts`, pinned by `app/tests/fold.test.ts` and `app/e2e/fold.spec.ts`.
- **Nothing is cut off** (4 December 2026, `design/polish/`, Nothing cut off, MoreC). No text ends in "...": it wraps, and
  on a wall a band line's sentence sits beside its title so the band keeps one chip's height. No card stops at the
  screen's edge. On a wall, Home is one screen: as many cards as fit whole, then one card listing the rest ("And 9 more
  on") that opens Rooms, under the last card or, given 230px, beside it. The house's scenes are buttons in the band
  there. A room narrows its columns to fit, down to 200px; on a phone the cameras and a room's scenes wrap. This takes
  back Home's sideways sweep on a wall, design/home-keep/'s place for the scenes card there, and design/room/'s
  "the overflow goes sideways" down to the 200px floor. The card listing the rest is small switches, two across, each the thing's lit kind, name, room and level bar; a tap does what the big card's does (anything that needs a second tap or its own controls opens its pane) and keeps its place, drained, and the last place is the rest, opening Rooms (12 December 2026, `design/more-on/`, A; `app/src/restcard.ts`, pinned by `app/tests/restcard.test.ts` and `app/e2e/more-on.spec.ts`). On Home's card the thermostat says "Cooling, 74°F now"
  (`glance` in `ClimateTile.vue`). The Rail (a 7-inch hung wide, a tablet) keeps its sweeping row for now. `BentoRow.vue` (`edgeFit`) and `RoomView.vue` (`fitColumns`),
  pinned by `app/e2e/cut.spec.ts` in all six styles.
- **A phone with no code asks the house from the Houses app** (12 December, `design/houses-code/`, B with A's button).
  A house on this Wi-Fi has Ask to join: the app asks at the house's name at home (`/phones/here`, never through the
  relay) and a screen in the house says yes on the ask it already shows, saying it came from the app. Add this phone to
  Houses stays on This house for any phone opened outside the app, however often it has switched (`toAppDoor()` in
  `app/src/move.ts`). The wall never shows a code. Pinned by `brain/tests/test_ask_from_app.py`, `app/tests/move.test.ts`
  and `app/e2e/houses.spec.ts`.
- **A room's line says a hand is holding it only when that kept a routine out** (18 December 2026, `design/room-head/`, C).
  On a phone the readings run side by side across the screen's width, and the line saying what is on is gone inside a
  room (the cards under it say it; a wall keeps it). A temperature or humidity named only for its kind is its icon and
  its number. Under the name, "Used by hand", "by hand" and "by a routine" are gone on every screen: the one line is "A routine wanted
  ... Left as you set it for ... more.", while the hold that kept it out still runs. `keptOut()` in `app/src/why.ts`,
  `readings.ts`, `/rooms/{id}/why`; pinned by `app/e2e/room-head.spec.ts`, `app/tests/why.test.ts` and
  `brain/tests/test_api_rest.py`.
  **On a phone a card that needs the width takes it** (same day, Fit): a speaker offering Play something and an
  appliance span both columns, and a card that would sit alone beside a gap takes the row. `across()` in
  `RoomView.vue`; pinned by `app/e2e/room-head.spec.ts` and `app/e2e/cut.spec.ts`, which now opens the Kitchen and
  the garage on a phone and fails on anything past its card's padding.
- **A phone that keeps its own column down one side gets the dock in that column** (21 December 2026, `design/duo/`,
  A closed, A with C's Rooms open). The iPhone Duo keeps its clock, Wi-Fi and Dynamic Island down the right edge, open
  and closed. The panel draws under that column, the dock stands on its side in it under the phone's clock (the same
  six in the same order, the first tab's word shortened to Evening), and everything else keeps clear of it. The
  command box, while somebody is in it, comes down to the foot beside the column. Open, Home is the tall screen's grid
  of whole cards and Rooms is two panes: every room down the left, the one picked beside it. A column is an inset on
  one side only (`columnOf` in `app/src/column.ts`); a phone on its side has one at both ends and is unchanged.
  The page cannot hear it inside the app (WebKit there reports no inset, and a framed house hears none anyway), so the
  iOS app says it as `window.shellColumn` and the Houses app passes it to the house (`docs/apps.md`); the app's word
  wins over the page's own measuring. In a browser or from the Home Screen, where no app says it, the Houses app reads
  its own safe area and passes that on (`sideColumn` in `app/houses/src/shell.ts`). Pinned by `app/tests/column.test.ts`, `app/e2e/duo.spec.ts` (which gives
  Chromium the real inset over CDP), the two column tests in `app/e2e/houses.spec.ts`, and the app's `ColumnTests`.
  **Back stands on its own just above the rail, and a swipe from the left edge does the same** (27 December 2026,
  `design/duo/`, Back A with the swipe). On the Duo the page's own Back goes, and its name starts at the edge. On every
  phone and the Duo a finger from a page's left edge drags it off to the right with the page it came from showing
  behind; past a third of the way, or quickly, it goes back. Nothing under a pane or a sheet goes back, and a wall keeps
  its buttons. A page with a way back says so with `useBack` in `app/src/back.ts`; pinned by `app/e2e/back.touch.spec.ts`.
- **A hub being worked on has a page for it, and a hub in a house does not show one** (22 October, `design/developer/`,
  B with C's rule). For working on the hub is a page on This house's list, there from the start on a hub following
  development, main or a branch, and on a release hub only after seven taps on the version and the passcode; Take this
  page away removes it on either. It holds what the hub follows, SSH, and the house's screens with Update now. An SSH key
  is added from a phone or computer (`?sheet=developer&key=1`, the wall's code opens it), never typed on the wall; the request names keys, never
  commands, and the host writes them (`driver-layer/host/developer.sh`). A unit flashed from a branch follows it until
  it lands in development, then development (`driver-layer/host/landed.sh`). The image still ships with SSH off. Pinned by
  `app/tests/developer.test.ts`, `app/e2e/developer.spec.ts`, `brain/tests/test_developer.py` and the `developing` and
  `reporting` groups in `driver-layer/host/tests.sh`.
- **A garage door is a way into the house, not a blind** (29 November 2026, `design/garage-door/`, A with C's Close every
  door). It is a cover whose driver says it is a garage door, and only that: never guessed from a name. It is drawn as
  a door, called a door, and has one button whose word is the next thing (Open, Close, Stop). Opening asks for a second
  tap, as unlocking does; closing and stopping never ask. Several open doors in a room are closed together from the
  room's line, and there is no opening them together. Its countdown before a close, "Something is in the way", the
  opener's light and locking out the remotes wait for the garage door board (`garage/`) and are not to be faked from
  the panel. The rules are `app/src/garage.ts`; pinned by `app/tests/garage.test.ts` and `app/e2e/garage.spec.ts`.
- **A garage door of ours is not finished being set up until the house has seen it shut, open, and stopped by its
  safety sensors** (2 December 2026, `design/garage-door-setup/`, B ending on C's first step as a button). After the
  press and which door, each is ticked as the household works the door with its own remote, on a phone at the door;
  then one button, tapped by the person standing clear, opens it from the house. The house never moves a door on its
  own during setup. Finish later leaves a door that opens and stops and says it is not closed from here yet, and a
  door with no safety sensors stays that way for good. A board that only watches its door ends at seen open and shut.
  The beats are `brain/hub/strip.py` (`door`, `heard_detail`, `no_beam`, `open_here`) and `app/src/knock.ts`'s
  words, pinned by `brain/tests/test_strip.py` and `app/tests/adding.test.ts`. What a door the house cannot close
  then says on its tile (`design/garage-door-says/`) is not built yet.
- **Whether the switches are reaching the hub is a picture, and a check fills it in** (30 November 2026,
  `design/switch-reach/`, B with A's check as its button). The hub › Light switches says how many are getting through;
  Look opens the bridge in the middle and each switch as far out as the number of switches that pass its messages on,
  the silent ones outside, and on a phone the rings are a list. A bridge talks through one switch, so the inner ring
  holds one. No line is drawn between switches, because they repeat what they hear to everybody, and the rings are not
  a floor plan. A switch is called reaching only on the bridge's own word (`reach`, never its republished state), and
  one the hub cannot vouch for is drawn hollow. A switch is held at the nearest ring it has been on in ten minutes, an
  address it had before being added again is left out, and one never finished is Not set up yet, not unreachable. No
  week of history is kept. On screen they are light switches and a
  bridge, never a mesh. Pinned by `app/tests/switchReach.test.ts`, `app/e2e/switch-reach.spec.ts` and
  `brain/tests/test_switch_reach.py`; the words are `brain/hub/switch_reach.py`'s.
- **What a switch talks through is shown for one switch at a time, never as a web** (30 November 2026,
  `design/switch-links/`, B). At rest the Light switches picture draws only the links that are certain: the hub's Wi‑Fi
  to the bridge, and the bridge's link to its one switch. A tapped switch shows the switches it hears and a way its
  messages get to the hub, the rest of the house steps back, and its card says when everything from it goes through
  one other switch. It is a way, never the way: messages go out along every line at once. Who hears whom comes from the
  bridge (`hears`); until a house has that, a tap promises nothing. Pinned by `app/tests/switchReach.test.ts`,
  `app/e2e/switch-reach.spec.ts` and `brain/tests/test_switch_reach.py`.
- **Finding which switches hear each other is offered once, in words, and never starts on a tap that was not read**
  (30 November 2026, `design/switch-links-ask/`, B). It takes minutes and writes a timed setting to every switch, so a
  card where the lines are explained says what it does, how long, and that no light changes; it is counted while it
  runs, and afterward one line says when, with Look again. Not a second button beside Check them now. The words are
  `brain/hub/switch_reach.py`'s, the rounds `switch_links.py`'s; pinned by `brain/tests/test_switch_reach.py` and
  `app/e2e/switch-reach.spec.ts`.
- **A garage door the house can see and can't move is an ordinary door without the button** (2 December 2026,
  `design/garage-door-watched/`, A). Its tile says Open, Opening, Closing or Closed and never "Tap to stop"; a tap opens
  its pane, where the button's place says what to use instead. It counts as open wherever the house counts open doors,
  and Close every door counts only doors the house can close. One not seen to move since the house last started reads
  Not known yet, is never drawn open and is not Needs a look. No mark on the tile until one garage holds both kinds.
  The rules are `watched()` and `notKnown()` in `app/src/garage.ts`, pinned by `app/tests/garage.test.ts`,
  `app/e2e/garage-watched.spec.ts` and `brain/tests/test_model.py`.
- **A garage door board speaks the bridge's colors, then keeps a low light to be found by** (2 December 2026,
  `design/garage-board-light/`, A with a light to find it by). Breathing white is waiting to be let in, blinking amber is joining,
  green is the minute after it works, slow amber is five minutes without the Wi-Fi or the hub, red is the hold. Working,
  it settles to a low warm light so the box and its button can be found in a dark garage; the house can turn that off
  from the door's pane, and trouble always outranks it. The button is the strip's. The light is never about the door.
  Setup for a board that only watches ends at seen open and shut, and a board that lost the Wi-Fi is given the new one
  from the panel with one press, forgetting nothing. The rules are `garage/firmware/main/light.h`.
- **A garage door that can't do what was asked says so where you reach for it** (2 December 2026,
  `design/garage-door-says/`, A). A door stopped part way, found part way, or without safety sensors says so on its
  tile and offers only what it can still do; its pane puts what to use instead where the button was. Its two faults,
  switches that disagree and a press that moved nothing, go to Needs a look. The tile, pane and Close every door are built
  (`SAYS`, `nextFor`, `insteadOf` and `openDoors` in `app/src/garage.ts`, pinned by `app/tests/garage.test.ts`); the two
  faults reaching Needs a look are not.

- **A switch on the wall is one row whoever made it, and one that was used before is freed on the way in** (1 December
  2026, `design/other-switch/`, A on both pages). The row is offered when the house has a bridge or a radio of the hub's
  own, and behind it the house tries every way it has: a switch a bridge reaches is offered as already waiting, any other
  is tapped three times. When the first try hears nothing the screen says so and the hub listens to free the switch from
  the hub it was set up with, only while that screen is up; one of the house's own that answers by mistake goes back to
  its room and name. Removing such a switch asks for the same taps, so it leaves free, and one that is broken goes
  without. No screen names a radio. `app/src/prove/Tap.vue`, `tapTurns()` in `adding.ts`, `told.ts`,
  `brain/hub/pairing.py`; pinned by `app/tests/adding.test.ts`, `app/e2e/other-switch.spec.ts` and
  `brain/tests/test_pairing.py`. A switch with a square code on it is added by reading the code (2 December,
  `CodeOnA.dc.html`): the tap screen has one code button, a phone reads it, and the house works out what kind of code it
  is, so nobody is asked. One that can join by itself is expected by the radio and comes in when it has power, at long
  reach when the switch and the radio both can; the page says it can be left. `codeKind()` in `adding.ts`. Not yet run on
  a real switch.
- **A plug says what it draws only while it is working, and its overload limit is a line under its name**
  (18 December 2026, `design/plug-power/`, C for what it draws, A for its limit). Working is a few watts over
  the least the plug has drawn while on, learned over its first day (5 W until then), so a lamp or a sleeping
  charger still says On and a heater says Using 1.2 kW. The pane says now in watts and since when, today hour by
  hour, then today's and this month's kWh; no money. A plug that can cut out has "Cuts out above 1,800 W" under
  its name, opening into Never, 1,200 W and 1,800 W; the house sets the plug's lock and power limit together.
  A strip measures its outlets together and gets none of it. `brain/hub/meter.py`, `app/src/plugs.ts`; pinned by
  `brain/tests/test_meter.py`, `app/tests/plugs.test.ts` and `app/e2e/plug-power.spec.ts`.
  **A plug that cut out is held, in amber, until its own button is pressed** (18 December 2026, `design/plug-cutout/`,
  A in amber). Its card says Cut out over Press the button on the plug and a tap opens the pane, never a switch that
  cannot work. The pane says when and at what, against its limit, gives that one step, and leaves Switch it on in
  place, disabled. Amber is `--warn`, its own color, so it never reads as the lamp's On or the danger rose. The plug
  never says it tripped: a cut-out is a plug that went off with nobody in Home Assistant's context while it last
  drew at least three quarters of its limit, kept across a restart and ended by the plug being on. `Cuts` in
  `brain/hub/meter.py`, `cutHeld` in `app/src/plugs.ts`; pinned by `ItCutOut` in `brain/tests/test_meter.py`,
  `app/tests/plugs.test.ts` and `app/e2e/plug-cutout.spec.ts`.
  A strip the controller holds dark wears the same amber, and so does a dark run on the roofline's pane (18 December
  2026, the amber notes in `design/controller-panel/` and `design/roofline/`): the amber means something a person has
  to put right, the lamp stays the color of light that is on, and the danger red is not for a strip being looked
  after. Pinned in `app/e2e/controller.spec.ts`.
- **A Nest comes in by a code from Google Home before anyone is sent to Google's developer pages** (18 December 2026,
  `design/nest/`: B with C's row; A with B's button for the account). Searching Nest opens Share it from the Google Home
  app, its four steps and the code box, with Use my Google account under them for what Google Home won't share
  (cameras, doorbells, smoke alarms, older thermostats). The row above the brand search, Already in Google Home?, opens
  the same screen for anything set up there; Apple Home and Alexa join it once each is tried on a real device. A shared
  code is looked for on the network only. Google's consent screen is published in the guide, never left in testing,
  where Google ends the sign-in after seven days. The account itself is a computer's job: the wall says so and gives
  the address, and `/nest` shows six steps, one open at a time, ticked by the house where it can check and on the
  person's word for the two it can't. Ask someone to do it makes a link that opens those steps and nothing else, once,
  for a day; a helper never sees the Google sign-in, which waits on the house's own screens for the household, and
  Accounts shows the job with Stop. `sharedFirst()` in `app/src/adding.ts`, the shared half of `prove/Code.vue`,
  `app/src/nest.ts`, `NestPage.vue` and `brain/hub/nest_setup.py`; pinned by `app/tests/adding.test.ts`,
  `app/tests/nest.test.ts`, `app/e2e/nest.spec.ts`, `app/e2e/nest-computer.spec.ts`, `brain/tests/test_pairing.py` and
  `brain/tests/test_nest_setup.py`.
- **A switch that is gone is taken out by a person, on the Light switches sheet** (1 December 2026, `design/switch-remove/`, B with
  A's button). An address a switch had before it was added again is forgotten by the hub itself, because it knows it is the
  same switch (`WallSwitches.tidy()`). Anything else the hub cannot tell from a switch that is out of reach or has lost
  power, so it never removes one by itself. Several not answering are one list, each with since when; one button takes
  out the ones that have never answered a check, and one that ever answered is only removed by name. What was removed
  stays, drained, and puts it back. Behind the passcode, like removing any device. Pinned by `app/e2e/switch-reach.spec.ts`
  and `brain/tests/test_switch_reach.py`; the words are `brain/hub/switch_reach.py`'s.
- **A camera away from home comes straight from the house, through our own video relay when it can't, and never as
  motion JPEG** (15 December 2026, `design/away-video/`, B with A's line; `docs/away-video.md`). The relay's box runs
  coturn (`relay-turn`); the service mints six-hour logins only for houses it carries (`POST /houses/<name>/turn`),
  and the brain adds them to the ICE servers only for a request that came through the relay. Away, a camera with a
  smaller stream starts on it, said under the picture, and Sharper gives the full one until the viewer closes; at home
  there is no row. When nothing moving gets through, the still refreshes under "Live video can't get through from
  where you are." Pinned by `app/e2e/away-video.spec.ts`, `relay/service/tests/test_app.py`, `brain/tests/test_address.py`,
  `test_camera.py` and `CameraStreams` in `test_model.py`. Not yet watched on a phone on mobile data.
- **What the cameras saw is under the cameras, and What happened points at it** (17 December 2026,
  `design/camera-recording/`, B with C's line). On a hub that keeps recordings the Cameras tab is the live frames as
  one row along the top and the day's moments under them, as many whole cards as fit and then one for the rest, with
  Today, Yesterday and This week beside the heading; on a phone the frames go two across and the moments are a list.
  A moment says what was seen and where, never who, and plays in the viewer with Earlier, Keep it and Watch live. What
  happened's first line counts what the cameras saw while you were out and opens the tab on that day. A tile says how
  old its picture is and never "Recording". A hub that keeps nothing draws the tab as before. Recording is Hub Plus's
  (`cameras` in `HOST_CAN` plus a drive in `HUB_RECORDINGS`); Frigate is rented and never on screen. Turning it on is the
  next entry. `brain/hub/recording.py`,
  `app/src/moments.ts`, `views/CamerasView.vue`, `MomentViewer.vue`; pinned by `app/tests/moments.test.ts`,
  `app/e2e/camera-recording.spec.ts`, `brain/tests/test_recording.py` and the `tiers` group in
  `driver-layer/host/tests.sh`.
- **Recording is offered where the clips will be, already answered, and only ever onto a USB drive** (18 December 2026,
  `design/recording-on/`, A). On a Hub Plus that isn't recording, the Cameras tab's frames go to one row and the offer
  takes the clips' place: with no drive it says what it does and waits, with one in it asks the drive, 1 week, 2 weeks
  (chosen) or 1 month, and every camera that can be recorded (switched on), and Start recording asks for the passcode.
  A camera whose video goes to its maker's cloud says so by name and has no switch. Not now puts it away; The hub's
  Cameras row, after Updates, says what it records and is where it is changed, stopped, or set up again. Recordings go
  in a folder of their own on the drive, never on the hub's own disk: the host mounts the drive by its id, the empty
  mount point is immutable, and a drive the hub can't write to is erased only once erase is typed. No line in the band
  for a drive. `driver-layer/host/recordings.sh`, `brain/hub/recording.py`, `app/src/RecordOffer.vue`, `recordOn.ts`;
  pinned by `app/e2e/recording-on.spec.ts`, `app/tests/recordOn.test.ts`, `brain/tests/test_recording.py` and the
  `recording` group in `driver-layer/host/tests.sh`.
- **What may wake somebody is a short list with a switch for each, on each phone** (21 December 2026, `design/urgent/`, A
  with B's list behind its Urgent row). Under a phone's Notifications switch are two: Urgent, which sounds at any hour and
  gets through a Focus in the store app, and Needs a look, which sounds from 7 AM to 10 PM and waits for morning otherwise.
  Both start on. Urgent is a door left open, a door unlocked or the garage left open for ten minutes, at night (from
  the home's bedtime, 10:30 PM until somebody sets another, until 7 AM) or with nobody home; somebody at the door, off to start; and smoke, carbon monoxide or
  water, at once. Windows are not doors. One put right says so in the same notification, without a sound, and a thing that
  stops answering has not been put right. A kind nothing in the house reports says so. Not a critical alert: a silenced
  phone stays silent, and this never stands in for a smoke alarm. Adding to the list is a decision, not a call site.
  `brain/hub/urgent.py`, `app/houses/src/tells.ts`, `TellsPart.vue`; pinned by `brain/tests/test_urgent.py`,
  `app/tests/tells.test.ts` and `app/e2e/houses.spec.ts`.
- **The place is a home, and the hub speaks for the machine** (23 December 2026, `design/home-word/`, A and A). Wherever
  a screen names the place it says home: This home, Share this home, What this home has, Your homes, Add a home, Try a
  pretend home, "4 phones can use the home." Where the place and being there meet in one line, the line is rewritten,
  never swapped: "Away from home is on", "Can use it · at home only", At home only under Your homes, Location and devices
  over Where home is. When the machine is the news it is the hub ("The hub will be back in a moment.", "The hub is
  moving to its own drive."), and a reply to the command box has no subject ("Didn't catch that.", "Can't tell who is
  home yet."); its placeholder is "Tell this home…". The way back, if replies read curt, is "The hub didn't catch that.",
  never "the home". The grammar hears home wherever it hears house, the default name stays Home, and the roofline still
  goes round the house. This takes back `design/words-house-says/`'s A (17 December). The words are the catalogs';
  pinned by `app/tests/pages.test.ts`, `app/tests/signin.test.ts`, `brain/tests/test_voice.py` and
  `test_home_is_heard_wherever_house_is` in `brain/tests/test_commands.py`.

---

## 6. Prose and spelling

Match the file you are editing. This codebase opens most files with a short prose comment saying
what the thing is *for* and why it exists, in plain words rather than API terms. Comments explain
the reason, not the mechanism. Write commit subjects as what the change does for the person using
the hub.

**Words on the screen are read by somebody who was not here.** Every label, heading and description
in a change, boards included, has to make sense to a new household member glancing at a phone. Our
own working names (*from outside*, door, let out, the band, the relay) are not product words, any
more than Home Assistant's are. This binds every change from 1 October 2026 on. The existing wording
is owed a full pass of its own; [`docs/wording.md`](docs/wording.md) holds the rule, the list so far,
and how the pass is done. Add to that list when a word stops you, rather than fixing it in passing.

**How the words should sound is [`docs/copy.md`](docs/copy.md)**: say the fact, skip intros a page
doesn't need, no lines shaped to sound wise. **Every word on screen lives in a catalog**, never inline:
`app/src/words/<area>.json` for the panel, `app/houses/src/words/` for the Houses app and
`brain/hub/words/<module>.json` for the hub, each entry with a `where`. Read them with `t('area.key')`
in the panel and `wording('module.key')` in the hub. After changing one, run `npm run words-sheet` in `app/`, which
rewrites `design/words/Words.dc.html`, the sheet copy is reviewed on. CI holds both halves: a sentence typed into a template or
an `HTTPException`/`Said` instead of a catalog fails (`app/tests/words.test.ts`, `brain/tests/test_wording.py`), and
so does a new line that matches a pattern in docs/copy.md (`npm run lint:words -- --check`). A flagged line that is
right anyway is kept with `npm run lint:words -- --accept`, which writes `app/mock/words-flagged.json`, and the pull
request says why. A branch cut before the catalog is brought into it before it merges, not after.

**American spelling everywhere** — code, comments, tests, docs, design notes, commit messages,
replies: color, behavior, center, recognize, gray, license, canceled, catalog, artifact, neighbor.
Fix British spellings in lines you touch. Two exceptions stay as they are: words the house has to
*match* rather than write (the device vocabulary in `brain/hub/suggest.py`, the room aliases in
`brain/hub/commands.py`, the mock's `/cosy|cozy/`), and spellings owned by somebody else's API
(`aria-labelledby`, `asyncio.CancelledError`, GitHub Actions' `cancelled`, the AGPL text in
`LICENSE`).
