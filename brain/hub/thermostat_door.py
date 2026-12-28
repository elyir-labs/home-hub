# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A Nest running our own software, asking over the home network to join the house (design/thermostat-joins/, B).

It is already on the Wi-Fi, so all it lacks is the broker and the hub's login. It finds the hub by itself and
asks here, and is answered only while somebody is on Add: that is the knock, drawn exactly as a light strip's
or a garage box's (hub/strip.py holds the one job, and the panel's StripSheet draws it). "That's the one" on the
wall makes the thermostat ask on its own screen, and a Yes there is the press: the gate is on the device, as
for everything of ours. Only then does the login leave the hub, sealed to the key the thermostat sent, so
nothing else on the Wi-Fi can read it. It then reports to the house's broker, and the takeover from
design/matter-thermostat/ runs as it does for any thermostat added on Add.
"""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import time

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .words import wording

log = logging.getLogger("hub.thermostat_door")

KIND = "thermostat"
BASE = "nestlocal"            # its topics and its device's identifier: nestlocal/<serial>/..., nestlocal_<serial>
SEAL_INFO = b"elyir thermostat join v1"
ANSWER_WAIT = 120.0           # for somebody to walk to the thermostat and press Yes, as long as a strip's press
JOIN_WAIT = 90.0              # from Yes to its first word on the broker: it restarts its own service to get there
FOUND_WAIT = 60.0             # from that word to the house having a thermostat for it
ASK_SOON, ASK_LATER = 2, 15   # how often it asks: while somebody is on Add, and otherwise
UNIT = re.compile(r"[A-Za-z0-9]{6,32}")


class DoorError(Exception):
    def __init__(self, status: int, words: str):
        super().__init__(words)
        self.status, self.words = status, words


def seal(their_key: bytes, payload: dict) -> dict:
    """The login, for the thermostat alone: X25519 with a key made for this one answer, HKDF-SHA256, ChaCha20-Poly1305.
    The key is used once, so a zero nonce is safe. crates/nestlocal/src/hub/seal.rs opens it."""
    mine = X25519PrivateKey.generate()
    eph = mine.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    shared = mine.exchange(X25519PublicKey.from_public_bytes(their_key))
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=their_key + eph, info=SEAL_INFO).derive(shared)
    box = ChaCha20Poly1305(key).encrypt(bytes(12), json.dumps(payload).encode(), None)
    return {"eph": base64.b64encode(eph).decode(), "box": base64.b64encode(box).decode()}


class ThermostatDoor:
    def __init__(self, hub):
        self.hub = hub
        self._not_now: dict[str, float] = {}    # unit -> when it said Not now; asks again once Add has been reopened
        self._timer: asyncio.Task | None = None
        self._online: set[str] = set()

    @property
    def strip(self):
        return self.hub.strip

    def _job(self, unit: str | None = None) -> dict | None:
        j = self.strip.job
        if not j or j.get("kind") != KIND: return None
        return j if unit is None or j.get("unit") == unit else None

    @staticmethod
    def _key(unit: str, key: str) -> bytes:
        if not isinstance(unit, str) or not UNIT.fullmatch(unit): raise DoorError(400, wording("thermostat_door.notAThermostat"))
        try: raw = base64.b64decode(key or "", validate=True)
        except Exception: raw = b""
        if len(raw) != 32: raise DoorError(400, wording("thermostat_door.notAThermostat"))
        return raw

    def _same(self, j: dict, raw: bytes):
        # The key it first asked with, for the whole of this ask: something else on the Wi-Fi saying it is the same
        # thermostat can't answer Yes for it or be handed the login.
        if j.get("key") != raw: raise DoorError(403, wording("thermostat_door.notTheOneAsking"))

    # ---- the thermostat ----
    async def ask(self, unit: str, key: str, model: str = "") -> dict:
        raw = self._key(unit, key)
        j = self._job(unit)
        if j:
            self._same(j, raw)
            if j["state"] == "press": return {"state": "ask", "again": ASK_SOON}
            if j.get("sealed") and j["state"] == "working": return {"state": "go", **j["sealed"]}
            if j["state"] == "failed": return {"state": "wait", "again": ASK_LATER}
            return {"state": "wait", "again": ASK_SOON}
        watched = self.strip.being_watched()
        if not watched or self.strip.job or self._still_not_now(unit) or f"{BASE}:{unit}" in self.strip._dismissed:
            return {"state": "wait", "again": ASK_SOON if watched else ASK_LATER}
        self.strip.job = {"state": "knocking", "id": None, "addr": f"{BASE}:{unit}", "kind": KIND, "door": "network",
                          "unit": unit, "key": raw, "model": str(model)[:40],
                          "label": wording("thermostat_door.aThermostat"), "first": None, "at": time.time()}
        log.info("thermostat door: a thermostat is asking over the home network")
        self.strip._set("knocking")
        return {"state": "wait", "again": ASK_SOON}

    def _still_not_now(self, unit: str) -> bool:
        said = self._not_now.get(unit)
        return said is not None and self.strip.add_opened_at <= said

    async def answer(self, unit: str, key: str, yes: bool) -> dict:
        raw = self._key(unit, key)
        j = self._job(unit)
        if not j or j["state"] != "press": raise DoorError(409, wording("thermostat_door.notAsking"))
        self._same(j, raw)
        self._stop_timer()
        if not yes:
            self._not_now[unit] = time.monotonic()
            self.strip._set("failed", text=wording("thermostat_door.saidNotNow"))
            return {"state": "no"}
        try: mq = self.hub.bridge.broker()
        except Exception as e:
            log.warning("thermostat door: no broker details to hand over (%s)", e)
            self.strip._set("failed", text=wording("thermostat_door.noBroker"))
            raise DoorError(503, wording("thermostat_door.noBroker"))
        j["sealed"] = seal(raw, {k: mq.get(k) for k in ("host", "name", "port", "user", "pass")})
        self.strip._set("working", step="joining")
        self._timer = asyncio.create_task(self._wait_to_arrive(unit))
        return {"state": "go", **j["sealed"]}

    # ---- the wall ----
    def adopt(self) -> dict:
        """That's the one, on the wall: the thermostat asks too, the next time it checks."""
        self.strip._set("press")
        self._stop_timer()
        self._timer = asyncio.create_task(self._wait_for_yes())
        return self.strip.status()

    async def _wait_for_yes(self):
        await asyncio.sleep(ANSWER_WAIT)
        if (j := self._job()) and j["state"] == "press":
            self.strip._set("failed", text=wording("thermostat_door.nobodyAnswered"))

    def _stop_timer(self):
        if self._timer and not self._timer.done() and self._timer is not asyncio.current_task(): self._timer.cancel()
        self._timer = None

    # ---- arriving ----
    async def listen(self):
        from .strip import subscribe_until_answered
        await subscribe_until_answered(self.hub, "thermostat door", self._on_mqtt, f"{BASE}/+/availability")

    def _on_mqtt(self, ev):
        topic = str(ev.get("topic") or "")
        parts = topic.split("/")
        if len(parts) == 3 and parts[2] == "availability" and str(ev.get("payload") or "").strip() == "online":
            self._online.add(parts[1])

    async def _wait_to_arrive(self, unit: str):
        end = time.monotonic() + JOIN_WAIT
        while unit not in self._online and time.monotonic() < end:
            if not self._job(unit): return
            await asyncio.sleep(0.5)
        if unit not in self._online:
            if self._job(unit): self.strip._set("failed", text=wording("thermostat_door.neverArrived"))
            return
        found = await self._climate_for(unit, FOUND_WAIT)
        j = self._job(unit)
        if not j: return
        if not found:
            self.strip._set("failed", text=wording("thermostat_door.neverArrived"))
            return
        j["climate"] = found
        try: seen = await self.hub.replaced.look(found)
        except Exception as e:
            log.info("thermostat door: could not look for the one it replaces (%s)", e)
            seen = {}
        if seen.get("took"): self.strip._set("ready", took=seen["took"])
        elif seen.get("ask"): self.strip._set("replace", asks=seen["ask"])
        else: self.strip._set("room")

    async def _climate_for(self, unit: str, timeout: float) -> str | None:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            hw = await self.strip._device_for(unit.lower(), base=BASE)
            if hw:
                for d in self.hub.home.devices.values():
                    if d.hw == hw and d.capability == "climate": return d.id
            await asyncio.sleep(1)
        return None

    # ---- the questions after ----
    async def instead(self, old_id: str) -> dict:
        j = self._job()
        if not j or j["state"] != "replace": raise DoorError(409, wording("thermostat_door.notAsking"))
        took = await self.hub.replaced.take_over(j["climate"], old_id)
        self.strip._set("ready", took=took)
        return self.strip.status()

    async def as_well(self) -> dict:
        j = self._job()
        if not j or j["state"] != "replace": raise DoorError(409, wording("thermostat_door.notAsking"))
        self.strip._set("room")
        return self.strip.status()

    async def put(self, room_id: str) -> dict:
        j = self._job()
        if not j or j["state"] != "room": raise DoorError(409, wording("thermostat_door.notAsking"))
        dev = self.hub.home.devices.get(j.get("climate"))
        if dev and dev.hw:
            await self.hub.ha.send("config/device_registry/update", device_id=dev.hw, area_id=room_id)
        j["room"] = room_id
        self.strip._set("ready")
        return self.strip.status()

    def status(self, j: dict) -> dict:
        out: dict = {}
        if j.get("took"): out["took"] = j["took"]
        if j["state"] == "replace": out["asks"] = j.get("asks") or []
        if j.get("climate"): out["device"] = j["climate"]
        return out
