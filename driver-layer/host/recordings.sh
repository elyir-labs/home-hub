#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# Where camera recordings are kept: a USB drive plugged into the hub, never the hub's own disk
# (design/recording-on/, A). The brain asks on the screen; this finds the drives, mounts the chosen one and
# starts the recorder. Three ways in:
#
#   recordings.sh                  write brain-data/recordings.json: the USB drives plugged in, how much room each
#                                  has, and the drive recordings go to. At boot and whenever a USB drive comes or goes
#                                  (the udev rule install.sh writes); a drive that comes back is mounted again.
#   recordings.sh (with a request) brain-data/recordings.request names a WANT:
#       on      {"serial": ..., "erase": bool} mount that drive, make our folder on it, and start the recorder
#       off     stop the recorder, unmount the drive, and leave everything on it where it is
#       clear   stop the recorder, delete every clip it kept, and start it again
#
# THE REQUEST NAMES A WANT AND A SERIAL, NEVER A DEVICE OR A COMMAND, and the serial is looked up here among
# the USB drives plugged in now. A disk with anything of the system mounted from it is never offered. Files
# already on the drive are left alone: recordings go in a folder of their own. A drive the hub can't write to is
# erased only when the request says erase, which the brain sends only after the word was typed on the screen.
#
# If the drive is missing, recordings must not fall onto the hub's own disk. The mount point is made immutable
# while nothing is mounted on it, so the recorder can't create its folder there and does not start.
set -uo pipefail
DIR="${HOME_HUB_DIR:-/opt/home-hub}"
DL="$DIR/driver-layer"; DATA="$DL/brain-data"
REQ="$DATA/recordings.request"; STATE="$DATA/recordings.json"; LOG="$DATA/recordings.log"
ENV="$DL/.env"; VAR="${HUB_VAR:-/var/lib/home-hub}"; FSTAB="${HUB_FSTAB:-/etc/fstab}"
MNT="${HUB_REC_MNT:-/mnt/home-hub-recordings}"; PEEK="${HUB_PEEK:-/run/home-hub-peek}"
REC="$MNT/home-hub-recordings"
KEPT="$VAR/recordings.drive"     # serial and filesystem id of the drive recordings go to
WRITABLE="ext4 exfat vfat ntfs btrfs xfs"

set_env() { if grep -q "^$1=" "$ENV"; then sed -i "s|^$1=.*|$1=$2|" "$ENV"; else echo "$1=$2" >> "$ENV"; fi; }
del_env() { sed -i "/^$1=/d" "$ENV"; }
can() { grep '^HOST_CAN=' "$ENV" 2>/dev/null | cut -d= -f2- | tr ',' '\n' | grep -qx cameras; }
mounted() { findmnt -rno TARGET "$MNT" >/dev/null 2>&1; }
kept() { sed -n "s/^$1=//p" "$KEPT" 2>/dev/null | head -1; }

# Every USB disk with nothing of the system on it, one line each, tab-separated:
# disk serial model bytes  best-partition fstype uuid
# The best partition is the largest with a filesystem the hub can write; a disk with none gives empty fields.
drives() {
  lsblk -J -b -o NAME,TYPE,TRAN,SERIAL,MODEL,SIZE,FSTYPE,UUID,MOUNTPOINT 2>/dev/null | python3 -c '
import json, sys
writable, mnt, peek = sys.argv[1].split(), sys.argv[2], sys.argv[3]
def mounts(d):
    out = [d.get("mountpoint")] if d.get("mountpoint") else []
    for c in d.get("children") or []: out += mounts(c)
    return out
for d in json.load(sys.stdin).get("blockdevices") or []:
    if d.get("type") != "disk" or d.get("tran") != "usb": continue
    if any(not (m == mnt or m.startswith(mnt + "/") or m.startswith(peek + "/")) for m in mounts(d)): continue
    parts = [c for c in d.get("children") or [] if c.get("type") == "part"] or [d]
    ok = sorted((p for p in parts if (p.get("fstype") or "") in writable), key=lambda p: -int(p.get("size") or 0))
    best = ok[0] if ok else {}
    row = [d["name"], (d.get("serial") or "").strip(), (d.get("model") or "").strip(), str(d.get("size") or 0),
           best.get("name") or "", best.get("fstype") or "", best.get("uuid") or ""]
    print("\t".join(x.replace("\t", " ") for x in row))
' "$WRITABLE" "$MNT" "$PEEK"
}

# Free bytes on a partition, looked at read-only and without replaying a journal.
free_on() {
  local p="$1" fs="$2" m="$PEEK/$1" n
  mkdir -p "$m"
  case "$fs" in ext4) mount -o ro,noload "/dev/$p" "$m" ;; ntfs) mount -t ntfs3 -o ro "/dev/$p" "$m" ;; *) mount -o ro "/dev/$p" "$m" ;; esac 2>/dev/null \
    || { rmdir "$m" 2>/dev/null; echo 0; return; }
  n="$(df -B1 --output=avail "$m" 2>/dev/null | tail -1 | tr -d ' ')"
  umount "$m" 2>/dev/null; rmdir "$m" 2>/dev/null
  echo "${n:-0}"
}

write_state() {
  local rows="" disk serial model size part fs uuid free used=""
  while IFS=$'\t' read -r disk serial model size part fs uuid; do
    [ -n "$disk" ] || continue
    if [ "$serial" = "$(kept serial)" ] && mounted; then
      free="$(df -B1 --output=avail "$MNT" 2>/dev/null | tail -1 | tr -d ' ')"; used="$serial"
    elif [ -n "$part" ]; then free="$(free_on "$part" "$fs")"
    else free=0; fi
    rows="$rows$(printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$disk" "$serial" "$model" "$size" "$fs" "${free:-0}")"$'\n'
  done < <(drives)
  printf '%s' "$rows" | python3 -c '
import json, sys, time
can, on, mounted, used, kept, model, asked = sys.argv[1:8]
drives = []
for line in sys.stdin.read().splitlines():
    name, serial, mdl, size, fs, free = (line.split("\t") + [""] * 6)[:6]
    drives.append({"name": name, "serial": serial, "model": mdl, "bytes": int(size or 0), "fs": fs or None,
                   "writable": bool(fs), "free": int(free or 0), "recording": bool(used) and serial == used})
out = {"at": int(time.time()), "can": can == "1", "on": on == "1", "mounted": mounted == "1", "drives": drives,
       "drive": {"serial": kept, "model": model} if kept else None}
if asked: out["asked"] = json.loads(asked)
print(json.dumps(out))' "$(can && echo 1 || echo 0)" "$(grep -q '^HUB_RECORDINGS=.' "$ENV" 2>/dev/null && echo 1 || echo 0)" \
    "$(mounted && echo 1 || echo 0)" "$used" "$(kept serial)" "$(kept model)" "${1:-}" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
}

said() { write_state "$(python3 -c 'import json,sys; print(json.dumps({sys.argv[1]: sys.argv[2]}))' "$1" "$2")"; }

# The mount point holds nothing of its own, and while nothing is mounted on it nothing can be written there.
guard() { mkdir -p "$MNT"; mounted || chattr +i "$MNT" 2>/dev/null || true; }
unguard() { chattr -i "$MNT" 2>/dev/null || true; }

mount_it() {
  local uuid fs opts
  uuid="$(kept uuid)"; fs="$(kept fs)"; [ -n "$uuid" ] || return 1
  case "$fs" in ntfs) fs=ntfs3 ;; esac
  opts="nofail,noatime,x-systemd.device-timeout=5s"
  sed -i "\\| $MNT |d" "$FSTAB" 2>/dev/null
  echo "UUID=$uuid $MNT ${fs:-auto} $opts 0 0" >> "$FSTAB"
  mounted && return 0
  mkdir -p "$MNT"; unguard
  mount "$MNT" 2>/dev/null || mount -t "${fs:-auto}" "UUID=$uuid" "$MNT" 2>/dev/null || { guard; return 1; }
  mkdir -p "$REC"
}

recorder() {   # up or down
  cd "$DL" || return
  if [ "$1" = up ]; then ./host-tier.sh >/dev/null 2>&1; docker compose up -d frigate
  else docker compose --profile cameras rm -sf frigate; fi
}

touch "$ENV"
{
if [ -f "$REQ" ]; then
  WANT="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("want",""))' "$REQ" 2>/dev/null)"
  SERIAL="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("serial",""))' "$REQ" 2>/dev/null)"
  ERASE="$(python3 -c 'import json,sys; print(1 if json.load(open(sys.argv[1])).get("erase") is True else 0)' "$REQ" 2>/dev/null)"
  rm -f "$REQ"
  echo "--- $(date -Is) recordings: ${WANT:-<nothing>} ${SERIAL:+on $SERIAL}${ERASE:+ erase=$ERASE}"
  case "$WANT" in
    on)
      can || { said refused hub; exit 0; }
      ROW="$(drives | awk -F'\t' -v s="$SERIAL" 'NF && s != "" && $2 == s' | head -1)"
      [ -n "$ROW" ] || { said refused gone; exit 0; }
      IFS=$'\t' read -r disk serial model size part fs uuid <<<"$ROW"
      if [ -z "$part" ]; then
        [ "$ERASE" = 1 ] || { said refused unwritable; exit 0; }
        echo "erasing /dev/$disk ($model, $serial)"
        wipefs -a "/dev/$disk" >/dev/null 2>&1
        printf 'label: gpt\n,,L\n' | sfdisk -q "/dev/$disk" >/dev/null 2>&1
        udevadm settle 2>/dev/null; partprobe "/dev/$disk" 2>/dev/null; udevadm settle 2>/dev/null
        part="$(lsblk -lno NAME,TYPE "/dev/$disk" 2>/dev/null | awk '$2=="part" {print $1; exit}')"
        [ -n "$part" ] && mkfs.ext4 -q -F -L Recordings "/dev/$part" >/dev/null 2>&1 \
          || { said refused erase; exit 0; }
        udevadm settle 2>/dev/null
        fs=ext4; uuid="$(lsblk -no UUID "/dev/$part" 2>/dev/null | head -1)"
      fi
      if mounted && [ "$(kept serial)" != "$serial" ]; then recorder down; umount "$MNT" 2>/dev/null; fi
      mkdir -p "$VAR"
      printf 'serial=%s\nuuid=%s\nfs=%s\nmodel=%s\n' "$serial" "$uuid" "$fs" "$model" > "$KEPT"
      mount_it || { rm -f "$KEPT"; sed -i "\\| $MNT |d" "$FSTAB" 2>/dev/null; said refused open; exit 0; }
      set_env HUB_RECORDINGS "$REC"
      recorder up
      said "done" on
      ;;
    off)
      recorder down
      del_env HUB_RECORDINGS
      (cd "$DL" && ./host-tier.sh >/dev/null 2>&1)
      umount "$MNT" 2>/dev/null; sed -i "\\| $MNT |d" "$FSTAB" 2>/dev/null
      rm -f "$KEPT"; guard
      said "done" off
      ;;
    clear)
      mounted || { said refused unplugged; exit 0; }
      recorder down
      rm -rf "${REC:?}"/* "$DATA/frigate/frigate.db" "$DATA/frigate/frigate.db-shm" "$DATA/frigate/frigate.db-wal"
      recorder up
      said "done" clear
      ;;
    *)
      echo "not something this hub knows how to do with recordings: ${WANT:-<nothing>} -- nothing done"
      write_state; exit 0
      ;;
  esac
  exit 0
fi

# A drive came or went, or the hub started. The recording drive plugged back in is mounted and the recorder
# started; gone, the recorder is stopped so nothing waits on a folder that isn't there.
if [ -s "$KEPT" ] && grep -q '^HUB_RECORDINGS=.' "$ENV"; then
  here="$(drives | awk -F'\t' -v s="$(kept serial)" '$2 == s' | head -1)"
  if [ -n "$here" ] && ! mounted; then mount_it && recorder up
  elif [ -z "$here" ] && mounted; then recorder down; umount -l "$MNT" 2>/dev/null; guard
  elif [ -z "$here" ]; then guard; fi
fi
write_state
} >> "$LOG" 2>&1
