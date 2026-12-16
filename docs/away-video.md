# Camera video away from home: the plan

*Written 13 December 2026. What the phone shows is `design/away-video/`: B, with A's line, picked 15 December. This
document is the plumbing underneath.*

## The problem

Camera video is the only heavy thing a house sends (`docs/away.md`), and today a phone away from home gets it in the
worst available way.

- **WebRTC first, with no fallback server.** The viewer's offer goes to Home Assistant's go2rtc through the brain
  (`brain/hub/camera.py`, `app/src/live.ts`), over the relay when the phone is away. The video then only arrives if the
  phone and the house can reach each other directly, which they work out with Home Assistant's public STUN server. There
  is no TURN server, so a phone behind a carrier's shared address (most mobile data) or a strict office or hotel
  network usually can't connect, and the attempt gives up after 12 seconds.
- **Then motion JPEG, through the relay.** The fallback is HA's `camera_proxy_stream`, a JPEG per frame over TCP,
  carried by the relay. That is three to five times the bytes of H.264 for a worse picture, and for a US house it crosses
  the Atlantic twice.
- **Then stills,** after 24 seconds.

So away from home the picture is poor, or the relay carries the most expensive video there is, or both. Hub Plus
recording locally makes it matter more, because people will want to watch recordings from away too.

A VPN or a cloud tunnel would not change this: Tailscale's own answer to the same problem is direct connections
with its relays as the fallback, which is what WebRTC already does once it has a TURN server. And both are ruled out
in `docs/away.md` for reasons that still hold.

## The plan

**Direct when possible, our own TURN server when not, never motion JPEG through the relay.** This is how UniFi
Protect, Nest and Tailscale all handle it.

1. **A TURN server we run.** coturn (`relay-turn`), made by Terraform with the relay (`relay/terraform/`), on the
   relay's box in Ashburn. It listens on 3478 over UDP, and over TCP for networks that block UDP, and relays on UDP
   49152-65535 to public addresses only. A session is held to about 4 Mbit/s. TLS (5349, or 443 for networks that let
   nothing else out) needs a certificate on the box, and 443 needs an address of its own because `frps` holds it, so
   it waits for the numbers to show it is needed.
2. **Short-lived credentials, minted by the registration service.** coturn's standard shared-secret scheme
   (`use-auth-secret`): the username is `<expiry>:<house>` and the password is an HMAC of it. The secret is derived
   from the relay token like the box's other secrets (`sha256("turn:<token>")`) and handed to both coturn and
   `relay/service`, so there is no per-house account and nothing to revoke. `POST /houses/{name}/turn`, signed with
   the house's key like `/carry`, returns `{iceServers: [{urls, username, credential}], until}`, good for six hours,
   and only for a house the service already carries. **The entitlement is checked at the service, never in the
   hub**, as for the relay.
3. **The brain hands them to the phone.** `camera.py` already sends the phone an ICE configuration before the offer.
   It adds our STUN and TURN entries there (`Address.video_relay`, kept until an hour before they run out) when the
   request arrives tagged as away (`X-Hub-Via: relay`) and the house's address is switched on. Only the phone needs to allocate on TURN: go2rtc answers to the relayed address over
   ordinary outbound UDP. At home nothing changes.
4. **Our STUN replaces Home Assistant's.** `webrtc: ice_servers:` in the HA configuration the hub writes points at the
   TURN server's STUN port, so no third party is asked for the house's addresses.
5. **No motion JPEG away from home.** `live.ts` skips it when the page is on the house's web address and goes straight
   to stills, with the line from `design/away-video/` (A) saying so. Motion JPEG stays as the fallback at home, where it
   costs nothing.
6. **The smaller stream away.** go2rtc already offers a camera's main and sub streams. Away, the viewer asks for the
   sub stream (about 2 Mbps, 0.9 GB an hour) and offers the main one as the board decides. A camera with one stream
   shows no choice.
7. **Recordings from away (Hub Plus).** Played back as short H.264 segments (fMP4/HLS, as Frigate does) through the
   relay, which already carries the panel. Fetched only while somebody watches, never re-encoded. Not TURN: playback is
   not live, and the relay's TCP is fine for it.

**What nobody can see.** WebRTC video is encrypted between go2rtc and the phone (DTLS-SRTP). A TURN server forwards
packets it cannot decrypt, which is the same promise the relay makes about TLS: which house, when and how many bytes,
never a frame. `This hub`'s description of the service says so in the same words.

**Counting.** coturn's totals (bytes and sessions per day, never per house) are read by `watch/` the way it reads
the relay's `/alive`. Nothing new leaves a hub.

## What it costs

Most sessions connect directly and cost us nothing. A carrier network often defeats a direct connection, so assume
the worst: a third of away viewing goes through TURN. At 30 minutes a day of the smaller picture, that's about 5 GB
a month per house through our server, and about 14 GB if every minute went through it. A box with unlimited traffic, or
20 TB a month at Hetzner in Europe, covers well over a thousand houses before it costs anything extra.

## Where to run it

**The question is now where the relay itself lives, not only TURN.** The maker is in the US and so will most houses be,
and the relay carries every request from a phone away from home, not just video. Today that is a CX23 in Helsinki
(`hel1`, about €5.99 a month plus its IPv4 and a 10 GB volume, about $8 all in, at the prices of 15 June 2026). A US
house and a US phone cross the Atlantic twice for every tap, about 100 to 150 ms. The 19 September reasons for the EU
were Hetzner's 20 TB of included traffic and UK/EU data rules, and neither weighs much for a US business with US
customers. So the plan is **one US box for the relay, the registration service and TURN**.

Checked 13 December 2026; prices move, so read them again before applying:

| | Monthly | Included | Past that | 10 TB month | Notes |
|---|---|---|---|---|---|
| OVHcloud US VPS-1 / VPS-2 | $4.54 / $8.50 "starting at" | Unlimited | Port: 500 Mbps / 1 Gbps | $4.54 | Not chosen: see below |
| Hetzner Ashburn/Hillsboro (CPX11) | $20.49 | 1 TB | ~$1.20/TB | ~$31 | Same vendor and provider; US prices rose 15 June 2026 |
| Akamai (Linode) | ~$5 | ~1 TB | ~$5/TB | ~$50 | |
| DigitalOcean, Vultr | ~$6 | 1-2 TB | ~$10/TB | ~$90 | |
| Cloudflare Realtime TURN | none | none | $0.05/GB | ~$500 | Managed, but a vendor on the video path and the dearest |

**Recommended: Hetzner Ashburn (`ash`, CPX11, about $20.49 a month with 1 TB, then about $1.20/TB).** Same account,
same Terraform provider, same `relay/terraform/`: the move is `relay_location = "ash"` and `relay_server_type =
"cpx11"`, hourly billing, and a box that stops costing anything the moment Terraform deletes it. At 10 TB a month
it is about $31. Revisit only if US traffic through it grows past a few TB a month for long.

**OVHcloud US: not chosen (13 December 2026).** Cheaper on paper ($8.50 for VPS-2, unlimited traffic), and Terraform
can order and cancel its boxes. Turned down because it is not self-serve all the way through: its VPS terms forbid a
"public proxy" without defining one, so running the relay and TURN there would rest on a written answer from their
support; its prices "may be linked to a commitment" that renews automatically and bills the remaining months when a
box is cancelled early, so a Terraform destroy would not end the bill; and its bandwidth is not guaranteed. Every
piece of the maker's infrastructure is to be made, changed and removed by Terraform alone, with nothing to ask anyone.

**Moving the relay** is mostly re-pointing: `frps` keeps no state, hubs dial `relay.elyir.app` and find the new box once
its record changes, and certificates are each hub's own. Two things move with care: the registration service's data
on the relay's volume (`/var/lib/relay/service`, the registry and the payers file), and the Terraform state, which
lives only in `~/dev/home-hub-public/relay/terraform` (the copy in `~/dev/home-hub` is stale). The EU box is
destroyed only after a week of hubs on the new one.

## The order to build it

1. ~~Terraform: the box in Ashburn.~~ The relay moved there on 13 December (#159). coturn, its firewall and the
   shared secret were added on 15 December; the TURN name is `relay.elyir.app`, already the box's.
2. ~~`relay/service`: `POST /houses/{name}/turn`.~~ Built 15 December, tested beside `/carry`'s.
3. ~~Brain: fetch and cache the credentials, add them to the ICE configuration for away requests.~~ Built 15 December.
   Still open: HA's `ice_servers` (step 4 of the plan), which only changes what a phone at home asks.
4. ~~Panel: no motion JPEG away, the stills line, then the picked direction.~~ Built 15 December: the viewer and the
   camera sheet never try motion JPEG away; the viewer says A's line when nothing gets through, and B's row and
   Sharper for a camera whose smaller stream the brain found (`camera.smaller_streams`: Reolink's Clear and Fluent,
   UniFi Protect's High and Low, ONVIF's MainStream and SubStream; anything unclear is left as one stream). Pinned by
   `app/e2e/away-video.spec.ts` and `CameraStreams` in `brain/tests/test_model.py`.
5. A real check on a phone on mobile data with Wi-Fi off: the candidate pair WebRTC picked (`getStats`), time to the
   first frame, and the bytes coturn counted. Report what was seen, not "it works".

## Open decisions

- ~~**Which face from `design/away-video/`.**~~ **B with A's line, 15 December 2026.**
- **Where the US box runs.** Recommended above: Hetzner Ashburn. OVHcloud US was turned down on 13 December.
- **TURN for houses the service doesn't carry.** Recommended no: a house without the service has no way in from
  away at all, so it has nothing to fall back from. Self-hosters run their own coturn, documented in `relay/README.md`.
