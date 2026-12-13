# Camera video away from home: the plan

*Written 13 December 2026. Not started. What the phone shows is `design/away-video/`, still to be picked; this
document is the plumbing underneath, which is the same whichever direction wins.*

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

1. **A TURN server we run.** coturn on its own small server, made by Terraform next to the relay
   (`relay/terraform/`). It listens on UDP 3478 and TLS 5349, and on TLS 443 for networks that let nothing else out.
   It gets its own server rather than a second process on the relay box: the relay's 443 is taken by `frps`, the
   traffic is kept separate from the relay's allowance, and a TURN server can then sit in the US without moving the
   relay.
2. **Short-lived credentials, minted by the registration service.** coturn's standard shared-secret scheme
   (`use-auth-secret`): the username is `<expiry>:<house>` and the password is an HMAC of it. The secret is a Terraform
   `random_password` handed to both coturn and `relay/service`, so there is no per-house account and nothing to
   revoke. A new `POST /houses/{name}/turn`, signed with the house's key like `/carry`, returns
   `{urls, username, credential, ttl}`, valid for a few hours, and only for a house the service already carries. **The
   entitlement is checked at the service, never in the hub**, as for the relay.
3. **The brain hands them to the phone.** `camera.py` already sends the phone an ICE configuration before the offer.
   It adds our STUN and TURN entries there (cached until shortly before they expire) when the request arrives tagged as
   away (`X-Hub-Via: relay`). Only the phone needs to allocate on TURN: go2rtc answers to the relayed address over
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
a month per house through our server, and about 14 GB if every minute went through it. One server with 20 TB a month
covers well over a thousand houses before it costs anything extra.

## Where to run it

**Europe: Hetzner, as the relay.** A `cax11` in `fsn1`: about €6.49 a month with 20 TB included, then about €1/TB.
No new vendor and the same Terraform provider.

**The US: only once US houses need it, and only for latency.** A US house watched from a US phone through Germany
adds roughly 150 ms. That's fine for watching and poor for talking back through a doorbell. Checked 13 December
2026; prices move, so read them again before applying:

| | Monthly | Included | Past that | 10 TB month | Notes |
|---|---|---|---|---|---|
| Hetzner Ashburn/Hillsboro (CPX11) | $20.49 | 1 TB | ~$1.20/TB | ~$31 | Same vendor and provider; US prices rose 15 June 2026 |
| OVHcloud US VPS-1 / VPS-2 | $4.54 / $8.50 | Unmetered | Port: 500 Mbps / 1 Gbps | $4.54 | New vendor; `ovh_vps` exists in the Terraform provider, ordering through it unverified; no fair-use limit stated for the US |
| Akamai (Linode) | ~$5 | ~1 TB | ~$5/TB | ~$50 | |
| DigitalOcean, Vultr | ~$6 | 1-2 TB | ~$10/TB | ~$90 | |
| Cloudflare Realtime TURN | none | none | $0.05/GB | ~$500 | Managed, but a vendor on the video path and the dearest |

**Recommended: Hetzner Ashburn first, OVHcloud once US TURN traffic passes about 5 TB a month.** While volumes are
small, $16 a month is less than the cost of another vendor's account, billing and Terraform provider. Past that,
Hetzner US charges per TB and OVHcloud doesn't, which is the same reasoning that put the relay in the EU on 19
September. A 500 Mbps port carries about 250 smaller pictures at once.

## The order to build it

1. Terraform: the TURN server in `fsn1`, its DNS name (DNS-only, like the relay), the shared secret. Ask before
   applying.
2. `relay/service`: `POST /houses/{name}/turn`, with tests beside `/carry`'s.
3. Brain: fetch and cache the credentials, add them to the ICE configuration for away requests. HA's `ice_servers`.
4. Panel: no motion JPEG away, the stills line, then the picked direction from `design/away-video/`, pinned by a test.
5. A real check on a phone on mobile data with Wi-Fi off: the candidate pair WebRTC picked (`getStats`), time to the
   first frame, and the bytes coturn counted. Report what was seen, not "it works".
6. The US server, when US houses ask for it.

## Open decisions

- **Which face from `design/away-video/`.** Recommended B with A's line.
- **Hetzner Ashburn or OVHcloud for the US**, and when. Recommended above.
- **TURN for houses the service doesn't carry.** Recommended no: a house without the service has no way in from
  away at all, so it has nothing to fall back from. Self-hosters run their own coturn, documented in `relay/README.md`.
