# The relay: what the maker runs

Everything in this directory is the maker's side of `docs/away.md` — the part a household does not
have and cannot fix for itself. It is deliberately small: a domain, one box, and a name per house.
The house never depends on any of it. With the relay down, a phone away sees the sentence the gate
gives it and everything on the Wi‑Fi carries on exactly as before.

- `terraform/` — the Cloudflare zone for `elyir.app`. Nothing here is clicked in a console.

- `terraform/relay.tf` — the box, since 19 September 2026: a Hetzner server in the EU, a firewall
  that opens 443 and ssh and nothing else, and cloud-init that installs `frps` pinned to the version
  the pass-through property was checked against. It holds no certificate and no key for any house;
  it routes by SNI and forwards bytes it cannot read (checked, 12 September 2026 — `docs/away.md`,
  *What was verified*). Set `relay_ipv4` to bring your own box instead and nothing here is rented.
  In Hetzner's Ashburn since 13 December 2026.

- The video relay, since 15 December 2026: coturn on the same box (`relay-turn`, 3478 over UDP and
  TCP, relaying on UDP 49152-65535 to public addresses only), for a phone away whose camera can't be
  reached directly. The service mints six-hour logins for carried houses (`POST /houses/<name>/turn`)
  with a secret derived from the relay token; coturn forwards WebRTC packets it cannot decrypt.
  `docs/away-video.md`. A self-hosted relay runs its own coturn the same way, or none.

**Applying it.** Two tokens, from the environment and never from a file. `CLOUDFLARE_API_TOKEN` is a
*custom* token — not the "Edit zone DNS" template, which omits the zone read the lookup in `dns.tf`
needs — carrying **Zone → Zone → Read**, **Zone → DNS → Edit** and **Zone → SSL and Certificates → Edit**
(the last turns Universal SSL off, see `dns.tf`), and included on the **specific zone** rather than
all of them. Mail on the zone (`email.tf`, off unless `email_forwards` lists an address) adds
**Zone → Email Routing Rules → Edit**, **Zone → Zone Settings → Edit** and, because a destination mailbox
belongs to the account, **Account → Email Routing Addresses → Edit**; an apply that answers 403 names the
one still missing. That token is the operator's and is the most dangerous secret here:
whoever holds it can repoint the wildcard and, through a DNS-01 challenge, obtain real certificates
for house names. The CAA records narrow that; keeping the token off every hub and off the relay box
is what closes it, and is the reason piece 3 proves certificates over TLS instead. `HCLOUD_TOKEN` is
a project token, read and write. They are the only things in this design minted by hand,
because they are what Terraform authenticates with. Then `terraform.tfvars` from the example beside
it, and `terraform apply`. The wildcard and the CAA pair land at the same time as the box.

- `service/` — the registration service, since 1 October 2026. It hands out a name per house and the
  secret that proves it, holds each house's entitlement, and answers frps before it carries anyone:
  frps's server plugin asks on every login and every proxy, and a house is carried only if its secret
  matches, it is entitled, and it asks for nothing but its own name as raw https. It never touches
  DNS -- every house is under the zone's one wildcard -- and it stores only the hash of each secret.
  It runs on the relay box, built there from this repository at `relay_service_ref`, with its file on
  a Hetzner volume that outlives the box. Hubs reach it at `https://api.elyir.app`, which is carried
  through frps like a house and has its own certificate proved the same way, so nothing new is open.

- `service/home.py` — the address in the name, since 2 October 2026: the service is also the
  nameserver for `home.elyir.app` (delegated once in `dns.tf`, port 53 opened in `relay.tf`). It
  answers `192-168-1-53.<house>.home.elyir.app` with that LAN address for a carried house and
  nothing else -- only private addresses, only houses the relay carries -- and serves the DNS-01
  TXT record a house sets for its own name through `/acme/present`, shaped like lego's `httpreq`
  provider so the hub uses a stock ACME client (`driver-layer/lan-cert/`). No house causes a DNS
  write and there is still no wildcard certificate anywhere under the zone.

- `service/push.py` — the sender, since 20 October 2026 (`docs/apps.md`, Decided 19 October). A phone
  in the store app has no web push, so a house seals its notification to a key only that phone holds and
  hands it to `POST /push` with the phone's APNs token, proving itself with its relay secret; the service
  passes it to Apple signed with Elyir's key and keeps nothing. Only a house that is carried, at most ten a
  minute and sixty an hour per house (counted in memory, so a restart forgets them). Apple sees a fixed
  sentence, "One of your houses needs a look.", and the house's label; the house's words are sealed inside.

**Turning the sender on.** It needs Apple's push key: made once in the developer account (Certificates,
Identifiers & Profiles → Keys, with Apple Push Notifications service), a `.p8` file Apple shows exactly once,
with a ten-character key id beside it and the team id on the membership page. All three go in the operator's
`terraform.tfvars` (`apns_key`, `apns_key_id`, `apns_team_id`; the example shows the shape) and nowhere else --
never in the repository, never on a hub. `terraform apply -replace='hcloud_server.relay[0]'` then writes them into `/etc/relay/apns.env` on the
box (0600, read by the service through `--env-file`, so they never appear on its command line), which is a
change to cloud-init and so a new box: the volume carries every house across and open tunnels drop for the
minute it takes, as with any new `relay_service_ref`. Like `relay_auth_token`, the key also sits in the box's
user data at Hetzner and in Terraform's state, which is why the state stays off the repository. Until the
key is there, `/push` answers 503 and every house keeps its store-app phones for when it is on; a box built
before the sender existed also lacks `/push` on the api door and answers 404, which a house treats as worth
trying again. `deploy-service.sh` moves the code only, so it never brings the key. Running your own box
(`relay_ipv4`), set `RELAY_APNS_KEY` (the `.p8`, or base64 of it on one line), `RELAY_APNS_KEY_ID` and
`RELAY_APNS_TEAM_ID` for the service yourself.

**Carrying a house, by hand, until payments exist.** The relay is an optional paid service
(`docs/service.md`) and the payment side is not built, so the operator grants entitlements:

```sh
# the house claims its name (the panel will do this; until then, from anywhere):
curl -s https://api.elyir.app/houses -H 'content-type: application/json' -d '{"name":"jordan"}'
#   -> {"name":"jordan","address":"jordan.elyir.app","secret":"...", ...}   the secret is shown once
ssh root@<relay> docker exec relay-service python cli.py grant jordan 2027-10-01 "Jordan, by hand"
ssh root@<relay> docker exec relay-service python cli.py list
```

The hub then needs `HUB_AWAY_HOUSE=jordan` and `HUB_RELAY_SECRET=<the secret>` in its `.env`
(`driver-layer/.env.example`). A name claimed and not granted is let go after a day. `cli.py` also
stops a house (it keeps its name), rotates a lost secret, and releases a name.

**Or an invite, so nobody waits on the operator.** A code minted ahead of time carries whichever house
brings it, until the date it was made with. It works when the name is claimed (`"invite"` in the
claim) and any time after on a name the house already holds (`POST /houses/<name>/invite {"code"}`
with the house's secret): somebody who set up first and was handed a code later needs nothing from
the operator. A code that is no good refuses the claim outright, so a typo holds no name. Each code
works once and is no good after 30 days; the relay keeps only its hash.

```sh
ssh root@<relay> docker exec relay-service python cli.py invite 2027-10-05 "a printer tester"
#   -> K7QX-M2PD-9HTF   shown once
ssh root@<relay> docker exec relay-service python cli.py invites          # used by whom, or still good until
ssh root@<relay> docker exec relay-service python cli.py uninvite 9HTF    # an unused code, by its last four
```

**Or a paid plan elsewhere, with a ticket.** A service the house pays (a payer: Elyir Bench Cloud for
printers) signs "carry this name until then" with a key it shares with the relay and hands that to the
house; the house brings it with its own secret (`POST /houses/<name>/carry {"ticket"}`). Both are
needed, so a payer can't carry a name its holder didn't ask for. A ticket is good for an hour and
carries at most 45 days ahead, never shortening a longer grant: a plan that stops just runs out, and
the name stays the house's. Payers and their keys are lines of `name key` in `/var/lib/relay/service/payers`
on the volume (read again when it changes, kept across a new box), or `RELAY_PAYERS=name=key`.

**Or a sibling vouches for it.** A Bench Box speaks for several printers, each under its own name, and
the one added last needn't wait on the operator when the others are carried: the new name's holder
brings a carried name and that name's secret (`POST /houses/<name>/vouch {"by", "secret"}` with its
own secret) and is carried until the same day, noted "vouched by" that name. Only a name carried on its
own account -- a grant, an invite or a ticket -- may vouch, never one that was vouched for itself, and
one name vouches for at most ten. A vouched name doesn't follow its voucher's renewals; it runs out on
the day it was given and the box vouches again. Stopping the voucher doesn't stop the names it brought:
stop each, which `cli.py list` shows by its note.

**The printer app** (`printers.elyir.app`, since 2 October 2026) is static files served by the same
Caddy as `api`, carried through frps as one more always-carried name whose secret is derived from the
relay token. It belongs to the printer project and is published from that repository, never edited on
the box: each version is unpacked into `/var/lib/relay/printers/<version>/` on the volume and
`current` is switched to it, so a rebuilt box keeps serving the last one. Every phone that opens it
trusts that code with its printers' tokens, which is why the site sends a strict
`Content-Security-Policy` (scripts from itself only; talking and framing only to names under the zone)
and may not be framed itself.

**The Houses app** (`houses.elyir.app` from 3 October 2026, Elyir Home at `home.elyir.com` since 22 December) is the phone's one app for every house it
has joined, and is set up on the box exactly as the printer app is: static files from the same Caddy,
carried as one more always-carried name, its secret derived from the relay token, `houses` kept from any
house. It belongs to this repository (`app/`, built with `npm run build:houses`) and is published with
`tools/publish-houses.sh`, never edited on the box: the script builds a commit in a clean checkout,
unpacks it into `/var/lib/relay/houses/<version>/` and switches `current` to it, keeping the last five so
`ROLLBACK=<version> tools/publish-houses.sh` can switch back. Each house's screen is framed inside it from
that house's own name, so its `Content-Security-Policy` is the printer app's -- talking and framing only to
names under the zone, and never framed itself -- and it uses no camera, microphone or location of its own, only passing them on to a house it frames. It may read
`/nearby` from a page too.

**Elyir Home at `home.elyir.com`** (design/one-app/, A, decided 18 December 2026) is the same app at its own address,
outside the zone. Since 22 December 2026 it is served by Pages, not this box (`cloud/terraform/home.tf`,
`docs/cloudflare.md`). Since 23 December 2026 so is `houses.elyir.app` (`cloud/terraform/names.tf`), and
`tools/publish-houses.sh` publishes to Pages only. The box's Caddy sites for both, `/var/lib/relay/houses` and the
`houses` name's proxies (`ALSO_CARRIED` in `service/registry.py`) are no longer reached and go with the box. Hubs, the account and
Bench Cloud accept the app from either address while phones move.

**Which printers are on this Wi-Fi** (`nearby.elyir.app`, since 2 October 2026): the service notes the public
address each house's tunnel logs in from, and `GET https://nearby.elyir.app/nearby` answers with the carried
names behind the asker's own address, so the printer app can list a house's printers without anybody typing
a name. Names only; connecting still means asking from that house's own Wi-Fi. The name has an A record and
no AAAA on purpose: tunnels arrive over IPv4, and a dual-stack phone asking over IPv6 would match nothing.
Only the printer app's and the Houses app's origins may read the answer from a page.

The box's ssh host keys live on the volume as well, so a rebuild is the same host to every client that
has connected before.

**Moving the box to new service code** is a new `relay_service_ref` -- a commit, ideally -- and
`terraform apply -replace='hcloud_server.relay[0]'`. Since 13 December 2026 a change to cloud-init no longer
replaces the server by itself: the live box had drifted from the template, so every unrelated apply planned to
rebuild it, and a rebuild is now always asked for by name. The volume is detached and attached to the new one, so
every house and the api certificate come across; open tunnels drop for the minute the box takes, and
every hub's frpc dials back in on its own.

**Moving the relay to another location.** Done once, on 13 December 2026: Helsinki to Ashburn, because the
maker and most houses are in the US and every request from a phone away from home crossed the Atlantic twice.
It took about 25 minutes, and no house lost its name or its data. A volume can't leave its location, so the
new box was made beside the old one, the volume copied across, and the names pointed at it. To do it again,
bring back the `next` box from commit `a31a2130` (`relay_next_location`, `relay_next_service_ref`,
`relay_use_next`) and follow the same steps, run where the state is:

1. **Make the box.** `relay_next_location` and `relay_next_service_ref` (the commit the old box runs: `docker ps`
   there shows `relay-service:<commit>`). The plan adds the server, its volume and the attachment, and nothing else.
   Wait for `cloud-init status` to say done.
2. **Copy the volume**, with the service stopped on both boxes so the house file is still. Compare `sha256sum` of
   every file on both sides before going on (154 files, about 45 MB, on 13 December):
   ```sh
   OLD=root@relay.elyir.app NEW=root@<the new box's IPv4>
   ssh $NEW 'systemctl stop relay-service relay-api-door frps'
   ssh $OLD 'systemctl stop relay-service'
   ssh $OLD 'tar -C /var/lib/relay --exclude=./lost+found -cf - .' | ssh $NEW 'tar -C /var/lib/relay -xpf -'
   ssh $NEW 'cp -p /var/lib/relay/ssh/ssh_host_* /etc/ssh/ && systemctl restart ssh; systemctl start frps relay-api-door relay-service'
   ssh $OLD 'systemctl start relay-service'
   ```
   The old box's ssh host keys come across and are put in place, so the new box is the same host to everyone
   who connected before; drop the new address's own line from `known_hosts`. Check it before any name moves:
   `curl --resolve api.elyir.app:443:<new IPv4> https://api.elyir.app/alive`.
3. **Point the names at it.** `relay_use_next = true`: five records change (`*.elyir.app` and `ns1.elyir.app`,
   both families, and `nearby.elyir.app`) and nothing else.
4. **Move the hubs.** Once public resolvers answer with the new address (five minutes, the records' TTL),
   `ssh $OLD 'systemctl stop frps'`. Every hub reconnected within a minute on 13 December (21 of 22 connections;
   every registered house answered through the new box).
5. **Take the old box away, in two applies.** A targeted destroy would take the records with it, because they
   refer to both boxes. So: first a configuration without the old box, its volume and attachment (removing them
   from the configuration is what lifts `prevent_destroy`), whose plan destroys exactly those three; check first
   that nothing but `houses.db-shm` changed on the old volume since the copy. Then the configuration in this
   directory, whose `moved` blocks make `next` the relay: its plan renames the server and the volume in place
   and nothing else, and the plan after it has no changes.
