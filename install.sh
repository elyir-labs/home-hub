#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# One-line install on any fresh Linux box: a Raspberry Pi 5, an Intel NUC, a VM, anything running
# Debian, Ubuntu, Raspberry Pi OS or Fedora with systemd:
#   curl -fsSL https://raw.githubusercontent.com/elyir-labs/home-hub/main/install.sh | sudo bash
# or, from a checkout:  sudo ./install.sh
#
# Installs Docker, names the machine "hub" so it answers at http://hub.local, finds any Zigbee or
# Z-Wave stick now and whenever one is plugged in later, pulls the brain image (built for amd64 and
# arm64 by CI; built here only if the pull fails), and starts everything. Safe to run again: it only
# fills in what is missing. Nothing in here is specific to a Pi; that lives in host/firstboot.sh.
set -euo pipefail

REPO="${HOME_HUB_REPO:-https://github.com/elyir-labs/home-hub.git}"
DIR="${HOME_HUB_DIR:-/opt/home-hub}"
HOSTNAME_WANTED="${HOME_HUB_HOSTNAME:-hub}"
# A hub installed before the repository moved (18 October 2026) still fetched from the old one, which stopped
# that day: its code stood still while the brain image, named by branch, moved on without it.
case "$(git -C "$DIR" remote get-url origin 2>/dev/null)" in
  https://github.com/topeysoft/home-hub|https://github.com/topeysoft/home-hub.git) git -C "$DIR" remote set-url origin "$REPO" ;;
esac
# Which code this hub follows. "release" is the newest version tag: nothing reaches a house until
# somebody tags it. "main" and "development" follow those branches commit by commit, which is what a
# hub being worked on wants — HOME_HUB_CHANNEL=development sudo ./install.sh. The brain is told, so
# the panel offers the same one. Anything else is a typo, and a typo lands on releases -- except a branch
# this script wrote into .env itself, which update.sh and network.sh hand back as the channel.
CHANNEL="${HOME_HUB_CHANNEL:-release}"
case "$CHANNEL" in release|main|development) ;; *)
  [ -z "${HOME_HUB_BRANCH:-}" ] && grep -qxF "HUB_CHANNEL=$CHANNEL" "$DIR/driver-layer/.env" 2>/dev/null && HOME_HUB_BRANCH="$CHANNEL" ;;
esac
case "$CHANNEL" in main|development) BRANCH="$CHANNEL" ;; *) CHANNEL="release"; BRANCH="main" ;; esac
# An image built from a branch rather than a release tag (a test image: pi-image.yml, x86-image.yml writes this into
# /etc/home-hub.conf) follows that branch, the way a development hub follows development. Otherwise its first install
# would move it onto the newest release, which has never heard of what the image was built to test, and run that
# release's brain. Once the branch has landed (host/landed.sh) it follows development instead, for good.
if [ -n "${HOME_HUB_BRANCH:-}" ]; then
  CHANNEL="$HOME_HUB_BRANCH"; BRANCH="$HOME_HUB_BRANCH"
  # shellcheck source=driver-layer/host/landed.sh
  if [ -f "$DIR/driver-layer/host/landed.sh" ] && . "$DIR/driver-layer/host/landed.sh" && landed "$BRANCH" "$DIR"; then
    echo "$BRANCH has landed in development; this hub follows development from now on"
    CHANNEL=development; BRANCH=development
  fi
fi
# The Matter bridge is only published for releases and the two main branches, so a branch hub stays on latest.
case "$CHANNEL" in release|main|development) ;; *)
  export HUB_BRIDGE_IMAGE="${HUB_BRIDGE_IMAGE:-ghcr.io/elyir-labs/home-hub-matter-bridge:latest}" ;;
esac

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
# Where this has got to, for the panel to draw. Only when update.sh asks for it: somebody running
# this by hand is reading the output and needs no file. It writes A PHASE FROM A FIXED LIST and never
# a sentence — brain/hub/updates.py owns the words, which is what stops anything that can write into
# the data volume from putting a sentence on somebody's wall. Second argument is extra JSON.
# A first start on a screen says which step it is on (startup/say.sh); anywhere else this does nothing.
splash() { [ -x "$DIR/startup/say.sh" ] && "$DIR/startup/say.sh" step "$1"; return 0; }
phase() { [ -n "${HUB_PROGRESS:-}" ] || return 0
  printf '{"phase":"%s","at":%s%s}\n' "$1" "$(date +%s)" "${2:-}" >> "$HUB_PROGRESS" 2>/dev/null || true; }
[ "$(id -u)" -eq 0 ] || { echo "Run me with sudo."; exit 1; }
if command -v apt-get >/dev/null 2>&1; then
  pkg() { DEBIAN_FRONTEND=noninteractive apt-get install -y "$@" >/dev/null; }; AVAHI=avahi-daemon
elif command -v dnf >/dev/null 2>&1; then
  pkg() { dnf install -y "$@" >/dev/null; }; AVAHI=avahi
else
  echo "This needs apt or dnf (Debian, Ubuntu, Raspberry Pi OS, Fedora)."; exit 1
fi
command -v systemctl >/dev/null 2>&1 || { echo "This needs systemd."; exit 1; }
splash setting

say "1/5  Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || pkg docker-compose-plugin
systemctl enable --now docker >/dev/null 2>&1 || true

say "2/5  The code"
phase fetching
# $DIR is a deployment, not a place anyone edits: it ends up exactly where the channel points.
HERE="$(cd "$(dirname "$0")" && pwd)"
VERSION=""
# The newest version tag, by version order rather than by date, so a fix tagged on an older line
# does not look newer than the release it came after.
want_ref() {
  [ "$CHANNEL" != "release" ] && { echo "origin/$BRANCH"; return; }
  git -C "$DIR" tag -l 'v*' --sort=-v:refname | head -1
}
# A hub runs driver-layer/ and pulls the rest as images, so the drawings in design/ (half the
# repository) and the website in site/ never land on it. driver-layer/host/pi-image clones with the
# same list. A git too old for this keeps the whole checkout, which still works.
trim_checkout() {
  git -C "$DIR" sparse-checkout set --no-cone '/*' '!/design/' '!/site/' 2>/dev/null \
    || git -C "$DIR" sparse-checkout set '/*' '!/design/' '!/site/' 2>/dev/null || true
}
# Whether a release is what the maker says it is, and what it says to run. host/verify.sh comes from
# the checkout as it is *now* -- the one the last verified update left behind -- and is read before
# anything moves, so the code doing the checking is never the code being installed.
# shellcheck source=driver-layer/host/verify.sh
[ -f "$DIR/driver-layer/host/verify.sh" ] && . "$DIR/driver-layer/host/verify.sh"
go_to_ref() {
  local ref target; ref="$(want_ref)"
  if [ -z "$ref" ]; then
    ref="origin/main"; echo "  nothing tagged yet, so: main"
  fi
  target="$ref"
  # A hub following a branch is a hub being worked on: there are no manifests for commits, and an
  # override that skipped the check for releases would only end up pasted into a house.
  if [ "$CHANNEL" = "release" ] && command -v verify_release >/dev/null 2>&1; then
    verify_release "$ref" "$DIR"; case $? in
      0) target="$VERIFIED_COMMIT" ;;
      2) echo "  this hub has no release key yet, so $ref is taken on trust this once" ;;
      *) echo "  staying on $(git -C "$DIR" describe --tags --always 2>/dev/null): nothing is installed that cannot be checked"
         echo "$ref" > "$DIR/driver-layer/brain-data/update.refused" 2>/dev/null || true
         return 1 ;;
    esac
  fi
  # A reset that fails is a failed install, not a line to print past: this used to fall through to the
  # echo below, return 0, and leave a branch hub on its old checkout while update.sh reported "done".
  # Exit 1 and not a return, because the caller's 3 means "refused", and this was not refused.
  # Zigbee2MQTT writes the house's network key into its configuration.yaml, which is in the repository with GENERATE:
  # a bare reset put GENERATE back, and the next start made a new network that no device was on. The house's copy is
  # kept across the reset (and zigbee2mqtt-keep.mjs puts the network back on a hub an older install.sh already reset).
  local z2m="$DIR/driver-layer/zigbee2mqtt/configuration.yaml" kept=""
  if [ -f "$z2m" ] && ! git -C "$DIR" diff --quiet -- "$z2m" 2>/dev/null; then kept="$(mktemp)"; cp -p "$z2m" "$kept"; fi
  git -C "$DIR" reset -q --hard "$target" || { echo "  could not move the code to $target"; exit 1; }
  if [ -n "$kept" ]; then cp -p "$kept" "$z2m"; rm -f "$kept"; fi
  git -C "$DIR" clean -qfd -e driver-layer/
  case "$ref" in v*) VERSION="${ref#v}" ;; esac
  echo "  $CHANNEL: ${ref} — $(git -C "$DIR" log -1 --format='%h %s' | cut -c1-60)"
}
if [ -d "$DIR/.git" ]; then
  command -v git >/dev/null 2>&1 || pkg git
  # The refspec is spelled out because a hub cloned from main tracks nothing else: a bare
  # `fetch origin development` lands in FETCH_HEAD only, origin/development never exists, and a
  # development hub's checkout stood still through every update.
  if git -C "$DIR" fetch -q --tags --force origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" 2>/dev/null; then
    trim_checkout
    # 3, not 1: a release that could not be checked is a different thing from an install that broke,
    # and a household tapping Try again cannot fix it. host/update.sh tells the two apart.
    go_to_ref || exit 3
  else
    echo "  could not reach $REPO; keeping the code that is here"
    # ...and the version it is, so the brain this image carries is the one compose asks for.
    VERSION="$(git -C "$DIR" describe --tags --exact-match 2>/dev/null | sed -n 's/^v//p')" || true
  fi
elif [ -f "$HERE/driver-layer/docker-compose.yml" ] && [ "$HERE" != "$DIR" ]; then
  mkdir -p "$DIR"; cp -R "$HERE/." "$DIR/"     # a first install from a copied checkout, without internet
else
  # The whole history rather than --depth 1, because the tags are how a release is found. Only this
  # hub's own branch, though: a plain clone brings every branch anybody has pushed, and an
  # experiment on one of them would land in every house installed while it existed. The single
  # branch carries only the tags inside its own history, and a release can be tagged off it (v0.5.0
  # was on development, not main), so every tag is fetched straight after. Without that fetch a new
  # hub would install the release before the newest one. Without file contents, though
  # (--filter=blob:none): git fetches those only for what is checked out, so the history of the
  # trimmed folders never arrives either.
  command -v git >/dev/null 2>&1 || pkg git
  git clone -q --filter=blob:none --no-checkout --single-branch --branch "$BRANCH" "$REPO" "$DIR" \
    && trim_checkout \
    && git -C "$DIR" fetch -q --tags --force origin \
    && { go_to_ref || exit 3; }
fi
cd "$DIR/driver-layer"
# Code and container move together: a hub on v0.2.0 runs the 0.2.0 image, not whatever is newest. A
# verified release has already said which image, by digest; this is the fallback for a hub following
# a branch, whose image is tagged with the branch's name, and for the first install of a release that
# predates the signing.
if [ -z "${HUB_BRAIN_IMAGE:-}" ]; then
  if [ -n "$VERSION" ]; then export HUB_BRAIN_IMAGE="ghcr.io/elyir-labs/home-hub-brain:${VERSION}"
  elif [ "$CHANNEL" != "release" ]; then export HUB_BRAIN_IMAGE="ghcr.io/elyir-labs/home-hub-brain:${BRANCH//\//-}"
  fi
fi
# The Matter bridge is ours too, and it and the brain have a contract between them -- what the bridge
# is handed for each device, and how long a request to open the door lasts. A hub running a new brain
# against a bridge it had cached from a month ago is a version skew nobody would enjoy finding, so it
# is named by the release exactly the way the brain is rather than left on :latest. docs/matter.md.
if [ -z "${HUB_BRIDGE_IMAGE:-}" ]; then
  if [ -n "$VERSION" ]; then export HUB_BRIDGE_IMAGE="ghcr.io/elyir-labs/home-hub-matter-bridge:${VERSION}"
  elif [ "$CHANNEL" != "release" ]; then export HUB_BRIDGE_IMAGE="ghcr.io/elyir-labs/home-hub-matter-bridge:${BRANCH}"
  fi
fi
export HUB_CHANNEL="$CHANNEL"

say "3/5  A name on the network: $HOSTNAME_WANTED.local"
RENAMED=""
if [ "$(hostname)" != "$HOSTNAME_WANTED" ]; then
  RENAMED=1
  hostnamectl set-hostname "$HOSTNAME_WANTED" 2>/dev/null || echo "$HOSTNAME_WANTED" > /etc/hostname
  sed -i "s/127\.0\.1\.1.*/127.0.1.1\t$HOSTNAME_WANTED/" /etc/hosts 2>/dev/null || true
fi
pkg "$AVAHI" 2>/dev/null || true   # mDNS, so hub.local resolves on phones and tablets
# What a unit with a screen looks for the house's hub with (startup/find-hub.sh). The images carry it now. One
# flashed before they did had no internet at its first start to fetch it, saw no hub and ran a second house: it
# looks again once it has this, unless it was told what it is or somebody has made a house on it (network.sh).
if ! command -v avahi-browse >/dev/null 2>&1; then
  pkg avahi-utils 2>/dev/null || pkg avahi-tools 2>/dev/null || true
  if command -v avahi-browse >/dev/null 2>&1 && [ -f /etc/systemd/system/elyir-wall.service ] \
     && ! grep -qs '^HUB_ROLE=' "${HUB_CONF:-/etc/home-hub.conf}"; then
    : > "${HUB_LOOK_AGAIN:-/var/lib/home-hub/look-again}" 2>/dev/null || true
  fi
fi
# ...and a service record, for the things that cannot resolve a .local name at all. Plenty of wall
# tablets cannot; the kiosk in kiosk/ asks for this and gets an address that always works.
mkdir -p /etc/avahi/services 2>/dev/null && cat > /etc/avahi/services/home-hub.service <<'MDNS' 2>/dev/null || true
<?xml version="1.0" standalone='no'?>
<!DOCTYPE service-group SYSTEM "avahi-service.dtd">
<service-group>
  <name replace-wildcards="yes">%h</name>
  <service>
    <type>_home-hub._tcp</type>
    <port>80</port>
    <txt-record>path=/</txt-record>
  </service>
</service-group>
MDNS
systemctl enable --now avahi-daemon >/dev/null 2>&1 || true
# avahi reads the host name only when it starts, and a reload keeps the old one: a flashed NUC went on
# saying elyir.local after it had become hub (19 November 2026).
if [ -n "$RENAMED" ]; then systemctl restart avahi-daemon >/dev/null 2>&1 || true
else systemctl reload-or-restart avahi-daemon >/dev/null 2>&1 || true; fi
# Bluetooth's own service, which the brain and the home engine reach over the system bus. Raspberry Pi OS
# ships it and Ubuntu's server image does not: a mini PC then has a radio nothing can use, and a light
# strip asking to be set up is never heard (28 November 2026). Here as well as in the images, so a hub
# already in a house gets it at its next update.
systemctl cat bluetooth.service >/dev/null 2>&1 || pkg bluez 2>/dev/null || true
systemctl enable --now bluetooth >/dev/null 2>&1 || true
# A Wi-Fi of its own, for a hub with no cable and nobody to type its Wi-Fi in (docs/network.md, piece 5).
# host/network.sh starts it only while the hub is on nothing. Its name and password are this hub's
# alone and go on its label; a flashed unit has them written in before it ships, and anything else gets
# a pair made here. `iw` asks whether the card can hold it and join the house's at once; NetworkManager
# hands out addresses on it with dnsmasq, which also answers every name with the hub so a phone that
# joins is sent straight to the setup screen.
SETUP_CONF="${HUB_CONF:-/etc/home-hub.conf}"
if command -v nmcli >/dev/null 2>&1; then
  pkg iw 2>/dev/null || true
  command -v dnsmasq >/dev/null 2>&1 || pkg dnsmasq-base 2>/dev/null || pkg dnsmasq 2>/dev/null || true
  mkdir -p /etc/NetworkManager/dnsmasq-shared.d
  echo "address=/#/10.42.0.1" > /etc/NetworkManager/dnsmasq-shared.d/home-hub-setup.conf
  if ! grep -q '^HUB_SETUP_PASS=' "$SETUP_CONF" 2>/dev/null; then
    python3 - "$SETUP_CONF" <<'PY' || true
import hashlib, secrets, sys
words = "amber birch cedar cloud coral daisy delta ember fable fern frost glade harbor hazel indigo ivory juniper kite lark linen maple meadow mint moss nectar oak opal orchid pebble pine plum quartz quill rain reed river robin sage shell slate sparrow spruce stone sun tide tulip velvet willow wren".split()
unit = hashlib.sha256(open("/etc/machine-id").read().encode()).hexdigest()[:4].upper()
with open(sys.argv[1], "a") as f:
    f.write(f'HUB_SETUP_SSID="Elyir Hub {unit}"\n')
    f.write(f'HUB_SETUP_PASS="{secrets.choice(words)}-{secrets.choice(words)}-{secrets.randbelow(90) + 10}"\n')
PY
    chmod 0600 "$SETUP_CONF" 2>/dev/null || true
  fi
fi

say "4/5  Settings"
# The host as an appliance: watchdog, a cap on container logs, a cap on the journal. Exit 10 means
# the log cap is new and every container is made again below, once, to take it.
chmod +x host/harden.sh
RECREATE=""
if host/harden.sh; then :; else
  case $? in 10) RECREATE="--force-recreate" ;; *) echo "  (host hardening did not finish; the house starts anyway)" ;; esac
fi
# The key this hub checks releases against, copied out of the checkout once and never again: $DIR is
# the thing being updated, so a key kept only there could be replaced by the same push it exists to
# catch. The first install trusts the repository it came from; every update after it trusts this file.
# host/verify.sh reads it. A flashed image narrows that first-install trust, because the image was
# built from a tag and carries the key already.
KEYDIR="${HOME_HUB_KEYS:-/etc/home-hub/release-keys.d}"
if [ ! -d "$KEYDIR" ] && ls host/release-keys.d/*.pub >/dev/null 2>&1; then
  mkdir -p "$KEYDIR" && cp host/release-keys.d/*.pub "$KEYDIR"/ && chmod 0644 "$KEYDIR"/*.pub
  echo "  $(ls "$KEYDIR"/*.pub | wc -l | tr -d ' ') release key(s) installed; from here on this hub installs nothing it cannot check"
fi
if [ ! -f .env ]; then
  TZ_NOW="$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || echo UTC)"
  IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  {
    echo "TZ=$TZ_NOW"
    echo "HUB_HOST=$HOSTNAME_WANTED.local"
    echo "HUB_IP=${IP:-127.0.0.1}"
    echo "ZWAVE_SESSION_SECRET=$(head -c 32 /dev/urandom | base64 | tr -d '/+=' )"
  } > .env
fi
# The key the brain and the Matter bridge share, so the bridge gets past the phone gate without being
# a phone. docs/matter.md. Added if it is missing rather than written with the block above, because a
# hub installed before sharing existed needs one too -- and never rewritten, because rotating it would
# cut a running bridge off mid-command for no reason anybody asked for.
grep -q '^HUB_SHARE_TOKEN=' .env || echo "HUB_SHARE_TOKEN=$(head -c 32 /dev/urandom | base64 | tr -d '/+=' )" >> .env
# Rewritten every run: the channel is a property of this hub, and re-running with a different one
# is how it is changed.
sed -i '/^HUB_CHANNEL=/d' .env 2>/dev/null || true
echo "HUB_CHANNEL=$CHANNEL" >> .env
# Whether this hub can check what it installs. The brain reads it to decide whether it may update in
# the night on its own: a hub that cannot verify a release waits to be asked, because updating by
# itself from something nothing checks is the supply-chain problem with the person taken out of it.
sed -i '/^HUB_VERIFIED=/d' .env 2>/dev/null || true
if ls "$KEYDIR"/*.pub >/dev/null 2>&1; then echo "HUB_VERIFIED=1" >> .env; fi
# The image pin belongs here too, not only in this script's own environment. A compose brought up by
# any other hand -- somebody debugging, or host/update.sh putting an old image back after a rollback
# -- would otherwise resolve :latest and break the rule that code and container move together.
sed -i '/^HUB_BRAIN_IMAGE=/d' .env 2>/dev/null || true
if [ -n "${HUB_BRAIN_IMAGE:-}" ]; then echo "HUB_BRAIN_IMAGE=$HUB_BRAIN_IMAGE" >> .env; fi
sed -i '/^HUB_BRIDGE_IMAGE=/d' .env 2>/dev/null || true
if [ -n "${HUB_BRIDGE_IMAGE:-}" ]; then echo "HUB_BRIDGE_IMAGE=$HUB_BRIDGE_IMAGE" >> .env; fi
# ...and the rented images the verified release pinned by digest. Written fresh every run and left
# out entirely when there is nothing to pin, so the tags in docker-compose.yml are what a hub falls
# back to rather than a digest from some release it is no longer on.
sed -i '/^HUB_IMG_/d' .env 2>/dev/null || true
for v in ${HUB_IMAGE_VARS:-}; do echo "$v=${!v}" >> .env; done
# Messages take a password: made once, written into .env, handed to every part by compose.
chmod +x mqtt-auth.sh
./mqtt-auth.sh
# What this machine is big enough for, measured on every run so a house restored onto a bigger box
# grows into it. docs/host-tiers.md.
chmod +x host-tier.sh
./host-tier.sh
# radios: only start what is plugged in, now and whenever a stick is plugged in or pulled later
chmod +x radios.sh
./radios.sh detect
cat > /etc/udev/rules.d/90-home-hub-radios.rules <<RULES
# home-hub: a USB serial device came or went; start or stop the matching radio container
ACTION=="add", SUBSYSTEM=="tty", SUBSYSTEMS=="usb", RUN+="/usr/bin/systemd-run --no-block --collect $DIR/driver-layer/radios.sh"
ACTION=="remove", SUBSYSTEM=="tty", KERNEL=="ttyUSB*|ttyACM*", RUN+="/usr/bin/systemd-run --no-block --collect $DIR/driver-layer/radios.sh"
RULES
# A USB drive came or went: recordings.sh mounts the recording drive again, or stops the recorder (design/recording-on/).
cat > /etc/udev/rules.d/90-home-hub-recordings.rules <<RULES
ACTION=="add|remove", SUBSYSTEM=="block", ENV{DEVTYPE}=="disk", ENV{ID_BUS}=="usb", RUN+="/usr/bin/systemctl --no-block start home-hub-recordings.service"
RULES
udevadm control --reload 2>/dev/null || true
# updates, restores, starting over and restarts: the panel writes brain-data/<thing>.request; these units see it and act.
# The watchdog is the one with no request behind it: it runs on its own clock and catches a house that
# stopped answering when nobody is there to notice (docs/restart.md, piece 5).
# The units below write into brain-data from their first tick, well before the brain starts and Docker would make it.
mkdir -p brain-data
chmod +x host/update.sh host/restore.sh host/reset.sh host/channel.sh host/restart.sh host/watchdog.sh host/network.sh host/public.sh host/away.sh \
         host/drive.sh host/move-early.sh host/move-to-drive.sh host/developer.sh host/zone.sh host/owed.sh host/rekey.sh host/recordings.sh
for u in home-hub-update.service home-hub-update.path home-hub-restore.service home-hub-restore.path home-hub-reset.service home-hub-reset.path \
         home-hub-restart.service home-hub-restart.path home-hub-watchdog.service home-hub-watchdog.timer \
         home-hub-channel.service home-hub-channel.timer \
         home-hub-network.service home-hub-network.path home-hub-network.timer \
         home-hub-away.service home-hub-away.path home-hub-drive.service home-hub-drive.path home-hub-move.service \
         home-hub-developer.service home-hub-developer.path home-hub-zone.service home-hub-zone.path home-hub-owed.service home-hub-owed.timer \
         home-hub-rekey.service home-hub-rekey.path home-hub-recordings.service home-hub-recordings.path; do
  sed "s#/opt/home-hub#$DIR#g" "host/$u" > "/etc/systemd/system/$u"
done
systemctl daemon-reload 2>/dev/null || true
systemctl enable --now home-hub-update.path home-hub-restore.path home-hub-reset.path home-hub-restart.path \
                       home-hub-watchdog.timer home-hub-channel.timer \
                       home-hub-network.path home-hub-network.timer home-hub-away.path \
                       home-hub-drive.path home-hub-drive.service home-hub-move.service \
                       home-hub-developer.path home-hub-zone.path home-hub-owed.timer home-hub-rekey.path \
                       home-hub-recordings.path home-hub-recordings.service >/dev/null 2>&1 || true
# Whether SSH is on, as the card was flashed, so the page for working on the hub says what is true (design/developer/).
HOME_HUB_DIR="$DIR" ./host/developer.sh >/dev/null 2>&1 || true
# ...and write the first picture of this hub's network now, so the panel's Network row is a fact
# from the first minute rather than blank until the timer's first tick (docs/network.md, piece 2).
HOME_HUB_DIR="$DIR" ./host/network.sh >/dev/null 2>&1 || true
# ...and ask once now, so a hub coming up after a hold was published knows about it before its first night.
HOME_HUB_DIR="$DIR" ./host/channel.sh >/dev/null 2>&1 || true

say "5/5  Starting the house"
# No internet yet, on a box that brought the brain and the front door with it: start those two and stop.
# That is all the Wi-Fi step needs (docs/network.md, piece 5). host/network.sh runs this again once the
# hub is online, and the rest of the house downloads then, behind "Getting things ready".
FINISH="${HUB_FINISH:-/var/lib/home-hub/finish-install}"
if [ "$(curl -s -m 8 -o /dev/null -w '%{http_code}' https://ghcr.io/v2/ 2>/dev/null)" = 000 ] \
   && docker image inspect "${HUB_BRAIN_IMAGE:-ghcr.io/elyir-labs/home-hub-brain:latest}" >/dev/null 2>&1 \
   && docker image inspect "${HUB_IMG_CADDY:-caddy:2}" >/dev/null 2>&1; then
  splash starting
  docker compose up -d --no-deps brain caddy
  mkdir -p "$(dirname "$FINISH")" && echo "$CHANNEL" > "$FINISH"
  say "Started without internet. The rest of the house downloads once the hub is online."
  exit 0
fi
rm -f "$FINISH"
phase downloading
splash downloading
# Pre-pull everything the compose file pins. A tag that no longer exists on the registry would
# otherwise surface as a wall of daemon errors from `up`, with none of the other images fetched and
# nothing started, so say which reference is missing in one line instead.
if ! PULLED="$(docker compose pull -q --ignore-buildable 2>&1)"; then
  echo "$PULLED" | sed -n 's/.*failed to resolve reference "\([^"]*\)".*/  could not fetch \1 — that pin is not on the registry/p' | sort -u
fi
# The brain this code is: the image says which commit it was built from, and one built from code that differs from this
# in what goes into it is an older brain under this code's name -- a branch's tag the registry has not caught up on, or
# the copy a flashed image brought after an update moved the code on. Each restarted the hub on the brain it already had
# and said "done". A commit that only changed the docs or the host scripts builds no new image, so that is still this
# code's. An image that names no commit predates the stamp and is taken at its word.
BRAIN_PATHS="brain app sounds releases"
built_from() { docker image inspect "$1" --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null | sed -n 's/^HUB_COMMIT=//p'; }
this_code() {
  local c; c="$(built_from "$1")"
  [ -z "$c" ] || [ "$c" = "$(git -C "$DIR" rev-parse HEAD 2>/dev/null)" ] && return 0
  # The checkout is shallow, so the image's commit may need fetching to compare against.
  git -C "$DIR" cat-file -e "$c^{commit}" 2>/dev/null || git -C "$DIR" fetch -q --depth 1 origin "$c" 2>/dev/null || return 1
  # shellcheck disable=SC2086
  git -C "$DIR" diff --quiet "$c" HEAD -- $BRAIN_PATHS
}
BRAIN_REF="${HUB_BRAIN_IMAGE:-ghcr.io/elyir-labs/home-hub-brain:latest}"
if PULL="$(docker compose pull -q brain 2>&1)" && this_code "$BRAIN_REF"; then
  echo "  brain image: $(docker image inspect "$BRAIN_REF" --format '{{index .RepoDigests 0}}' 2>/dev/null | cut -d@ -f2 | cut -c1-19)"
elif [ -n "${HUB_BRAIN_IMAGE:-}" ] && [ -n "$(built_from "$HUB_BRAIN_IMAGE")" ] && this_code "$HUB_BRAIN_IMAGE"; then
  # A flashed image brought this brain with it (firstboot.sh loaded it), and a branch's brain may not be published
  # yet. Building it again here took longer than anybody would wait in front of the splash.
  echo "  the registry doesn't have $HUB_BRAIN_IMAGE; using the copy this image brought"
else
  case "$PULL" in
    "") echo "  the brain image is from older code than this; building it here from the code above, which takes a few minutes" ;;
    *denied*|*unauthorized*|*401*|*403*) echo "  the published brain image is not public (GitHub package visibility); building it here from the code above, which takes a few minutes" ;;
    *) echo "  could not pull the brain image (no internet?); building it here from the code above, which takes a few minutes" ;;
  esac
  # Stamp what is being built. CI passes these when it publishes the image; a build here passed
  # nothing, so the brain came up calling itself "dev" with no commit -- and updates.py reads an
  # empty commit as "nobody can tell", which quietly switches update checking off on exactly the
  # hubs that had to build their own. The checkout this was built from is the answer, and it is
  # right there.
  BUILT_COMMIT="$(git -C "$DIR" rev-parse HEAD 2>/dev/null || echo "")"
  BUILT_VERSION="${VERSION:-$BRANCH-$(git -C "$DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)}"
  # A digest names an image that exists on a registry, and nothing can build one: docker refuses
  # outright with "refusing to create a tag with a digest reference". So a verified release, which
  # pins by digest on purpose, could not fall back to building at all -- the install would fail on
  # every hub that cannot reach the registry, which is the one case the fallback exists for. Build
  # under a name of this hub's own instead.
  #
  # What that costs is worth being honest about. The code is still the commit the signed record
  # named, so this is built from exactly the source the release described; what is lost is the
  # pinned binary, and with it the pinned base images the Dockerfile does not name by digest. It is
  # a weaker guarantee than pulling what CI built, and a much stronger one than not updating.
  case "${HUB_BRAIN_IMAGE:-}" in
    *@sha256:*)
      export HUB_BRAIN_IMAGE="home-hub/brain:$BUILT_VERSION"
      sed -i '/^HUB_BRAIN_IMAGE=/d' .env 2>/dev/null || true
      echo "HUB_BRAIN_IMAGE=$HUB_BRAIN_IMAGE" >> .env
      echo "  built here, so it is $HUB_BRAIN_IMAGE rather than the digest the release named" ;;
  esac
  phase building
  docker compose build -q --build-arg "HUB_VERSION=$BUILT_VERSION" --build-arg "HUB_COMMIT=$BUILT_COMMIT" brain
fi
# Which containers this is actually about to recreate. It is the difference between "a few minutes"
# for every update and the one sentence docs/updates.md has been promising since its first draft: the
# brain alone is a blink, the engine moving is a minute where the wall switches still work and the
# app does not. A service moves when the image it is about to run is not the image its container is
# running now, which catches a release that pinned a new digest and a tag that moved under an
# unchanged name alike. Anything this cannot work out is simply not said.
moving() {
  docker compose config --format json 2>/dev/null | python3 -c '
import json, subprocess, sys
def ask(*a):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=15).stdout.strip()
    except Exception: return ""
try: cfg = json.load(sys.stdin)
except Exception: sys.exit(0)
out = []
for name, svc in sorted((cfg.get("services") or {}).items()):
    want = svc.get("image") or ""
    if not want: continue
    c = svc.get("container_name") or name
    ref = ask("docker", "inspect", "--format", "{{.Config.Image}}", c)
    if not ref: continue                       # not running: it starts, and nobody notices a start
    if ref != want: out.append(name); continue
    a, b = ask("docker", "inspect", "--format", "{{.Image}}", c), ask("docker", "image", "inspect", "--format", "{{.Id}}", want)
    if a and b and a != b: out.append(name)
print(json.dumps(out))
' 2>/dev/null
}
MOVING=""
# An `if`, not a `&&`: this script runs under `set -e`, and a plain test that comes out false on
# every ordinary first install would take the installer down with it.
if [ -n "${HUB_PROGRESS:-}" ]; then MOVING="$(moving || true)"; fi
case "$MOVING" in \[*\]) phase restarting ",\"moving\":$MOVING" ;; *) phase restarting ;; esac
splash starting
# shellcheck disable=SC2086
docker compose up -d --remove-orphans $RECREATE

# A hub with a screen of its own brings the screen's side up to date too, once the house is back. It shows from
# the wall's next start; the wall is not restarted under somebody using it.
SCREEN_PENDING=${HUB_SCREEN_PENDING:-/var/lib/home-hub/screen-pending}
if [ -f /etc/systemd/system/elyir-wall.service ] && [ -x "$DIR/startup/install.sh" ]; then
  HOME_HUB_DIR="$DIR" "$DIR/startup/install.sh" --if-changed >/dev/null 2>&1 || echo "  (the screen's startup could not be brought up to date; the house is unaffected)"
elif [ -f "$SCREEN_PENDING" ] && [ -x "$DIR/startup/install.sh" ]; then
  # First boot could not set the screen up, with no internet to fetch what it needs. Now it can, and it shows now:
  # nobody is using a screen that has only ever shown the startup.
  if HOME_HUB_DIR="$DIR" "$DIR/startup/install.sh" >/dev/null 2>&1; then
    rm -f "$SCREEN_PENDING"; systemctl start --no-block elyir-wall.service >/dev/null 2>&1 || true
    echo "  the screen is set up, now that the hub is online"
  else
    echo "  (the screen still could not be set up; it tries again at the next update)"
  fi
fi

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
say "Done. On a phone or tablet on the same Wi‑Fi open:"
echo "    http://$HOSTNAME_WANTED.local      (or http://$IP)"
echo "The screen walks you through the rest. The first start takes a minute or two."
if grep -q '^HUB_SETUP_PASS=' "$SETUP_CONF" 2>/dev/null; then
  S_SSID="$(sed -n 's/^HUB_SETUP_SSID=//p' "$SETUP_CONF" | tail -1 | tr -d '"')"
  S_PASS="$(sed -n 's/^HUB_SETUP_PASS=//p' "$SETUP_CONF" | tail -1 | tr -d '"')"
  echo
  echo "With no cable, this hub makes a Wi-Fi of its own for a phone to set it up from:"
  echo "    $S_SSID    password $S_PASS"
  echo "    for its label: WIFI:T:WPA;S:$S_SSID;P:$S_PASS;;"
fi
