#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# Lets the hub back into its own engine when the engine has refused both its key and its password
# (design/reconnecting/, A). The brain made that account at setup and keeps its password; when even the
# password is refused, the one way left is the engine's own command for setting a new one, which runs only
# with the engine stopped and only from here.
#
# home-hub-rekey.path starts this when brain-data/rekey.request appears. THE REQUEST CARRIES NOTHING:
# the account is the one the brain wrote down at setup, read from settings.json and checked against the
# shape the brain gives every name it makes, and the new password is made here. The answer goes to
# brain-data/rekey.json, readable only by root, which is who the brain runs as.
#
# Safe to run by hand.
set -uo pipefail
DIR="${HOME_HUB_DIR:-/opt/home-hub}"
DL="$DIR/driver-layer"; DATA="$DL/brain-data"
REQ="$DATA/rekey.request"; OUT="$DATA/rekey.json"; LOG="$DATA/rekey.log"

[ -f "$REQ" ] || exit 0
rm -f "$REQ" "$OUT"

answer() {  # ok, password or reason
  umask 077
  python3 -c 'import json,sys,time; ok=sys.argv[1]=="1"; print(json.dumps({"at": int(time.time()), "ok": ok, ("password" if ok else "why"): sys.argv[2]}))' \
    "$1" "$2" > "$OUT.tmp" && mv "$OUT.tmp" "$OUT"
}

{
  echo "--- $(date -Is) rekey"
  user="$(python3 -c 'import json,sys; print(((json.load(open(sys.argv[1])).get("ha") or {}).get("username") or ""))' "$DATA/settings.json" 2>/dev/null)"
  if ! printf '%s' "$user" | grep -Eq '^[a-z0-9]{1,24}$'; then
    echo "no account this hub made: ${user:-<none>} -- nothing done"
    answer 0 "not an account this hub made"; exit 1
  fi
  pw="$(python3 -c 'import secrets; print(secrets.token_urlsafe(18))')"
  cd "$DL" || exit 1
  docker compose stop homeassistant
  if docker compose run --rm --no-deps --entrypoint python3 homeassistant \
       -m homeassistant --script auth --config /config change_password "$user" "$pw"; then
    echo "a new password for $user"
    answer 1 "$pw"
  else
    echo "the engine would not set a new password for $user"
    answer 0 "the engine would not set a new password"
  fi
  docker compose up -d homeassistant
} >> "$LOG" 2>&1
