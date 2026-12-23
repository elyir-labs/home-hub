#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# The door sensor's rules and the bytes it sends, built and run on this computer; no Nordic toolchain needed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cc -std=c11 -Wall -Wextra -Werror -o "$out/door_test" "$here/door_test.c" "$here/../src/door.c"
"$out/door_test"
cc -std=c11 -Wall -Wextra -Werror -o "$out/wire_test" "$here/wire_test.c" "$here/../src/wire.c"
"$out/wire_test" > "$out/said"
python3 - "$here/advert-vectors.json" "$out/said" <<'PY'
import json, sys
want = json.load(open(sys.argv[1]))
said = dict(line.split() for line in open(sys.argv[2]))
wrong = [k for k in said if said[k] != want[k]["hex"]]
for k in wrong: print(f"FAIL {k}: firmware {said[k]}, vectors {want[k]['hex']}")
if wrong or set(said) != set(want) - {"id"}: sys.exit(1)
print("bytes on the air: all match advert-vectors.json")
PY
