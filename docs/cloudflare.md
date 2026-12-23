# Everything on Cloudflare: the plan

*Decided 22 December 2026, to be done as soon as it can be. This document is the order the move is
done in and what each step leaves working. Tick a step off here, with its date and pull requests, when it lands.*

## Why

Three Hetzner servers cost about $33 a month for a product nobody pays for yet: the relay in Ashburn ($20.49 before
its address), Bench Cloud's production box and Bench Cloud's staging box. A VPN can stand in for away from home, but
it can't stand in for the servers: the relay box also serves the Elyir Home app, answers every house's at-home name
and sends notifications to Apple, and Bench's box is where everybody signs in (`account.elyir.com`).

Cloudflare already runs the site, the waitlist, the paintings, the watcher and every database backup (R2). Moving the
rest there ends at $0 to $5 a month (the Workers paid plan, for headroom), plus Cloudflare's TURN past 1 TB a month,
with no new vendor.

## What moves where

| Today | On Cloudflare |
|---|---|
| The Elyir Home app's files, on the relay box (`home.elyir.com`, `houses.elyir.app`) | Pages, project `elyir-home` (`cloud/terraform/`) |
| The Printers app's files, on the relay box (`printers.elyir.app`) | Pages, from astromech |
| The Elyir account (`elyir-account`: Python, aiohttp, SQLite with Litestream) | A Worker on D1. D1 is SQLite, so the tables and the data move as they are; the request layer is rewritten in TypeScript, since aiohttp can't run in a Worker. Google, passkeys (`@simplewebauthn/server`) and Stripe all run there |
| Bench Cloud (`bench-cloud`: Python, aiohttp, SQLite with Litestream) | A Worker on D1, backups and reports in R2 through the Worker's binding (a printer's backup is about 0.1 MB; the limit is 95 MB, under what a Worker accepts). `cloud.elyir.app` is a custom hostname (below) |
| Mail over SMTP | The same provider's HTTP API, or Cloudflare's own email sending |
| The registration service (`relay/service`: names, who has paid, TURN logins) | A Worker on D1 |
| The video relay (coturn) | Cloudflare's TURN service: 1 TB a month free, then $0.05 a GB. Still encrypted from the house to the phone, so it sees no frame |
| Notifications to Apple (`relay/service/push.py`) | A Worker: Apple's push servers take a Worker's connection (they need HTTP/2; checked 23 December 2026) |
| The nameserver for at-home names (`192-168-1-53.<house>.home.elyir.app`, `relay/service/home.py`) | **Gone.** Phones use only the Elyir Home app, which can remember the hub's own certificate when it pairs and open the hub's address at home directly |
| The relay itself (frps), for away from home | **Paused**, then a direct encrypted connection from the app to the hub (below) |
| The Discord bot (Bench's box) | Inside Bench's Worker, with no connection held open: Discord sends buttons and slash commands over HTTP, and a cron each minute reads #help through Discord's API (chosen at step 3) |

## Away from home

**For now it is paused (C).** The maker reaches the house over a VPN on the home gateway; nobody else uses away yet.
Nothing on a screen changes: away is already offered only when the service says it can be paid for (`/offer`).

**Then a direct connection from the app (B).** The hub keeps one connection open to a Durable Object, which only
introduces a phone to the hub. The app then opens WebRTC to the hub, directly or through Cloudflare's TURN when a
network won't allow it, and carries the panel's requests over a data channel. The app checks the hub's key from
pairing, so Cloudflare sees only encrypted bytes, as the relay does today. Live camera video already works this way.
It needs no name per house on `elyir.app`, no frps, no Let's Encrypt through the relay and no nameserver. A browser
away from home gets nothing, which is fine: away is the app's. Bench's printers reach home the same way
(`/v1/carry-ticket`), so they follow.

Turned down: a Cloudflare Tunnel per house (Cloudflare would decrypt every house's traffic at its edge, and its terms
restrict video through it); keeping a box (it is the bill).

**What this takes back.** "A real certificate per hub on `elyir.app`" (10 September) and the hidden per-house names of
13 December become unnecessary once B is built. Until then they stay as they are.

## What changes about trust

The app's files are served by Cloudflare rather than our box, so Cloudflare could in principle change the code that
holds a phone's passes, as it already could for `hub.elyir.com`. The relay never could. Bundling the Elyir Home app into
the native shells (the panel itself still always comes from the hub) would take that away again, and is worth doing with B.

## The order

Each step leaves everything working. Nothing is deleted before what replaces it has run.

1. **The apps' files.** Elyir Home on Pages at `home.elyir.com` first. `houses.elyir.app` follows once a Pages
   certificate is shown to work in `elyir.app`, whose CAA allows Let's Encrypt only and whose Universal SSL is off on
   purpose. Then the Printers app. Bench staging's server is destroyed (its volume and buckets kept).
2. **The account** onto a Worker and D1, at `account.elyir.com`, the same paths and answers, so no app needs a release.
   The old service stays on the box, unrouted, for a week.
3. **Bench Cloud** onto a Worker, D1 and R2, the same way. The Discord bot is decided here.
4. **The registration service, TURN and notifications, together with away from home, B** (folded into one, 23
   December 2026): `docs/away-direct.md`. The relay's box keeps carrying houses, untouched, until the new way has.
5. *(Folded into 4.)*
6. **The servers go**: the relay box, Bench's box, their volumes. Terraform state moves to R2 on the way, so no
   infrastructure depends on one laptop's files again.

## Where it stands

- **22 December 2026.** Decided. Step 1 started: `cloud/terraform/` makes the `elyir-home` Pages project and moves
  `home.elyir.com` onto it; `tools/publish-houses.sh` publishes to both Pages and the relay box until `houses.elyir.app`
  moves too.
- **22 December 2026.** Step 1 merged (#209): Elyir Home is on Pages at `home.elyir.com`. Bench staging's server, its
  firewall and its names are destroyed; its volume and buckets are kept.
- **22 December 2026.** Step 2 switched over. The account is a Worker on D1 (elyir-account `worker/`, 97 tests, CI on
  both it and the Python service; elyir-account#11, #12, bench-cloud#13). It answers at `account.elyir.com` and for
  admin.elyir.com's signing in, and Bench's Caddy hands `cloud.elyir.dev`'s account paths on to it. Every row was copied,
  108 of them. The Python service is stopped on Bench's box, not removed, and goes after a week (29 December) if nothing
  needed it; elyir-account's README says how to go back until then.
- **23 December 2026.** Step 3 switched over at 07:27 UTC (bench-cloud#14). Bench Cloud and its Discord bot are one
  Worker on D1 and R2 (bench-cloud `worker/`, 125 tests); every row was copied, 83 of them. elyir.dev's proxied names
  are IPv4 only now, for the rule that a restore comes from the address a printer was last seen on. The account's paths
  on Bench's names go straight to the account's Worker by routes, so nothing on the box serves anything. Bench's Python
  service and bot are stopped on the box, not removed; bench-cloud's README says how to go back.
  **A name in `elyir.app` can't be a Workers custom domain (or, likely, a Pages one):** Cloudflare orders a
  certificate for the apex and a wildcard there, which the zone's CAA refuses, on purpose. What works is a custom
  hostname of `elyir.dev` (Cloudflare for SaaS, free for 100 names): the record in `elyir.app` stays a gray CNAME to
  `cloud-origin.elyir.dev`, whose own CAA allows Cloudflare's CAs for that one name and never a wildcard. The house
  zone's CAA is unchanged. `houses.elyir.app` should move to Pages the same way.
- **23 December 2026.** Steps 4 and 5 folded into one: most of the registration service exists to run the relay and
  the at-home names, which away B removes, so moving it alone would have meant bridges from the box back to a Worker,
  built to be thrown away. The plan is `docs/away-direct.md`, for review. Checked first: Apple's push servers answer a
  Worker (an `apns-id` and `MissingProviderToken` from both, sandbox and production), so notifications need no Firebase,
  and Terraform can make Cloudflare's TURN (`cloudflare_calls_turn_app`).
- **23 December 2026.** `houses.elyir.app` is served from the `elyir-home` Pages project, through a Worker, as a custom
  hostname of `elyir.com` whose certificate SSL.com issued for that one name (`cloud/terraform/names.tf`). Its answers
  are byte for byte the box's. `tools/publish-houses.sh` publishes to Pages only, so nothing of the Elyir Home app is on
  the box any more. `printers.elyir.app` stays on the box until the printers move (item 5 of `docs/away-direct.md`).
- **23 December 2026.** Item 2 of `docs/away-direct.md`: the registration service and each house's door are a Worker on
  D1 (`cloud/api/`, 38 tests ported from the Python service's, CI), with Cloudflare's TURN key made by Terraform
  (`cloud/terraform/api.tf`). It answers at `api-next.elyir.app`; nothing on the box changed, and `api.elyir.app` is
  still the box's. Not set on it yet: the box's frps token, the payers and Apple's key, which carry over at the switch.
