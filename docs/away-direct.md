# Away from home, directly: the plan

*Decided 23 December 2026: all four recommendations below. Steps 4 and 5 of `docs/cloudflare.md`, folded into one (decided the same day):
the registration service, notifications and the video relay move to Cloudflare together with the direct connection
that replaces the relay, so nothing is built twice and the relay's box can go when this is done.*

## What it replaces

Today a phone away reaches its house through the relay's box: `frps` routes the house's own TLS by name to the hub's
`frpc`, a nameserver on the box answers each house's at-home name (`192-168-1-53.<house>.home.elyir.app`), coturn
relays camera video, and the registration service beside them hands out names, checks who has paid, mints TURN logins
and sends notifications to Apple. All of it is one Hetzner box, and it is the last server in the bill.

After this, there is no box. A Worker holds what the registration service held, a Durable Object per house introduces a
phone to its hub, and the two then talk over WebRTC: directly when the networks allow it, through Cloudflare's TURN
when they don't. Nothing between the phone and the hub can read what passes.

## How it works

**One Worker, at `api.elyir.app`**, on D1. It keeps the service's routes and answers, so a hub needs no new address:
names and their secrets, who is carried and until when (grants, invites, tickets from payers, vouching), `/offer`,
`POST /push` and `POST /houses/<name>/turn`. The name is a custom hostname of `elyir.com` with its own Let's Encrypt
certificate, as `cloud.elyir.app` is of `elyir.dev`, so `elyir.app`'s CAA stays as it is.

- **Notifications** go from the Worker to Apple. Checked 23 December 2026: Apple's push servers take a Worker's
  connection (both answered a test request from Cloudflare's edge with an `apns-id` and `MissingProviderToken`).
  Nothing else about them changes: still sealed to the phone's key, still the fixed sentence, still only a carried house.
- **TURN** is Cloudflare's (`cloudflare_calls_turn_app`, in Terraform). The Worker mints a login per request from the
  app's key, good for six hours, in the same `{iceServers, until}` shape. 1 TB a month free, then $0.05 a GB. coturn goes.

**A door per house: a Durable Object.** The hub keeps one WebSocket open to its house's object (`wss://api.elyir.app/
houses/<name>/door`, signed with the house's secret), which costs nothing while it is quiet (WebSocket hibernation).
A phone that wants the house asks the object for an introduction; the object passes the phone's offer to the hub and
the hub's answer back, and is then out of the path. It refuses a house that isn't carried, and limits how often a house
can be called. It never sees a pass, a tap or a picture.

**The hub's end: `door`, a small program beside the brain**, replacing `frpc`. It holds the WebSocket, answers each
offer with a WebRTC peer, and carries what arrives on the data channel to the hub's own front door on loopback, marked
as away (the same `X-Hub-Via` the relay's door sets today), so every rule about away stays where it is: what a phone
let out may do, and that only a phone let out gets in. Its certificate for the channel is made once and kept, and its
fingerprint is what a phone learns when it pairs.

**The phone's end: the Elyir Home app.** It opens the channel itself (WebRTC is in every browser and in both shells'
web views) and checks that the hub answering has the fingerprint it learned at pairing, so neither the object nor
anybody else can stand in for the hub. Everything that is the house then goes over the channel: its requests, its
event stream, its pictures and its camera video. The panel already sends every request through one place (`api.ts`),
which learns a second way to send.

**The panel's own files come from Cloudflare, at the version the hub runs** (decided 23 December 2026). Without the
relay a house's panel has no address to load from, and a service worker can't stand in for one inside the iPhone app,
whose web view allows them only on a few fixed domains. So CI publishes every panel build by its commit, the hub says
its commit over the channel, and the page loads exactly that build. This takes back "the panel always comes from the
hub" for phones (a wall or anything on `hub.local` still loads it from the hub), and it means a hub can no longer put
code on a phone: what a phone runs is ours, and the hub only answers it.

**At home too.** The same channel finds the hub on the Wi-Fi by itself (WebRTC tries the local addresses first), so
the at-home names, their nameserver, the hub's DNS-01 certificate for them and `driver-layer/lan-cert/` all go. The
wall and anything on `hub.local` are untouched: plain http on the Wi-Fi, as now.

**Camera video** already goes over WebRTC from go2rtc; its offer and answer now travel over the channel instead of the
relay, and its TURN logins are Cloudflare's.

## What goes

The relay's box and its volume; `frps`, `frpc` and `driver-layer/frp/`; the per-house names on `elyir.app`
(`hidden_name()` keeps working as the house's id with the Worker, but nothing resolves it); the at-home names and
their nameserver; Let's Encrypt through the relay; coturn. `docs/away.md`'s "real certificate per hub" and the
alias that covers home are taken back. `houses.elyir.app`, served from the box until 23 December, moved to Pages
first; `printers.elyir.app` moves with the printers.

## Decided, 23 December 2026

Each of these four was taken as recommended.


1. **The channel lives in the Elyir Home app's page, not in the shells.** One implementation for iOS, Android and a
   browser, shipped like the rest of the app, with the shells unchanged. The trust is the one the app already asks
   for: its page holds the passes, and it would now also hold the hub fingerprints. *The other way*: native WebRTC in
   each shell, carrying the panel through a custom scheme: the page would hold nothing, but it's two implementations,
   store releases for every fix, and a browser gets no away. **Recommended: the page.** One consequence: a browser
   signed in to Elyir Home gets away from home too, which `docs/cloudflare.md` had said it wouldn't.
2. **The channel at home too, and the at-home names go.** **Recommended.** The other way keeps the nameserver, so a
   box stays.
3. **The hub's `door` is Go**, using Pion (the WebRTC library most of the Go world uses), as one more small container.
   Python's aiortc would put it inside the brain, but it is slower, and a fault in the channel would take the
   brain down with it. **Recommended: Go.**
4. **The printers.** They reach home through the same relay (`/v1/carry-ticket`). Either astromech moves to the same
   channel before the box goes, or their away pauses at the switch, as the hub's already has. **Recommended: they
   follow in astromech; the box waits for them** unless you'd rather pause it.

Nothing a household sees changes, except where a connection takes longer to open than the relay did. If one does, a
board comes first (`design/away-direct/`), as for any screen.

## The order to build it

The box keeps running, untouched, until the new way has carried the maker's house, so there is no bridge between the
two and no house is ever without a way in.

1. `houses.elyir.app` onto Pages (with the certificate recipe from step 3). Done 23 December. `printers.elyir.app` waits
   for item 5: its files are astromech's, and the box stays for the printers anyway.
2. The Worker on D1, on a name of its own to try it (`api-next.elyir.app`): the service's routes and tests ported,
   Cloudflare TURN, notifications, and the Durable Object door. Done 23 December (`cloud/api/`), and tried live with a
   name made and released for it: a hub's socket, a phone's call answered through it, and Cloudflare's TURN logins.
3. `door` on the hub and the channel in the Elyir Home app, the panel over it, video included. Tried on the maker's
   house against `api-next`, from a phone on mobile data and at home. `door` is built (`door/`, tests that carry a real
   WebRTC connection end to end); it runs beside `frpc` behind its own compose profile until the switch. The phone's
   end is built too (`app/src/channel.ts`, held to the real `door` by `app/tests/channel.door.test.ts`), and the panel
   sends every request, websocket and picture over it once Elyir Home hands it a channel. A phone tries it with
   `home.elyir.com/?channel=next` (`=off` to stop). Until the panel's files come from Cloudflare, the panel itself still
   loads the way it does today and only what it asks the house goes over the channel.
4. The switch: the service's rows copied, `api.elyir.app` moved to the Worker, hubs swap `frpc` for `door` with their
   next update, and each phone uses the channel from its next open. Nothing to do on the phone. The box stops
   carrying houses.
5. The printers follow (astromech), `printers.elyir.app` with them; until then the box carries only them, on their
   grants as they were at the switch.
6. The box goes: `frps`, the nameserver, coturn, its volume after a last copy into R2. `docs/cloudflare.md` step 6.

## What it costs

The Workers paid plan ($5 a month) for headroom, Durable Objects inside it, and TURN past 1 TB a month. No new vendor.

## The door's messages

What `cloud/api/src/door.ts` passes, for `door` on the hub and the channel in the app (item 3) to be built against.

- The hub dials `wss://api.elyir.app/houses/<name>/door` with `Authorization: Bearer <the house's secret>`, over IPv4
  (so `/nearby`, which is IPv4 only, sees the same address a phone at home does). A house that isn't carried is refused
  with 403. A newer socket replaces an older one, which is closed with 4000. The text `ping` is answered `pong` without
  waking the object, so a hub can keep the line open as often as its network needs.
- A phone sends `POST /houses/<name>/call` with any JSON object up to 16 KB, and nothing that identifies it to the
  Worker. The hub hears `{"call": <id>, "from": <the phone's address>, "body": <what it sent>}` and answers
  `{"answer": <id>, "body": <anything>, "turn": true|false}` within 15 seconds. The phone gets `{"answer": <body>}`, with
  `"ice": {"iceServers": [...], "until": <seconds>}` beside it when the hub said `turn`. 503 if no hub is connected, 504
  if it didn't answer, 429 past 30 calls a minute to one house, 404 for a house that isn't carried.
- So a call is two of these: the knock, where the phone proves which phone it is with what it got at pairing and the hub
  says `turn` only for a phone it knows (so a stranger can't mint TURN logins on the house's account), then the offer
  and the answer. The object never reads either.

## The channel's messages

What `door/peer.go` carries, for the app's end to be built against. One request a data channel, labeled `http`, or
one of the brain's websockets (the live updates, a camera's signaling, the voice), labeled `ws`; a channel with any
other label is closed by the hub.

- The phone sends its request's head as text, `{"method", "path", "headers": {name: value}}`, then the body as binary
  messages of at most 16 KB, then the text `end`. A GET sends `end` straight away.
- The hub answers `{"status", "headers": {name: [values]}}` as text, the body as binary messages, then `end`. An event
  stream is a body that doesn't end; the phone closes the channel to stop it, and the brain's request ends with it.
- A `ws` channel starts with `{"path", "protocols": [...], "headers"}` as text and the hub's answer, `{"open": true,
  "protocol"}` or `{"open": false, "status"}`. After that each message is the socket's own, text as text and binary as
  binary, and closing either end closes the other. The pass goes as the `hub, <pass>` subprotocol, as it does today.
- The brain sees the request as one that came through the house's own front door, with `X-Forwarded-For` set to the
  phone's address and `X-Hub-Via: relay` unless the connection arrived from the house's own network (a private address,
  or the `.local` name a browser gives its own network). Whatever the phone put in those headers, or in `Host` or `Origin`, is
  dropped. So the brain's rules about away are the same as with the relay.
- The knock's proof is HMAC-SHA256 of `knock:<ts>` keyed with the hex SHA-256 of the phone's pass (what the house keeps
  of it), with `ts` in seconds, good for two minutes either side. The hub answers a good knock with its fingerprint,
  which the phone checks against the one it pinned from `/phones/me` (`door`).

The panel learns about the channel in the pass Elyir Home already hands it (`houses:token`, `app/src/inapp.ts`), which
gains `channel: {"house", "api", "fingerprint"}`: the house's name at the door, the door (only `api.elyir.app` or
`api-next.elyir.app` are believed) and the certificate the app keeps for the house. The app keeps the one the house says
in `/phones/me` whenever it reaches the house the old way; a house the app has none for is pinned on its first knock,
and the panel tells the app (`houses:pinned`) so the next open checks it. A camera over the channel is WebRTC only: the
motion JPEG fallback is refused there, so the viewer falls back to the refreshing still.
