#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# Runs inside the x86 image, in build.sh's chroot: what a NUC needs that a cloud VM does not, then
# the hub's code and its first-boot unit. Everything else happens on the hub's first boot (firstboot.sh).
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
. /etc/home-hub.conf

# The cloud image's kernel is the virtual flavor, which leaves out the drivers for real Wi-Fi cards and
# the firmware they load. NetworkManager runs every link, cable and Wi-Fi alike, because host/network.sh
# is the one thing that talks to the network and it speaks nmcli. iw and dnsmasq are the hub's own
# setup Wi-Fi (docs/network.md, piece 5).
# A hub has no data-center card to run and seldom a screen to drive, and that firmware is most of linux-firmware's
# size, already compressed, so it is most of the image's too. Every Wi-Fi, Bluetooth and Ethernet chip's stays, and
# Intel graphics' (i915, xe), which is small and what a NUC has: the startup splash draws on it from the initramfs.
# dpkg leaves these paths out now and on every upgrade after.
{
  echo "# home-hub: a headless hub never loads these (driver-layer/host/x86-image/inside.sh)"
  for d in nvidia amdgpu radeon qcom mellanox netronome liquidio qed cxgb4 cirrus intel/ipu intel/vpu \
           ti-keystone dpaa2 mrvl/prestera ueagle-atm vsc nxp/sdma imx; do
    printf 'path-exclude=/lib/firmware/%s/*\npath-exclude=/usr/lib/firmware/%s/*\n' "$d" "$d"
  done
} > /etc/dpkg/dpkg.cfg.d/90-home-hub-firmware
# Nobody reads a manual on a hub.
printf '%s\n' 'path-exclude=/usr/share/doc/*' 'path-include=/usr/share/doc/*/copyright' 'path-exclude=/usr/share/man/*' \
  'path-exclude=/usr/share/info/*' 'path-exclude=/usr/share/locale/*' 'path-include=/usr/share/locale/en*' > /etc/dpkg/dpkg.cfg.d/91-home-hub-docs
rm -rf /usr/share/man/* /usr/share/info/* /usr/share/doc/*/[!c]* 2>/dev/null || true

# The cloud image seeds several snaps a hub has no use for. Snap stays for one thing: Chromium, which Ubuntu packages
# no other way, for a screen on the hub (decided 22 November 2026). It is seeded below with the screen's other parts.
rm -rf /var/lib/snapd/seed

# The hardware-enablement kernel, not the release's own: Hub Plus is an N100/N150, and 24.04's first kernel (6.8)
# has no driver for the N150's graphics, which leaves it with no video encoder, no HDMI sound and the firmware's
# picture only. The HWE kernel follows each newer Ubuntu release's, so newer mini PCs keep working.
KERNEL=linux-image-generic-hwe-24.04
apt-get update
apt-get install -y --no-install-recommends "$KERNEL" linux-firmware wireless-regdb network-manager wpasupplicant \
  iw dnsmasq-base avahi-daemon avahi-utils git curl ca-certificates python3 cloud-guest-utils efibootmgr dosfstools uuid-runtime rsync e2fsprogs \
  snapd cage wlr-randr xwayland bluez
# What a screen on the hub shows the panel with, carried rather than downloaded, so a first start with no internet
# (its own Wi-Fi, a cable into the modem) still shows the house on the TV: cage and its tools above, and Chromium as a
# seeded snap, installed by snapd on the first start. Its base and content snaps are named, as prepare-image wants.
snap known --remote model series=16 brand-id=generic model=generic-classic > /tmp/model.assert
snap prepare-image --classic --arch=amd64 --snap snapd --snap core26 --snap bare --snap chromium --snap gnome-core26 \
  --snap mesa-2604 --snap gtk-common-themes --snap cups /tmp/model.assert /
rm -f /tmp/model.assert
# One kernel: the newest generic one just installed. The cloud image's own and every header package go, because
# nothing on a hub builds a kernel module. And the extras that only make sense in somebody's cloud. Only what is
# installed is named, because apt refuses a whole purge over one name it does not know.
NEW="$(dpkg-query -W -f='${Depends}' "$KERNEL" | grep -o 'linux-image-[0-9][^ ,]*' | head -1 | sed 's/^linux-image-//')"
[ -n "$NEW" ] || { echo "no generic kernel installed"; exit 1; }
GONE="$(dpkg-query -W -f='${Package} ${db:Status-Status}\n' 'linux-image-*' 'linux-modules-*' 'linux-headers-*' 'linux-virtual' \
          lxd-installer open-vm-tools multipath-tools landscape-common byobu sosreport 2>/dev/null \
        | awk '$2=="installed"{print $1}' | grep -v -x -e "linux-image-$NEW" -e "linux-modules-$NEW" -e "linux-modules-extra-$NEW" -e "$KERNEL" || true)"
# shellcheck disable=SC2086
[ -z "$GONE" ] || apt-get purge -y $GONE
apt-get autoremove -y --purge || true
curl -fsSL https://get.docker.com | sh || true
command -v docker >/dev/null || { echo "docker did not install"; exit 1; }

rm -f /etc/netplan/*.yaml
printf 'network:\n  version: 2\n  renderer: NetworkManager\n' > /etc/netplan/01-home-hub.yaml
chmod 600 /etc/netplan/01-home-hub.yaml
# No cloud to ask for a configuration, and waiting for one on every boot would be minutes of nothing.
touch /etc/cloud/cloud-init.disabled
systemctl disable systemd-networkd.service systemd-networkd-wait-online.service >/dev/null 2>&1 || true
# Like the Pi image: no login, no SSH. Nothing on the hub needs either.
systemctl disable ssh.service ssh.socket >/dev/null 2>&1 || true

# Not `hub` yet: a unit takes that name when it decides to run a house (install.sh), or `screen` when the house
# already has a hub (firstboot.sh). One that started as `hub` argued with the house's real hub over hub.local
# while it was still deciding, and left neither of them holding it.
echo elyir > /etc/hostname
sed -i 's/^127\.0\.1\.1.*/127.0.1.1\telyir/' /etc/hosts; grep -q '^127\.0\.1\.1' /etc/hosts || printf '127.0.1.1\telyir\n' >> /etc/hosts

git clone --depth 1 --branch "$HOME_HUB_REF" "$HOME_HUB_REPO" /opt/home-hub
chmod +x /opt/home-hub/install.sh /opt/home-hub/driver-layer/radios.sh /opt/home-hub/driver-layer/host/firstboot.sh /opt/home-hub/driver-layer/host/move-to-drive.sh
chmod +x /opt/home-hub/driver-layer/host/move-early.sh /opt/home-hub/driver-layer/host/drive.sh
for u in home-hub-firstboot.service home-hub-move.service; do install -m 644 "/opt/home-hub/driver-layer/host/$u" "/etc/systemd/system/$u"; done
systemctl enable docker avahi-daemon NetworkManager home-hub-firstboot home-hub-move

# The stick is an installer that can hold one try, never a hub (design/move-to-drive/, stick-try): a start from it
# runs on an overlay over its system, set up in the initramfs (try-root.sh), and the mark below is what tells that
# script this root is the stick's. A tag cut before the try existed boots as before.
T=/opt/home-hub/driver-layer/host
if [ -f "$T/try.sh" ] && [ -f "$T/x86-image/try-root.sh" ] && [ -f "$T/x86-image/try-premount.sh" ]; then
  chmod +x "$T/try.sh"
  install -m 755 "$T/x86-image/try-hook.sh" /etc/initramfs-tools/hooks/home-hub-try
  install -m 755 "$T/x86-image/try-root.sh" /etc/initramfs-tools/scripts/init-bottom/home-hub-try
  install -m 755 "$T/x86-image/try-premount.sh" /etc/initramfs-tools/scripts/local-premount/home-hub-try
  echo "This root is the USB stick's own: it starts read-only under a try (driver-layer/host/x86-image/try-root.sh)." > /etc/home-hub-stick
  for u in home-hub-try.service home-hub-try.timer; do install -m 644 "$T/$u" "/etc/systemd/system/$u"; done
  systemctl enable home-hub-try.service home-hub-try.timer
  # What would write the stick's boot partitions, or trim its free blocks, doesn't run on a start from the stick.
  for u in fstrim.service apt-daily-upgrade.service grub-initrd-fallback.service; do
    mkdir -p "/etc/systemd/system/$u.d"
    printf '[Unit]\nConditionPathExists=!/run/home-hub-try/state\n' > "/etc/systemd/system/$u.d/home-hub-stick.conf"
  done
  update-initramfs -u -k all
fi

# The cloud image sends the kernel's and systemd's messages to a serial port, which a cloud VM has and a NUC does not:
# the screen stays on the boot loader's last line until the login prompt, and writing to a port nobody is listening
# on slows the boot. The screen is the only console here, and an update to GRUB keeps it so.
sed -i 's/^GRUB_CMDLINE_LINUX_DEFAULT=.*/GRUB_CMDLINE_LINUX_DEFAULT="console=tty1"/' /etc/default/grub.d/50-cloudimg-settings.cfg
update-grub

# After the maker's logo, Elyir's startup, with nothing between them, held until the hub answers (startup/). A
# tag cut before startup/splash.sh existed boots as before.
if [ -x /opt/home-hub/startup/splash.sh ]; then
  HOME_HUB_DIR=/opt/home-hub /opt/home-hub/startup/splash.sh
  install -m 644 /opt/home-hub/startup/elyir-splash.service /etc/systemd/system/elyir-splash.service
  systemctl enable elyir-splash.service
  # A first start says what it is doing, and ends on where to go next (design/first-start/).
  if [ -f /opt/home-hub/startup/elyir-first-start.service ]; then
    install -m 644 /opt/home-hub/startup/elyir-first-start.service /etc/systemd/system/elyir-first-start.service
    systemctl enable elyir-first-start.service
  fi
fi

# A USB stick is started through the firmware's removable-media path, EFI/BOOT/BOOTX64.EFI, which is shim. The cloud
# image puts Ubuntu's fallback beside it and no GRUB, so shim runs the fallback, which writes a boot entry into the
# firmware and resets the computer -- on a NUC that already has an Ubuntu entry, over and over. So GRUB and its menu
# go beside shim, the fallback goes, and an apt hook keeps it that way after shim or GRUB is updated.
fix_removable='E=/boot/efi/EFI; if [ -f $E/ubuntu/grubx64.efi ] && [ -d $E/BOOT ]; then cp $E/ubuntu/shimx64.efi $E/BOOT/BOOTX64.EFI && cp $E/ubuntu/grubx64.efi $E/ubuntu/grub.cfg $E/BOOT/ && rm -f $E/BOOT/fbx64.efi; fi'
sh -c "$fix_removable"
printf 'DPkg::Post-Invoke { "%s || true"; };\n' "$fix_removable" > /etc/apt/apt.conf.d/90-home-hub-removable-boot
ls -l /boot/efi/EFI/BOOT

# Every unit its own: a machine id made on first boot names the hub's setup Wi-Fi, among other things.
du -sh /usr/lib/firmware /usr/lib/modules /var/lib/home-hub/preload /usr/bin/docker* /var 2>/dev/null || true
apt-get clean; rm -rf /var/lib/apt/lists/*
truncate -s 0 /etc/machine-id; rm -f /var/lib/dbus/machine-id
