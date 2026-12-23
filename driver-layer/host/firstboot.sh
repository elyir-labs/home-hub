#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# The hub's first boot, for a box that was flashed rather than installed: the Home Hub image for a
# Pi, or any machine where someone dropped this unit in. Runs once (home-hub-firstboot.service),
# leaves a mark, and never runs again. Everything Pi-specific lives here, not in install.sh, so the
# install script stays the same on a NUC, a VM, or any Debian or Fedora box.
#
#   1. On a Pi 4 or 5: a USB stick boots first, so a reinstall needs no card taken out. On a Pi 5, also
#      bring the bootloader current and make sure PCIe is on, so an NVMe on any base works.
#   2. On a Pi 5 that booted from SD with an empty NVMe attached: copy itself to the NVMe and reboot
#      from it (HUB_AUTO_NVME=0 in /etc/home-hub.conf turns this off).
#   3. On a unit with its own screen (the wall's DSI panel, a Pi's monitor, a mini PC's TV), in a house
#      that already has a hub: become that hub's screen and stop there -- no second house
#      (design/companion/, C). HUB_ROLE=hub in /etc/home-hub.conf skips the look. HUB_ROLE=screen makes any display the screen (an HDMI monitor too), looks for ten
#      minutes instead of twenty seconds, and never installs a hub: finding none, it tries again at
#      the next start. A unit that looked while on no network, or with nothing to look with, looks
#      once more when it first has one (network.sh), since a look from nowhere proves nothing.
#   4. Run install.sh, which does everything a hand install would.
#   5. On a unit with its own screen: startup/install.sh, the splash and the panel full screen, started
#      now rather than at the next boot.
#
# The x86 image (x86-image/) is written to a USB stick and booted on the NUC. Moving off the stick onto
# the computer's drive happens before this runs (host/move-early.sh, at the start of the boot); by the
# time first boot gets here the hub is wherever it is staying. On a drive its root filesystem is grown to fill
# the disk; on the stick it is not, because the stick's system stays as flashed and its free space is the try's.
set -euo pipefail
MARK=${HUB_FIRSTBOOT_MARK:-/var/lib/home-hub/firstboot.done}
# A screen whose startup could not be set up, most often for want of internet: install.sh sets it up once online.
SCREEN_PENDING=${HUB_SCREEN_PENDING:-/var/lib/home-hub/screen-pending}
CONF=${HUB_CONF:-/etc/home-hub.conf}
DIR="${HOME_HUB_DIR:-/opt/home-hub}"
# shellcheck disable=SC1090
[ -f "$CONF" ] && . "$CONF"
[ -n "${HOME_HUB_BRANCH:-}" ] && export HOME_HUB_BRANCH    # an image built from a branch keeps following it (install.sh)
[ -f "$MARK" ] && exit 0
mkdir -p "$(dirname "$MARK")"
log() { printf '[home-hub] %s\n' "$*"; }

MODEL="${HUB_MODEL:-/proc/device-tree/model}"
is_pi5() { grep -qs "Raspberry Pi 5" "$MODEL"; }
booted_from_sd() { findmnt -no SOURCE / | grep -q mmcblk; }
nvme_empty() { [ -b /dev/nvme0n1 ] && [ -z "$(lsblk -no NAME /dev/nvme0n1 | tail -n +2)" ]; }

# A stick in a USB port is how a Pi is reinstalled without opening it, so the bootloader tries USB first,
# then an NVMe, then the card or eMMC. NVMe ahead of the card is also what makes the copy below stick: the
# card it was copied from can still boot. HUB_USB_FIRST=0 in /etc/home-hub.conf leaves the order alone.
boot_order() {
  case "$(tr -d '\0' < "$MODEL" 2>/dev/null)" in
    *"Raspberry Pi 5"*|*"Compute Module 5"*) echo 0xf164 ;;
    *"Raspberry Pi 4"*|*"Compute Module 4"*) echo 0xf14 ;;
  esac
}
usb_first() {
  local want cur tmp
  [ "${HUB_USB_FIRST:-1}" = "1" ] || return 0
  want="$(boot_order)"; [ -n "$want" ] && command -v rpi-eeprom-config >/dev/null 2>&1 || return 0
  cur="$(rpi-eeprom-config 2>/dev/null)" || return 0
  printf '%s\n' "$cur" | grep -qx "BOOT_ORDER=$want" && return 0
  tmp="$(mktemp)"
  # Under [all] when the config has sections: appended at the end it could land in a conditional one.
  printf '%s' "$cur" | awk -v w="BOOT_ORDER=$want" '
    /^BOOT_ORDER=/ { if (!done) print w; done = 1; next }
    { print }
    /^\[all\]/ && !done { print w; done = 1 }
    END { if (!done) print w }' > "$tmp"
  if rpi-eeprom-config --apply "$tmp" >/dev/null 2>&1; then log "a USB stick now boots first, from the next start"
  else log "could not change the boot order; a reinstall still works from the card"; fi
  rm -f "$tmp"
}

if is_pi5; then
  log "Raspberry Pi 5: bootloader and PCIe"
  rpi-eeprom-update -a >/dev/null 2>&1 || true
  CFG=/boot/firmware/config.txt
  if [ -f "$CFG" ] && ! grep -q '^dtparam=pciex1' "$CFG" && [ ! -d /proc/device-tree/hat ]; then
    printf '\n# home-hub: NVMe on a base without a HAT EEPROM\ndtparam=pciex1\n' >> "$CFG"    # harmless with nothing attached
    log "enabled PCIe in config.txt (takes effect on the next boot)"
  fi
  usb_first                           # after -a, which would stage the old order over it
  if [ "${HUB_AUTO_NVME:-1}" = "1" ] && booted_from_sd && nvme_empty; then
    log "empty NVMe found while running from SD: copying the system across, then rebooting from it"
    if ! command -v rpi-clone >/dev/null 2>&1; then
      curl -fsSL https://raw.githubusercontent.com/geerlingguy/rpi-clone/master/install | bash >/dev/null 2>&1 || true
    fi
    if command -v rpi-clone >/dev/null 2>&1 && rpi-clone -U nvme0n1 >/dev/null 2>&1; then
      touch "$MARK"                     # this SD is done; the NVMe copy has no mark yet and finishes the job
      log "copied; rebooting from the NVMe"
      reboot; exit 0
    fi
    log "could not copy to the NVMe; carrying on from the SD card"
  fi
else
  usb_first
fi

if [ "${HUB_IMAGE:-}" = x86 ] && [ -e "${HUB_TRY_RUN:-/run/home-hub-try}/state" ]; then
  log "running from the USB stick: its system is left as it was flashed"
elif [ "${HUB_IMAGE:-}" = x86 ]; then
  SYS_BLOCK="${HUB_SYS_BLOCK:-/sys/block}"
  ROOT_PART="$(findmnt -no SOURCE /)"
  ROOT_DISK="$(lsblk -no PKNAME "$ROOT_PART" | head -1)"
  PARTN="$(cat "$SYS_BLOCK/$ROOT_DISK/$(basename "$ROOT_PART")/partition" 2>/dev/null || true)"
  if [ -n "$PARTN" ] && growpart "/dev/$ROOT_DISK" "$PARTN" >/dev/null 2>&1; then
    resize2fs "$ROOT_PART" >/dev/null 2>&1 || true
    log "the system now fills its disk"
  fi
fi

# Any screen plugged in at first boot is there to show the house: neither image has a desktop, and a mini PC's
# HDMI is most often the living room TV (design/living-room/). This screen can say otherwise later.
screen_here() {
  local drm="${HUB_DRM:-/sys/class/drm}"
  { [ "${HUB_ROLE:-}" = screen ] || grep -qsx connected "$drm"/card*-*/status; } && [ -x "$DIR/startup/install.sh" ]
}
# The panel now, not at the next boot: on the image the splash is still up and the wall takes over from it.
wall_now() { systemctl start --no-block elyir-wall.service >/dev/null 2>&1 || true; }
set_conf() { { grep -v "^$1=" "$CONF" 2>/dev/null || true; echo "$1=\"$2\""; } > "$CONF.new" && mv "$CONF.new" "$CONF"; }

if screen_here && [ "${HUB_ROLE:-}" != hub ]; then
  command -v avahi-browse >/dev/null 2>&1 || apt-get install -y --no-install-recommends avahi-utils >/dev/null 2>&1 || true
  log "a screen of its own: is there already a hub on this Wi-Fi?"
  [ "${HUB_ROLE:-}" = screen ] && export FIND_FOR=600
  LOOKED=0; HUB=$("$DIR/startup/find-hub.sh") || LOOKED=$?
  if [ "$LOOKED" = 0 ]; then
    log "found the house's hub at $HUB: this unit is its screen, not a second house"
    # Its own name on the network, never the hub's. avahi makes a second one screen-2.
    hostnamectl set-hostname screen 2>/dev/null || echo screen > /etc/hostname
    sed -i "s/127\.0\.1\.1.*/127.0.1.1\tscreen/" /etc/hosts 2>/dev/null || true
    # A unit that was a hub before stops being one: nothing may bring its house back (the watchdog does,
    # every few minutes), and nothing may announce it as a hub, or another screen could join it.
    if systemctl list-unit-files 'home-hub-*' >/dev/null 2>&1; then
      # shellcheck disable=SC2046
      systemctl disable --now $(systemctl list-unit-files 'home-hub-*.timer' 'home-hub-*.path' --no-legend 2>/dev/null | awk '{print $1}') >/dev/null 2>&1 || true
    fi
    if [ -f "$DIR/driver-layer/docker-compose.yml" ] && command -v docker >/dev/null 2>&1; then
      (cd "$DIR/driver-layer" && docker compose down >/dev/null 2>&1) || true
    fi
    if [ -f "${HUB_AVAHI:-/etc/avahi/services}/home-hub.service" ]; then
      rm -f "${HUB_AVAHI:-/etc/avahi/services}/home-hub.service"
      systemctl reload-or-restart avahi-daemon >/dev/null 2>&1 || true
    fi
    set_conf HUB_ROLE screen
    set_conf ELYIR_READY_URL "$HUB/alive"
    set_conf ELYIR_PANEL_URL "$HUB/?screen=1"
    HOME_HUB_DIR="$DIR" "$DIR/startup/install.sh" && wall_now || log "could not set up the screen"
    touch "$MARK"
    log "done: the house's hub asks this screen in"
    exit 0
  fi
  if [ "${HUB_ROLE:-}" = screen ]; then
    # Told it is a screen: becoming a second hub beside the house's real one is the one thing it must not do.
    log "no hub found on this Wi-Fi. This unit is set to be a screen, so it will look again at the next start"
    exit 1
  fi
  log "no hub found: this unit will run the house"
  # On nothing yet, the look found no hub because it could see no house. A unit waiting to be told its
  # Wi-Fi on its own screen always starts this way, so it looks once more when it first gets onto a
  # network (network.sh, look_again), before anybody has made a house on it. The same when it had nothing
  # to look with (find-hub.sh says 2), which a first start with no internet cannot fetch.
  if [ "$LOOKED" = 2 ] || ! ip -4 route show default 2>/dev/null | grep -q .; then
    : > "${HUB_LOOK_AGAIN:-/var/lib/home-hub/look-again}"
    log "...it could not see the house's network yet, so it will look once more when it can"
  fi
fi

# The containers a flashed image carries (pi-image/, x86-image/): enough to serve the Wi-Fi step before
# the hub has any internet (docs/network.md, piece 5). Loaded once and deleted, because the disk wants
# the room more than a second copy.
PRELOAD="${HUB_PRELOAD:-/var/lib/home-hub/preload}"
if ls "$PRELOAD"/*.tar >/dev/null 2>&1 && command -v docker >/dev/null 2>&1; then
  systemctl start docker >/dev/null 2>&1 || true
  log "loading the containers this image carries, so it can start before it has internet"
  [ -x "$DIR/startup/say.sh" ] && "$DIR/startup/say.sh" step unpacking
  for t in "$PRELOAD"/*.tar; do docker load -i "$t" >/dev/null 2>&1 && rm -f "$t"; done
fi

log "installing the hub"
if [ -x "$DIR/install.sh" ]; then
  HOME_HUB_DIR="$DIR" "$DIR/install.sh"
else
  curl -fsSL https://raw.githubusercontent.com/elyir-labs/home-hub/main/install.sh | HOME_HUB_DIR="$DIR" bash
fi
# A unit with a screen of its own starts the way every Elyir product does.
if screen_here; then
  log "a screen of its own: Elyir's startup"
  if HOME_HUB_DIR="$DIR" "$DIR/startup/install.sh"; then wall_now
  else touch "$SCREEN_PENDING"; log "could not set up the screen's startup; the hub is unaffected, and tries again once it is online"; fi
fi
touch "$MARK"
log "done"
