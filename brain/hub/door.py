# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""What the brain answers `door`, the house's end of the direct connection (door/, docs/away-direct.md).

Two questions, both asked on loopback and from nowhere else. Is this knock one of our phones? A phone proves it with
the hash of its own pass, which is what the house keeps of it (phones.py), so the knock carries no pass and nothing
that names the phone: Cloudflare, which hands it on, learns only that some phone of this house knocked. And what is
the door's certificate? Its fingerprint is what a phone learns here, from the house itself, and checks on every
connection after, so nobody between the phone and the hub can stand in for the hub.
"""
import hashlib, hmac, json, time
from pathlib import Path

KNOCK_WINDOW = 120          # seconds a knock is good for either side of now: clocks drift, a replay soon runs out


def proof(pass_hash: str, ts: int) -> str:
    """What a phone sends: HMAC-SHA256 of "knock:<ts>" under the hash of its pass. Here so the tests make the same."""
    return hmac.new(pass_hash.encode(), f"knock:{ts}".encode(), hashlib.sha256).hexdigest()


class Door:
    def __init__(self, phones, path: Path, now=time.time):
        self.phones, self.path, self.now = phones, path, now
        try: self.fingerprint = json.loads(path.read_text()).get("fingerprint") or ""
        except (OSError, ValueError): self.fingerprint = ""

    def hello(self, fingerprint: str) -> None:
        fingerprint = (fingerprint or "").strip()
        if not fingerprint or fingerprint == self.fingerprint: return
        self.fingerprint = fingerprint
        self.path.write_text(json.dumps({"fingerprint": fingerprint}))

    def knock(self, ts, sent: str) -> dict | None:
        """The phone behind this knock, or None."""
        if not isinstance(ts, int) or isinstance(ts, bool) or abs(self.now() - ts) > KNOCK_WINDOW: return None
        if not isinstance(sent, str) or len(sent) != 64: return None
        self.phones._sweep()
        for p in self.phones.data:
            for h in [p.get("hash"), *((p.get("moved_to") or {}).get("hashes") or [])]:
                if h and hmac.compare_digest(proof(h, ts), sent): return p
        return None
