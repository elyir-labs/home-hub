#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# The update path, exercised rather than read.
#
# Everything under host/ is the safety net for a hub in somebody's house: the undo that puts a build
# back when it does not start, the signature that decides what may run as root, and the hold that
# stops a bad release spreading. Until this existed CI checked their syntax and nothing more, which
# is the weakest possible guarantee about the three scripts a household most depends on and can
# least repair. docs/updates.md.
#
# It needs git, openssl, curl and python3 and nothing else -- no docker, no network, no root. The
# registry and the releases server are a directory and a `file://` URL; the only Docker in here is a
# shell script on PATH that prints what the daemon would have said.
#
# The scripts under test are written for the hub's Linux, and stay that way. A Mac's own bash (3.2) cannot
# parse some of them and its sed takes `-i` differently, which once showed as 18 failures that meant
# nothing about the hub. So on a Mac the tests run them with Homebrew's bash and GNU sed, or stop and say
# what to install: brew install bash gnu-sed
#
#   driver-layer/host/tests.sh            all of it
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PASS=0; FAIL=0

ok() { PASS=$((PASS + 1)); printf '  \033[32m✓\033[0m %s\n' "$1"; }
no() { FAIL=$((FAIL + 1)); printf '  \033[31m✗\033[0m %s — %s\n' "$1" "$2"; }
is() { [ "$2" = "$3" ] && ok "$1" || no "$1" "wanted $3, got $2"; }
group() { printf '\n\033[1m%s\033[0m\n' "$1"; }

# A hub: a checkout with two releases on it, sitting on the older one.
hub() {
  local dir="$1"
  mkdir -p "$dir/driver-layer/brain-data" "$dir/driver-layer/host"
  cp "$HERE/verify.sh" "$dir/driver-layer/host/"          # the hub has its own copy; channel.sh reads it
  git init -q "$dir"; git -C "$dir" config user.email t@t; git -C "$dir" config user.name t
  echo old > "$dir/f"; git -C "$dir" add -A; git -C "$dir" commit -qm old; git -C "$dir" tag v0.2.0
  echo new > "$dir/f"; git -C "$dir" add -A; git -C "$dir" commit -qm new; git -C "$dir" tag v0.3.0
  git -C "$dir" reset -q --hard v0.2.0
}

keypair() { openssl genpkey -algorithm ed25519 -out "$1" 2>/dev/null; openssl pkey -in "$1" -pubout -out "$2" 2>/dev/null; }
sign() { openssl pkeyutl -sign -inkey "$2" -rawin -in "$1" -out "$1.sig"; }

manifest() {  # file, version, commit, min_from
  cat > "$1" <<J
{
  "schema": 1,
  "version": "$2",
  "commit": "$3",
  "brain": "ghcr.io/elyir-labs/home-hub-brain@sha256:aaaa",
  "images": {
    "caddy": "caddy@sha256:bbbb",
    "mosquitto": "eclipse-mosquitto@sha256:cccc"
  },
  "min_from": "${4:-v0.1.0}"
}
J
}

channel_file() {  # file, held version (or empty), made
  cat > "$1" <<J
{
  "schema": 1,
  "made": "${3:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}",
  "hold": [
    "${2:-v9.9.9}"
  ],
  "rollout": {}
}
J
}

# Run verify_release in a subshell so the sourced functions and exports never leak between cases.
verify() {  # keys dir, releases dir, hub dir -> prints rc
  ( HOME_HUB_KEYS="$1" HOME_HUB_RELEASES="file://$2" . "$HERE/verify.sh" >/dev/null 2>&1
    verify_release v0.3.0 "$3" >/dev/null 2>&1; echo $? )
}


# ---------------------------------------------------------------- what may run as root in a house
signatures() {
  group "A release is what the maker signed, or it is not installed"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" serve="$root/serve" keys="$root/keys"
  mkdir -p "$serve/v0.3.0" "$keys"; hub "$dir"
  local commit; commit="$(git -C "$dir" rev-list -n 1 v0.3.0)"
  local old; old="$(git -C "$dir" rev-list -n 1 v0.2.0)"
  keypair "$root/maker.pem" "$keys/release.pub"
  keypair "$root/thief.pem" "$root/thief.pub"
  local m="$serve/v0.3.0/release.json"

  manifest "$m" v0.3.0 "$commit"; sign "$m" "$root/maker.pem"
  is "signed by the maker, tag and commit agree: installs" "$(verify "$keys" "$serve" "$dir")" 0

  manifest "$m" v0.3.0 "$old"; sign "$m" "$root/maker.pem"
  is "the tag was moved onto another commit: refuses" "$(verify "$keys" "$serve" "$dir")" 1

  manifest "$m" v0.3.0 "$commit"; sign "$m" "$root/thief.pem"
  is "signed by a key this hub does not hold: refuses" "$(verify "$keys" "$serve" "$dir")" 1

  manifest "$m" v0.3.0 "$commit"; sign "$m" "$root/maker.pem"
  manifest "$m" v0.3.0 "$old"                                  # edited after signing
  is "the record was changed after signing: refuses" "$(verify "$keys" "$serve" "$dir")" 1

  manifest "$m" v0.3.0 "$commit"; sign "$m" "$root/maker.pem"; rm -f "$m.sig"
  is "no signature published at all: refuses" "$(verify "$keys" "$serve" "$dir")" 1

  manifest "$m" v9.9.9 "$commit"; sign "$m" "$root/maker.pem"
  is "the record names a different version: refuses" "$(verify "$keys" "$serve" "$dir")" 1

  manifest "$m" v0.3.0 "$commit" v0.2.5; sign "$m" "$root/maker.pem"
  is "an upgrade path below min_from: refuses" "$(verify "$keys" "$serve" "$dir")" 1

  manifest "$m" v0.3.0 "$commit"; sign "$m" "$root/maker.pem"
  is "a hub with no keys yet says so rather than pretending" "$(verify "$root/no-keys-here" "$serve" "$dir")" 2

  # What a good verification leaves the caller holding, under the names docker-compose.yml reads: a
  # spelling mistake here is silent, and every image quietly comes down by tag instead of by digest.
  local got
  got="$( HOME_HUB_KEYS="$keys" HOME_HUB_RELEASES="file://$serve" . "$HERE/verify.sh" >/dev/null 2>&1
          verify_release v0.3.0 "$dir" >/dev/null 2>&1
          echo "$VERIFIED_COMMIT ${HUB_BRAIN_IMAGE##*@} $(echo "$HUB_IMAGE_VARS" | xargs)" )"
  is "the caller is left the commit to check out" "${got%% *}" "$commit"
  case "$got" in
    *"sha256:aaaa HUB_IMG_CADDY HUB_IMG_MOSQUITTO"*) ok "...the brain digest and one HUB_IMG_ per service" ;;
    *) no "...the brain digest and one HUB_IMG_ per service" "got: $got" ;;
  esac

  # install.sh calls this from inside go_to_ref, under set -u. A cleanup trap that outlived the check
  # fired again when go_to_ref returned, found its variable gone, and stopped every verified install
  # after the checkout had already moved -- so update.sh put it back, and the house never updated.
  got="$( bash -c 'set -euo pipefail
                   HOME_HUB_KEYS="$1" HOME_HUB_RELEASES="file://$2" . "$4/verify.sh" >/dev/null 2>&1
                   hub="$3"; go() { verify_release v0.3.0 "$hub" >/dev/null 2>&1; }
                   go; echo carried-on' _ "$keys" "$serve" "$dir" "$HERE" 2>&1 )"
  is "the installer carries on past a verified release" "$got" carried-on
  rm -rf "$root"
}


# ------------------------------------------------------- and what the maker is saying about it now
holds() {
  group "A release the maker has pulled since signing it"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" serve="$root/serve" keys="$root/keys"
  mkdir -p "$serve/v0.3.0" "$serve/channel" "$keys"; hub "$dir"
  local commit; commit="$(git -C "$dir" rev-list -n 1 v0.3.0)"
  keypair "$root/maker.pem" "$keys/release.pub"
  keypair "$root/thief.pem" "$root/thief.pub"
  manifest "$serve/v0.3.0/release.json" v0.3.0 "$commit"; sign "$serve/v0.3.0/release.json" "$root/maker.pem"

  local fetch='HOME_HUB_DIR="'"$dir"'" HOME_HUB_KEYS="'"$keys"'" HOME_HUB_RELEASES="file://'"$serve"'"'
  ask() { eval "$fetch" "$HERE/channel.sh" >/dev/null 2>&1; }
  local c="$serve/channel/channel.json"

  channel_file "$c" v9.9.9; sign "$c" "$root/maker.pem"; ask
  is "nothing held: installs" "$(verify "$keys" "$serve" "$dir")" 0

  channel_file "$c" v0.3.0; sign "$c" "$root/maker.pem"; ask
  is "held by the maker: refuses" "$(verify "$keys" "$serve" "$dir")" 1

  channel_file "$c" v0.3.0; sign "$c" "$root/thief.pem"; ask
  is "a hold signed by somebody else withholds nothing" "$(verify "$keys" "$serve" "$dir")" 0
  [ -f "$dir/driver-layer/brain-data/channel.json" ] \
    && no "...and is not written to disk" "it was written" || ok "...and is not written to disk"

  channel_file "$c" v0.3.0 2020-09-16T00:00:00Z; sign "$c" "$root/maker.pem"; ask
  is "a genuine hold replayed from years ago is ignored" "$(verify "$keys" "$serve" "$dir")" 0

  rm -f "$c" "$c.sig"; ask
  is "a maker who publishes nothing holds nothing" "$(verify "$keys" "$serve" "$dir")" 0

  # The one that caught a harness lying about all of the above: without verify.sh there is no way to
  # check a channel file, and a hub that cannot check one must not be told by one.
  channel_file "$c" v0.3.0; sign "$c" "$root/maker.pem"; ask
  rm -f "$dir/driver-layer/host/verify.sh"; ask
  [ -f "$dir/driver-layer/brain-data/channel.json" ] \
    && no "a hub that cannot check a hold drops the one it had" "it kept it" \
    || ok "a hub that cannot check a hold drops the one it had"
  rm -rf "$root"
}


# ------------------------------------------------------------------- and the undo, which is piece 1
undo() {
  group "An update that does not come back is put back"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" bin="$root/bin" fake="$root/fake" data
  data="$dir/driver-layer/brain-data"
  mkdir -p "$bin" "$fake"; hub "$dir"
  local old new; old="$(git -C "$dir" rev-list -n 1 v0.2.0)"; new="$(git -C "$dir" rev-list -n 1 v0.3.0)"

  cat > "$bin/docker" <<'D'
#!/usr/bin/env bash
case "$1 ${2:-}" in
  "inspect --format") echo "sha256:oldimageid" ;;
  "image inspect")    echo "ghcr.io/elyir-labs/home-hub-brain@sha256:olddigest" ;;
  "compose up")       touch "$FAKE/answering" ;;   # the old brain is back and answering
esac
D
  cat > "$bin/curl" <<'C'
#!/usr/bin/env bash
[ -f "$FAKE/answering" ] || exit 7
[ -f "$FAKE/said" ] && printf '{"ok":true,"commit":"%s"}' "$(cat "$FAKE/said")"
exit 0
C
  cat > "$bin/systemctl" <<'S'
#!/usr/bin/env bash
exit 0
S
  chmod +x "$bin/docker" "$bin/curl" "$bin/systemctl"

  start() {  # $1 = whether the installer succeeds, $2 = whether the new build answers
    git -C "$dir" reset -q --hard "$old"
    printf 'HUB_CHANNEL=release\nTZ=UTC\n' > "$dir/driver-layer/.env"
    cat > "$dir/install.sh" <<I
#!/usr/bin/env bash
git -C "$dir" reset -q --hard "$new"
printf '{"phase":"restarting","at":%s}\\n' "\$(date +%s)" >> "\$HUB_PROGRESS"
[ "$1" = ok ] && { [ "$2" = ok ] && touch "\$FAKE/answering"; exit 0; }
exit 1
I
    chmod +x "$dir/install.sh"
    rm -f "$fake/answering"
    printf '{"at":1,"channel":"release","from":"v0.2.0","to":"v0.3.0"}' > "$data/update.request"
  }
  run() { PATH="$bin:$PATH" FAKE="$fake" HOME_HUB_DIR="$dir" HOME_HUB_UPDATE_WAIT=4 HOME_HUB_UPDATE_SETTLE=1 \
          "$HERE/update.sh" >/dev/null 2>&1; }
  state() { sed -n 's/.*"state":"\([a-z]*\)".*/\1/p' "$data/update.json"; }
  # The phases, in the order they were written. This is the panel's only clock and the only place the
  # dark stretch is measurable, so what is checked here is that the two scripts write to the SAME file
  # -- update.sh's own phases and the ones install.sh adds from inside its run.
  phases() { sed -n 's/.*"phase": *"\([a-z_]*\)".*/\1/p' "$data/update.progress" 2>/dev/null | tr '\n' ' ' | sed 's/ $//'; }
  at() { git -C "$dir" rev-parse HEAD; }

  start ok ok
  printf '{"phase":"proving","at":1}\n' > "$data/update.progress"   # last time's, and not this time's
  run
  is "it installed and came back: done" "$(state)" 'done'
  is "...and the hub is on the new build" "$(at)" "$new"
  is "...and left a timeline, the installer's phases in it too" "$(phases)" 'checking restarting proving'

  start ok no; run
  is "it installed and did not come back: reverted" "$(state)" reverted
  # The six minutes this piece exists for. A panel cannot hear this phase -- the brain is not there to
  # be asked -- but the hub that comes back can, which is how "that one did not start" gets said at all.
  is "...and the putting back is on the record" "$(phases)" 'checking restarting putting_back proving'
  is "...and the hub is back where it was" "$(at)" "$old"
  case "$(cat "$dir/driver-layer/.env")" in
    *"HUB_BRAIN_IMAGE=ghcr.io/elyir-labs/home-hub-brain@sha256:olddigest"*)
      ok "...with the old image pinned, so nothing walks back onto the new one" ;;
    *) no "...with the old image pinned" "no pin in .env" ;;
  esac

  start fail no; run
  is "the installer stopped part way: put back" "$(at)" "$old"
  is "...and says so" "$(state)" failed

  start ok ok; run >/dev/null
  [ -f "$data/update.request" ] && no "the request never survives a run" "it is still there" \
                                || ok "the request never survives a run, so a hub cannot loop"

  # The brain answers with the commit it was built from, the same one before and after: a flashed image's own copy.
  mkdir -p "$dir/brain"; echo two > "$dir/brain/x"; git -C "$dir" add brain; git -C "$dir" commit -qm brain; git -C "$dir" tag v0.4.0
  local brainy; brainy="$(git -C "$dir" rev-list -n 1 v0.4.0)"
  echo 0123456789ab > "$fake/said"
  start ok ok; touch "$fake/answering"; run
  is "code that changed nothing the brain is built from, and the same brain: done" "$(state)" 'done'
  new="$brainy"; start ok ok; touch "$fake/answering"; run
  is "code that changed the brain, and the same brain answering after: not done" "$(state)" failed
  is "...said as an older brain, so the panel doesn't call it ready again" "$(grep -c '"stale":true' "$data/update.json")" "1"
  is "...and the hub is put back where it was" "$(at)" "$old"
  start ok ok; touch "$fake/answering"; printf '#!/usr/bin/env bash\ngit -C "%s" reset -q --hard "%s"; echo fedcba987654 > "%s/said"; exit 0\n' "$dir" "$new" "$fake" > "$dir/install.sh"; run
  is "...and once a new brain answers: done" "$(state)" 'done'
  rm -rf "$root"
}


# What a stick is taken for. One substring in one pattern decided that an ESP32 bridge puck was a
# Z-Wave controller -- zwave-js-ui held its port open for as long as it was plugged in, and the hub
# could never talk to its own puck. The matching is pure and radios.sh can be asked about one name
# without touching anything, so there is no reason for it not to be held here.
radios() {
  group "which radio is which"
  local r="$HERE/../radios.sh"
  taken() { "$r" which "$1"; }

  is "an ESP32 bridge puck is not a radio, whatever its serial number reads" \
     "$(taken usb-1a86_USB_Single_Serial_5A46080020-if00)" none
  is "...and neither is one on its native USB port" \
     "$(taken usb-Espressif_USB_JTAG_serial_debug_unit_34:85:18:AB-if00)" none
  # The pattern the puck collided with. It is there for a real stick and has to keep finding it.
  is "an 800-series Z-Wave stick still is one" \
     "$(taken usb-ZOOZ_800_Z-Wave_Stick_533D004242-if00)" zwave
  # Two radios on one plug: -if00 is the Z-Wave side and -if01 an EM3581 Zigbee2MQTT cannot drive.
  is "the HubZ is Z-Wave on -if00" \
     "$(taken usb-Silicon_Labs_HubZ_Smart_Home_Controller_C1301AAC-if00-port0)" zwave
  is "...and nothing on -if01, rather than Zigbee it cannot use" \
     "$(taken usb-Silicon_Labs_HubZ_Smart_Home_Controller_C1301AAC-if01-port0)" none
  is "a SkyConnect is Zigbee" "$(taken usb-Nabu_Casa_SkyConnect_v1.0_9e2a4f-if00)" zigbee
  is "a Sonoff dongle is Zigbee" "$(taken usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_abc123-if00)" zigbee
  # A product that simply ends in a word must keep it, or the stripping eats the name.
  is "a stick with no serial in its name is still read by its product" \
     "$(taken usb-dresden_elektronik_ingenieurtechnik_GmbH_ConBee_II-if00)" none
}


# ------------------------------------------------------- a hub that can hear a strip asking to be set up
# A mini PC hub ran for a week with a Bluetooth radio and no Bluetooth service: Ubuntu's image has none, nothing
# of ours installed one, and the brain's scan failed once a minute where only a log could see it. Every way a
# hub is made has to bring the service, and the brain has to be let through to it.
hearing() {
  group "a hub can hear a strip asking to be set up"
  local host="$HERE" compose="$HERE/../docker-compose.yml"
  has() { grep -q -E "$2" "$1" && echo yes || echo no; }
  is "the mini PC image carries the Bluetooth service" "$(has "$host/x86-image/inside.sh" '^ .*[[:space:]]bluez([[:space:]]|$)')" yes
  is "...and so does the Pi's" "$(has "$host/pi-image/stage-hub/00-home-hub/00-packages" '^bluez$')" yes
  is "...and the installer adds it to a hub that has none, at any update" "$(has "$host/../../install.sh" '\|\| pkg bluez')" yes
  is "...and starts it" "$(has "$host/../../install.sh" 'systemctl enable --now bluetooth')" yes
  is "the brain and the home engine are both let through to it" "$(grep -c 'apparmor=unconfined' "$compose" | awk '{print ($1 >= 3) ? "yes" : "no"}')" yes
}


# ------------------------------------------------------- a part left stopped after the plug was pulled
# The broker came back from a power cut marked exited and nothing started it; the brain kept answering,
# so the watchdog, which only asked the brain, saw a healthy house while every puck was locked out.
watchdog() {
  group "A part that did not come back after a power cut is started"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" bin="$root/bin" fake="$root/fake" data
  data="$dir/driver-layer/brain-data"
  mkdir -p "$bin" "$fake" "$data"

  # $FAKE/states is what `compose ps -a` would print; `compose up` is written down, not done.
  cat > "$bin/docker" <<'D'
#!/usr/bin/env bash
[ -f "$FAKE/no-daemon" ] && exit 1
case "$1 ${2:-} ${3:-}" in
  "compose config --services") printf 'mosquitto\nhomeassistant\nbrain\n' ;;
  "compose ps -a")             [ "${4:-}" = -q ] && echo "id-$5" || cat "$FAKE/states" ;;
  "inspect -f {{.State.FinishedAt}}") echo "2026-09-26T22:29:45.477055085Z" ;;
  "compose up -d")             shift 3; echo "$*" >> "$FAKE/up" ;;
esac
D
  cat > "$bin/curl" <<'C'
#!/usr/bin/env bash
[ -f "$FAKE/answering" ]
C
  chmod +x "$bin/docker" "$bin/curl"

  run() {  # states, one "service state" per line
    printf '%b' "$1" > "$fake/states"; rm -f "$fake/up" "$data/restart.json" "$data/healed.jsonl"
    PATH="$bin:$PATH" FAKE="$fake" HOME_HUB_DIR="$dir" HOME_HUB_WATCHDOG_GAP=0 "$HERE/watchdog.sh" >/dev/null 2>&1
  }
  up() { cat "$fake/up" 2>/dev/null || echo nothing; }
  touch "$fake/answering"

  run 'mosquitto exited\nhomeassistant running\nbrain running\n'
  is "the broker left exited is started, and only it" "$(up)" mosquitto
  [ -f "$data/restart.json" ] && no "...without telling the brain it restarted" "restart.json was written" \
                              || ok "...without telling the brain it restarted, because it did not"
  # What the brain reads to say so on What happened: the part, and when Docker says it stopped.
  python3 -c 'import json,sys; r=json.loads(open(sys.argv[1]).read()); print(r["parts"][0]["service"], r["parts"][0]["stopped"][:19], "at" in r)' \
    "$data/healed.jsonl" > "$fake/said" 2>&1
  is "...and writes down what it started, and when that stopped" "$(cat "$fake/said")" "mosquitto 2026-09-26T22:29:45 True"

  run 'homeassistant running\nbrain running\n'
  is "a part that was never created is started" "$(up)" mosquitto

  run 'mosquitto restarting\nhomeassistant running\nbrain running\n'
  is "a part compose is already restarting is left to compose" "$(up)" nothing

  run 'mosquitto running\nhomeassistant running\nbrain running\n'
  is "a whole house is left alone" "$(up)" nothing
  [ -f "$data/healed.jsonl" ] && no "...and writes nothing down" "healed.jsonl was written" || ok "...and writes nothing down"

  touch "$data/update.request"
  run 'mosquitto exited\nhomeassistant running\nbrain running\n'
  is "an update in flight is not raced" "$(up)" nothing
  rm -f "$data/update.request"

  touch "$fake/no-daemon"
  run 'mosquitto exited\n'
  is "a docker that does not answer starts nothing" "$(up)" nothing
  rm -f "$fake/no-daemon"

  # A brain that stops answering: a full restart first, and the machine only when that did not help.
  printf '#!/usr/bin/env bash\nshift; exec "$@"\n' > "$bin/timeout"
  printf '#!/usr/bin/env bash\necho "$*" >> "$FAKE/systemctl"\n' > "$bin/systemctl"
  chmod +x "$bin/timeout" "$bin/systemctl"
  rung() { sed -n 's/.*"rung":"\([a-z]*\)".*/\1/p' "$data/restart.json" 2>/dev/null || true; }
  booted() { cat "$fake/systemctl" 2>/dev/null || echo nothing; }
  whole='mosquitto running\nhomeassistant running\nbrain running\n'
  rm -f "$fake/answering" "$data/watchdog.state"

  run "$whole"
  is "a brain that stops answering gets the whole house recreated" "$(up)" "--force-recreate --remove-orphans"
  is "...said as a full restart nobody asked for" "$(rung)" everything
  is "...and the machine is left alone" "$(booted)" nothing

  run "$whole"
  is "still not answering after that full restart: the machine is restarted" "$(booted)" reboot
  is "...said as the machine, so the panel can tell the house" "$(rung)" machine
  is "...and nothing is brought up on the way down" "$(up)" nothing

  rm -f "$fake/systemctl"
  run "$whole"; run "$whole"
  is "a second time in the same six hours brings the house up rather than rebooting again" "$(booted)" nothing
  is "...and still recreates it" "$(up)" "--force-recreate --remove-orphans"

  printf 'full=%s\nmachine=\n' "$(( $(date +%s) - 3600 ))" > "$data/watchdog.state"
  run "$whole"
  is "a full restart an hour ago is not this one, so it is a full restart again" "$(booted)" nothing

  printf 'full=1; touch %s/sourced\n' "$fake" > "$data/watchdog.state"
  run "$whole"
  [ -e "$fake/sourced" ] && no "what the brain can write is read, never run" "it ran" || ok "what the brain can write is read, never run"
  rm -rf "$root"
}

# ------------------------------------------------------------ outside, turned on and off from the panel
# The values arrive from a service on the internet by way of the brain and land in a file docker compose
# reads as root, so the one property worth proving is that nothing that does not look like a house's
# value ever gets in -- and that the line everybody shares, COMPOSE_PROFILES, keeps the radios'.
away() {
  group "Outside, on and off, and nothing odd reaches .env"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" bin="$root/bin" fake="$root/fake" data dl
  dl="$dir/driver-layer"; data="$dl/brain-data"
  mkdir -p "$bin" "$fake" "$data"
  cat > "$bin/docker" <<'D'
#!/usr/bin/env bash
echo "$*" >> "$FAKE/docker"
D
  # What `ip route get` says this host's address on the LAN is; $FAKE/lan changes it.
  cat > "$bin/ip" <<'I'
#!/usr/bin/env bash
echo "1.1.1.1 via 192.168.1.1 dev eth0 src $(cat "$FAKE/lan" 2>/dev/null || echo 192.168.1.53) uid 0"
I
  chmod +x "$bin/docker" "$bin/ip"
  local secret token; secret="$(printf 's%.0s' $(seq 43))"; token="$(printf 'a%.0s' $(seq 64))"
  good() { printf 'HUB_AWAY_HOUSE=jordan\nHUB_RELAY_SECRET=%s\nHUB_RELAY_TOKEN=%s\nHUB_RELAY_ADDR=relay.elyir.app\nHUB_AWAY_ZONE=elyir.app\n' "$secret" "$token" > "$data/away.env"; }
  run() { printf '{"at": 1, "want": "%s"}' "$1" > "$data/away.request"; rm -f "$fake/docker"
          PATH="$bin:$PATH" FAKE="$fake" HOME_HUB_DIR="$dir" "$HERE/away.sh" >/dev/null 2>&1; }
  env_() { grep -m1 "^$1=" "$dl/.env" | cut -d= -f2-; }

  printf 'TZ=UTC\nCOMPOSE_PROFILES=zigbee,voice\n' > "$dl/.env"
  good; run on
  is "on writes the house's name" "$(env_ HUB_AWAY_HOUSE)" jordan
  is "...and its secret" "$(env_ HUB_RELAY_SECRET)" "$secret"
  is "...and turns the away door on" "$(env_ HUB_AWAY)" on
  is "...adding away beside the radios and the voice" "$(env_ COMPOSE_PROFILES)" "zigbee,voice,away"
  is "...and brings caddy, frpc and lan-cert up" "$(cat "$fake/docker")" "compose up -d caddy frpc lan-cert"
  is "...naming the house at home from the address it really has" "$(env_ HUB_LAN_NAME)" "192-168-1-53.jordan.home.elyir.app"
  [ -f "$data/away.request" ] && no "...and takes the request away" "it is still there" || ok "...and takes the request away"
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["on"], d["house"])' "$data/away.json" > "$fake/said" 2>&1
  is "...and says what it did" "$(cat "$fake/said")" "True jordan"

  run on
  is "on twice is still one away" "$(env_ COMPOSE_PROFILES)" "zigbee,voice,away"

  run off
  is "off turns the door off" "$(env_ HUB_AWAY)" off
  is "...takes away out and leaves the rest" "$(env_ COMPOSE_PROFILES)" "zigbee,voice"
  is "...keeps the name for when it comes back" "$(env_ HUB_AWAY_HOUSE)" jordan
  is "...and stops frpc and lan-cert" "$(head -1 "$fake/docker")" "compose --profile away rm -sf frpc lan-cert"

  good; run on; : > "$data/away.env"; run forget
  is "forget takes the secret out of .env" "$(grep -c '^HUB_RELAY_SECRET=' "$dl/.env")" 0
  is "...and the name" "$(grep -c '^HUB_AWAY_HOUSE=' "$dl/.env")" 0
  is "...and the name at home" "$(grep -c '^HUB_LAN_NAME=' "$dl/.env")" 0

  printf 'TZ=UTC\n' > "$dl/.env"; echo 203.0.113.9 > "$fake/lan"; good; run on
  is "a public address gets no name at home" "$(grep -c '^HUB_LAN_NAME=' "$dl/.env")" 0
  is "...and outside still comes on" "$(env_ HUB_AWAY)" on
  rm -f "$fake/lan"

  printf 'COMPOSE_PROFILES=away\n' > "$dl/.env"; good; run off
  is "the last profile going leaves none rather than nothing" "$(env_ COMPOSE_PROFILES)" none

  local before
  for bad in 'HUB_AWAY_HOUSE=jordan|evil' 'HUB_AWAY_HOUSE=Jordan' 'HUB_AWAY_HOUSE=-jordan' "HUB_RELAY_SECRET=x" 'HUB_RELAY_SECRET=abc$(reboot)defghijklmnop' \
             'HUB_RELAY_ADDR=relay.elyir.app;rm' 'HUB_AWAY_ZONE=elyir.app;HUB_IMG_BRAIN=evil/brain'; do
    printf 'TZ=UTC\nCOMPOSE_PROFILES=none\n' > "$dl/.env"; before="$(cat "$dl/.env")"
    good; key="${bad%%=*}"; grep -v "^$key=" "$data/away.env" > "$fake/v"; printf '%b\n' "$bad" >> "$fake/v"; mv "$fake/v" "$data/away.env"
    run on
    [ "$(cat "$dl/.env")" = "$before" ] && [ ! -f "$fake/docker" ] && ok "refused, .env untouched: $bad" || no "refused, .env untouched: $bad" "$(cat "$dl/.env")"
  done

  # A line away.sh does not ask for is never read: only its five keys are, each by its own pattern.
  printf 'TZ=UTC\n' > "$dl/.env"; good; printf 'HUB_IMG_BRAIN=evil/brain\n' >> "$data/away.env"; run on
  is "a key it does not ask for never reaches .env" "$(grep -c '^HUB_IMG_BRAIN=' "$dl/.env")" 0

  printf 'TZ=UTC\n' > "$dl/.env"; before="$(cat "$dl/.env")"
  run 'sideways'
  is "a want it does not know does nothing" "$(cat "$dl/.env")" "$before"
  printf '{"at": 1, "want": "on; reboot"}' > "$data/away.request"; good; rm -f "$fake/docker"
  PATH="$bin:$PATH" FAKE="$fake" HOME_HUB_DIR="$dir" "$HERE/away.sh" >/dev/null 2>&1
  is "a want with anything after it is not a want" "$(cat "$dl/.env")" "$before"
  rm -rf "$root"
}


# Camera recordings go to a USB drive chosen on the screen, and never onto the hub's own disk (design/recording-on/, A).
recording() {
  group "Recordings: the USB drive chosen on the screen, and nothing on the hub's own disk"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" bin="$root/bin" fake="$root/fake" data dl mnt="$root/mnt" var="$root/var"
  dl="$dir/driver-layer"; data="$dl/brain-data"
  mkdir -p "$bin" "$fake" "$data/frigate" "$dl"
  for c in docker chattr wipefs sfdisk mkfs.ext4 partprobe udevadm; do
    printf '#!/usr/bin/env bash\necho "%s $*" >> "$FAKE/log"\n' "$c" > "$bin/$c"
  done
  printf '#!/usr/bin/env bash\necho "tier" >> "$FAKE/log"\n' > "$dl/host-tier.sh"
  cat > "$bin/lsblk" <<'L'
#!/usr/bin/env bash
case "$*" in
  *-J*) cat "$FAKE/lsblk.json" ;;
  *-lno*) d="${*: -1}"; d="${d#/dev/}"; printf '%s disk\n%s1 part\n' "$d" "$d" ;;
  *UUID*) echo fresh-uuid ;;
esac
L
  cat > "$bin/findmnt" <<'F'
#!/usr/bin/env bash
[ -f "$FAKE/mounted" ]
F
  cat > "$bin/mount" <<'M'
#!/usr/bin/env bash
echo "mount $*" >> "$FAKE/log"
if [ "${*: -1}" = "$HUB_REC_MNT" ] || [ "$1" = "$HUB_REC_MNT" ]; then touch "$FAKE/mounted"; fi
M
  cat > "$bin/umount" <<'U'
#!/usr/bin/env bash
echo "umount $*" >> "$FAKE/log"
if [ "${*: -1}" = "$HUB_REC_MNT" ]; then rm -f "$FAKE/mounted"; fi
U
  cat > "$bin/df" <<'D'
#!/usr/bin/env bash
echo Avail; echo 931000000000
D
  chmod +x "$bin"/* "$dl/host-tier.sh"
  # USB disks: a drive the hub can write to, one it can't, and the stick the system runs from; and a drive inside.
  local other='{"name": "sdc", "type": "disk", "tran": "usb", "serial": "SN2", "model": "Old drive", "size": 500107862016, "mountpoint": null,
  "children": [{"name": "sdc1", "type": "part", "fstype": "hfsplus", "uuid": "X", "size": 500000000000, "mountpoint": null}]},'
  drives() {
    local first='{"name": "sdb", "type": "disk", "tran": "usb", "serial": "SN1", "model": "SanDisk Extreme", "size": 1000204886016, "mountpoint": null,
  "children": [{"name": "sdb1", "type": "part", "fstype": "exfat", "uuid": "AB-CD", "size": 1000204000000, "mountpoint": null}]},'
    [ "${1:-}" = gone ] && first=""
    cat > "$fake/lsblk.json" <<J
{"blockdevices": [ $first $other
 {"name": "sda", "type": "disk", "tran": "usb", "serial": "STICK", "model": "Stick", "size": 32000000000, "mountpoint": null,
  "children": [{"name": "sda2", "type": "part", "fstype": "ext4", "uuid": "R", "size": 31000000000, "mountpoint": "/"}]},
 {"name": "nvme0n1", "type": "disk", "tran": "nvme", "serial": "NV", "model": "Inside", "size": 512000000000, "mountpoint": null}
]}
J
  }
  run() { if [ -n "${1:-}" ]; then printf '%s' "$1" > "$data/recordings.request"; fi; rm -f "$fake/log"
          PATH="$bin:$PATH" FAKE="$fake" HOME_HUB_DIR="$dir" HUB_VAR="$var" HUB_FSTAB="$root/fstab" HUB_REC_MNT="$mnt" \
            HUB_PEEK="$root/peek" "$HERE/recordings.sh" >/dev/null 2>&1; }
  st() { python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(($1))" "$data/recordings.json" 2>&1; }
  env_() { grep -m1 "^$1=" "$dl/.env" | cut -d= -f2-; }
  log_has() { grep -qF -- "$1" "$fake/log" 2>/dev/null; }

  printf 'HOST_CAN=music,cameras\nCOMPOSE_PROFILES=zigbee\n' > "$dl/.env"; : > "$root/fstab"; drives
  run
  is "the USB drives are listed, never the stick the hub runs from or a drive inside" "$(st '[x["model"] for x in d["drives"]]')" "['SanDisk Extreme', 'Old drive']"
  is "...with the room on each" "$(st 'd["drives"][0]["free"]')" 931000000000
  log_has "mount -o ro" && ok "...looked at read-only" || no "...looked at read-only" "$(cat "$fake/log" 2>/dev/null)"
  is "...and a drive the hub can't write to says so" "$(st 'd["drives"][1]["writable"]')" False
  is "nothing is recording yet" "$(st 'd["on"], d["can"]')" "(False, True)"

  run '{"want": "on", "serial": "SN1"}'
  is "on puts the recordings in a folder of their own on that drive" "$(env_ HUB_RECORDINGS)" "$mnt/home-hub-recordings"
  is "...mounted by its own id, and skipped at boot if it's missing" "$(cat "$root/fstab")" "UUID=AB-CD $mnt exfat nofail,noatime,x-systemd.device-timeout=5s 0 0"
  log_has "docker compose up -d frigate" && ok "...and starts the recorder" || no "...and starts the recorder" "$(cat "$fake/log")"
  [ -f "$data/recordings.request" ] && no "...and takes the request away" "it is still there" || ok "...and takes the request away"
  is "...and says it is on" "$(st 'd["on"], d["mounted"], d["drive"]["serial"], d["drives"][0]["recording"]')" "(True, True, 'SN1', True)"

  drives gone
  run
  log_has "docker compose --profile cameras rm -sf frigate" && ok "the drive pulled out stops the recorder" || no "the drive pulled out stops the recorder" "$(cat "$fake/log")"
  log_has "chattr +i $mnt" && ok "...and nothing can be written where it was" || no "...and nothing can be written where it was" "$(cat "$fake/log")"
  is "...and still says which drive it wants" "$(st 'd["on"], d["mounted"], d["drive"]["serial"]')" "(True, False, 'SN1')"
  drives
  run
  log_has "docker compose up -d frigate" && ok "plugged back in, it is mounted and recording again" || no "plugged back in, it is mounted and recording again" "$(cat "$fake/log")"

  mkdir -p "$mnt/home-hub-recordings/clips" "$mnt/theirs"; touch "$mnt/home-hub-recordings/clips/a.mp4" "$mnt/theirs/photo.jpg" "$data/frigate/frigate.db"
  run '{"want": "clear"}'
  [ -e "$mnt/home-hub-recordings/clips/a.mp4" ] && no "delete all clips deletes the clips" "a.mp4 is still there" || ok "delete all clips deletes the clips"
  [ -e "$data/frigate/frigate.db" ] && no "...and what the recorder knew of them" "frigate.db is still there" || ok "...and what the recorder knew of them"
  [ -e "$mnt/theirs/photo.jpg" ] && ok "...and leaves the drive's own files alone" || no "...and leaves the drive's own files alone" "photo.jpg is gone"

  run '{"want": "off"}'
  is "off takes the folder out of .env" "$(grep -c '^HUB_RECORDINGS=' "$dl/.env")" 0
  is "...and the drive out of fstab" "$(grep -c "$mnt" "$root/fstab")" 0
  log_has "docker compose --profile cameras rm -sf frigate" && ok "...and stops the recorder" || no "...and stops the recorder" "$(cat "$fake/log")"
  log_has "chattr +i $mnt" && ok "...and closes the empty folder" || no "...and closes the empty folder" "$(cat "$fake/log")"
  [ -e "$mnt/theirs/photo.jpg" ] && ok "...leaving everything on the drive" || no "...leaving everything on the drive" "it was deleted"

  local before bad
  printf 'HOST_CAN=music\nCOMPOSE_PROFILES=zigbee\n' > "$dl/.env"; before="$(cat "$dl/.env")"
  run '{"want": "on", "serial": "SN1"}'
  is "a hub that can't record is refused" "$(st 'd["asked"].get("refused", "")')" hub
  is "...and .env is untouched" "$(cat "$dl/.env")" "$before"

  printf 'HOST_CAN=music,cameras\n' > "$dl/.env"; before="$(cat "$dl/.env")"
  for bad in '{"want": "on", "serial": "NOPE"}' '{"want": "on", "serial": "STICK"}' '{"want": "on", "serial": "NV"}' '{"want": "on", "serial": ""}' \
             '{"want": "on", "serial": "SN1\tx"}' '{"want": "on; reboot", "serial": "SN1"}'; do
    run "$bad"
    if [ "$(cat "$dl/.env")" = "$before" ] && ! log_has "docker compose up"; then ok "refused, nothing started: $bad"; else no "refused, nothing started: $bad" "$(cat "$dl/.env")"; fi
  done

  run '{"want": "on", "serial": "SN2"}'
  is "a drive it can't write to is not erased unasked" "$(st 'd["asked"].get("refused", "")')" unwritable
  log_has wipefs && no "...nothing is wiped" "$(cat "$fake/log")" || ok "...nothing is wiped"
  run '{"want": "on", "serial": "SN2", "erase": "yes"}'
  log_has wipefs && no "erase has to be true, not a word" "$(cat "$fake/log")" || ok "erase has to be true, not a word"
  run '{"want": "on", "serial": "SN2", "erase": true}'
  if log_has "wipefs -a /dev/sdc" && log_has "mkfs.ext4 -q -F -L Recordings /dev/sdc1"; then ok "erase: true wipes that drive and makes one partition"; else no "erase: true wipes that drive and makes one partition" "$(cat "$fake/log")"; fi
  is "...and records on it" "$(env_ HUB_RECORDINGS)" "$mnt/home-hub-recordings"
  is "...by its new id" "$(cut -d' ' -f1 "$root/fstab")" "UUID=fresh-uuid"
  rm -rf "$root"
}


# A unit with a screen asks this before it installs a hub of its own (design/companion/, C). The
# network is a script on PATH: avahi-browse says who announced themselves, curl says who answers like
# a hub, and hostname says which addresses are this unit's own.
finding() {
  group "a screen looks for the house's hub before it builds a second house"
  local root bin; root=$(mktemp -d); bin="$root/bin"; mkdir -p "$bin"
  cat > "$bin/avahi-browse" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$ANNOUNCED"
SH
  # A hub's front door answers only the names it was installed with (driver-layer/caddy/Caddyfile):
  # HUBS is the list of them; anything else gets Caddy's empty page.
  cat > "$bin/curl" <<'SH'
#!/usr/bin/env bash
for a in "$@"; do case "$a" in http://*) url=$a ;; esac; done
case " $HUBS " in *" ${url%/phones/me} "*) echo '{"locked": true, "paired": false, "home": "Maple Court"}' ;; *) exit 0 ;; esac
SH
  printf '#!/usr/bin/env bash\n[ "$1" = -I ] && echo "$MINE" || echo "$NAME"\n' > "$bin/hostname"
  chmod +x "$bin"/*
  find_hub() { PATH="$bin:$PATH" FIND_FOR=0 NAME="${NAME:-screen}" "$HERE/../../startup/find-hub.sh"; }

  local hub='=;eth0;IPv4;hub;_home-hub._tcp;local;hub.local;192.168.1.20;80;"path=/"'
  is "a hub that answers is found, by its name" "$(ANNOUNCED="$hub" HUBS="http://hub.local http://192.168.1.20" MINE="192.168.1.30" find_hub)" "http://hub.local"
  is "...asked by its name, because its front door has forgotten the address the router gave it since" \
    "$(ANNOUNCED="$hub" HUBS="http://hub.local" MINE="192.168.1.30" find_hub)" "http://hub.local"
  ANNOUNCED="" HUBS="" MINE="192.168.1.30" find_hub >/dev/null; is "no hub, and it says so" "$?" "1"
  PATH="/usr/bin:/bin" FIND_FOR=0 bash -c 'command -v avahi-browse >/dev/null' || { PATH="/usr/bin:/bin" FIND_FOR=0 "$HERE/../../startup/find-hub.sh" >/dev/null; is "nothing to look with is not the same as no hub" "$?" "2"; }
  ANNOUNCED="$hub" HUBS="" MINE="192.168.1.30" find_hub >/dev/null; is "something announcing itself that does not answer like a hub is not one" "$?" "1"
  is "its own announcement is not another hub" "$(ANNOUNCED="$hub" HUBS="http://hub.local" MINE="192.168.1.20" find_hub)" ""
  local self='=;lo;IPv4;hub-2;_home-hub._tcp;local;hub-2.local;127.0.0.1;80;"path=/"'
  is "...nor is its own name, on loopback" "$(ANNOUNCED="$self" HUBS="http://hub-2.local" MINE="192.168.1.30" NAME=hub-2 find_hub)" ""
  # A unit installed as a hub once is still called hub, and avahi calls it hub-2: the real hub.local is not it.
  is "a unit that was once called hub still finds the real one" "$(ANNOUNCED="$hub" HUBS="http://hub.local" MINE="192.168.1.30" NAME=hub find_hub)" "http://hub.local"
  local odd='=;eth0;IPv4;hub;_home-hub._tcp;local;hub.local;192.168.1.20;8300;"path=/"'
  is "a hub on another port keeps its port" "$(ANNOUNCED="$odd" HUBS="http://hub.local:8300" MINE="" find_hub)" "http://hub.local:8300"
  local bare='=;eth0;IPv4;hub;_home-hub._tcp;local;;192.168.1.20;80;"path=/"'
  is "an announcement with no name is asked by its address" "$(ANNOUNCED="$bare" HUBS="http://192.168.1.20" MINE="" find_hub)" "http://192.168.1.20"
  rm -rf "$root"
}


# A hub's update brings the screen's side up to date only when startup/ changed: a hub set up before a unit was
# added there gets it, and one already current is not set up again every night. id never says root here, so "run
# as root" is the sign it went on to install.
catching_up() {
  group "a hub's update sets its screen up again when the screen's side changed, and only then"
  local root co; root=$(mktemp -d); co="$root/co"; mkdir -p "$co/startup" "$co/driver-layer/host" "$root/bin"
  printf '#!/usr/bin/env bash\necho 1000\n' > "$root/bin/id"; chmod +x "$root/bin/id"   # never root, whoever runs this
  echo one > "$co/startup/wall.sh"; echo awake > "$co/driver-layer/host/wifi-awake.sh"
  git -C "$co" init -q && git -C "$co" add -A && git -C "$co" -c user.name=t -c user.email=t@t commit -qm one
  up() { PATH="$root/bin:$PATH" HOME_HUB_DIR="$co" ELYIR_STARTUP_STAMP="$root/installed" "$HERE/../../startup/install.sh" --if-changed 2>&1 | head -1; }
  sum() { git -C "$co" ls-files -s startup driver-layer/host/wifi-awake.sh | cksum | cut -d' ' -f1; }

  is "never set up from this checkout: it is" "$(up)" "run as root"
  sum > "$root/installed"
  is "set up from these same files: nothing is done" "$(up)" ""
  echo two > "$co/startup/wall.sh"; git -C "$co" -c user.name=t -c user.email=t@t commit -qam two
  is "the screen's side changed: it is set up again" "$(up)" "run as root"
  sum > "$root/installed"; echo "# a comment" > "$co/README.md"; git -C "$co" add -A; git -C "$co" -c user.name=t -c user.email=t@t commit -qm three
  is "only the rest of the hub changed: nothing is done" "$(up)" ""
  rm -rf "$co/.git"
  is "no git to say what it is: it is set up, rather than guessed current" "$(up)" "run as root"
  rm -rf "$root"
}

# A screen opens the hub by its name, and the name is found by asking the whole Wi-Fi. When the Wi-Fi
# stops hearing the answers the hub is still right there, so the address it last had is kept in the
# hosts file, refreshed whenever the name answers and the thing answering is a hub.
keeping() {
  group "a screen keeps the hub's address for when its name stops answering"
  local root bin hosts; root=$(mktemp -d); bin="$root/bin"; hosts="$root/hosts"; mkdir -p "$bin"
  printf '#!/usr/bin/env bash\n[ -n "${ANSWER:-}" ] && printf "%%s\\t%%s\\n" "$3" "$ANSWER"\nexit 0\n' > "$bin/avahi-resolve"
  printf '#!/usr/bin/env bash\necho "$*" >> "%s/curled"\n[ "${ALIVE:-yes}" = yes ]\n' "$root" > "$bin/curl"
  chmod +x "$bin"/*
  keep() { PATH="$bin:$PATH" HUB_HOSTS="$hosts" ELYIR_PANEL_URL="${URL:-http://hub.local/?screen=1}" "$HERE/../../startup/keep-hub.sh" >/dev/null; }
  kept() { grep 'keep-hub' "$hosts" | cut -f1,2 | tr '\t' ' '; }
  printf '127.0.0.1\tlocalhost\n127.0.1.1\tscreen\n' > "$hosts"

  ANSWER=192.168.1.20 keep
  is "the name answers: its address is written down" "$(kept)" "192.168.1.20 hub.local"
  is "...beside what was already there" "$(head -2 "$hosts" | cut -f2 | tr '\n' ' ')" "localhost screen "
  is "...after asking the hub at that address, by its name" "$(tail -1 "$root/curled")" "-fsS -m 3 -o /dev/null --resolve hub.local:80:192.168.1.20 http://hub.local:80/alive"
  ANSWER="" keep
  is "the name stops answering: the address last seen is kept" "$(kept)" "192.168.1.20 hub.local"
  ANSWER=192.168.1.44 keep
  is "the hub moved: the new address replaces the old, once" "$(kept)" "192.168.1.44 hub.local"
  ANSWER=192.168.1.99 ALIVE=no keep
  is "something answering the name that is not a hub is not believed" "$(kept)" "192.168.1.44 hub.local"
  rm -f "$root/curled"; ANSWER=192.168.1.20 URL="http://192.168.1.20/?screen=1" keep
  is "a screen opening an address has nothing to keep" "$([ -f "$root/curled" ] && echo asked || echo left)" "left"
  ANSWER=192.168.1.20 URL="http://localhost/?screen=1" keep
  is "...nor does a hub's own screen" "$([ -f "$root/curled" ] && echo asked || echo left)" "left"
  ANSWER=192.168.1.21 URL="http://hub-2.local:8300/?screen=1" keep
  is "a hub on another name and port is asked on that port" "$(tail -1 "$root/curled" | cut -d" " -f7)" "hub-2.local:8300:192.168.1.21"
  rm -rf "$root"
}

# Wi-Fi that dozes misses what is said to everyone, including the key that unlocks it, and stays deaf
# until it rejoins. Hubs and screens are on mains: the radio is told never to doze, now and from now on.
awake() {
  group "Wi-Fi stays awake on hubs and screens"
  local root bin; root=$(mktemp -d); bin="$root/bin"; mkdir -p "$bin" "$root/nm" "$root/net/wlan0/wireless" "$root/net/eth0"
  printf '#!/usr/bin/env bash\necho "iw $*" >> "%s/asked"\n[ "$3" = get ] && echo "Power save: $(cat "%s/ps")"\nexit 0\n' "$root" "$root" > "$bin/iw"
  printf '#!/usr/bin/env bash\necho "nmcli $*" >> "%s/asked"\n' "$root" > "$bin/nmcli"
  chmod +x "$bin"/*
  wake() { rm -f "$root/asked"; PATH="$bin:$PATH" HUB_NM="$root/nm" HUB_NET="$root/net" "$HERE/wifi-awake.sh" >/dev/null; }
  echo on > "$root/ps"; wake
  is "NetworkManager is told for every connection" "$(grep '^wifi.powersave' "$root/nm/conf.d/home-hub-wifi.conf")" "wifi.powersave = 2"
  is "...and rereads its settings" "$(grep -c 'nmcli general reload conf' "$root/asked")" "1"
  is "the radio up now is woken without rejoining" "$(grep -c 'iw dev wlan0 set power_save off' "$root/asked")" "1"
  is "...and a wired port is left alone" "$(grep -c eth0 "$root/asked")" "0"
  echo off > "$root/ps"; wake
  is "run again, nothing is rewritten or set twice" "$(grep -c 'reload\|set power_save' "$root/asked")" "0"
  rm -rf "$root/nm"; wake
  is "a box without NetworkManager gets no settings file" "$([ -e "$root/nm" ] && echo written || echo none)" "none"
  rm -rf "$root"
}

# A Pi wall plays its sound on the screen it is plugged into: the card on the connected HDMI port. sysfs and
# /proc/asound are directories here.
speaking() {
  group "the wall's sound comes out of the screen it is plugged into"
  local root; root=$(mktemp -d); mkdir -p "$root/home" "$root/drm/card1-HDMI-A-1" "$root/drm/card1-HDMI-A-2" "$root/asound"
  plug() { echo "$1" > "$root/drm/card1-HDMI-A-1/status"; echo "$2" > "$root/drm/card1-HDMI-A-2/status"
    HOME="$root/home" HUB_DRM="$root/drm" HUB_ASOUND="$root/asound" "$HERE/../../startup/wall.sh" speaker; }
  said() { grep -o 'hdmi:CARD=[a-z0-9]*' "$root/home/.asoundrc" 2>/dev/null || echo nothing; }

  touch "$root/asound/vc4hdmi0" "$root/asound/vc4hdmi1"
  plug connected disconnected
  is "a screen on the first port plays through the first HDMI card" "$(said)" "hdmi:CARD=vc4hdmi0"
  plug disconnected connected
  is "moved to the second port, the sound follows it" "$(said)" "hdmi:CARD=vc4hdmi1"
  plug disconnected disconnected
  is "a DSI screen has no HDMI to point at, and nothing is left behind" "$(said)" "nothing"
  rm -f "$root/asound/"*; plug connected disconnected
  is "a box with no HDMI card at all keeps ALSA's own default" "$(said)" "nothing"

  # A mini PC: one card, its HDMI outputs bound to whichever port has a screen, each with a jack saying so.
  local bin="$root/bin"; mkdir -p "$bin" "$root/asound/card0" "$root/asound/card1"
  echo HID > "$root/asound/card0/id"; echo PCH > "$root/asound/card1/id"
  for p in 3:0 7:1 8:2 9:3; do mkdir -p "$root/asound/card1/pcm${p%:*}p"; echo "id: HDMI ${p#*:}" > "$root/asound/card1/pcm${p%:*}p/info"; done
  # amixer splits a control's name at its comma unless it is quoted, so the fake answers only the quoted name.
  cat > "$bin/amixer" <<'FAKE'
#!/usr/bin/env bash
[ "$2" = 1 ] && [ "$4" = "iface=CARD,name='HDMI/DP,pcm=$JACK Jack'" ] && echo "  : values=on" || echo "  : values=off"
FAKE
  chmod +x "$bin/amixer"
  heard() { sed -n 's/.*slave.pcm "\(hdmi:[^"]*\)".*/\1/p' "$root/home/.asoundrc" 2>/dev/null; }
  PATH="$bin:$PATH" JACK=7 plug disconnected connected
  is "a mini PC plays through the HDMI output its TV listens on, not the USB dongle that is card 0" "$(heard)" "hdmi:CARD=PCH,DEV=1"
  PATH="$bin:$PATH" JACK=none plug disconnected connected
  is "...and with no jack on, keeps ALSA's own default" "$(said)" "nothing"
  rm -rf "$root"
}

# The TV's own remote and its power over HDMI-CEC (startup/cec.sh, design/living-room/).
remote() {
  group "the TV's remote and power, over HDMI-CEC"
  local root bin; root=$(mktemp -d); bin="$root/bin"; mkdir -p "$bin" "$root/drm/card1-HDMI-A-1" "$root/drm/card1-HDMI-A-2" \
    "$root/dev/serio0" "$root/dev/usb3" "$root/cec/cec0" "$root/rc/rc0" "$root/rc/rc1"
  echo disconnected > "$root/drm/card1-HDMI-A-1/status"; echo connected > "$root/drm/card1-HDMI-A-2/status"
  ln -s "$root/dev/serio0" "$root/cec/cec0/device"; ln -s "$root/dev/usb3" "$root/rc/rc0/device"; ln -s "$root/dev/serio0" "$root/rc/rc1/device"
  cat > "$bin/cec-ctl" <<'FAKE'
#!/usr/bin/env bash
echo "cec-ctl $*" >> "$ASKED"
if [ $# -eq 2 ]; then printf '\tDriver                   : %s\n\tPhysical Address         : 2.0.0.0\n\tLogical Address          : 4 (Playback Device 1)\n' "$DRIVER"; fi
case "$*" in
  *give-device-power-status*) echo "    pwr-state: standby (0x01)" ;;
  *"--to 8 --give-physical-addr"*) echo "    Received from Playback Device 2 (8): REPORT_PHYSICAL_ADDR (0x84): phys-addr: 3.0.0.0 prim-devtype: playback (0x04)" ;;
  *give-physical-addr*) exit 1 ;;
esac
FAKE
  printf '#!/usr/bin/env bash\necho "ir-keytable $*" >> "$ASKED"\n' > "$bin/ir-keytable"; chmod +x "$bin"/*
  cec() { rm -f "$root/asked"; PATH="$bin:$PATH" ASKED="$root/asked" HUB_DRM="$root/drm" HUB_CEC_SYS="$root/cec" HUB_RC_SYS="$root/rc" \
    ELYIR_CEC=/dev/cec0 "$HERE/../../startup/cec.sh" "$@"; }
  local startup; startup=$(cd "$HERE/../../startup" && pwd)
  asked() { grep -e "$1" "$root/asked" 2>/dev/null | head -n1 | sed "s|$root|ROOT|g; s|$startup|STARTUP|"; }

  DRIVER=pulse8-cec cec claim /dev/cec0
  is "a USB adapter is a player called Elyir, placed on the TV's HDMI by the screen it is plugged into" \
    "$(asked --playback)" "cec-ctl -d /dev/cec0 --playback --osd-name Elyir --phys-addr-from-edid ROOT/drm/card1-HDMI-A-2/edid"
  is "...and its own remote device, not another, takes the TV's keys as the panel's" "$(asked ir-keytable)" "ir-keytable -s rc1 -c -w STARTUP/cec-keys.toml"
  DRIVER=i915 cec claim /dev/cec0
  is "a GPU's own CEC knows its place, and is not told one" "$(asked --playback)" "cec-ctl -d /dev/cec0 --playback --osd-name Elyir"
  cec tv show
  is "showing the house wakes the TV, then switches it to this box" "$(grep -c -- '--image-view-on' "$root/asked") $(asked --active-source)" \
    "1 cec-ctl -d /dev/cec0 --to 15 --active-source phys-addr=2.0.0.0"
  is "...and the TV can be asked whether it is on" "$(DRIVER=x cec tv status)" "standby"
  DRIVER=x cec tv box
  is "switching to the streaming box asks the other player where it is, never this one, and shows that" \
    "$(grep -c -- '--to 4 --give-physical-addr' "$root/asked") $(asked --set-stream-path)" "0 cec-ctl -d /dev/cec0 --to 15 --set-stream-path phys-addr=3.0.0.0"

  # the way back from a streaming box (startup/cec-watch.py, design/tv-box/, B falling back to A)
  local w="$root/watch"; mkdir -p "$w"
  cat > "$w/cec-ctl" <<'FAKE'
#!/usr/bin/env bash
if [ $# -eq 2 ]; then printf '\tPhysical Address         : 2.0.0.0\n\tLogical Address          : 4 (Playback Device 1)\n'; exit 0; fi
case "$3" in
  --monitor-all) [ -n "$ALL" ] || { echo "monitor-all not supported" >&2; exit 1; } ;;
esac
cat "$FEED"
FAKE
  printf '#!/usr/bin/env bash\necho "cec.sh $*" >> "%s/shown"\n' "$w" > "$w/cec.sh"; chmod +x "$w/cec-ctl" "$w/cec.sh"
  cat > "$w/feed" <<'FEED'
Received from Playback Device 2 to all (8 to 15): ACTIVE_SOURCE (0x82):
	phys-addr: 3.0.0.0
Received from TV to Playback Device 1 (0 to 4): USER_CONTROL_PRESSED (0x44):
	ui-cmd: F2 (Red) (0x72)
Received from TV to Playback Device 2 (0 to 8): USER_CONTROL_PRESSED (0x44):
	ui-cmd: Select (0x00)
FEED
  watch() { rm -rf "$w/state" "$w/shown"; PATH="$w:$PATH" FEED="$w/feed" ELYIR_CEC_STATE="$w/state" ELYIR_CEC_SH="$w/cec.sh" ELYIR_CEC_SETTLE=0.2 \
    python3 "$HERE/../../startup/cec-watch.py" /dev/cec0; }
  ALL=1 watch
  is "the box on the TV is heard as what the TV shows, and a press meant for this unit or OK for the box changes nothing" \
    "$(cat "$w/state/source") $(cat "$w/state/own") $(cat "$w/state/hears") $(cat "$w/shown" 2>/dev/null | wc -l | tr -d ' ')" "3.0.0.0 2.0.0.0 all 0"
  printf 'Received from TV to Playback Device 2 (0 to 8): USER_CONTROL_PRESSED (0x44):\n\tui-cmd: F3 (Green) (0x73)\n' >> "$w/feed"
  ALL=1 watch
  is "a colored button meant for the box brings the house back, and the TV is showing it again" "$(cat "$w/shown") $(cat "$w/state/source")" "cec.sh tv show 2.0.0.0"
  watch
  is "an adapter that can't hear the whole bus says so, and the way back falls back to Input or sleep" "$(cat "$w/state/hears") $(cat "$w/shown" 2>/dev/null | wc -l | tr -d ' ')" "own 0"
  rm -rf "$root"
}

# Every glass draws the panel the 10-inch wall's size, by its size in millimeters (design/every-screen/).
sizing() {
  group "a screen draws the panel the same size whatever its glass, and an unknown glass the way it always has"
  local w="$HERE/../../startup/wall.sh"
  across() { awk -v m="$1" -v s="$("$w" fit "$1" "${2:-}")" 'BEGIN { split(m, a, "x"); printf "%dx%d", a[1] / s + .5, a[2] / s + .5 }'; }
  is "the 10-inch wall stays 1440 by 900" "$(across 1920x1200 217x136)" "1440x900"
  is "a 7-inch hung wide is drawn at the wall's size, not shrunk to fit 1440 by 900" "$(across 1280x720 155x87)" "1029x579"
  is "...and hung tall, the same the other way" "$(across 720x1280 87x155)" "579x1029"
  is "a big monitor gets more room, not bigger cards, up to 2560 across" "$(across 1920x1080 531x299)" "2560x1440"
  is "a glass that reports no size keeps the pixel rule" "$(across 1920x1200)" "1440x900"
  is "...as does a TV, read from across the room" "$(across 1920x1080 1210x680)" "1600x900"
  is "...and a size that is really an aspect ratio" "$(across 1920x1080 16x9)" "1600x900"
  is "wlr-randr's outputs are read as name, mode and size" "$(printf '%s\n' 'DSI-1 "(null) (DSI-1)"' '  Physical size: 87x155 mm' '  Modes:' '    720x1280 px, 60.000000 Hz (preferred, current)' 'HDMI-A-1 "x"' '  Enabled: no' | "$w" outputs | paste -sd, -)" "DSI-1 720x1280 87x155,HDMI-A-1 - 0x0"
}

# A glass made tall comes up wide the first time the wall starts, and only then (design/sideways-start/, B).
guessing() {
  group "a tall glass is turned a quarter the first time, and a kept turn is never guessed over"
  local root; root=$(mktemp -d); mkdir -p "$root/drm/card1-DSI-1" "$root/ask"
  echo connected > "$root/drm/card1-DSI-1/status"
  start() { echo "$1" > "$root/drm/card1-DSI-1/modes"
    ELYIR_TURN_FILE="$root/turn" ELYIR_SCREEN_ASK="$root/ask" HUB_DRM="$root/drm" "$HERE/../../startup/wall.sh" guess; }
  kept() { cat "$root/turn" 2>/dev/null || echo none; }

  start 1280x800
  is "a glass made wide is left as it is" "$(kept)" "none"
  start 720x1280
  is "a glass made tall is turned a quarter" "$(kept)" "90"
  is "...and the startup is asked to follow" "$(cat "$root/ask/turn.request" 2>/dev/null)" "90"
  rm -f "$root/ask/turn.request"; echo 270 > "$root/turn"; start 720x1280
  is "once a turn is kept, it is never guessed over" "$(kept) $([ -e "$root/ask/turn.request" ] && echo asked || echo quiet)" "270 quiet"
  rm -f "$root/turn"; echo disconnected > "$root/drm/card1-DSI-1/status"; start 720x1280
  is "with nothing plugged in, nothing is guessed" "$(kept)" "none"
  rm -rf "$root"
}

# What first boot makes of a unit: the house's screen, or the house's hub. Never a second hub beside a
# real one when the unit was told it is a screen (design/companion/, C). The checkout is fake: its
# installers leave a file saying they ran, and find-hub.sh answers with $FOUND or nothing.
becoming() {
  group "first boot makes a screen, or a hub, and never a second hub when told it is a screen"
  local root dir bin drm; root=$(mktemp -d); dir="$root/opt"; bin="$root/bin"; drm="$root/drm"
  mkdir -p "$dir/startup" "$bin" "$drm"
  printf '#!/usr/bin/env bash\n[ -n "${BLIND:-}" ] && exit 2\n[ -n "${FOUND:-}" ] && echo "$FOUND"\n' > "$dir/startup/find-hub.sh"
  printf '#!/usr/bin/env bash\ntouch "%s/screen-installed"\n' "$root" > "$dir/startup/install.sh"
  printf '#!/usr/bin/env bash\ntouch "%s/hub-installed"\n' "$root" > "$dir/install.sh"
  for c in hostnamectl apt-get avahi-browse; do printf '#!/usr/bin/env bash\nexit 0\n' > "$bin/$c"; done
  printf '#!/usr/bin/env bash\n[ -n "${ROUTE:-}" ] && echo "default via 192.168.1.1 dev $ROUTE"\nexit 0\n' > "$bin/ip"
  # systemctl and docker write down what they were asked, so a unit that was a hub can be seen to stop being one
  printf '#!/usr/bin/env bash\necho "systemctl $*" >> "%s/asked"\n[ "$1" = list-unit-files ] && printf "home-hub-watchdog.timer enabled enabled\\nhome-hub-update.path enabled enabled\\n"\nexit 0\n' "$root" > "$bin/systemctl"
  printf '#!/usr/bin/env bash\necho "docker $* in $PWD" >> "%s/asked"\n' "$root" > "$bin/docker"
  mkdir -p "$dir/driver-layer" "$root/avahi"; touch "$dir/driver-layer/docker-compose.yml"
  chmod +x "$dir/startup/"*.sh "$dir/install.sh" "$bin"/*
  boot() {   # role, found, dsi, hdmi, the board's model
    rm -f "$root"/*-installed "$root/done" "$root/conf" "$root/asked" "$root/look"; rm -rf "${drm:?}"/*
    echo '<service-group/>' > "$root/avahi/home-hub.service"
    [ -n "$1" ] && echo "HUB_ROLE=\"$1\"" > "$root/conf"
    [ -n "$3" ] && { mkdir -p "$drm/card1-DSI-1"; echo connected > "$drm/card1-DSI-1/status"; }
    mkdir -p "$drm/card1-HDMI-A-1"; if [ -n "${4:-}" ]; then echo connected; else echo disconnected; fi > "$drm/card1-HDMI-A-1/status"
    printf '%s' "${5:-}" > "$root/model"
    PATH="$bin:$PATH" FOUND="$2" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_FIRSTBOOT_MARK="$root/done" HUB_DRM="$drm" HUB_AVAHI="$root/avahi" \
      HUB_MODEL="$root/model" HUB_LOOK_AGAIN="$root/look" "$HERE/firstboot.sh" >/dev/null 2>&1
  }
  looks() { [ -f "$root/look" ] && echo again || echo no; }
  wall() { cat "$root/asked" 2>/dev/null | grep -c 'systemctl start --no-block elyir-wall.service' || true; }
  ran() { local out=""; for k in hub screen; do [ -f "$root/$k-installed" ] && out="$out$k "; done; [ -f "$root/done" ] && out="${out}done"; echo "${out% }"; }

  boot screen http://hub.local ""
  is "told it is a screen, on HDMI, with a hub on the Wi-Fi: it becomes the screen and nothing else" "$(ran)" "screen done"
  is "...and opens the hub's panel as a screen" "$(grep '^ELYIR_PANEL_URL=' "$root/conf")" 'ELYIR_PANEL_URL="http://hub.local/?screen=1"'
  is "...now, not at the next boot" "$(wall)" "1"
  is "...a hub it used to be stops: its timers and watchers are switched off" "$(grep -c 'systemctl disable --now home-hub-watchdog.timer home-hub-update.path' "$root/asked")" "1"
  is "...its house is taken down" "$(grep -c "docker compose down in $dir/driver-layer" "$root/asked")" "1"
  is "...and it no longer says it is a hub" "$([ -f "$root/avahi/home-hub.service" ] && echo still || echo gone)" "gone"
  is "...said once, not appended twice" "$(grep -c '^HUB_ROLE=' "$root/conf")" "1"
  boot screen "" ""; local code=$?
  is "told it is a screen, and no hub found: no hub installed, and it tries again next start" "$(ran)" ""
  is "...and says it did not finish" "$code" "1"
  boot "" http://hub.local dsi
  is "the wall's own screen and a hub on the Wi-Fi: the screen, without being told" "$(ran)" "screen done"
  boot "" "" dsi
  is "the wall's own screen and no hub: it runs the house, on its own screen" "$(ran)" "hub screen done"
  is "...shown now, not at the next boot" "$(wall)" "1"
  boot "" "" "" hdmi "Intel(R) NUC"
  is "a TV on a NUC's HDMI and no hub: it runs the house, on that TV" "$(ran)" "hub screen done"
  is "...shown now, not at the next boot" "$(wall)" "1"
  boot "" http://hub.local "" hdmi "Intel(R) NUC"
  is "a TV on a NUC's HDMI and a hub on the Wi-Fi: that hub's screen, never a second house" "$(ran)" "screen done"
  boot "" http://hub.local "" "" "Intel(R) NUC"
  is "a NUC with nothing plugged in: a hub, whatever is on the Wi-Fi, and no wall" "$(ran) $(wall)" "hub done 0"
  is "...and a hub keeps its house: nothing taken down" "$(cat "$root/asked" 2>/dev/null | grep -c 'compose down\|disable')" "0"
  boot "" "" "" hdmi "Raspberry Pi 4 Model B Rev 1.5"
  is "a Pi with a monitor on HDMI and no hub: it runs the house, on that monitor" "$(ran)" "hub screen done"
  is "...shown now, not at the next boot" "$(wall)" "1"
  boot "" http://hub.local "" hdmi "Raspberry Pi 4 Model B Rev 1.5"
  is "a Pi with a monitor on HDMI and a hub on the Wi-Fi: that hub's screen" "$(ran)" "screen done"
  boot "" "" "" "" "Raspberry Pi 4 Model B Rev 1.5"
  is "a Pi with nothing plugged in: a hub, and no wall" "$(ran) $(wall)" "hub done 0"
  boot hub http://hub.local dsi
  is "HUB_ROLE=hub skips the look" "$(ran)" "hub screen done"
  # A unit told its Wi-Fi on its own screen is on nothing when it looks, so that look proves nothing.
  boot "" "" dsi
  is "no hub found while on no network: it runs the house for now, and looks once more when it is on one" "$(ran) $(looks)" "hub screen done again"
  ROUTE=eth0 boot "" "" dsi
  is "no hub found on a network: the look was a real one, and is not repeated" "$(ran) $(looks)" "hub screen done no"
  ROUTE=eth0 BLIND=1 boot "" "" dsi
  is "on a network with nothing to look with: that was no look either, and it looks once more" "$(ran) $(looks)" "hub screen done again"
  boot "" "" "" "" "Raspberry Pi 4 Model B Rev 1.5"
  is "a hub with no screen never looks, then or later" "$(looks)" "no"
  boot hub "" dsi
  is "...nor one told it is the hub" "$(looks)" "no"
  rm -rf "$root"
}


# A reinstall is a stick in a USB port, never a card taken out: first boot puts USB first in a Pi's
# bootloader. rpi-eeprom-config prints what the bootloader holds now and keeps what it is given.
usb_first() {
  group "first boot makes a USB stick boot first on a Pi, and leaves anything else alone"
  local root dir bin; root=$(mktemp -d); dir="$root/opt"; bin="$root/bin"
  mkdir -p "$dir/startup" "$bin"
  printf '#!/usr/bin/env bash\n' > "$dir/startup/find-hub.sh"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$dir/install.sh"
  for c in hostnamectl apt-get avahi-browse systemctl docker rpi-eeprom-update reboot; do printf '#!/usr/bin/env bash\nexit 0\n' > "$bin/$c"; done
  printf '#!/usr/bin/env bash\nif [ "${1:-}" = --apply ]; then cp "$2" "%s/applied"; else cat "%s/eeprom"; fi\n' "$root" "$root" > "$bin/rpi-eeprom-config"
  chmod +x "$dir/startup/"*.sh "$dir/install.sh" "$bin"/*
  boot() {  # the board's model, what its bootloader holds now, /etc/home-hub.conf
    rm -f "$root/applied" "$root/done"
    printf '%s\0' "$1" > "$root/model"; printf '%b' "$2" > "$root/eeprom"; printf '%s\n' "${3:-}" > "$root/conf"
    PATH="$bin:$PATH" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_FIRSTBOOT_MARK="$root/done" HUB_DRM="$root/drm" \
      HUB_MODEL="$root/model" "$HERE/firstboot.sh" >/dev/null 2>&1
  }
  applied() { cat "$root/applied" 2>/dev/null | tr '\n' ' ' | sed 's/ $//'; }

  boot "Raspberry Pi 5 Model B Rev 1.0" '[all]\nBOOT_ORDER=0xf461\nPOWER_OFF_ON_HALT=0\n'
  is "a Pi 5 tries USB, then NVMe, then the card, and keeps its other settings" "$(applied)" "[all] BOOT_ORDER=0xf164 POWER_OFF_ON_HALT=0"
  boot "Raspberry Pi Compute Module 5 Rev 1.0" '[all]\nWAKE_ON_GPIO=1\n'
  is "a CM5 with no order of its own gets one under [all]" "$(applied)" "[all] BOOT_ORDER=0xf164 WAKE_ON_GPIO=1"
  boot "Raspberry Pi 4 Model B Rev 1.5" '[all]\nBOOT_ORDER=0xf41\n'
  is "a Pi 4 tries USB, then the card" "$(applied)" "[all] BOOT_ORDER=0xf14"
  boot "Raspberry Pi 5 Model B Rev 1.0" ''
  is "a bootloader with no settings at all still gets the order" "$(applied)" "BOOT_ORDER=0xf164"
  boot "Raspberry Pi 5 Model B Rev 1.0" '[all]\nBOOT_ORDER=0xf164\n'
  is "already in that order: nothing is rewritten" "$(applied)" ""
  boot "Raspberry Pi 5 Model B Rev 1.0" '[all]\nBOOT_ORDER=0xf461\n' 'HUB_USB_FIRST=0'
  is "HUB_USB_FIRST=0 leaves the order alone" "$(applied)" ""
  boot "Intel(R) NUC" '[all]\nBOOT_ORDER=0xf461\n'
  is "anything that is not a Pi is left alone" "$(applied)" ""
  rm -rf "$root"
}


# The page for working on the hub (design/developer/, B) writes state for the host and never a command:
# a channel, or the whole set of keys that may sign in. systemctl and ssh-keygen are scripts on PATH; the
# keys and sshd's config land in the temp directory.
developing() {
  group "working on the hub: what it follows and who may sign in, checked again on the host"
  local root dir data bin; root=$(mktemp -d); dir="$root/hub"; data="$dir/driver-layer/brain-data"; bin="$root/bin"
  mkdir -p "$data" "$bin"; printf 'HUB_CHANNEL=release\nTZ=UTC\n' > "$dir/driver-layer/.env"
  cat > "$bin/systemctl" <<'SH'
#!/usr/bin/env bash
echo "systemctl $*" >> "$ROOT/asked"
case "$*" in
  "is-active ssh") [ -f "$ROOT/ssh-on" ] && echo active || echo inactive ;;
  "enable --now ssh") touch "$ROOT/ssh-on" ;;
  "disable --now ssh") rm -f "$ROOT/ssh-on" ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\ncase "$1" in -lf) read -r l; case "$l" in *SHORT*) echo "2048 SHA256:x (RSA)" ;; *) echo "3072 SHA256:x (RSA)" ;; esac ;; esac\nexit 0\n' > "$bin/ssh-keygen"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$bin/chown"
  printf '#!/usr/bin/env bash\n[ -f "$ROOT/users/$1" ]\n' > "$bin/id"
  printf '#!/usr/bin/env bash\necho "useradd $*" >> "$ROOT/asked"; touch "$ROOT/users/${@: -1}"\n' > "$bin/useradd"
  printf '#!/usr/bin/env bash\necho "usermod $*" >> "$ROOT/asked"\n' > "$bin/usermod"
  printf '#!/usr/bin/env bash\n[ "$2" = docker ] || [ "$2" = sudo ]\n' > "$bin/getent"
  chmod +x "$bin"/*
  mkdir -p "$root/users"; touch "$root/users/pi"
  run() {
    rm -f "$root/asked"
    PATH="$bin:$PATH" ROOT="$root" HOME_HUB_DIR="$dir" HUB_CONF=/dev/null HUB_SSH_USER="${SSH_AS:-pi}" HUB_KEYS_DIR="$root/keys" \
      HUB_SSHD_CONF="$root/sshd/10-home-hub.conf" HUB_SUDOERS_DIR="$root/sudoers" "$HERE/developer.sh" >/dev/null 2>&1
  }
  says() { python3 -c 'import json, sys; d = json.load(open(sys.argv[1])); print(d["on"], len(d["keys"]), d["user"])' "$data/ssh.json"; }
  asked() { grep -c "$1" "$root/asked" 2>/dev/null || true; }
  local key="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEB jordan@laptop"

  echo '{"at": 1, "channel": "development"}' > "$data/channel.request"; run
  is "a named channel goes into .env, once, beside everything else" "$(grep -c '^HUB_CHANNEL=' "$dir/driver-layer/.env") $(grep '^HUB_CHANNEL=' "$dir/driver-layer/.env") $(grep -c '^TZ=UTC' "$dir/driver-layer/.env")" "1 HUB_CHANNEL=development 1"
  is "...and is handed to the update every update gets" "$(sed -n 's/.*"to": "\([^"]*\)".*/\1/p' "$data/update.request")" "development"
  is "...and the request is gone" "$([ -f "$data/channel.request" ] && echo there || echo gone)" "gone"
  rm -f "$data/update.request"
  echo '{"channel": "try-it/strip"}' > "$data/channel.request"; run
  is "a branch name is followed too" "$(grep '^HUB_CHANNEL=' "$dir/driver-layer/.env")" "HUB_CHANNEL=try-it/strip"
  rm -f "$data/update.request"
  for bad in 'x;reboot' '../etc' '-rf' 'a b' 'main..x' 'x.lock'; do
    printf '{"channel": "%s"}\n' "$bad" > "$data/channel.request"; run
  done
  is "anything that is no branch name changes nothing and updates nothing" \
    "$(grep '^HUB_CHANNEL=' "$dir/driver-layer/.env") $([ -f "$data/update.request" ] && echo updated || echo still)" "HUB_CHANNEL=try-it/strip still"

  run
  is "with nothing asked, it still says what is true: SSH off" "$(says)" "False 0 pi"
  printf '{"on": true, "keys": ["%s", "command=\\"sh\\" %s", "ssh-rsa AAAASHORT", "ssh-dss AAAA"]}\n' "$key" "$key" > "$data/ssh.request"; run
  is "on: the one good key is written, and nothing in front of a key gets through" "$(cat "$root/keys/pi.keys")" "$key"
  is "...sshd takes keys only, from that file as well as the user's own" \
    "$(grep -c -e '^PasswordAuthentication no' -e '^KbdInteractiveAuthentication no' -e "^AuthorizedKeysFile .ssh/authorized_keys $root/keys/%u.keys" "$root/sshd/10-home-hub.conf")" "3"
  is "...the server is started" "$(asked 'enable --now ssh')" "1"
  is "...and ssh.json says so" "$(says)" "True 1 pi"
  is "...as a user that was already there" "$(asked useradd)" "0"
  printf '{"on": true, "keys": ["ssh-rsa AAAASHORT"]}\n' > "$data/ssh.request"; run
  is "on with no key it would take: off, rather than open to nobody in particular" "$(says) $(asked 'disable --now ssh')" "False 0 pi 1"
  printf '{"on": true, "keys": ["%s"]}\n' "$key" > "$data/ssh.request"; run
  printf '{"on": false, "keys": ["%s"]}\n' "$key" > "$data/ssh.request"; run
  is "off: the server stops and the file is emptied" "$(says) $(wc -c < "$root/keys/pi.keys" | tr -d ' ')" "False 0 pi 0"
  touch "$root/ssh-on"; run
  is "a server somebody started some other way is reported as on" "$(says)" "True 0 pi"
  rm -f "$root/ssh-on"
  printf '{"on": true, "keys": ["%s"]}\n' "$key" > "$data/ssh.request"; SSH_AS=hub run
  is "a computer flashed with no user gets one to sign in as, not locked" \
    "$(asked 'useradd --create-home --shell /bin/bash hub') $(asked "usermod -p \\* hub") $(says)" "1 1 True 1 hub"
  is "...in the groups it has, docker and sudo here, and sudo without a password, as the Pi image's has" \
    "$(grep -o 'usermod -aG [a-z]* hub' "$root/asked" | tr '\n' ' ')$(cat "$root/sudoers/90-home-hub-hub")" \
    "usermod -aG sudo hub usermod -aG docker hub hub ALL=(ALL) NOPASSWD:ALL"
  printf '{"on": false, "keys": []}\n' > "$data/ssh.request"; SSH_AS=nobody run
  is "...and turning it off makes nobody" "$(asked useradd)" "0"
  rm -rf "$root"
}


# A screen tells its hub what it runs once a minute, as a unit of its own, and updates when the hub asks.
# curl and systemctl are scripts on PATH; the hub's answer is a file.
reporting() {
  group "a screen tells its hub what it runs, by a key of its own, and updates when asked"
  local root dir bin startup; root=$(mktemp -d); dir="$root/screen"; bin="$root/bin"; startup="$(cd "$HERE/../../startup" && pwd)"
  mkdir -p "$bin"; git init -q "$dir"; git -C "$dir" -c user.email=t@t -c user.name=t commit -q --allow-empty -m one
  printf '#!/usr/bin/env bash\nfor a; do [ "$p" = -d ] && echo "$a" > "$ROOT/sent"; p="$a"; done\ncat "$ROOT/reply"\n' > "$bin/curl"
  printf '#!/usr/bin/env bash\necho "systemctl $*" >> "$ROOT/asked"\n[ "$1" = is-active ] && echo inactive\nexit 0\n' > "$bin/systemctl"
  chmod +x "$bin"/*
  run() {
    rm -f "$root/asked" "$root/sent"; echo "$1" > "$root/reply"
    printf 'HUB_ROLE="screen"\nELYIR_READY_URL="http://hub.local/alive"\n%s\n' "${2:-}" > "$root/conf"
    PATH="$bin:$PATH" ROOT="$root" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_STATE="$root/state" "$startup/screen-report.sh" >/dev/null 2>&1
  }
  sent() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$root/sent" "$1"; }
  run '{"update": false}'
  local first; first="$(sent unit) $(sent key)"
  is "it names itself with an id and a key made once" "$(sent unit | wc -c | tr -d ' ') $(sent key | wc -c | tr -d ' ')" "17 49"
  is "...kept where only root reads it" "$(ls -l "$root/state/screen.id" | cut -c1-10)" "-rw-------"
  is "...says what it runs" "$(sent commit) $(sent channel)" "$(git -C "$dir" rev-parse HEAD) release"
  is "...and nothing is started when the hub asks nothing" "$(grep -c 'start --no-block' "$root/asked" || true)" "0"
  run '{"update": true}' 'HOME_HUB_BRANCH="try-it"'
  is "the same id and key the next time" "$(sent unit) $(sent key)" "$first"
  is "a screen built from a branch says the branch" "$(sent channel)" "try-it"
  is "the hub asked: the screen's own update starts now" "$(grep -c 'start --no-block elyir-screen-update.service' "$root/asked")" "1"
  printf 'ELYIR_READY_URL="http://hub.local/alive"\n' > "$root/conf"; rm -f "$root/sent"
  PATH="$bin:$PATH" ROOT="$root" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_STATE="$root/state" "$startup/screen-report.sh" >/dev/null 2>&1
  is "a hub's own screen says nothing: the hub knows what it runs" "$([ -f "$root/sent" ] && echo sent || echo quiet)" "quiet"
  rm -rf "$root"
}

# A screen of another hub has every hub update switched off, so it follows its hub's release itself:
# checked as a hub checks one, and its wall put back when the new one does not stay up. The hub's /alive
# is a file, the releases server a directory, and systemctl says what the wall is doing.
following() {
  group "a screen follows its hub's release, checked, and puts its wall back if it does not stay up"
  local root up dir bin keys serve startup; root=$(mktemp -d); up="$root/up"; dir="$root/screen"; bin="$root/bin"
  keys="$root/keys"; serve="$root/serve"; startup="$(cd "$HERE/../../startup" && pwd)"
  mkdir -p "$bin" "$up/startup" "$up/driver-layer/host/release-keys.d" "$serve/v0.3.0" "$serve/v0.3.1"
  git init -q "$up"; git -C "$up" config user.email t@t; git -C "$up" config user.name t
  cp "$HERE/verify.sh" "$HERE/landed.sh" "$up/driver-layer/host/"
  keypair "$root/maker.pem" "$up/driver-layer/host/release-keys.d/release.pub"
  keypair "$root/thief.pem" "$root/thief.pub"
  printf '#!/usr/bin/env bash\necho installed >> "%s/asked"\n' "$root" > "$up/startup/install.sh"; chmod +x "$up/startup/install.sh"
  release() { git -C "$up" add -A; git -C "$up" commit -qm "$1"; git -C "$up" tag "$1"; }
  echo one > "$up/f"; release v0.2.0
  echo '# a newer wall' >> "$up/startup/install.sh"; release v0.3.0
  echo two > "$up/f"; release v0.3.1
  git -C "$up" checkout -qb development; echo three > "$up/f"; git -C "$up" commit -qam work
  for v in v0.3.0 v0.3.1; do manifest "$serve/$v/release.json" "$v" "$(git -C "$up" rev-list -n 1 "$v")"; sign "$serve/$v/release.json" "$root/maker.pem"; done
  git clone -q "$up" "$dir"; git -C "$dir" reset -q --hard v0.2.0
  cat > "$bin/systemctl" <<'SH'
#!/usr/bin/env bash
echo "systemctl $*" >> "$ROOT/asked"
case "$*" in
  "is-active elyir-wall.service") echo active ;;
  "show -p NRestarts --value elyir-wall.service") n=$(cat "$ROOT/restarts"); echo "$n"; [ -f "$ROOT/falling" ] && echo $((n + 1)) > "$ROOT/restarts" ;;
esac
exit 0
SH
  chmod +x "$bin/systemctl"; echo 0 > "$root/restarts"
  run() {  # the version the hub says it runs, and anything else /etc/home-hub.conf says
    rm -f "$root/asked"
    printf '{"ok": true, "version": "%s", "commit": "1a2b3c4d5e6f"}' "$1" > "$root/alive.json"
    printf 'HUB_ROLE="screen"\nELYIR_READY_URL="file://%s/alive.json"\n%s\n' "$root" "${2:-}" > "$root/conf"
    PATH="$bin:$PATH" ROOT="$root" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_STATE="$root/state" HOME_HUB_KEYS="$keys" \
      HOME_HUB_RELEASES="file://$serve" SCREEN_SETTLE=0 SCREEN_WATCH=0 "$startup/screen-update.sh" >/dev/null 2>&1
  }
  on() { git -C "$dir" describe --tags --always; }
  asked() { cat "$root/asked" 2>/dev/null | grep -c "$1" || true; }

  run 0.3.0
  is "the hub runs v0.3.0: the screen moves to it" "$(on)" "v0.3.0"
  is "...takes the keys it was set up with, once" "$(ls "$keys")" "release.pub"
  is "...and its startup changed, so the wall is set up again and restarted" "$(asked installed) $(asked 'restart elyir-wall')" "1 1"
  run 0.3.0
  is "run again on the same version: nothing moves or restarts" "$(asked 'restart elyir-wall')" "0"
  run 0.3.1
  is "a release that leaves the startup alone moves the code and leaves the wall alone" "$(on) $(asked 'restart elyir-wall')" "v0.3.1 0"

  git -C "$dir" reset -q --hard v0.2.0
  sign "$serve/v0.3.0/release.json" "$root/thief.pem"; run 0.3.0
  is "a release not signed by a key it holds: it stays where it is" "$(on)" "v0.2.0"
  sign "$serve/v0.3.0/release.json" "$root/maker.pem"
  run development-1a2b3c4
  is "a hub on a branch: a screen on releases stays where it is" "$(on)" "v0.2.0"
  printf 'ELYIR_READY_URL="file://%s/alive.json"\n' "$root" > "$root/conf"
  PATH="$bin:$PATH" ROOT="$root" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" "$startup/screen-update.sh" >/dev/null 2>&1
  is "a hub's own screen is left to the hub" "$(on)" "v0.2.0"

  touch "$root/falling"; run 0.3.0
  is "a wall that keeps restarting on the new version: the last one is put back" "$(on)" "v0.2.0"
  is "...set up and restarted again on it" "$(asked installed) $(asked 'restart elyir-wall')" "2 2"
  rm -f "$root/falling"; run 0.3.0
  is "...and that version is not tried again on its own" "$(on) $(asked 'restart elyir-wall')" "v0.2.0 0"
  run 0.3.1
  is "the next release is" "$(on)" "v0.3.1"

  run 0.3.0 'HOME_HUB_BRANCH="development"'
  is "a screen built from a branch follows that branch, whatever its hub runs" "$(git -C "$dir" log -1 --format=%s)" "work"

  following_a_branch() { run 0.3.0 "HOME_HUB_BRANCH=\"$1\""; }
  says() { sed -n 's/^HOME_HUB_BRANCH=//p' "$root/conf" | tr -d '"'; }
  git -C "$up" branch -q fresh
  following_a_branch fresh
  is "a branch just cut from development, with nothing on it yet, is still the branch" "$(says)" "fresh"
  git -C "$up" checkout -qb try-it; echo four > "$up/f"; git -C "$up" commit -qam trying; git -C "$up" checkout -q development
  following_a_branch try-it
  is "a branch still being worked on is followed" "$(git -C "$dir" log -1 --format=%s) $(says)" "trying try-it"
  git -C "$up" merge -q --no-ff -m "took try-it" try-it
  following_a_branch try-it
  is "once development holds it and has moved on, the screen follows development" "$(git -C "$dir" log -1 --format=%s)" "took try-it"
  is "...and says so for good" "$(says)" "development"
  git -C "$up" checkout -qb gone; echo five > "$up/f"; git -C "$up" commit -qam "gone soon"; git -C "$up" checkout -q development
  following_a_branch gone
  git -C "$up" branch -qD gone; following_a_branch gone
  is "a branch deleted without being merged in: development too" "$(git -C "$dir" log -1 --format=%s) $(says)" "took try-it development"
  rm -rf "$root"
}


# Ready offers a way in only once it works (design/own-wifi/, A): the hub's own Wi-Fi is offered once network.sh has
# it up, on nothing Ready waits until then, and a computer that couldn't make one is told to plug in. The routes, the
# radio and network.sh's files are stood in for; say.sh itself decides.
offering() {
  group "Ready offers the hub's own Wi-Fi only once it is up"
  local root bin net data; root=$(mktemp -d); bin="$root/bin"; net="$root/net"; data="$root/data"
  mkdir -p "$bin" "$net/wlp1s0/phy80211" "$data"
  printf 'HUB_SETUP_SSID="Elyir Hub 4F2A"\nHUB_SETUP_PASS="kite-maple-41"\n' > "$root/conf"
  cat > "$bin/ip" <<'SH'
#!/usr/bin/env bash
case "$*" in
  "-4 route show default") [ -n "${ROUTE:-}" ] && echo "default via 192.168.1.1 dev enp3s0" ;;
  "-4 -o addr show scope global") [ -n "${MODEM:-}" ] && echo "2: enp3s0    inet 1.2.3.4/24 brd 1.2.3.255 scope global enp3s0"
    [ -n "${HOME_NET:-}" ] && echo "2: enp3s0    inet 192.168.1.9/24 brd 192.168.1.255 scope global enp3s0" ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\nexit 1\n' > "$bin/curl"; cp "$bin/curl" "$bin/busctl"
  chmod +x "$bin"/*
  where() { PATH="$bin:$PATH" HUB_CONF="$root/conf" HUB_NET="$net" HUB_NET_DATA="$data" "$HERE/../../startup/say.sh" where 2>/dev/null; }
  is "in the modem, before its own Wi-Fi is up: the cable alone" "$(MODEM=1 ROUTE=1 where)" "alone"
  is "on nothing, before its own Wi-Fi is up: not ready to say" "$(where)" "wait"
  echo kite-maple-41 > "$data/network.setup-key"
  is "in the modem, once it is up: both ways" "$(MODEM=1 ROUTE=1 where)" "modem"
  is "on nothing, once it is up: its code" "$(where)" "wifi"
  is "on the house's network: its address, whatever its own Wi-Fi is doing" "$(HOME_NET=1 ROUTE=1 where)" "addr"
  rm "$data/network.setup-key"; touch "$data/network.setup-failed"
  is "on nothing, when it couldn't make one: plug it in" "$(where)" "nowifi"
  is "...and in the modem, the cable alone as before" "$(MODEM=1 ROUTE=1 where)" "alone"
  rm -f "$data/network.setup-failed"; rm -rf "$net/wlp1s0"
  is "on nothing, with no Wi-Fi card at all: plug it in" "$(where)" "nowifi"
  rm -rf "$root"
}

# A hub with no cable and no Wi-Fi makes one of its own for a phone to set it up from (docs/network.md,
# piece 5; design/setup-network/, A). NetworkManager, the kernel's radio and the routing table are
# scripts on PATH; each says what this house looks like and writes down what it was asked.
setting_up() {
  group "a hub on nothing offers a Wi-Fi of its own, and gives it up once it is on the house's"
  local root bin dir data net; root=$(mktemp -d); bin="$root/bin"; dir="$root/hub"; data="$dir/driver-layer/brain-data"; net="$root/net"
  mkdir -p "$bin" "$data" "$net/wlp1s0/phy80211" "$net/enp3s0/device"
  echo phy0 > "$net/wlp1s0/phy80211/name"; echo 1 > "$net/enp3s0/carrier"
  cat > "$bin/nmcli" <<'SH'
#!/usr/bin/env bash
echo "nmcli $*" >> "$ROOT/asked"
case "$*" in
  "-t -f DEVICE,TYPE,STATE,CONNECTION device") printf 'wlp1s0:wifi:%s:\n' "$([ -f "$ROOT/up" ] && echo connected || echo disconnected)"
    [ -n "${CABLE:-}" ] && printf 'enp3s0:ethernet:unmanaged:\n'; [ -f "$ROOT/ap" ] && printf 'hubsetup0:wifi:connected:home-hub-setup\n' ;;
  "-t -f DEVICE,TYPE device") printf 'wlp1s0:wifi\n'; [ -f "$ROOT/ap" ] && printf 'hubsetup0:wifi\n' ;;
  *"BSSID,CHAN device wifi list"*) printf '%s\n' 'Bluebell:90:5180 MHz:WPA2:AA\:BB\:CC\:00\:00\:02:36' 'Bluebell:70:2462 MHz:WPA2:AA\:BB\:CC\:00\:00\:01:11' \
    'Elyir Hub 4F2A:99:2412 MHz:WPA2:DE\:AD\:00\:00\:00\:01:1' 'Bluebell Guest:60:2412 MHz:WPA2:AA\:BB\:CC\:00\:00\:03:1' ;;
  "-t -f NAME,TYPE connection show") [ -n "${SAVED:-}" ] && echo "$SAVED:802-11-wireless" ;;
  "-t -f NAME,DEVICE connection show --active") ;;
  "-t -f NAME connection show --active") [ -f "$ROOT/ap" ] && echo home-hub-setup ;;
  "connection add type wifi ifname "*) echo "$6" > "$ROOT/apif" ;;
  "connection up home-hub-setup") [ -n "${DEAD:-}" ] && exit 4; [ -n "${BUSY:-}" ] && [ "$(cat "$ROOT/apif")" = hubsetup0 ] && exit 4; touch "$ROOT/ap" ;;
  "connection delete home-hub-setup") rm -f "$ROOT/ap" ;;
  *"device wifi connect"*) if [ -n "${WRONG:-}" ]; then echo "Error: Connection activation failed: Secrets were required, but not provided."; exit 4; fi
    touch "$ROOT/up" ;;
  "-t -g GENERAL.STATE device show wlp1s0") [ -f "$ROOT/up" ] && echo "100 (connected)" ;;
  "-t -g IP4.ADDRESS device show wlp1s0") [ -f "$ROOT/up" ] && echo "192.168.1.20/24" ;;
  "-t -g IP4.GATEWAY device show wlp1s0") [ -f "$ROOT/up" ] && echo "192.168.1.1" ;;
esac
exit 0
SH
  cat > "$bin/ip" <<'SH'
#!/usr/bin/env bash
case "$*" in
  "route show default") [ -n "${ROUTE:-}" ] && echo "default via 192.168.1.1 dev $ROUTE" ;;
  "link show hubsetup0") [ -f "$ROOT/iface" ] ;;
  "-4 -o addr show dev enp3s0") [ -n "${CABLE:-}" ] && echo "2: enp3s0    inet 192.168.1.9/24 brd 192.168.1.255 scope global enp3s0" ;;
  "-4 -o addr show scope global") [ -n "${MODEM:-}" ] && echo "2: enp3s0    inet 1.2.3.4/24 brd 1.2.3.255 scope global enp3s0" ;;
  *) exit 0 ;;
esac
SH
  cat > "$bin/iw" <<'SH'
#!/usr/bin/env bash
echo "iw $*" >> "$ROOT/asked"
case "$*" in
  "phy phy0 info") [ -n "${BOTH:-}" ] && printf '\tvalid interface combinations:\n\t\t * #{ managed } <= 1, #{ AP, P2P-client, P2P-GO } <= 1,\n\t\t   total <= 2, #channels <= 1\n\tHT Capability overrides:\n' ;;
  "dev wlp1s0 interface add hubsetup0 type __ap") touch "$ROOT/iface" ;;
  "dev hubsetup0 del") rm -f "$ROOT/iface" ;;
  "dev wlp1s0 station dump"|"dev hubsetup0 station dump") [ -n "${PHONES:-}" ] && printf 'Station 3a:1f:00:00:00:01 (on wlp1s0)\n\tinactive time:\t40 ms\n' ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\nexit 0\n' > "$bin/sleep"; cp "$bin/sleep" "$bin/ping"
  printf '#!/usr/bin/env bash\n[ -n "${ANSWERS_AS:-}" ] && echo "s \\"$ANSWERS_AS\\"" || exit 1\n' > "$bin/busctl"
  printf '#!/usr/bin/env bash\necho hub\n' > "$bin/hostname"
  chmod +x "$bin"/*
  conf() { printf 'HUB_SETUP_SSID="Elyir Hub 4F2A"\nHUB_SETUP_PASS="kite-maple-41"\n' > "$root/conf"; }
  tick() { PATH="$bin:$PATH" ROOT="$root" HUB_NET="$net" HUB_CONF="$root/conf" HOME_HUB_DIR="$dir" HOME_HUB_SETUP_FIRST=0 HOME_HUB_NETWORK_SETTLE=5 "$HERE/network.sh"; }
  ask() { printf '%s' "$1" > "$data/network.request"; tick; }
  field() { python3 -c 'import json,sys
v=json.load(open(sys.argv[1]))
for k in sys.argv[2].split("."): v=v.get(k) if isinstance(v,dict) else None
print("" if v is None else str(v).lower())' "$data/network.json" "$1"; }
  fresh() { rm -f "$root"/asked "$root"/ap "$root"/iface "$root"/up "$root"/apif "$data"/network.*; }

  printf '' > "$root/conf"; fresh; tick
  is "with no password to put on it, it is never started" "$(grep -c 'con-name home-hub-setup' "$root/asked")" "0"

  conf; fresh; tick
  is "on nothing, with a password: its own Wi-Fi, by the name and password on the label" \
    "$(grep -c 'con-name home-hub-setup autoconnect no ssid Elyir Hub 4F2A 802-11-wireless.mode ap' "$root/asked")" "1"
  is "...on the house's strongest 2.4 GHz channel, handing out addresses" "$(grep -c 'channel 11 ipv4.method shared ipv4.addresses 10.42.0.1/24' "$root/asked")" "1"
  is "...said in the hub's picture, for the panel" "$(field setup.ssid)" "elyir hub 4f2a"
  is "...on the card itself, which cannot do both" "$(field setup.both)" "false"
  is "...its password kept for the hub's own screen, and nobody else" \
    "$(cat "$data/network.setup-key") $(stat -c %a "$data/network.setup-key" 2>/dev/null || stat -f %Lp "$data/network.setup-key")" "kite-maple-41 600"
  is "...never in the picture anything can read" "$(grep -c kite-maple "$data/network.json")" "0"
  is "...with nobody on it yet" "$(field setup_phones)" "0"
  fresh; MODEM=1 ROUTE=enp3s0 tick
  is "a cable into the modem is online but not the house's network: its own Wi-Fi starts all the same" \
    "$(grep -c 'con-name home-hub-setup autoconnect no' "$root/asked")" "1"
  is "...and the hub's picture names the link on the modem" \
    "$(python3 -c 'import json,sys; print(",".join(json.load(open(sys.argv[1])).get("modem", [])))' "$data/network.json")" "enp3s0"
  PHONES=1 tick
  is "a phone that joins it is counted, so the screen can step aside" "$(field setup_phones)" "1"
  is "its own Wi-Fi is not one of the house's choices" "$(python3 -c 'import json,sys; print(",".join(n["ssid"] for n in json.load(open(sys.argv[1]))))' "$data/network.scan")" "Bluebell,Bluebell Guest"

  fresh; BOTH=1 tick
  is "a card that can do both gets a second interface for it" "$(grep -c 'iw dev wlp1s0 interface add hubsetup0 type __ap' "$root/asked")" "1"
  is "...and says so" "$(field setup.both)" "true"
  is "...WPA2 alone, as nmcli's own hotspot is, which the Pi's chip needs" \
    "$(grep -c 'wifi-sec.key-mgmt wpa-psk wifi-sec.proto rsn wifi-sec.pairwise ccmp wifi-sec.group ccmp wifi-sec.pmf disable' "$root/asked")" "1"
  fresh; mkdir -p "$net/wlp1s0/device"; ln -s ../../../bus/sdio/drivers/brcmfmac "$net/wlp1s0/device/driver"; BOTH=1 tick
  is "the Pi's chip says it can do both and cannot: its own Wi-Fi goes on the card itself" \
    "$(grep -c 'interface add hubsetup0' "$root/asked") $(field setup.both)" "0 false"
  rm -rf "$net/wlp1s0/device"; fresh; BUSY=1 BOTH=1 tick
  is "a card that says it can do both and then refuses the second interface: its own Wi-Fi goes on the card itself" \
    "$(cat "$root/apif") $(field setup.both) $([ -f "$root/ap" ] && echo up) $(grep -c 'iw dev hubsetup0 del' "$root/asked")" "wlp1s0 false up 1"
  fresh; DEAD=1 BOTH=1 tick
  is "a card that can't make one either way says so, for the first start's screen" \
    "$([ -e "$data/network.setup-failed" ] && echo said) $([ -e "$data/network.setup-key" ] && echo key || echo nokey)" "said nokey"
  BOTH=1 tick
  is "...and once it does make one, takes it back" "$([ -e "$data/network.setup-failed" ] && echo said || echo gone) $(cat "$data/network.setup-key")" "gone kite-maple-41"
  fresh; BOTH=1 tick
  BOTH=1 ask '{"do": "join", "ssid": "Bluebell", "password": "right"}'
  is "the house's Wi-Fi is tried on its 2.4 GHz side, so the phone on the hub's stays on" \
    "$(grep -c 'device wifi connect Bluebell password right ifname wlp1s0 bssid AA:BB:CC:00:00:01' "$root/asked")" "1"
  is "...and once it is on, the phone is told which" "$(field joined.ssid)" "bluebell"
  ROUTE=wlp1s0 BOTH=1 tick
  is "online, its own Wi-Fi stays a little while so the phone can be told" "$(field setup.ssid)" "elyir hub 4f2a"
  python3 -c 'import json,sys; json.dump({"ssid":"Bluebell","at":1},open(sys.argv[1],"w"))' "$data/network.joined"
  ROUTE=wlp1s0 BOTH=1 tick
  is "...and then goes" "$(field setup.ssid)" ""
  is "...and its password with it" "$([ -f "$data/network.setup-key" ] && echo kept || echo gone)" "gone"
  is "...taking its interface with it" "$(grep -c 'iw dev hubsetup0 del' "$root/asked")" "1"
  is "...and lets the house's Wi-Fi choose its own band again" "$(grep -c 'connection modify Bluebell 802-11-wireless.bssid' "$root/asked")" "1"

  fresh; BOTH=1 tick; rm -f "$root/asked"
  WRONG=1 BOTH=1 ask '{"do": "join", "ssid": "Bluebell", "password": "wrong"}'
  is "a wrong password is said as one, at once" "$(field reverted_why)" "password"
  is "...naming the network" "$(field reverted)" "bluebell"
  is "...and the hub's own Wi-Fi was never dropped" "$(grep -c 'connection up home-hub-setup' "$root/asked")" "0"

  fresh; ROUTE=enp3s0 CABLE=1 tick
  is "plugged into the router, it never offers its own" "$(grep -c 'con-name home-hub-setup' "$root/asked")" "0"
  is "a cable NetworkManager does not manage is still a cable" "$(python3 -c 'import json,sys; print([l["up"] for l in json.load(open(sys.argv[1]))["links"] if l["kind"]=="ethernet"])' "$data/network.json")" "[True]"
  # A second hub in a house is still called hub, and answers as hub-2 because the first has hub.local.
  fresh; ROUTE=enp3s0 CABLE=1 ANSWERS_AS=hub-2 tick
  is "it says the name it answers to on the network, not the machine's own" "$(field hostname)" "hub-2"
  fresh; ROUTE=enp3s0 CABLE=1 tick
  is "...and the machine's own when nothing can say otherwise" "$(field hostname)" "hub"

  # Findable over Bluetooth by a phone holding the label (design/app-setup/, A), whether or not its own Wi-Fi came up.
  fresh; DEAD=1 tick
  is "on nothing: offered over Bluetooth by the label's name, even when its own Wi-Fi would not start" \
    "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["name"])' "$data/network.nearby")" "Elyir Hub 4F2A"
  is "...with the label's password for the brain alone" \
    "$(cat "$data/network.label-key") $(stat -c %a "$data/network.label-key" 2>/dev/null || stat -f %Lp "$data/network.label-key")" "kite-maple-41 600"
  is "...and never in the picture anything can read" "$(grep -c kite-maple "$data/network.json")" "0"
  ROUTE=wlp1s0 tick
  is "home: still offered a little while, so the phone that gave it the Wi-Fi is told" "$([ -f "$data/network.label-key" ] && echo kept) $(grep -c '"home"' "$data/network.nearby")" "kept 1"
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); d["home"]=1; json.dump(d,open(sys.argv[1],"w"))' "$data/network.nearby"
  ROUTE=wlp1s0 tick
  is "...and then not at all" "$([ -e "$data/network.nearby" ] || [ -e "$data/network.label-key" ] && echo kept || echo gone)" "gone"
  fresh; ROUTE=enp3s0 CABLE=1 tick
  is "plugged into the router, never offered over Bluetooth" "$([ -e "$data/network.nearby" ] && echo offered || echo not)" "not"
  printf '' > "$root/conf"; fresh; tick
  is "a hub with no label is not offered this way" "$([ -e "$data/network.nearby" ] && echo offered || echo not)" "not"
  conf

  fresh; SAVED=Bluebell HOME_HUB_SETUP_LOST=300 PATH="$bin:$PATH" ROOT="$root" HUB_NET="$net" HUB_CONF="$root/conf" HOME_HUB_DIR="$dir" HOME_HUB_SETUP_FIRST=0 "$HERE/network.sh"
  is "a hub that had a Wi-Fi waits before offering its own: a router rebooting is not a reason" "$(grep -c 'con-name home-hub-setup' "$root/asked")" "0"

  # A box that started without internet finishes installing once it is online.
  printf '#!/usr/bin/env bash\necho "systemd-run $*" >> "$ROOT/asked"\n' > "$bin/systemd-run"; chmod +x "$bin/systemd-run"
  finish() { PATH="$bin:$PATH" ROOT="$root" HUB_NET="$net" HUB_CONF="$root/conf" HOME_HUB_DIR="$dir" HUB_FINISH="$root/finish" HOME_HUB_FINISH_WAIT="${WAIT:-0}" "$HERE/network.sh"; }
  fresh; echo development > "$root/finish"; finish
  is "still on nothing, it waits" "$(grep -c 'systemd-run' "$root/asked")" "0"
  fresh; ROUTE=wlp1s0 WAIT=600 finish
  is "online, but only just tried: it waits" "$(grep -c 'systemd-run' "$root/asked")" "0"
  fresh; ROUTE=wlp1s0 finish
  is "online: the install is finished, on the channel it started on" "$(grep -c "systemd-run --no-block --collect --unit=home-hub-finish -E HOME_HUB_DIR=$dir -E HOME_HUB_CHANNEL=development $dir/install.sh" "$root/asked")" "1"
  is "...once" "$([ -f "$root/finish" ] && echo still || echo gone)" "gone"

  # A unit with a screen that looked for the house's hub while on nothing looks once more when it is first online
  # (firstboot.sh leaves the mark), and asks to be that hub's screen with the word This screen would leave.
  mkdir -p "$dir/startup" "$root/screen"
  printf '#!/usr/bin/env bash\n[ -n "${BLIND:-}" ] && exit 2\n[ -n "${FOUND:-}" ] && echo "$FOUND"\n' > "$dir/startup/find-hub.sh"; chmod +x "$dir/startup/find-hub.sh"
  for c in apt-get dnf; do printf '#!/usr/bin/env bash\necho "%s $*" >> "$ROOT/asked"\n' "$c" > "$bin/$c"; chmod +x "$bin/$c"; done
  look() { HUB_LOOK_AGAIN="$root/look" HUB_FIRSTBOOT_MARK="$root/done" ELYIR_ROLE_REQUEST="$root/screen/role.request" finish; }
  again() { fresh; rm -f "$root/screen/role.request" "$data/settings.json" "$root/finish"; : > "$root/look"; : > "$root/done"; }
  word() { cat "$root/screen/role.request" 2>/dev/null; }
  waits() { [ -f "$root/look" ] && echo waiting || echo looked; }
  again; FOUND=http://hub.local look
  is "a unit that could not see the house at first boot, still on nothing: it has not looked" "$(word) $(waits)" " waiting"
  again; echo development > "$root/finish"; ROUTE=wlp1s0 FOUND=http://hub.local look
  is "online, and the house has a hub: it asks to be that hub's screen" "$(word) $(waits)" "screen looked"
  is "...and does not go on installing a hub of its own" "$(grep -c 'systemd-run' "$root/asked")" "0"
  again; ROUTE=wlp1s0 look
  is "online, and no hub: it runs the house, and does not look again" "$(word) $(waits)" " looked"
  again; ROUTE=wlp1s0 BLIND=1 look
  is "online with nothing to look with: that is not a look, and it waits to make one" "$(word) $(waits)" " waiting"
  command -v avahi-browse >/dev/null 2>&1 || is "...and fetches what it looks with, now there is a network" "$(grep -c 'apt-get install -y --no-install-recommends avahi-utils' "$root/asked")" "1"
  again; printf '{\n "setup_done": true\n}' > "$data/settings.json"; ROUTE=wlp1s0 FOUND=http://hub.local look
  is "a house somebody finished setting up here is never given away" "$(word) $(waits)" " looked"
  again; rm -f "$root/done"; ROUTE=wlp1s0 FOUND=http://hub.local look
  is "while first boot is still at work, it waits" "$(word) $(waits)" " waiting"
  again; rmdir "$root/screen"; ROUTE=wlp1s0 FOUND=http://hub.local look
  is "a unit with no screen of its own has nobody to ask" "$(waits) $([ -e "$root/screen" ] && echo left || echo nothing)" "looked nothing"
  mkdir -p "$root/screen"; again; printf '%s' '{"do": "join", "ssid": "Bluebell", "password": "right"}' > "$data/network.request"
  ROUTE=wlp1s0 FOUND=http://hub.local look
  is "told its Wi-Fi on its own screen: it looks the moment that Wi-Fi is up, not a minute later" "$(word)" "screen"
  rm -rf "$root"
}


# The x86 image boots from a USB stick and moves to the NUC's own drive at the start of a boot: on its own to an
# empty drive, to any other only when asked for it by its serial, and never by writing the stick. Disks are
# scripts on PATH; mount, reboot and poweroff write down what they were asked and do nothing.
moving_in() {
  group "the x86 image moves off its stick onto an empty drive, onto any other only when asked, and the stick is never the hub"
  local root dir bin sys var; root=$(mktemp -d); dir="$root/opt"; bin="$root/bin"; sys="$root/sys"; var="$root/var"
  mkdir -p "$dir/driver-layer/host" "$bin" "$sys/sda" "$var"
  printf '#!/usr/bin/env bash\necho "move $*" >> "%s/asked"\n[ -z "${MOVE_FAILS:-}" ]\n' "$root" > "$dir/driver-layer/host/move-to-drive.sh"
  mkdir -p "$dir/startup"
  printf '#!/usr/bin/env bash\necho "say $*" >> "%s/asked"\n[ "$1" = ask ] && echo "${ANSWER:-}"\nexit 0\n' "$root" > "$dir/startup/say.sh"
  printf '#!/usr/bin/env bash\necho "try $*" >> "%s/asked"\n[ "$1" = status ] && { [ -n "${TRYJ:-}" ] && echo "$TRYJ" || echo "{}"; }\nexit 0\n' "$root" > "$dir/driver-layer/host/try.sh"
  printf '#!/usr/bin/env bash\necho "describe $*" >> "%s/asked"\necho "{\\"name\\": \\"$2\\"}"\n' "$root" > "$dir/driver-layer/host/drive.sh"
  printf '#!/usr/bin/env bash\necho "boot-next $*" >> "%s/asked"\n' "$root" > "$dir/driver-layer/host/boot-next.sh"
  printf 'I: Bus=0019 Vendor=0000 Product=0001 Version=0000\nN: Name="Power Button"\nH: Handlers=kbd event0\nB: EV=3\n\n' > "$root/buttons"
  { cat "$root/buttons"; printf 'I: Bus=0003 Vendor=046d Product=c31c Version=0110\nN: Name="USB Keyboard"\nH: Handlers=sysrq kbd leds event3\nB: EV=120013\n\n'; } > "$root/keyboard"
  cat > "$bin/lsblk" <<'SH'
#!/usr/bin/env bash
case "$*" in
  "-no PKNAME /dev/sda1") echo sda ;;
  "-no PKNAME /dev/nvme0n1p1") echo nvme0n1 ;;
  "-dno TRAN /dev/sda") echo "${TRAN:-usb}" ;;
  "-dno TRAN /dev/nvme0n1") echo nvme ;;
  "-dno NAME,TRAN,TYPE") printf 'sda %s disk\nnvme0n1 nvme disk\n' "${TRAN:-usb}" ;;
  "-dno SERIAL /dev/nvme0n1") echo "S6P7NS0T" ;;
  "-no NAME /dev/nvme0n1") echo nvme0n1; [ -n "${USED:-}${MOVED:-}" ] && echo nvme0n1p1 ;;
  "-no LABEL /dev/nvme0n1") echo; [ -n "${MOVED:-}" ] && echo hub-root ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\necho "${ROOTDEV:-/dev/sda1}"\n' > "$bin/findmnt"
  printf '#!/usr/bin/env bash\n[ "$1" = -n ] && { [ -n "${SIGNED:-}" ] && echo "nvme0n1 ntfs"; exit 0; }\necho "wipefs $*" >> "%s/asked"\n' "$root" > "$bin/wipefs"
  printf '#!/usr/bin/env bash\n[ "$2" = / ]\n' > "$bin/mountpoint"
  for c in mount reboot poweroff systemctl sync; do printf '#!/usr/bin/env bash\necho "%s $*" >> "%s/asked"\n' "$c" "$root" > "$bin/$c"; done
  chmod +x "$dir/driver-layer/host/"*.sh "$dir/startup/say.sh" "$bin"/*
  early() {
    rm -f "$root/asked"; printf 'HUB_IMAGE=x86\n%s\n' "${EXTRA:-}" > "$root/conf"; echo 0 > "$sys/sda/removable"
    PATH="$bin:$PATH" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_VAR="$var" HUB_SYS_BLOCK="$sys" HUB_INPUT="$root/${INPUT:-buttons}" \
      HUB_KEYBOARD_WAIT=0 HUB_SAY_HOLD=0 HUB_MOVE_LOG="$root/move-run.log" "$HERE/move-early.sh" >/dev/null 2>&1
  }
  ask() { printf '{"disk": "nvme0n1", "serial": "%s"}\n' "${1:-S6P7NS0T}" > "$var/move.request"; }
  asked() { if [ -f "$root/asked" ]; then grep -c -- "$1" "$root/asked" || true; else echo 0; fi; }

  early
  is "on a stick, with an empty drive: the system moves there" "$(asked '^move sda nvme0n1$')" "1"
  is "...with the disk read-only while it is copied, and writable again after" "$(asked 'mount -o remount,ro /') $(asked 'mount -o remount,rw /')" "1 1"
  is "...and restarts from the drive" "$(asked 'systemctl --no-block reboot')" "1"
  is "...without ever wiping the stick" "$(asked 'wipefs -a')" "0"
  is "...nothing asked of anybody, no try made, and the stick's start-next entry goes" "$(asked 'say ask') $(asked '^try make') $(asked '^boot-next gone$')" "0 0 1"
  USED=1 early
  is "a drive with a partition on it is never moved to on its own: a try is made, and it restarts onto it" "$(asked '^move ') $(asked '^try make$') $(asked '^say step unasked$') $(asked 'systemctl --no-block reboot')" "0 1 1 1"
  SIGNED=1 early
  is "nor one with any signature on it" "$(asked '^move ') $(asked '^try make$')" "0 1"
  EXTRA="HUB_AUTO_INTERNAL=0" early
  is "HUB_AUTO_INTERNAL=0 keeps it on the stick, as a try" "$(asked '^move ') $(asked '^try make$')" "0 1"
  TRYJ='{"present": true, "here": true, "disk": "sda"}' USED=1 early
  is "a try on the stick and no keyboard: it carries on, nothing cleared, made or moved, and comes back to the stick" "$(asked '^try clear') $(asked '^try make') $(asked '^move ') $(asked 'reboot') $(asked '^boot-next stick sda$')" "0 0 0 0 1"
  TRYJ='{"present": true, "here": false}' USED=1 early
  is "...a try from another computer, the same: carried on, never cleared by nobody answering" "$(asked '^try clear') $(asked '^try adopt') $(asked 'reboot')" "0 0 0"
  date +%s > "$var/try.over"; TRYJ='{"present": true, "here": true}' USED=1 early
  is "Start over, asked on the phone: the try is cleared, and it restarts as flashed" "$(asked '^try clear$') $(asked 'systemctl --no-block reboot') $([ -f "$var/try.over" ] && echo kept || echo gone)" "1 1 gone"
  TRYJ='{"present": true, "here": true, "disk": "sda"}' ROOTDEV=overlay early
  is "started on a try, / is an overlay: the stick is the disk the try names" "$(asked '^boot-next stick sda$') $(asked '^boot-next gone$')" "1 0"
  ask; USED=1 early
  is "a drive with something on it, asked for by its serial: the system moves there" "$(asked '^move sda nvme0n1$')" "1"
  is "...and the request is used up" "$([ -f "$var/move.request" ] && echo kept || echo gone)" "gone"
  ask OTHER-SERIAL; USED=1 early
  is "asked for by a serial that is not this drive's: nothing moves" "$(asked '^move ')" "0"
  ask; USED=1 MOVE_FAILS=1 early
  is "a move that was asked for and failed is said, and the hub carries on from the stick, in a try" "$([ -s "$var/move.failed" ] && echo said) $(asked '^try make$')" "said 1"
  rm -f "$var/move.failed"; MOVED=1 early
  is "a fresh stick beside a hub already on the drive, no keyboard: it restarts into that hub" "$(asked '^boot-next drive nvme0n1$') $(asked 'systemctl --no-block reboot') $(asked '^poweroff') $(asked '^move ')" "1 1 0 0"
  ask; TRAN=nvme ROOTDEV=/dev/nvme0n1p1 early
  is "already on the drive: nothing moves, and a request copied over with it is dropped" "$(asked '^move ') $([ -f "$var/move.request" ] && echo kept || echo gone)" "0 gone"
  printf 'HUB_IMAGE=\n' > "$root/conf"; rm -f "$root/asked"
  PATH="$bin:$PATH" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_VAR="$var" HUB_SYS_BLOCK="$sys" HUB_MOVE_LOG="$root/move-run.log" "$HERE/move-early.sh" >/dev/null 2>&1
  is "anywhere but the x86 image, it does nothing at all" "$(asked '.')" "0"
  rm -rf "$root"
}

# Asked at the keyboard on the first start beside a drive with something on it (design/move-to-drive/, screen-asks: C
# with BootNext). The splash and its keys are startup/say.sh's, stood in for here by a script that answers.
asking_first() {
  group "a start from the stick asks at the keyboard before anything is written, about the drive, a try, or a hub already there"
  local root dir bin sys var; root=$(mktemp -d); dir="$root/opt"; bin="$root/bin"; sys="$root/sys"; var="$root/var"
  mkdir -p "$dir/driver-layer/host" "$dir/startup" "$bin" "$sys/sda" "$var"
  printf '#!/usr/bin/env bash\necho "move $*" >> "%s/asked"\n[ -z "${MOVE_FAILS:-}" ]\n' "$root" > "$dir/driver-layer/host/move-to-drive.sh"
  printf '#!/usr/bin/env bash\necho "say $*" >> "%s/asked"\n[ "$1" = ask ] && { [ "$2" = failed ] && echo "${AGAIN:-}" || echo "${ANSWER:-}"; }\nexit 0\n' "$root" > "$dir/startup/say.sh"
  printf '#!/usr/bin/env bash\necho "try $*" >> "%s/asked"\n[ "$1" = status ] && { [ -n "${TRYJ:-}" ] && echo "$TRYJ" || echo "{}"; }\nexit 0\n' "$root" > "$dir/driver-layer/host/try.sh"
  printf '#!/usr/bin/env bash\necho "describe $*" >> "%s/asked"\necho "{\\"name\\": \\"$2\\"}"\n' "$root" > "$dir/driver-layer/host/drive.sh"
  printf '#!/usr/bin/env bash\necho "boot-next $*" >> "%s/asked"\n' "$root" > "$dir/driver-layer/host/boot-next.sh"
  printf 'N: Name="Power Button"\nH: Handlers=kbd event0\nB: EV=3\n\n' > "$root/buttons"
  { cat "$root/buttons"; printf 'N: Name="USB Keyboard"\nH: Handlers=sysrq kbd leds event3\nB: EV=120013\n\n'; } > "$root/keyboard"
  cat > "$bin/lsblk" <<'SH'
#!/usr/bin/env bash
case "$*" in
  "-no PKNAME /dev/sda1") echo sda ;;
  "-dno TRAN /dev/sda") echo usb ;;
  "-dno NAME,TRAN,TYPE") printf 'sda usb disk\nnvme0n1 nvme disk\n' ;;
  "-dno SERIAL /dev/nvme0n1") echo " S6P7NS0T " ;;
  "-no NAME /dev/nvme0n1") echo nvme0n1; [ -n "${EMPTY:-}" ] || echo nvme0n1p1 ;;
  "-no LABEL /dev/nvme0n1") echo; [ -n "${MOVED:-}" ] && echo hub-root ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\necho /dev/sda1\n' > "$bin/findmnt"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$bin/wipefs"
  printf '#!/usr/bin/env bash\n[ "$2" = / ]\n' > "$bin/mountpoint"
  for c in mount reboot poweroff systemctl sync; do printf '#!/usr/bin/env bash\necho "%s $*" >> "%s/asked"\n' "$c" "$root" > "$bin/$c"; done
  chmod +x "$dir/driver-layer/host/"*.sh "$dir/startup/say.sh" "$bin"/*
  early() {
    rm -f "$root/asked"; printf 'HUB_IMAGE=x86\n' > "$root/conf"; echo 0 > "$sys/sda/removable"
    PATH="$bin:$PATH" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_VAR="$var" HUB_SYS_BLOCK="$sys" HUB_INPUT="$root/${INPUT:-keyboard}" \
      HUB_KEYBOARD_WAIT=0 HUB_SAY_HOLD=0 HUB_MOVE_LOG="$root/move-run.log" "$HERE/move-early.sh" >/dev/null 2>&1
  }
  asked() { if [ -f "$root/asked" ]; then grep -c -- "$1" "$root/asked" || true; else echo 0; fi; }
  told() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$var/drive.screen" "$1" 2>/dev/null || echo none; }
  fresh() { rm -f "$var/drive.screen" "$var/firstboot.done" "$var/move.failed"; }

  ANSWER=erase early
  is "a keyboard and a drive with something on it: asked, about that drive, before anything else" "$(asked '^describe describe nvme0n1$') $(asked '^say ask drive TE ')" "1 1"
  is "erase typed: the system moves there" "$(asked '^move sda nvme0n1$') $(asked 'systemctl --no-block reboot')" "1 1"
  is "...the answer is kept, with the drive's serial, so the phone never asks it" "$(told answer) $(told serial)" "erase S6P7NS0T"
  is "...and the stick's start-next entry goes once it has moved" "$(asked '^boot-next gone$') $(asked '^boot-next stick')" "1 0"
  is "...and the restart is the new hub on the drive, even with the stick left in" "$(asked '^boot-next drive nvme0n1$')" "1"
  fresh; ANSWER=erase MOVE_FAILS=1 early
  is "erase typed and the copy failed: said, and it carries on in a try, coming back to the stick after a restart" "$([ -s "$var/move.failed" ] && echo said) $(asked '^try make$') $(asked '^boot-next stick sda$')" "said 1 1"
  is "...the screen says the move failed, never that a try was picked, and asks whoever typed erase" "$(asked '^say step failed$') $(asked '^say step trying$') $(asked '^say ask failed AC ')" "1 0 1"
  is "...and what the copy said is kept with the try" "$([ -f "$var/move.log" ] && echo kept)" "kept"
  fresh; rm -f "$var/move.request"; ANSWER=erase MOVE_FAILS=1 AGAIN=again early
  is "Try again: the drive is asked for again, kept in a new try, and it restarts to copy afresh" "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["disk"])' "$var/move.request" 2>/dev/null) $(asked '^try make$') $(asked 'systemctl --no-block reboot') $(asked '^say step failed$')" "nvme0n1 1 1 0"
  rm -f "$var/move.request"
  fresh; ANSWER=try early
  is "Try picked: the drive is kept, nothing moves, a try is made, and the screen says so" "$(asked '^move ') $(told answer) $(asked '^try make$') $(asked '^say step trying$')" "0 keep 1 1"
  is "...and it restarts onto the try, coming back to the stick" "$(asked 'systemctl --no-block reboot') $(asked '^boot-next stick sda$')" "1 1"
  fresh; ANSWER="" early
  is "nobody answered in time: nothing moves, a try is made, and the phone will ask" "$(asked '^move ') $(told answer) $(asked '^try make$') $(asked '^say step unasked$')" "0 none 1 1"
  fresh; INPUT=buttons ANSWER=erase early
  is "no keyboard, only a power button: never asked, and the screen says the phone will" "$(asked '^say ask') $(asked '^move ') $(asked '^say step unasked$')" "0 0 1"
  fresh; EMPTY=1 ANSWER=try early
  is "an empty drive: moved onto without a question" "$(asked '^say ask') $(asked '^move sda nvme0n1$')" "0 1"
  fresh; TRYJ='{"present": true, "here": true}' ANSWER=carry early
  is "a try made here: asked about it, with the drive beside it, and carried on" "$(asked '^say ask here CDS ') $(asked '^move ') $(asked '^try ') $(asked 'reboot')" "1 0 1 0"
  TRYJ='{"present": true, "here": true}' ANSWER=move early
  is "...put on the drive: it moves, the try with it" "$(asked '^move sda nvme0n1$')" "1"
  TRYJ='{"present": true, "here": true}' ANSWER=over early
  is "...start over: the try is cleared and it restarts" "$(asked '^try clear$') $(asked '^say step clearing$') $(asked 'systemctl --no-block reboot') $(asked '^move ')" "1 1 1 0"
  TRYJ='{"present": true, "here": false}' ANSWER=bring early
  is "a try from another computer, brought here: it's this computer's from now on" "$(asked '^say ask away NB ') $(asked '^try adopt$') $(asked 'reboot')" "1 1 0"
  TRYJ='{"present": true, "here": false}' ANSWER=new early
  is "...or a new hub here: the try is cleared first" "$(asked '^try clear$') $(asked 'systemctl --no-block reboot')" "1 1"
  MOVED=1 ANSWER="" early
  is "a hub already on the drive, nobody answered: it restarts into that hub" "$(asked '^say ask hub HTR ') $(asked '^boot-next drive nvme0n1$') $(asked '^say step todrive$')" "1 1 1"
  MOVED=1 ANSWER=try early
  is "...Try picked: a try from the stick, and the drive's hub is left alone" "$(asked '^try make$') $(asked '^move ') $(asked '^boot-next drive')" "1 0 0"
  MOVED=1 ANSWER=erase early
  is "...replaced: erase typed, and the stick's hub goes onto the drive" "$(asked '^move sda nvme0n1$')" "1"
  rm -rf "$root"
}

# BootNext, never BootOrder: a hub on its stick asks the firmware for the stick on the next start, once, and the system
# on the drive keeps its place in the list. The firmware is a JSON file a fake efibootmgr reads and writes.
starting_next() {
  group "a hub on its stick comes back to the stick after a restart, without touching the firmware's own order"
  local root bin efi; root=$(mktemp -d); bin="$root/bin"; efi="$root/efi"
  mkdir -p "$bin" "$efi"
  STICK=aaaaaaaa-1111-2222-3333-444444444444
  cat > "$bin/lsblk" <<SH
#!/usr/bin/env bash
[ "\$*" = "-lno PARTN,PARTUUID,PARTTYPE /dev/nvme0n1" ] && { echo "1 \${DRIVE_UUID:-cccccccc-0000-0000-0000-000000000000} C12A7328-F81F-11D2-BA4B-00A0C93EC93B"; exit 0; }
[ "\$*" = "-lno PARTN,PARTUUID,PARTTYPE /dev/sda" ] || exit 0
[ -n "\${NO_ESP:-}" ] || echo "15 \${STICK_UUID:-$STICK} C12A7328-F81F-11D2-BA4B-00A0C93EC93B"
echo "1 bbbbbbbb-0000-0000-0000-000000000000 0fc63daf-8483-4772-8e79-3d69d8477de4"
SH
  cat > "$bin/efibootmgr" <<'SH'
#!/usr/bin/env bash
exec python3 - "$FIRMWARE" "$@" <<'PY'
import json, os, sys
path, args = sys.argv[1], sys.argv[2:]
fw = json.load(open(path))
e = fw["entries"]
def opt(f):
    return args[args.index(f) + 1] if f in args else None
if "-v" in args:
    print("BootOrder: " + ",".join(fw["order"]))
    if fw.get("next"): print("BootNext: " + fw["next"])
    for n, (label, path_) in sorted(e.items()): print(f"Boot{n}* {label}	{path_}")
elif "--create-only" in args or "-c" in args:
    n = f"{max([int(k, 16) for k in e] or [0]) + 1:04X}"
    uuid = os.environ.get("DRIVE_UUID") if opt("-d") == "/dev/nvme0n1" else (os.environ.get("STICK_UUID") or fw["uuid"])
    e[n] = [opt("-L"), f"HD({opt('-p')},GPT,{uuid},0x800,0x32000)/File({opt('-l')})"]
    if "--create-only" not in args: fw["order"].insert(0, n)
    fw.setdefault("made", []).append(n)
elif "-B" in args:
    n = opt("-b"); e.pop(n, None); fw["order"] = [o for o in fw["order"] if o != n]
elif "-n" in args:
    fw["next"] = opt("-n")
json.dump(fw, open(path, "w"))
PY
SH
  chmod +x "$bin"/*
  firmware() { printf '{"uuid": "%s", "order": ["0001", "0002"], "entries": {"0001": ["ubuntu", "HD(1,GPT,cccccccc-0000-0000-0000-000000000000,0x800,0x100000)/File(\\\\EFI\\\\ubuntu\\\\shimx64.efi)"], "0002": ["UEFI: USB stick", "PciRoot(0x0)/USB(0x14,0x0)"]}}' "${STICK_UUID:-$STICK}" > "$root/fw.json"; }
  next() { PATH="$bin:$PATH" FIRMWARE="$root/fw.json" HUB_EFI="$efi" STICK_UUID="${STICK_UUID:-$STICK}" "$HERE/boot-next.sh" "$@" >/dev/null 2>&1; }
  fw() { python3 -c 'import json,sys
fw=json.load(open(sys.argv[1])); k=sys.argv[2]
if k == "ours": print(",".join(n for n,(l,_) in sorted(fw["entries"].items()) if l == "Elyir hub (USB stick)") or "none")
elif k == "made": print(len(fw.get("made", [])))
elif k == "path": print([p for l,p in fw["entries"].values() if l == "Elyir hub (USB stick)"][0])
else: print(",".join(fw[k]) if isinstance(fw.get(k), list) else fw.get(k) or "none")' "$root/fw.json" "$1"; }

  firmware; next stick sda
  is "on the stick: an entry for it, made outside the boot order" "$(fw ours) $(fw order)" "0003 0001,0002"
  is "...starting the stick's own loader from its EFI partition" "$(fw path)" "HD(15,GPT,$STICK,0x800,0x32000)/File(\\EFI\\BOOT\\BOOTX64.EFI)"
  is "...and asked for once, on the next start" "$(fw next)" "0003"
  python3 -c 'import json,sys; fw=json.load(open(sys.argv[1])); fw["next"]=None; json.dump(fw,open(sys.argv[1],"w"))' "$root/fw.json"
  next stick sda
  is "the next start from the stick: the same entry, asked for again, and no second one" "$(fw ours) $(fw next) $(fw made)" "0003 0003 1"
  STICK_UUID=dddddddd-1111-2222-3333-444444444444 next stick sda
  is "a different stick: the old one's entry goes, and this one gets its own" "$(fw ours) $(fw made) $(fw path | grep -c dddddddd)" "0003 2 1"
  is "...and the boot order is still the firmware's own" "$(fw order)" "0001,0002"
  next gone
  is "on the drive: the stick's entry goes, and nothing else" "$(fw ours) $(python3 -c 'import json,sys; print(",".join(sorted(json.load(open(sys.argv[1]))["entries"])))' "$root/fw.json") $(fw order)" "none 0001,0002 0001,0002"
  firmware; next drive nvme0n1
  is "the hub on the drive, asked for next: its own entry, once, and nothing made or reordered" "$(fw next) $(fw made) $(fw order)" "0001 0 0001,0002"
  firmware; DRIVE_UUID=eeeeeeee-0000-0000-0000-000000000000 next drive nvme0n1
  is "...a drive the firmware has no entry for: one made outside the order, and asked for once" "$(fw next) $(fw made) $(fw order)" "0003 1 0001,0002"
  firmware; NO_ESP=1 next stick sda
  is "a stick with no EFI partition: nothing is made or asked for" "$(fw ours) $(fw next)" "none none"
  firmware; rmdir "$efi"; next stick sda
  is "a computer that didn't start with EFI: nothing at all" "$(fw ours) $(fw next)" "none none"
  rm -rf "$root"
}

# What the hub runs from, and the drive beside it, described for the screen; and a request to move checked
# again on the host before anything restarts.
describing() {
  group "the drive is described in a household's words, and a request to erase it is checked again before anything happens"
  local root dir bin sys var; root=$(mktemp -d); dir="$root/opt"; bin="$root/bin"; sys="$root/sys"; var="$root/var"
  mkdir -p "$dir/driver-layer/brain-data" "$bin" "$sys/sda" "$var"
  cat > "$bin/lsblk" <<'SH'
#!/usr/bin/env bash
case "$*" in
  "-no PKNAME /dev/sda1") echo sda ;;
  "-no PKNAME /dev/nvme0n1p1") echo nvme0n1 ;;
  "-dno TRAN /dev/sda") echo "${TRAN:-usb}" ;;
  "-dno NAME,TRAN,TYPE") printf 'sda %s disk\nnvme0n1 nvme disk\n' "${TRAN:-usb}" ;;
  "-dno SERIAL /dev/nvme0n1") echo " S6P7NS0T " ;;
  "-dno MODEL /dev/nvme0n1") echo "Samsung SSD 980 500GB" ;;
  "-bdno SIZE /dev/nvme0n1") echo 500107862016 ;;
  "-no NAME /dev/nvme0n1") printf 'nvme0n1\nnvme0n1p1\nnvme0n1p2\n' ;;
  "-lno NAME /dev/nvme0n1") printf 'nvme0n1\nnvme0n1p1\nnvme0n1p2\n' ;;
  "-no FSTYPE /dev/nvme0n1p1") echo vfat ;;
  "-no FSTYPE /dev/nvme0n1p2") echo ext4 ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\necho "${ROOTDEV:-/dev/sda1}"\n' > "$bin/findmnt"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$bin/wipefs"
  cat > "$bin/mount" <<'SH'
#!/usr/bin/env bash
echo "mount $*" >> "$FAKES/asked"
[ "$3" = /dev/nvme0n1p2 ] && { mkdir -p "$4/etc" "$4/var/log"; printf 'NAME="Ubuntu"\nVERSION_ID="24.04"\nPRETTY_NAME="$(touch /tmp/should-not-run)Ubuntu 24.04.2 LTS"\n' > "$4/etc/os-release"; }
exit 0
SH
  printf '#!/usr/bin/env bash\nrm -rf "${1:?}"/*\n' > "$bin/umount"
  printf '#!/usr/bin/env bash\nprintf "Used\\n65498251264\\n"\n' > "$bin/df"
  printf '#!/usr/bin/env bash\necho 1792400000\n' > "$bin/stat"
  for c in reboot systemctl; do printf '#!/usr/bin/env bash\necho "%s $*" >> "$FAKES/asked"\n' "$c" > "$bin/$c"; done
  chmod +x "$bin"/*
  look() { rm -f "$root/asked"; echo 0 > "$sys/sda/removable"; printf 'HUB_IMAGE=%s\n' "${IMAGE-x86}" > "$root/conf"
    PATH="$bin:$PATH" FAKES="$root" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_VAR="$var" HUB_SYS_BLOCK="$sys" HUB_PEEK="$root/peek" "$HERE/drive.sh" >/dev/null 2>&1; }
  ask() { printf '{"do": "%s", "disk": "%s", "serial": "%s"}' "${3:-move}" "$1" "$2" > "$dir/driver-layer/brain-data/drive.request"; look; }
  field() { python3 -c 'import json,sys
v=json.load(open(sys.argv[1]))
for k in sys.argv[2].split("."): v = v[int(k)] if isinstance(v, list) else (v or {}).get(k)
print("" if v is None else v)' "$dir/driver-layer/brain-data/drive.json" "$1"; }
  asked() { if [ -f "$root/asked" ]; then grep -c -- "$1" "$root/asked" || true; else echo 0; fi; }

  look
  is "running from the stick, and says so" "$(field from)" "stick"
  is "the drive by its own name and size" "$(field drives.0.model) $(field drives.0.bytes)" "Samsung SSD 980 500GB 500107862016"
  is "...the system on it, by its own name, read and never run" "$(field drives.0.system) $([ -f /tmp/should-not-run ] && echo ran || echo read)" "Ubuntu 24.04 read"
  is "...how much is stored, and when it was last written" "$(field drives.0.used) $(field drives.0.last)" "65498251264 1792400000"
  is "...looked at read-only, without replaying its journal" "$(asked 'mount -o ro,noload /dev/nvme0n1p2')" "1"
  is "...and not empty" "$(field drives.0.empty)" "False"

  ask nvme0n1 S6P7NS0T
  is "a move asked for by the drive and its serial: written down for the start of the next boot" "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["disk"])' "$var/move.request")" "nvme0n1"
  is "...and the hub restarts to do it" "$(asked 'systemctl --no-block reboot')" "1"
  rm -f "$var/move.request"
  ask nvme0n1 SOMETHING-ELSE
  is "a serial that is not this drive's is refused, in words" "$(field asked.refused)" "That isn't the drive the screen showed. Look again."
  is "...and nothing is written or restarted" "$([ -f "$var/move.request" ] && echo written || echo nothing) $(asked reboot)" "nothing 0"
  ask sda S6P7NS0T
  is "the disk it is running from is never a drive to move onto" "$(field asked.refused)" "That drive isn't in this computer."
  TRAN=nvme ROOTDEV=/dev/nvme0n1p1 ask nvme0n1 S6P7NS0T
  is "already on its own drive: refused" "$(field asked.refused)" "This hub is already on its own drive."
  IMAGE="" ask nvme0n1 S6P7NS0T
  is "a hub not installed from the stick image: refused" "$(field asked.refused)" "This hub wasn't installed from a USB stick."
  ask nvme0n1 S6P7NS0T wipe
  is "a request for anything but a move is not a request" "$(field asked.refused)" "not a thing this hub knows how to do"
  rm -rf "$root"
}

# The move itself. Partitions, filesystems and their ids are a table the fakes read and write; mount copies a
# prepared system in and umount copies it out again, so what the move did to the copy's own files can be read.
moving() {
  group "the move gives the copy its own identity, and every file that names one follows"
  local root bin; root=$(mktemp -d); bin="$root/bin"; mkdir -p "$bin"
  system() {
    rm -rf "${root:?}/system"; mkdir -p "$root/system/etc" "$root/system/boot/grub" "$root/system/boot/efi/EFI/ubuntu" "$root/system/boot/efi/EFI/BOOT"
    printf 'LABEL=cloudimg-rootfs / ext4 discard 0 1\nLABEL=BOOT /boot ext4 defaults 0 2\nLABEL=UEFI /boot/efi vfat umask=0077 0 1\n' > "$root/system/etc/fstab"
    printf 'search --no-floppy --fs-uuid --set=root bbbb-boot\nlinux /vmlinuz root=PARTUUID=pppp-root ro\n' > "$root/system/boot/grub/grub.cfg"
    printf 'search.fs_uuid bbbb-boot root hd0,gpt16\n' > "$root/system/boot/efi/EFI/ubuntu/grub.cfg"
    cp "$root/system/boot/efi/EFI/ubuntu/grub.cfg" "$root/system/boot/efi/EFI/BOOT/grub.cfg"
    echo stick-made-this > "$root/system/etc/machine-id"
    echo stick > "$root/system/etc/home-hub-stick"
  }
  table() {
    cat > "$root/table" <<'T'
/dev/sda1 PARTUUID pppp-root
/dev/sda2 PARTUUID pppp-try
/dev/sda15 PARTUUID pppp-efi
/dev/sda16 PARTUUID pppp-boot
/dev/nvme0n1p1 LABEL cloudimg-rootfs
/dev/nvme0n1p1 UUID rrrr-root
/dev/nvme0n1p15 LABEL UEFI
/dev/nvme0n1p16 LABEL BOOT
/dev/nvme0n1p16 UUID bbbb-boot
T
    local try=""; [ -n "${1:-}" ] && try=', {"node": "/dev/nvme0n1p2", "start": 6100992, "size": 20000000, "name": "hub-try"}'
    printf '{"partitiontable": {"sectorsize": 512, "partitions": [{"node": "/dev/nvme0n1p1", "start": 2099200, "size": 4000000}%s, {"node": "/dev/nvme0n1p15", "start": 10240, "size": 217088}, {"node": "/dev/nvme0n1p16", "start": 227328, "size": 1869825}]}}\n' "$try" > "$root/parts.json"
  }
  cat > "$bin/sfdisk" <<'SH'
#!/usr/bin/env bash
echo "sfdisk $*" >> "$FAKES/asked"
case "$1" in
  -J) cat "$FAKES/parts.json" ;;
  -q) [ "$2" = --delete ] && python3 -c 'import json,sys
t=json.load(open(sys.argv[1])); p=t["partitiontable"]
p["partitions"]=[x for x in p["partitions"] if not x["node"].endswith("p"+sys.argv[2])]
json.dump(t,open(sys.argv[1],"w"))' "$FAKES/parts.json" "$4" ;;
esac
exit 0
SH
  cat > "$bin/blkid" <<'SH'
#!/usr/bin/env bash
awk -v d="$5" -v k="$4" '$1==d && $2==k {v=$3} END {print v}' "$FAKES/table"
SH
  cat > "$bin/tune2fs" <<'SH'
#!/usr/bin/env bash
echo "tune2fs $*" >> "$FAKES/asked"; d="$3"; grep -v "^$d UUID " "$FAKES/table" > "$FAKES/t"; echo "$d UUID new-${d##*/}" >> "$FAKES/t"; mv "$FAKES/t" "$FAKES/table"
SH
  cat > "$bin/e2label" <<'SH'
#!/usr/bin/env bash
echo "e2label $*" >> "$FAKES/asked"; grep -v "^$1 LABEL " "$FAKES/table" > "$FAKES/t"; echo "$1 LABEL $2" >> "$FAKES/t"; mv "$FAKES/t" "$FAKES/table"
SH
  printf '#!/usr/bin/env bash\nn=$(( $(cat "$FAKES/n" 2>/dev/null || echo 0) + 1 )); echo $n > "$FAKES/n"; echo "uuid-$n"\n' > "$bin/uuidgen"
  printf '#!/usr/bin/env bash\necho "mount $*" >> "$FAKES/asked"\n[ "$1" = /dev/nvme0n1p1 ] && cp -R "$FAKES/system/." "$2/"\nexit 0\n' > "$bin/mount"
  printf '#!/usr/bin/env bash\n[ "$1" = -R ] && [ -d "$2/etc" ] && { rm -rf "$FAKES/after"; cp -R "$2" "$FAKES/after"; rm -rf "${2:?}"/*; }\nexit 0\n' > "$bin/umount"
  printf '#!/usr/bin/env bash\necho "${SIZE:-512110190592}"\n' > "$bin/blockdev"
  printf '#!/usr/bin/env bash\necho /dev/sda2\n' > "$bin/findmnt"
  # What the try holds, as the bind of / shows it: one file the house wrote.
  printf '#!/usr/bin/env bash\necho "rsync $*" >> "$FAKES/asked"\n[ "${@: -1}" = "$FAKES/M/" ] || exit 0\nmkdir -p "$FAKES/M/etc"; echo house > "$FAKES/M/etc/house"\n' > "$bin/rsync"
  for c in dd fatlabel e2fsck partx udevadm efibootmgr growpart resize2fs; do printf '#!/usr/bin/env bash\necho "%s $*" >> "$FAKES/asked"\n' "$c" > "$bin/$c"; done
  printf '#!/usr/bin/env bash\nmkdir -p "$FAKES/M"; echo "$FAKES/M"\n' > "$bin/mktemp"
  # Nothing mounted from the drive unless a check says so: the machine running these may have a real nvme0n1 in use.
  printf '#!/usr/bin/env bash\n[ -n "${IN_USE:-}" ] && printf "\\n/boot\\n"\nexit 0\n' > "$bin/lsblk"
  chmod +x "$bin"/*
  move() { rm -f "$root/asked"; PATH="$bin:$PATH" FAKES="$root" HUB_TRY_RUN="$root/try" "$HERE/move-to-drive.sh" sda nvme0n1 >"$root/out" 2>&1; }
  asked() { if [ -f "$root/asked" ]; then grep -c -- "$1" "$root/asked" || true; else echo 0; fi; }
  never_the_stick() { grep -E -c '(sfdisk (-q )?--(disk-id|part-uuid|relocate|delete)|tune2fs|e2label|fatlabel|wipefs|growpart|resize2fs|mke2fs).* /dev/sda' "$root/asked"; }

  system; table; move
  is "copies the stick onto the drive, as far as its last partition" "$(asked 'dd if=/dev/sda of=/dev/nvme0n1 bs=4M count=3122790400 iflag=count_bytes conv=fsync status=none')" "1"
  is "...and never writes the stick" "$(never_the_stick)" "0"
  is "the copy gets its own partition ids" "$(asked 'sfdisk --part-uuid /dev/nvme0n1 ')" "3"
  is "...its own filesystem ids" "$(asked 'tune2fs -U random /dev/nvme0n1p')" "2"
  is "...and its own labels" "$(asked 'e2label /dev/nvme0n1p1 hub-root') $(asked 'e2label /dev/nvme0n1p16 hub-boot') $(asked 'fatlabel /dev/nvme0n1p15 HUB-EFI')" "1 1 1"
  is "its fstab finds its own filesystems, not the stick's" "$(cut -d' ' -f1 "$root/after/etc/fstab" | tr '\n' ' ')" "LABEL=hub-root LABEL=hub-boot LABEL=HUB-EFI "
  is "...and so does its boot menu" "$(cat "$root/after/boot/grub/grub.cfg" | tr '\n' ' ')" "search --no-floppy --fs-uuid --set=root new-nvme0n1p16 linux /vmlinuz root=PARTUUID=uuid-2 ro "
  is "...on every copy of it, the removable-media one included" "$(cat "$root/after/boot/efi/EFI/ubuntu/grub.cfg" "$root/after/boot/efi/EFI/BOOT/grub.cfg" | sort -u)" "search.fs_uuid new-nvme0n1p16 root hd0,gpt16"
  is "it makes its own machine id, rather than the one the stick made" "$(wc -c < "$root/after/etc/machine-id" | tr -d ' ')" "0"
  is "...and never starts on the stick's overlay: the stick's mark is gone" "$([ -e "$root/after/etc/home-hub-stick" ] && echo kept || echo gone)" "gone"
  is "a fresh stick brings no try along" "$(asked '^rsync ') $(asked '^growpart ')" "0 0"
  SIZE=1000 move
  is "a drive too small for the system is refused before anything is written" "$(asked '^dd ')" "0"
  IN_USE=1 move
  is "a drive with a filesystem in use is refused before anything is written" "$(asked '^dd ') $(grep -c 'in use (/boot )' "$root/out")" "0 1"

  # Running on the stick's try: the try's partition is listed after the system on the stick, and is not copied as one.
  mkdir -p "$root/try/part/docker"; echo try > "$root/try/state"; date +%s > "$root/try/part/made"
  system; table try; move
  is "on a try: the system is copied only as far as its own last partition, not the try's" "$(asked 'dd if=/dev/sda of=/dev/nvme0n1 bs=4M count=3122790400 ')" "1"
  is "...the copy's table drops the try's partition, whose bytes never came" "$(asked 'sfdisk -q --delete /dev/nvme0n1 2') $(asked 'sfdisk --part-uuid /dev/nvme0n1 ')" "1 3"
  is "...the copy fills the drive before the try arrives" "$(asked 'growpart /dev/nvme0n1 1') $(asked 'resize2fs /dev/nvme0n1p1')" "1 1"
  is "...the system as the try sees it lands on the copy, deletions included" "$(asked "rsync -aHAX --numeric-ids --delete --exclude=/etc/home-hub-stick $root/M/ $root/M/") $(cat "$root/after/etc/house")" "1 house"
  is "...and so does Docker's own data, from the try's partition" "$(asked "rsync -aHAX --numeric-ids --delete $root/try/part/docker/ $root/M/var/lib/docker/")" "1"
  is "...keeping the house's machine id" "$(cat "$root/after/etc/machine-id")" "stick-made-this"
  is "...and without the stick's mark" "$([ -e "$root/after/etc/home-hub-stick" ] && echo kept || echo gone)" "gone"
  is "...the drive knows which try to empty on the stick if it is still plugged in" "$(cat "$root/after/var/lib/home-hub/try.clear")" "pppp-try"
  is "...and the try on the stick is emptied: no house is left on it" "$([ -e "$root/try/part/made" ] && echo made || echo gone) $([ -e "$root/try/part/clear" ] && echo marked)" "gone marked"
  is "...still never writing the stick's system" "$(never_the_stick)" "0"
  rm -rf "${root:?}"
}

# The one try a USB stick holds (design/move-to-drive/, stick-try). /run/home-hub-try is a directory here, as the
# initramfs leaves it; the stick's table is JSON the fake sfdisk prints, with the try's partition once appended.
trying() {
  group "the stick holds one try, made from a start, bound to its computer, and emptied without touching the system"
  local root bin run; root=$(mktemp -d); bin="$root/bin"; run="$root/run"; mkdir -p "$bin" "$root/dmi"
  cat > "$bin/sfdisk" <<'SH'
#!/usr/bin/env bash
echo "sfdisk $*" >> "$FAKES/asked"
case "$*" in
  "-J /dev/sda")
    t=""; [ -f "$FAKES/appended" ] && t=', {"node": "/dev/sda2", "start": 18876416, "size": 12000000, "name": "hub-try"}'
    echo "{\"partitiontable\": {\"sectorsize\": 512, \"partitions\": [{\"node\": \"/dev/sda1\", \"start\": 2099200, \"size\": 16777183}$t, {\"node\": \"/dev/sda15\", \"start\": 10240, \"size\": 217088}]}}" ;;
  *--append*) cat > "$FAKES/append-input"; touch "$FAKES/appended" ;;
esac
exit 0
SH
  cat > "$bin/lsblk" <<'SH'
#!/usr/bin/env bash
case "$*" in
  "-dno NAME,TRAN,TYPE") printf 'sda usb disk\nnvme0n1 nvme disk\n' ;;
  "-dno SERIAL /dev/nvme0n1") echo " ${SERIAL:-S6P7NS0T} " ;;
  "-no NAME /dev/sda2") [ -f "$FAKES/appended" ] && echo sda2 || exit 32 ;;
  "-lnpo NAME,PARTUUID") printf '/dev/sda\n/dev/sdb2 %s\n' "${STICK_UUID:-pppp-try}" ;;
  "-no PARTLABEL /dev/sdb2") echo hub-try ;;
  "-no MOUNTPOINT /dev/sdb2") echo "${IN_USE:-}" ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\necho "${STICK_BYTES:-16008609792}"\n' > "$bin/blockdev"
  printf '#!/usr/bin/env bash\n[ -f "$FAKES/mounted" ]\n' > "$bin/mountpoint"
  cat > "$bin/mount" <<'SH'
#!/usr/bin/env bash
echo "mount $*" >> "$FAKES/asked"
case "$*" in
  *"ro,noload /dev/sdb2 "*) if [ -n "${MARKED:-}" ]; then touch "${@: -1}/clear"; else touch "${@: -1}/made"; fi ;;
  *) touch "$FAKES/mounted" ;;
esac
exit 0
SH
  printf '#!/usr/bin/env bash\necho "umount $*" >> "$FAKES/asked"\nrm -f "$FAKES/mounted" "$1/clear" "$1/made"\n' > "$bin/umount"
  for c in mke2fs partx udevadm; do printf '#!/usr/bin/env bash\necho "%s $*" >> "$FAKES/asked"\n' "$c" > "$bin/$c"; done
  chmod +x "$bin"/*
  t() { PATH="$bin:$PATH" FAKES="$root" HUB_TRY_RUN="$run" HUB_DMI="$root/dmi" HUB_VAR="$root/var" "$HERE/try.sh" "$@" 2>"$root/err"; }
  field() { t status | python3 -c 'import json,sys; v=json.load(sys.stdin)[sys.argv[1]]; print(json.dumps(v))' "$1"; }
  asked() { if [ -f "$root/asked" ]; then grep -c -- "$1" "$root/asked" || true; else echo 0; fi; }
  boot() {   # fresh or try, as try-root.sh leaves it
    rm -rf "${run:?}" "$root/asked" "$root/mounted"; mkdir -p "$run/fresh/upper/var/lib/home-hub" "$run/fresh/docker" "$run/fresh/containerd"
    echo sda > "$run/disk"; echo "$1" > "$run/state"
  }
  echo 4C4C4544-0042-3510-8051-B4C04F4A4E32 > "$root/dmi/product_uuid"

  is "a start from a drive: not the stick" "$(t status)" '{"stick": false, "active": false, "present": false, "here": false, "made": null, "last": null, "disk": null}'
  t make; is "...and there is no try to make there, said on stderr" "$? $(grep -c '^\[home-hub\]' "$root/err")" "1 1"

  boot fresh; echo keep > "$run/fresh/upper/var/lib/home-hub/drive.screen"; echo layer > "$run/fresh/docker/layer"
  is "a fresh stick: on the stick, on memory, with no try, and names its disk" "$(t status)" '{"stick": true, "active": false, "present": false, "here": false, "made": null, "last": null, "disk": "sda"}'
  STICK_BYTES=6000000000 t make
  is "a stick with too little room after the system: no try, and its table is untouched" "$? $(asked -- '--append') $(asked -- '--relocate')" "1 0 0"
  t make; local rc=$?
  is "make: a partition in the free space after the system, aligned, and named hub-try" "$rc $(cat "$root/append-input")" "0 start=18876416, type=0FC63DAF-8483-4772-8E79-3D69D8477DE4, name=hub-try"
  is "...the stick's backup table moved to its end first, and the kernel told of the one new partition" "$(asked 'sfdisk -q --no-reread --no-tell-kernel --relocate gpt-bak-std /dev/sda') $(asked 'partx -a --nr 2 /dev/sda')" "1 1"
  is "...given its own filesystem, and nothing else on the stick is written" "$(asked 'mke2fs -q -F -t ext4 -L hub-try /dev/sda2') $(grep -c '/dev/sda1' "$root/asked")" "1 0"
  is "...what this start wrote is the try's first contents, Docker's included" "$(cat "$run/part/upper/var/lib/home-hub/drive.screen") $(cat "$run/part/docker/layer")" "keep layer"
  is "...bound to this computer" "$(cat "$run/part/product") $(cat "$run/part/drives")" "4c4c4544-0042-3510-8051-b4c04f4a4e32 S6P7NS0T"
  is "...and present, to be used from the next start" "$(field present) $(field active) $(field here) $([ "$(field made)" -gt 0 ] && echo dated)" "true false true dated"
  t make; is "a second make before the restart is refused" "$?" "1"

  echo try > "$run/state"; rm -f "$root/asked"
  is "started on the try: active, present and here" "$(field active) $(field present) $(field here)" "true true true"
  t make; is "...making another is refused" "$?" "1"
  echo 1 > "$run/part/last"; t stamp
  is "stamp: the try was used now" "$([ "$(field last)" -gt 1 ] && echo now)" "now"
  echo 03000200-0400-0500-0006-000700080009 > "$root/dmi/product_uuid"
  is "firmware with no id of its own: the same computer by its drive" "$(field here)" "true"
  is "...and not with another drive in it" "$(SERIAL=OTHER field here)" "false"
  echo 11111111-2222-3333-4444-555555555555 > "$root/dmi/product_uuid"
  is "another computer: not here, whatever drive it has" "$(field here)" "false"
  t adopt; is "adopt: the try is this computer's now" "$? $(field here)" "0 true"
  t clear; rc=$?
  is "clear while running on it: no try any more, emptied as the stick restarts" "$rc $(field present) $([ -e "$run/part/clear" ] && echo marked)" "0 false marked"
  is "...without a filesystem made under the running system" "$(asked 'mke2fs')" "0"
  rm -f "$run/part/last"; t stamp
  is "...and a stamp after that writes nothing" "$([ -e "$run/part/last" ] && echo written || echo nothing)" "nothing"

  boot fresh; touch "$root/appended" "$root/mounted"; mkdir -p "$run/part"; date +%s > "$run/part/made"
  t clear; rc=$?
  is "clear on a try made this start: emptied at once, the partition kept" "$rc $(asked 'umount ') $(asked 'mke2fs -q -F -t ext4 -L hub-try /dev/sda2') $(asked 'mount -o noatime /dev/sda2')" "0 1 1 1"

  rm -rf "${run:?}"; mkdir -p "$root/var"; echo pppp-try > "$root/var/try.clear"; rm -f "$root/asked"
  MARKED=1 t tidy
  is "on the drive a try was moved onto: the try left on the stick is emptied for good" "$(asked 'mke2fs -q -F -t ext4 -L hub-try /dev/sdb2') $([ -f "$root/var/try.clear" ] && echo kept || echo emptied)" "1 emptied"
  echo pppp-try > "$root/var/try.clear"; rm -f "$root/asked"; MARKED=1 IN_USE=/mnt t tidy
  is "...never one that is in use" "$(asked 'mke2fs')" "0"
  t tidy
  is "...nor one that holds a try again, made since" "$(asked 'mke2fs') $([ -f "$root/var/try.clear" ] && echo kept || echo forgotten)" "0 forgotten"
  echo pppp-try > "$root/var/try.clear"; rm -f "$root/asked"; STICK_UUID=other t tidy
  is "...and with the stick gone, nothing, until it comes back" "$(asked 'mke2fs') $([ -f "$root/var/try.clear" ] && echo kept)" "0 kept"
  rm -rf "${root:?}"
}

# The initramfs half (x86-image/try-root.sh), with mount and the disk tools as fakes: what it mounts, and what it never
# does, which is let the stick's own system be written.
stick_root() {
  group "a start from the stick runs on an overlay over the stick's system, never on the system itself"
  local root bin; root=$(mktemp -d); bin="$root/bin"; mkdir -p "$bin" "$root/sys/devices/usb/sda/sda1" "$root/sys/devices/usb/sda/sda15" "$root/sys/devices/usb/sda/sda16" "$root/sys/devices/usb/sda/sda2" "$root/sys/class/block"
  touch "$root/sys/devices/usb/sda/sda1/partition" "$root/sys/devices/usb/sda/sda15/partition" "$root/sys/devices/usb/sda/sda16/partition"
  ln -s ../../devices/usb/sda/sda1 "$root/sys/class/block/sda1"; ln -s ../../devices/usb/sda "$root/sys/class/block/sda"
  cat > "$bin/blkid" <<'SH'
#!/bin/sh
case "$5" in /dev/sda1) echo "${LABEL:-cloudimg-rootfs}" ;; /dev/sda15) echo UEFI ;; /dev/sda16) echo BOOT ;; /dev/sda2) [ -e "$FAKES/sys/devices/usb/sda/sda2/partition" ] && echo hub-try ;; esac
exit 0
SH
  cat > "$bin/mount" <<'SH'
#!/bin/sh
echo "mount $*" >> "$FAKES/asked"
for a in "$@"; do last="$a"; done
case "$*" in
  *" /dev/sda2 "*) [ -n "${TRY_FAILS:-}" ] && exit 32; cp -R "$FAKES/try/." "$last/" 2>/dev/null ;;
  *"-t overlay"*) [ -n "${OVERLAY_FAILS:-}" ] && exit 32 ;;
esac
exit 0
SH
  printf '#!/bin/sh\necho "e2fsck $*" >> "$FAKES/asked"\nexit ${FSCK:-0}\n' > "$bin/e2fsck"
  printf '#!/bin/sh\necho "mke2fs $*" >> "$FAKES/asked"\nrm -rf "${FAKES:?}/try"; mkdir -p "$FAKES/try"\n' > "$bin/mke2fs"
  printf '#!/bin/sh\necho "umount $*" >> "$FAKES/asked"\nfind "${1:?}" -mindepth 1 -delete\n' > "$bin/umount"
  chmod +x "$bin"/*
  start() {
    rm -rf "${root:?}/run" "$root/asked" "$root/rootmnt"; mkdir -p "$root/rootmnt/etc" "$root/run"
    printf 'LABEL=cloudimg-rootfs\t/\text4\tdiscard\t0 1\nLABEL=BOOT\t/boot\text4\tdefaults\t0 2\nLABEL=UEFI\t/boot/efi\tvfat\tumask=0077\t0 1\n' > "$root/rootmnt/etc/fstab"
    [ -n "${UNMARKED:-}" ] || echo stick > "$root/rootmnt/etc/home-hub-stick"
    printf '/dev/sda1 %s ext4 ro 0 0\n' "$root/rootmnt" > "$root/mounts"
    HUB_PATH="$bin:$PATH" FAKES="$root" rootmnt="$root/rootmnt" HUB_TRY_RUN="$root/run/hht" HUB_MOUNTS="$root/mounts" \
      HUB_BLOCK="$root/sys/class/block" sh "$HERE/x86-image/try-root.sh" >/dev/null 2>&1
  }
  asked() { if [ -f "$root/asked" ]; then grep -c -- "$1" "$root/asked" || true; else echo 0; fi; }
  never_rw() { if [ -f "$root/asked" ]; then grep -c -E 'rw.* /dev/sda1|remount,rw' "$root/asked" || true; else echo 0; fi; }

  start; local rc=$?
  is "a fresh stick: the stick's system read-only, set aside, and memory on top" "$rc $(asked "mount -o remount,ro $root/rootmnt") $(asked "mount -o move $root/rootmnt $root/run/hht/lower") $(asked 'mount -t tmpfs')" "0 1 1 1"
  is "...one overlay, named after the stick's system so the root still names its disk" "$(asked "mount -t overlay -o lowerdir=$root/run/hht/lower,upperdir=$root/run/hht/fresh/upper,workdir=$root/run/hht/fresh/work /dev/sda1 $root/rootmnt")" "1"
  is "...Docker's and containerd's layers on a filesystem of their own" "$(asked "mount -o bind $root/run/hht/fresh/docker $root/rootmnt/var/lib/docker") $(asked "mount -o bind $root/run/hht/fresh/containerd $root/rootmnt/var/lib/containerd")" "1 1"
  is "...and says what it started on, for try.sh" "$(cat "$root/run/hht/state") $(cat "$root/run/hht/disk") $(cat "$root/run/hht/system")" "fresh sda /dev/sda1"
  is "the fstab it starts with has no root line, and the stick's boot partitions read-only and unchecked" "$(grep -c 'cloudimg-rootfs' "$root/run/hht/fstab") $(awk '$2 ~ /^\/boot/ {printf "%s %s ", $4, $6}' "$root/run/hht/fstab")" "0 defaults,ro,noload 0 umask=0077,ro 0 "
  is "...named by the stick's own partitions, so a half-moved drive's BOOT and UEFI are never mounted in their place" "$(awk '$2 ~ /^\/boot/ {printf "%s ", $1}' "$root/run/hht/fstab")" "/dev/sda16 /dev/sda15 "
  is "...in place of the stick's own, which is never edited" "$(asked "mount -o bind $root/run/hht/fstab $root/rootmnt/etc/fstab") $(grep -c cloudimg-rootfs "$root/rootmnt/etc/fstab")" "1 1"
  is "...and nothing ever mounts the stick's system writable" "$(never_rw)" "0"

  touch "$root/sys/devices/usb/sda/sda2/partition"; ln -s ../../devices/usb/sda/sda2 "$root/sys/class/block/sda2"
  mkdir -p "$root/try/upper"; date +%s > "$root/try/made"
  start
  is "a stick with a try: checked, opened, and the try is the top layer" "$(asked 'e2fsck -p /dev/sda2') $(asked "upperdir=$root/run/hht/part/upper,workdir=$root/run/hht/part/work") $(asked 'mount -t tmpfs') $(cat "$root/run/hht/state")" "1 1 0 try"
  is "...Docker's layers on the try's own filesystem" "$(asked "mount -o bind $root/run/hht/part/docker $root/rootmnt/var/lib/docker")" "1"
  FSCK=4 start
  is "a try that fails its check: this start runs on memory instead" "$(asked 'mount -t tmpfs') $(cat "$root/run/hht/state") $(never_rw)" "1 fresh 0"
  TRY_FAILS=1 start
  is "a try that won't open: memory too" "$(asked 'mount -t tmpfs') $(cat "$root/run/hht/state") $(never_rw)" "1 fresh 0"
  OVERLAY_FAILS=1 start; rc=$?
  is "...and if not even memory will go over the stick, the start stops rather than run on the stick itself" "$rc $(never_rw)" "3 0"
  touch "$root/try/clear"; rm -f "$root/try/made"
  start
  is "a try emptied (Start over, or put on a drive): made empty before anything reads it, and the start is on memory" "$(asked 'mke2fs -q -F -t ext4 -L hub-try /dev/sda2') $(cat "$root/run/hht/state")" "1 fresh"
  echo half > "$root/try/half-copied"
  start
  is "...and so is one never finished being made" "$(asked 'mke2fs') $(cat "$root/run/hht/state")" "1 fresh"
  LABEL=hub-root start
  is "a drive the stick was copied onto: an ordinary start, nothing mounted" "$(asked 'mount') $([ -d "$root/run/hht" ] && echo made || echo none)" "0 none"
  UNMARKED=1 start
  is "...and so is a root without the stick's mark" "$(asked 'mount')" "0"

  # Before the root is mounted: the initramfs's own check would write the stick's superblock.
  premount() { rm -f "$root/param.conf"; HUB_PATH="$bin:$PATH" FAKES="$root" HUB_DEV="$root/dev" HUB_ROOT_WAIT=3 ROOT="$1" HUB_PARAM_CONF="$root/param.conf" sh "$HERE/x86-image/try-premount.sh"; cat "$root/param.conf" 2>/dev/null; }
  # A real blkid for these: -U finds the stick's system by its UUID, and the label is probed with -p.
  cat > "$bin/blkid" <<'SH'
#!/bin/sh
# A stick found late answers -U only from its third asking.
case "$1" in -U) n=$(( $(cat "$FAKES/asks" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$FAKES/asks"
  [ "$2" = 5913-stick ] && [ "$n" -ge "${LATE:-1}" ] && echo /dev/sda1; exit 0 ;; esac
for a in "$@"; do last="$a"; done
[ "$last" = /dev/sda1 ] && echo "${LABEL:-cloudimg-rootfs}"
exit 0
SH
  printf '#!/bin/sh\necho "blockdev $*" >> "$FAKES/asked"\n' > "$bin/blockdev"; chmod +x "$bin/blockdev"
  rm -f "$root/asked"
  is "the stick's system is never checked before it is mounted" "$(premount /dev/sda1)" "fastboot=y"
  is "...and its device is read-only before anything mounts it" "$(asked 'blockdev --setro /dev/sda1')" "1"
  rm -f "$root/asked"
  is "...when the kernel names it by its UUID, as it does" "$(premount UUID=5913-stick) $(asked 'blockdev --setro /dev/sda1')" "fastboot=y 1"
  is "...and a UUID that is nothing here is left alone" "$(premount UUID=other)" ""
  rm -f "$root/asks"
  is "...waiting for a stick that is found a moment later" "$(LATE=3 premount UUID=5913-stick)" "fastboot=y"
  rm -f "$root/asked"
  is "...a drive copy is checked and written, as before" "$(LABEL=hub-root premount /dev/sda1) $(asked blockdev)" " 0"
  rm -rf "${root:?}"
}

# On the stick, first boot leaves the system as flashed; on a drive it grows it to fill the disk.
growing() {
  group "first boot grows the system on a drive, never on the stick"
  local root dir bin; root=$(mktemp -d); dir="$root/opt"; bin="$root/bin"
  mkdir -p "$dir/startup" "$bin" "$root/sys/nvme0n1/nvme0n1p1"
  echo 1 > "$root/sys/nvme0n1/nvme0n1p1/partition"
  printf '#!/usr/bin/env bash\n' > "$dir/startup/find-hub.sh"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$dir/install.sh"
  for c in hostnamectl apt-get avahi-browse systemctl docker resize2fs; do printf '#!/usr/bin/env bash\nexit 0\n' > "$bin/$c"; done
  printf '#!/usr/bin/env bash\necho "growpart $*" >> "%s/asked"\n' "$root" > "$bin/growpart"
  printf '#!/usr/bin/env bash\necho /dev/nvme0n1p1\n' > "$bin/findmnt"
  printf '#!/usr/bin/env bash\necho nvme0n1\n' > "$bin/lsblk"
  chmod +x "$dir/startup/"*.sh "$dir/install.sh" "$bin"/*
  boot() {
    rm -f "$root/asked" "$root/done"; printf 'HUB_IMAGE=x86\n' > "$root/conf"
    PATH="$bin:$PATH" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_FIRSTBOOT_MARK="$root/done" HUB_DRM="$root/drm" HUB_MODEL="$root/model" \
      HUB_SYS_BLOCK="$root/sys" HUB_TRY_RUN="$root/try" "$HERE/firstboot.sh" >/dev/null 2>&1
  }
  asked() { if [ -f "$root/asked" ]; then grep -c -- "$1" "$root/asked" || true; else echo 0; fi; }
  boot
  is "on a drive: the system grows to fill it" "$(asked 'growpart /dev/nvme0n1 1')" "1"
  mkdir -p "$root/try"; echo try > "$root/try/state"; boot
  is "on the stick, on a try or on memory: never grown" "$(asked 'growpart')" "0"
  rm -rf "${root:?}"
}

tiers() {
  group "what a machine is big enough for"
  local t="$HERE/../host-tier.sh"
  gets() { "$t" which "$@"; }

  is "a 4 GB Pi runs the house and plays music" "$(gets aarch64 4 3900000 none none)" "small music"
  is "an 8 GB Pi is medium, and still no films" "$(gets aarch64 4 7900000 none none)" "medium music"
  # Its render node is the 3D core, not an encoder; an AI board makes it accelerated, never a film player.
  is "a Pi with an AI board records cameras but plays no films" \
     "$(gets aarch64 4 7900000 none hailo)" "accelerated music,cameras"
  is "an 8 GB N100 is Hub Plus without the assistant" \
     "$(gets x86_64 4 7900000 intel none)" "large music,films,cameras"
  is "a 16 GB N100 is everything" "$(gets x86_64 4 16200000 intel none)" "large music,films,cameras,assistant"
  is "an old two-core box with 4 GB is a small hub" "$(gets x86_64 2 3900000 intel none)" "small music"
  is "a mini PC with no encoder plays no films" "$(gets x86_64 4 7900000 none none)" "large music"

  is "a small hub listens with the smallest speech model" "$("$t" hears small)" "tiny.en"
  is "...and a mini PC with the one measured to answer in a second" "$("$t" hears large)" "base.en"

  local d; d="$(mktemp -d)"
  cp "$t" "$d/"; echo "HOST_PINNED=1" > "$d/.env"; echo "HOST_TIER=small" >> "$d/.env"
  "$d/host-tier.sh" >/dev/null 2>&1
  is "a pinned hub keeps what somebody wrote" "$(grep -c '^HOST_' "$d/.env")" "2"
  printf 'HOST_PINNED=1\nHOST_CAN=music,films\nCOMPOSE_PROFILES=zigbee,voice\n' > "$d/.env"
  "$d/host-tier.sh" >/dev/null 2>&1
  is "music runs where the house can play it, beside the radios and the voice" "$(grep '^COMPOSE_PROFILES=' "$d/.env")" "COMPOSE_PROFILES=zigbee,voice,music"
  "$d/host-tier.sh" >/dev/null 2>&1
  is "...once, however often it is measured" "$(grep '^COMPOSE_PROFILES=' "$d/.env")" "COMPOSE_PROFILES=zigbee,voice,music"
  printf 'HOST_PINNED=1\nHOST_CAN=films\nCOMPOSE_PROFILES=music\n' > "$d/.env"
  "$d/host-tier.sh" >/dev/null 2>&1
  is "...and stops where it cannot, leaving none rather than nothing" "$(grep '^COMPOSE_PROFILES=' "$d/.env")" "COMPOSE_PROFILES=none"
  printf 'HOST_PINNED=1\nHOST_CAN=music,films,cameras\nCOMPOSE_PROFILES=zigbee\n' > "$d/.env"
  "$d/host-tier.sh" >/dev/null 2>&1
  is "a hub that can record records nothing until it has somewhere to keep it" "$(grep '^COMPOSE_PROFILES=' "$d/.env")" "COMPOSE_PROFILES=zigbee,music"
  printf 'HOST_PINNED=1\nHOST_CAN=music,films,cameras\nHUB_RECORDINGS=/mnt/recordings\nCOMPOSE_PROFILES=zigbee,music\n' > "$d/.env"
  "$d/host-tier.sh" >/dev/null 2>&1
  is "...and records once it has" "$(grep '^COMPOSE_PROFILES=' "$d/.env")" "COMPOSE_PROFILES=zigbee,music,cameras"
  sed -i.bak '/^HUB_RECORDINGS=/d' "$d/.env"; "$d/host-tier.sh" >/dev/null 2>&1
  is "...and stops when the drive is taken away" "$(grep '^COMPOSE_PROFILES=' "$d/.env")" "COMPOSE_PROFILES=zigbee,music"
  rm -rf "$d"
}


# What This screen can change about the unit it is on (design/this-screen/, A). role.sh hands the change to
# first boot, so first boot is a stub here that writes down what the conf said when it ran; find-hub.sh
# answers with $FOUND or nothing. The helper is run for real, on a spare port, with a wlr-randr on PATH
# that writes down what it was told.
changing() {
  group "a screen changes what it is only when asked at it, and turns only by quarters"
  local root dir bin; root=$(mktemp -d); dir="$root/opt"; bin="$root/bin"
  mkdir -p "$dir/startup" "$dir/driver-layer/host" "$bin" "$root/ask"
  printf '#!/usr/bin/env bash\n[ -n "${FOUND:-}" ] && echo "$FOUND"\n' > "$dir/startup/find-hub.sh"
  printf '#!/usr/bin/env bash\n. "$HUB_CONF"; echo "firstboot as ${HUB_ROLE:-hub} nvme=${HUB_AUTO_NVME:-1}" >> "%s/asked"; [ -z "${FAIL_FIRSTBOOT:-}" ] && touch "$HUB_FIRSTBOOT_MARK"; [ -z "${FAIL_FIRSTBOOT:-}" ]\n' "$root" > "$dir/driver-layer/host/firstboot.sh"
  printf '#!/usr/bin/env bash\necho "systemctl $*" >> "%s/asked"\n' "$root" > "$bin/systemctl"
  chmod +x "$dir/startup/find-hub.sh" "$dir/driver-layer/host/firstboot.sh" "$bin/systemctl"
  ask() {   # what the unit is now, the word left for it, found
    rm -f "$root/asked" "$root/done"; : > "$root/conf"
    [ "$1" = screen ] && printf 'HUB_ROLE="screen"\nELYIR_PANEL_URL="http://hub.local/?screen=1"\nELYIR_READY_URL="http://hub.local/alive"\n' > "$root/conf"
    printf '%s\n' "$2" > "$root/ask/role.request"
    PATH="$bin:$PATH" FOUND="$3" HOME_HUB_DIR="$dir" HUB_CONF="$root/conf" HUB_FIRSTBOOT_MARK="$root/done" \
      ELYIR_ROLE_REQUEST="$root/ask/role.request" "$HERE/../../startup/role.sh" >/dev/null 2>&1
  }
  ask screen hub ""
  is "a screen asked to run a house here: first boot runs again as the hub, and never copies onto a drive" "$(grep firstboot "$root/asked")" "firstboot as hub nvme=0"
  is "...it stops showing the other hub" "$(grep -c 'ELYIR_PANEL_URL\|ELYIR_READY_URL' "$root/conf")" "0"
  is "...and stops following the other hub's version" "$(grep -c 'disable --now elyir-screen-update.timer' "$root/asked")" "1"
  is "...and the word is used once" "$([ -f "$root/ask/role.request" ] && echo kept || echo gone)" "gone"
  ask hub screen http://other.local
  is "a hub asked to show another hub, with one on the Wi-Fi: first boot runs again as a screen" "$(grep firstboot "$root/asked")" "firstboot as screen nvme=0"
  is "...and the wall starts again on what it now shows" "$(grep -c 'restart elyir-wall.service' "$root/asked")" "1"
  ask hub screen ""; local code=$?
  is "a hub asked to show another hub, and none found: nothing changes" "$(cat "$root/asked" 2>/dev/null | grep -c firstboot) $(grep -c HUB_ROLE "$root/conf")" "0 0"
  is "...and says it did not" "$code" "1"
  FAIL_FIRSTBOOT=1 ask hub screen http://other.local
  is "a hub whose first boot could not make it a screen stays the hub" "$(grep '^HUB_ROLE=' "$root/conf")" 'HUB_ROLE="hub"'
  ask screen screen http://other.local
  is "asked to be what it already is: nothing runs" "$(cat "$root/asked" 2>/dev/null | grep -c .)" "0"
  ask hub 'reboot; shutdown now' http://other.local
  is "a word that is not hub or screen: nothing runs" "$(cat "$root/asked" 2>/dev/null | grep -c .)" "0"

  # the helper, on a port of its own
  printf '#!/usr/bin/env bash\nif [ $# -eq 0 ]; then printf "DSI-1 \\"panel\\"\\n  Enabled: yes\\n"; else echo "wlr-randr $*" >> "%s/randr"; fi\n' "$root" > "$bin/wlr-randr"
  chmod +x "$bin/wlr-randr"
  local port=$((20000 + RANDOM % 20000)) at origin='http://hub.local' pid
  at="http://127.0.0.1:$port"
  helper() {   # role, found
    PATH="$bin:$PATH" WAYLAND_DISPLAY=wayland-0 HUB_ROLE="$1" FOUND="$2" ELYIR_SCREEN_PORT=$port ELYIR_PANEL_URL='http://hub.local/?screen=1' \
      ELYIR_TURN_FILE="$root/turn" ELYIR_SCREEN_ASK="$root/ask" ELYIR_FIND_HUB="$dir/startup/find-hub.sh" ELYIR_CEC_STATE="$root/cec-state" \
      python3 "$HERE/../../startup/screen-helper.py" & pid=$!
    for _ in $(seq 1 50); do curl -s -o /dev/null "$at/this" && break; sleep 0.1; done
  }
  call() { curl -s -o /dev/null -w '%{http_code}' -H "Origin: ${3:-$origin}" -H 'Content-Type: application/json' ${2:+-d "$2"} "$at$1"; }
  rm -f "$root/ask/role.request"
  helper screen ""
  is "the panel it was opened on asks what this screen is: a screen, drawn the way it was made" "$(curl -s -H "Origin: $origin" "$at/this")" '{"role": "screen", "turn": 0, "turns": true, "other": null}'
  is "...any other page is refused" "$(call /this '' 'http://elsewhere.example')" "403"
  is "a quarter turn is done and kept" "$(call /turn '{"turn": 90}') $(cat "$root/turn") $(cat "$root/randr")" "200 90 wlr-randr --output DSI-1 --transform 90"
  is "...and left for turn.sh, so the startup turns too" "$(cat "$root/ask/turn.request")" "90"
  is "...an eighth is not" "$(call /turn '{"turn": 45}')" "400"
  printf '#!/usr/bin/env bash\necho "cec-ctl $*" >> "%s/cec"\n[ $# -eq 2 ] && printf "\\tPhysical Address : 2.0.0.0\\n"\nexit 0\n' "$root" > "$bin/cec-ctl"; chmod +x "$bin/cec-ctl"
  is "the TV is switched back to the house over HDMI" "$(call /tv '{"show": "house"}') $(grep -c -- '--active-source phys-addr=2.0.0.0' "$root/cec")" "200 1"
  is "...and the TV is never sent anywhere but the house or the box" "$(call /tv '{"show": "HDMI 3"}')" "400"
  is "with nothing listening on the HDMI, what the TV shows is not known" "$(curl -s -H "Origin: $origin" "$at/tv")" '{"showing": null, "colors": false}'
  mkdir -p "$root/cec-state"; echo 2.0.0.0 > "$root/cec-state/own"; echo 3.0.0.0 > "$root/cec-state/source"; echo all > "$root/cec-state/hears"
  is "...the box on the TV is somewhere else, and a colored button brings the house back" "$(curl -s -H "Origin: $origin" "$at/tv")" '{"showing": "elsewhere", "colors": true}'
  echo 2.0.0.0 > "$root/cec-state/source"
  is "...and once it is back, the TV shows the house" "$(curl -s -H "Origin: $origin" "$at/tv")" '{"showing": "house", "colors": true}'
  is "a screen asked to show another hub, which it already does, is refused" "$(call /role '{"to": "screen"}')" "400"
  is "a screen asked to run a house leaves the one word for role.sh" "$(call /role '{"to": "hub"}') $(cat "$root/ask/role.request")" "200 hub"
  kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null
  rm -f "$root/ask/role.request"
  helper "" ""
  is "a hub asked to become a screen with no other hub to show is refused, and leaves nothing" "$(call /role '{"to": "screen"}') $([ -f "$root/ask/role.request" ] && echo left || echo nothing)" "409 nothing"
  kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null
  rm -rf "$root"

  # turn.sh: the startup is turned on the boot line, for the screens plugged in, keeping what else it says
  root=$(mktemp -d); mkdir -p "$root/drm/card1-DSI-1" "$root/drm/card1-HDMI-A-1" "$root/drm/card1-HDMI-A-2"
  echo connected > "$root/drm/card1-DSI-1/status"; echo disconnected > "$root/drm/card1-HDMI-A-1/status"
  echo connected > "$root/drm/card1-HDMI-A-2/status"
  boot() {   # the turn asked for, then the boot line after turn.sh has read it
    printf '%s\n' "$1" > "$root/turn.request"
    ELYIR_TURN_REQUEST="$root/turn.request" ELYIR_CMDLINE="$root/cmdline.txt" HUB_DRM="$root/drm" \
      ELYIR_TOUCH_RULES="$root/rules/90-elyir-touch.rules" HUB_INPUT="$root/input" HUB_UDEVADM="$root/udevadm" \
      "$HERE/../../startup/turn.sh" >/dev/null 2>&1
    cat "$root/cmdline.txt"
  }
  # two input devices, one of them a touchscreen; udevadm says which, and keeps what it was asked to trigger
  mkdir -p "$root/input/event0" "$root/input/event1"
  printf '#!/usr/bin/env bash\ncase "$1" in\n  info) [ "${4##*/}" = event1 ] && echo ID_INPUT_TOUCHSCREEN=1 ;;\n  trigger) echo "$2 ${3##*/}" >> "%s/triggered" ;;\nesac\nexit 0\n' "$root" > "$root/udevadm"
  chmod +x "$root/udevadm"
  touch_rule() { sed -n 's/.*LIBINPUT_CALIBRATION_MATRIX}="\([^"]*\)".*/\1/p' "$root/rules/90-elyir-touch.rules" 2>/dev/null; }
  echo 'console=tty3 root=PARTUUID=1 rootwait quiet splash video=DSI-1:800x480@60' > "$root/cmdline.txt"
  is "a screen turned upside down starts upside down, its mode kept and HDMI added" "$(boot 180)" \
    "console=tty3 root=PARTUUID=1 rootwait quiet splash video=DSI-1:800x480@60,panel_orientation=upside_down video=HDMI-A-2:panel_orientation=upside_down"
  is "...the request is used once" "$([ -f "$root/turn.request" ] && echo kept || echo gone)" "gone"
  is "turned a quarter, the orientation is changed rather than another added" "$(boot 90)" \
    "console=tty3 root=PARTUUID=1 rootwait quiet splash video=DSI-1:800x480@60,panel_orientation=left_side_up video=HDMI-A-2:panel_orientation=left_side_up"
  is "...and the touch is turned with it, so a tap lands where the picture now is" "$(touch_rule)" "0 -1 1 1 0 0"
  is "...the touchscreen, and only it, leaves and comes back so the running wall reads it" "$(paste -sd, "$root/triggered")" "--action=remove event1,--action=add event1,--action=remove event1,--action=add event1"
  is "turned back, only what it added goes" "$(boot 0)" "console=tty3 root=PARTUUID=1 rootwait quiet splash video=DSI-1:800x480@60"
  is "...and the touch is as the glass reports it again" "$([ -e "$root/rules/90-elyir-touch.rules" ] && echo turned || echo as-made)" "as-made"
  is "a turn that is not a quarter leaves the boot line alone" "$(boot '45; reboot')" "console=tty3 root=PARTUUID=1 rootwait quiet splash video=DSI-1:800x480@60"
  # wall.sh settle: a turn made where nothing acted on it, or before the touch was turned, is acted on as the wall starts
  rm -f "$root/triggered" "$root/rules/90-elyir-touch.rules"
  echo 'console=tty3 root=PARTUUID=1 rootwait quiet splash video=DSI-1:800x480@60' > "$root/cmdline.txt"
  settle() { ELYIR_TURN_FILE="$root/turn" ELYIR_SCREEN_ASK="$root/ask" ELYIR_CMDLINE="$root/cmdline.txt" HUB_DRM="$root/drm" \
      ELYIR_TOUCH_RULES="$root/rules/90-elyir-touch.rules" HUB_INPUT="$root/input" HUB_UDEVADM="$root/udevadm" \
      "$HERE/../../startup/wall.sh" settle >/dev/null 2>&1; }
  mkdir -p "$root/ask"; echo 270 > "$root/turn"; settle
  is "a screen turned before its touch was, turns its touch as the wall starts" "$(touch_rule)" "0 1 0 -1 0 1"
  is "...and its startup" "$(grep -o 'DSI-1:[^ ]*' "$root/cmdline.txt")" "DSI-1:800x480@60,panel_orientation=right_side_up"
  : > "$root/triggered"; settle
  is "...and once it has, the next start touches nothing" "$(wc -l < "$root/triggered" | tr -d ' ')" "0"
  printf '# Written by startup/turn.sh: touch turned 270, the way the screen is.\nSUBSYSTEM=="input", ENV{ID_INPUT_TOUCHSCREEN}=="1", ENV{LIBINPUT_CALIBRATION_MATRIX}="0 -1 1 1 0 0"\n' > "$root/rules/90-elyir-touch.rules"
  settle
  is "a touch turned when the two quarters were the wrong way round is turned again" "$(touch_rule)" "0 1 0 -1 0 1"
  : > "$root/triggered"
  echo 90 > "$root/ask/turn.request"; echo 90 > "$root/turn"; settle
  is "a turn left waiting for a watcher that isn't there is acted on" "$(touch_rule) $([ -e "$root/ask/turn.request" ] && echo left || echo used)" "0 -1 1 1 0 0 used"
  rm -rf "$root/ask"; echo 180 > "$root/turn"; settle
  is "a screen set up before This screen, with nowhere for the helper to leave a turn, still turns its touch" "$(touch_rule)" "-1 0 1 0 -1 1"
  rm -f "$root/turn"; settle
  is "a screen never turned is left alone" "$(touch_rule)" "-1 0 1 0 -1 1"
  rm -rf "$root"
}

# Start over (design/leaving/, B): everything that is the house goes, what install left comes back, and the unit's
# own lines of .env stay. docker, mqtt-auth.sh and host-tier.sh are scripts that say they ran.
starting_over() {
  group "starting over: the house is erased, the unit is kept, every secret is new"
  local root dir dl bin keys; root=$(mktemp -d); dir="$root/hub"; dl="$dir/driver-layer"; bin="$root/bin"; keys="$root/keys"
  mkdir -p "$dl/host" "$dl/zigbee2mqtt" "$dl/mosquitto/config" "$bin" "$keys"
  cp "$HERE/reset.sh" "$dl/host/"
  echo "seed" > "$dl/zigbee2mqtt/configuration.yaml"; echo "listener 1883" > "$dl/mosquitto/config/mosquitto.conf"
  echo "services: {}" > "$dl/docker-compose.yml"
  printf '#!/usr/bin/env bash\necho mqtt-auth >> "$ROOT/asked"\n' > "$dl/mqtt-auth.sh"
  printf '#!/usr/bin/env bash\necho host-tier >> "$ROOT/asked"\n' > "$dl/host-tier.sh"
  git init -q "$dir"; git -C "$dir" config user.email t@t; git -C "$dir" config user.name t
  git -C "$dir" add -A; git -C "$dir" commit -qm seed
  # the house, lived in
  mkdir -p "$dl/brain-data" "$dl/homeassistant/.storage" "$dl/caddy/data" "$dl/zwave-js-ui"
  echo '{"owner": "Jordan"}' > "$dl/brain-data/settings.json"; echo auth > "$dl/homeassistant/.storage/auth"
  echo "network_key: [1, 2, 3]" >> "$dl/zigbee2mqtt/configuration.yaml"; echo db > "$dl/zigbee2mqtt/database.db"
  echo "hub:hash" > "$dl/mosquitto/config/passwd"; echo ca > "$dl/caddy/data/ca.key"; echo keys > "$dl/zwave-js-ui/keys"
  echo "not the house" > "$dl/notes.txt"
  printf 'TZ=America/Chicago\nHUB_HOST=hub.local\nHUB_CHANNEL=release\nCOMPOSE_PROFILES=zigbee\nMQTT_PASSWORD=old\nZWAVE_SESSION_SECRET=old\nHUB_SHARE_TOKEN=old\nHUB_AWAY_HOUSE=maple\nHUB_RELAY_SECRET=s3cret\nANTHROPIC_API_KEY=sk-x\n' > "$dl/.env"
  echo "ssh-ed25519 AAAA jordan@laptop" > "$keys/pi.keys"
  printf '#!/usr/bin/env bash\necho "docker $*" >> "$ROOT/asked"\n' > "$bin/docker"
  cat > "$bin/nmcli" <<'SH'
#!/usr/bin/env bash
case "$*" in
  "-t -f UUID,TYPE connection show") printf 'u-home:802-11-wireless\nu-setup:802-11-wireless\nu-cable:802-3-ethernet\n' ;;
  "-g connection.id connection show u-setup") echo home-hub-setup ;;
  "-g connection.id connection show u-home") echo "Bluebell" ;;
  "connection delete "*) echo "$3" >> "$ROOT/forgot" ;;
esac
SH
  chmod +x "$bin/docker" "$bin/nmcli" "$dl"/*.sh
  run() { rm -f "$root/asked"; PATH="$bin:$PATH" ROOT="$root" HOME_HUB_DIR="$dir" HUB_KEYS_DIR="$keys" "$dl/host/reset.sh" >/dev/null 2>&1; }
  env_has() { grep -c "^$1" "$dl/.env" | tr -d ' '; }

  run
  is "with nothing asked, nothing is touched" "$(cat "$dl/brain-data/settings.json") $([ -f "$root/asked" ] && echo ran || echo still)" '{"owner": "Jordan"} still'
  echo '{"at": 1}' > "$dl/brain-data/reset.request"; run
  is "asked: the house is stopped, then started again" "$(paste -sd, "$root/asked")" "docker compose stop,mqtt-auth,host-tier,docker compose up -d"
  is "...the brain's data is gone, but for what it says about starting over" "$(ls "$dl/brain-data" | paste -sd, -)" "reset.json,reset.log"
  is "...and it says it is done" "$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["state"])' "$dl/brain-data/reset.json")" "done"
  is "the engine's settings, the radios' keys and the front door's certificates are gone" \
    "$(find "$dl/homeassistant" "$dl/zwave-js-ui" "$dl/caddy/data" -type f | wc -l | tr -d ' ') $([ -f "$dl/zigbee2mqtt/database.db" ] && echo db || echo no-db)" "0 no-db"
  is "...what install left is back as it was" "$(cat "$dl/zigbee2mqtt/configuration.yaml") $(cat "$dl/mosquitto/config/mosquitto.conf")" "seed listener 1883"
  is "...and the broker's old password file is gone, to be made again" "$([ -f "$dl/mosquitto/config/passwd" ] && echo there || echo gone)" "gone"
  is "what is not the house is left alone" "$(cat "$dl/notes.txt") $(cat "$dl/docker-compose.yml")" "not the house services: {}"
  is "the unit's lines of .env stay" "$(env_has TZ=America/Chicago)$(env_has HUB_HOST=hub.local)$(env_has HUB_CHANNEL=release)$(env_has COMPOSE_PROFILES=zigbee)" "1111"
  is "...the house's are gone: the broker's password, the web address, the assistant's key" \
    "$(env_has MQTT_PASSWORD)$(env_has HUB_AWAY_HOUSE)$(env_has HUB_RELAY_SECRET)$(env_has ANTHROPIC_API_KEY)" "0000"
  is "...and every secret install makes is made again" \
    "$(env_has ZWAVE_SESSION_SECRET=old)$(env_has HUB_SHARE_TOKEN=old) $(env_has ZWAVE_SESSION_SECRET=)$(env_has HUB_SHARE_TOKEN=)" "00 11"
  is "the house's Wi-Fi is forgotten; the hub's own and the cable are not" "$(paste -sd, "$root/forgot")" "u-home"
  is "the SSH keys This hub was given are emptied" "$(wc -c < "$keys/pi.keys" | tr -d ' ')" "0"
  is "...and the request is gone" "$([ -f "$dl/brain-data/reset.request" ] && echo there || echo gone)" "gone"

  # Moving out: the brain did the house's people already; only what it cannot reach goes, and the house stays.
  mkdir -p "$dl/matter-bridge-data" "$dl/ring-mqtt"; echo fabric > "$dl/matter-bridge-data/fabrics"; echo token > "$dl/ring-mqtt/ring-state.json"
  echo db > "$dl/zigbee2mqtt/database.db"; echo '{"location": 1}' > "$dl/brain-data/settings.json"; echo "ssh-ed25519 AAAA jordan@laptop" > "$keys/pi.keys"
  printf 'ANTHROPIC_API_KEY=sk-y\nHUB_AWAY_HOUSE=maple\nHUB_RELAY_SECRET=s\n' >> "$dl/.env"; local secret; secret="$(grep '^ZWAVE_SESSION_SECRET=' "$dl/.env")"
  rm -f "$root/forgot"; echo '{"at": 3, "what": "people"}' > "$dl/brain-data/reset.request"; run
  is "moving out: Ring's sign-in and the sharing pairings go" "$(find "$dl/matter-bridge-data" "$dl/ring-mqtt" -type f | wc -l | tr -d ' ')" "0"
  is "...the house stays: the radios' network and the brain's settings" "$(cat "$dl/zigbee2mqtt/database.db") $(cat "$dl/brain-data/settings.json")" 'db {"location": 1}'
  is "...the assistant's key and the web address leave .env, and its secrets are not made again" \
    "$(env_has ANTHROPIC_API_KEY)$(env_has HUB_AWAY_HOUSE)$(env_has HUB_RELAY_SECRET) $(grep -c "^$secret$" "$dl/.env")" "000 1"
  is "...the Wi-Fi and the SSH keys go too" "$(paste -sd, "$root/forgot") $(wc -c < "$keys/pi.keys" | tr -d ' ')" "u-home 0"

  rm -rf "$dir/.git"; echo '{"owner": "Robin"}' > "$dl/brain-data/settings.json"; echo '{"at": 2}' > "$dl/brain-data/reset.request"; run
  is "a hub that is not a checkout cannot tell install's files from the house's, and says so rather than guess" \
    "$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["state"])' "$dl/brain-data/reset.json") $(grep -c 'not a checkout' "$dl/brain-data/reset.log")" "failed 1"
  rm -rf "$root"
}

# ---------------------------------------------------------------- a change waiting for the machine to restart
# The Restart row says so, and the hub does it at night (design/restart/). The brain shows its own sentence
# for the word, so the one property worth proving here is which word, and that nothing is left once a boot cleared it.
owing() {
  group "A change waiting for the machine to restart is said, and only while it waits"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" run="$root/run" mods="$root/modules" boot="$root/boot" stat="$root/stat" out
  out="$dir/driver-layer/brain-data/reboot.json"
  mkdir -p "$dir/driver-layer/brain-data" "$run" "$mods/6.6.51" "$boot"
  echo "btime 1700000000" > "$stat"
  run() { HOME_HUB_DIR="$dir" HUB_RUN="$run" HUB_MODULES="$mods" HUB_BOOT="$boot" HUB_STAT="$stat" HUB_KERNEL=6.6.51 "$HERE/owed.sh"; }
  said() { sed -n 's/.*"why":"\([a-z]*\)".*/\1/p' "$out" 2>/dev/null || true; }
  touch -t 202301010000 "$boot/config.txt" "$boot/cmdline.txt"

  run; is "nothing waiting writes nothing" "$([ -e "$out" ] && echo there || echo gone)" gone
  touch "$run/reboot-required"; run
  is "the system saying so is an update" "$(said)" update
  rm "$run/reboot-required"; mv "$mods/6.6.51" "$mods/6.6.62"; run
  is "a kernel replaced under the running one is an update" "$(said)" update
  mv "$mods/6.6.62" "$mods/6.6.51"; touch "$boot/cmdline.txt"; run
  is "boot settings changed since this boot are a change" "$(said)" change
  echo "btime $(( $(date +%s) + 60 ))" > "$stat"; run
  is "...and once the machine has started again, nothing is left" "$([ -e "$out" ] && echo there || echo gone)" gone
  rm -rf "$root"
}

# A hub whose cable goes to the ISP's modem gets a public address, and a link with one takes no new
# connections, while the house's own Wi-Fi beside it stays open (public.sh). The firewall is a script on PATH
# that keeps each chain in a file.
shutting() {
  group "a link on the open internet takes no connections; the house's own stays open"
  local root bin; root=$(mktemp -d); bin="$root/bin"; mkdir -p "$bin"
  cat > "$bin/ip" <<'SH'
#!/usr/bin/env bash
[ "$*" = "-4 -o addr show scope global" ] || exit 0
i=2; for a in ${ADDRS:-}; do printf '%s: %s    inet %s brd x scope global %s\n' "$i" "${a%%=*}" "${a#*=}" "${a%%=*}"; i=$((i + 1)); done
SH
  cat > "$bin/iptables" <<'SH'
#!/usr/bin/env bash
t="$ROOT/$(basename "$0")"; mkdir -p "$t"; shift 2   # -t mangle
case "$1" in
  -N) [ -f "$t/$2" ] && exit 1; : > "$t/$2" ;;
  -C) grep -qx -- "-j $4" "$t/$2" 2>/dev/null ;;
  -I) echo "-j $4" >> "$t/$2" ;;
  -S) echo "-N $2"; cat "$t/$2" ;;
  -F) : > "$t/$2"; echo x >> "$t/flushed" ;;
  -A) c="$2"; shift 2; echo "-A $c $*" >> "$t/$c" ;;
esac
SH
  cp "$bin/iptables" "$bin/ip6tables"; chmod +x "$bin"/*
  shut() { PATH="$bin:$PATH" ROOT="$root" HUB_PUBLIC_ANY_USER=1 ADDRS="$1" "$HERE/public.sh"; }
  chain() { grep -c -- "-i $2 " "$root/$1/HOME-HUB-PUBLIC" 2>/dev/null; }

  is "on the house's network alone, nothing is shut" "$(shut 'wlp1s0=192.168.1.20/24')" ""
  is "...but the chain is in place, ahead of Docker's" "$(cat "$root/iptables/PREROUTING")" "-j HOME-HUB-PUBLIC"
  is "a cable into the modem is said once" "$(shut 'enp3s0=1.2.3.4/24 wlp1s0=192.168.1.20/24')" \
    "on the open internet, taking no connections there: enp3s0"
  is "...and shut, for IPv4 and IPv6 alike" "$(chain iptables enp3s0) $(chain ip6tables enp3s0)" "4 4"
  is "...ending in a drop" "$(tail -1 "$root/iptables/HOME-HUB-PUBLIC")" "-A HOME-HUB-PUBLIC -i enp3s0 -j DROP"
  is "...letting through what the hub asked for, and its own address" \
    "$(grep -c -e 'ESTABLISHED -j RETURN' -e 'dport 68 -j RETURN' "$root/iptables/HOME-HUB-PUBLIC")" "2"
  is "...while the house's Wi-Fi stays open" "$(chain iptables wlp1s0)" "0"
  rm -f "$root"/*/flushed
  is "the next tick changes nothing and says nothing" "$(shut 'enp3s0=1.2.3.4/24 wlp1s0=192.168.1.20/24')$(cat "$root"/*/flushed 2>/dev/null)" ""
  is "...and the chain is hooked in once" "$(grep -c HOME-HUB-PUBLIC "$root/iptables/PREROUTING")" "1"
  is "CGNAT, link-local and Docker's own bridges are not the open internet" \
    "$(shut 'enp3s0=100.72.1.9/10 eth1=169.254.3.3/16 docker0=172.17.0.1/16 wlp1s0=10.0.0.4/24')" "no link on the open internet"
  is "...and the cable, moved to the router, is open again" "$(chain iptables enp3s0)" "0"
  rm -rf "$root"
}

zigbee_kept() {
  group "an update never costs the house its Zigbee network"
  local root up dir; root=$(mktemp -d); up="$root/up"; dir="$root/hub"
  mkdir -p "$up/driver-layer/zigbee2mqtt"; git init -q "$up"; git -C "$up" config user.email t@t; git -C "$up" config user.name t
  printf 'advanced:\n  network_key: GENERATE\n' > "$up/driver-layer/zigbee2mqtt/configuration.yaml"; echo one > "$up/f"
  git -C "$up" add -A; git -C "$up" commit -qm one; git clone -q "$up" "$dir"
  printf 'advanced:\n  network_key:\n    - 7\n' > "$dir/driver-layer/zigbee2mqtt/configuration.yaml"   # Zigbee2MQTT made the network
  echo two > "$up/f"; git -C "$up" commit -qam two; git -C "$dir" fetch -q origin
  # shellcheck disable=SC2034  # DIR and CHANNEL are read by the go_to_ref pulled in by eval
  ( export DIR="$dir" CHANNEL=branch; want_ref() { echo origin/HEAD; }   # read by install.sh's go_to_ref, loaded below
    eval "$(sed -n '/^go_to_ref() {/,/^}/p' "$HERE/../../install.sh")"; go_to_ref >/dev/null )
  is "the code moves on" "$(cat "$dir/f")" "two"
  is "...and the house's network key is still in its file" "$(grep -c -- '- 7' "$dir/driver-layer/zigbee2mqtt/configuration.yaml")" "1"
  if command -v node >/dev/null 2>&1; then
    # its exit status, not its summary: node's test output reads differently from one version to the next
    is "...and Zigbee2MQTT puts a reset one back before it starts" "$(node --test "$HERE/../zigbee2mqtt-keep.test.mjs" >/dev/null 2>&1 && echo ok || echo failed)" "ok"
  fi
  rm -rf "$root"
}

# ------------------------------------------------------------ letting the brain back into its engine
# design/reconnecting/, A. The request carries nothing; the account comes from settings.json and must have
# the shape the brain gives every name it makes, and the password is made here and handed back root-only.
rekeying() {
  group "the brain is let back into its engine with a new password, and only into its own account"
  local root; root="$(mktemp -d)"
  local dir="$root/hub" bin="$root/bin" fake="$root/fake" data
  data="$dir/driver-layer/brain-data"
  mkdir -p "$bin" "$fake" "$data"
  cat > "$bin/docker" <<'D'
#!/usr/bin/env bash
echo "$*" >> "$FAKE/docker"
case "$*" in *change_password*) [ ! -f "$FAKE/refuse" ] ;; esac
D
  chmod +x "$bin/docker"
  run() { rm -f "$fake/docker"; PATH="$bin:$PATH" FAKE="$fake" HOME_HUB_DIR="$dir" "$HERE/rekey.sh" >/dev/null 2>&1; }
  said() { python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); print(r["ok"], len(r.get("password","")) >= 20, r.get("why",""))' "$data/rekey.json" 2>/dev/null || echo none; }
  ran() { sed 's/change_password \([a-z0-9]*\) .*/change_password \1 <new>/' "$fake/docker" 2>/dev/null | tr '\n' '|'; }

  printf '{"ha": {"username": "jordan", "password": "old"}}' > "$data/settings.json"
  run
  is "no request, nothing done" "$(ran)" ""

  touch "$data/rekey.request"; run
  is "the engine is stopped, its own command sets a new password for the hub's account, and it starts again" "$(ran)" \
     "compose stop homeassistant|compose run --rm --no-deps --entrypoint python3 homeassistant -m homeassistant --script auth --config /config change_password jordan <new>|compose up -d homeassistant|"
  is "...the new password is handed back" "$(said)" "True True "
  is "...where only root can read it" "$(stat -c %a "$data/rekey.json" 2>/dev/null || stat -f %Lp "$data/rekey.json")" "600"
  [ -f "$data/rekey.request" ] && no "...and the request is used up" "still there" || ok "...and the request is used up"
  grep -qF "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["password"])' "$data/rekey.json")" "$data/rekey.log" \
    && no "...and the password is not in the log" "it is" || ok "...and the password is not in the log"

  touch "$fake/refuse" "$data/rekey.request"; run
  is "an engine that will not take it says so" "$(said)" "False False the engine would not set a new password"
  is "...and is started again all the same" "$(ran | tr '|' '\n' | grep -v '^$' | tail -1)" "compose up -d homeassistant"
  rm -f "$fake/refuse"

  printf '{"ha": {"username": "jordan; touch %s/owned"}}' "$fake" > "$data/settings.json"
  touch "$data/rekey.request"; run
  is "an account the hub did not make is never touched" "$(ran)" ""
  is "...and says why" "$(said)" "False False not an account this hub made"
  [ -e "$fake/owned" ] && no "...and what the brain wrote is never run" "it ran" || ok "...and what the brain wrote is never run"
  rm -rf "$root"
}

for need in git openssl curl python3; do
  command -v "$need" >/dev/null 2>&1 || { echo "these tests need $need"; exit 2; }
done
if [ "$(uname)" = Darwin ]; then
  brew="$(brew --prefix 2>/dev/null || true)"
  hub_bash="$brew/opt/bash/bin"; hub_sed="$brew/opt/gnu-sed/libexec/gnubin"
  if [ -z "$brew" ] || [ ! -x "$hub_bash/bash" ] || [ ! -x "$hub_sed/sed" ]; then
    echo "on a Mac these tests need the hub's bash and sed: brew install bash gnu-sed"; exit 2
  fi
  PATH="$hub_bash:$hub_sed:$PATH"
fi
signatures; holds; undo; radios; hearing; tiers; watchdog; owing; away; finding; becoming; changing; usb_first; following; developing; reporting; catching_up; keeping; speaking; remote; sizing; guessing; awake; setting_up; offering; moving_in; asking_first; starting_next; moving; trying; stick_root; growing; describing; starting_over; shutting; zigbee_kept; rekeying; recording
printf '\n%s passed, %s failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
