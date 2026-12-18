# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The garage door boards the house has, as the broker shows them.

A board of ours on a garage door (garage/README.md) is a door to the house the ordinary way: it
announces itself and Home Assistant makes it a device, and nothing here is needed for that. What
this keeps is the little the house has no other way to know, and only for one purpose: a fix has
to reach a board where it is, on a garage ceiling, and not where the cable is.

  garage/<chip>/status   online | offline     the board's own word, and the broker's when it goes
  garage/<chip>/fw       what it runs          retained, on every arrival
  garage/<chip>/board    watch | door          which program it is; a board takes only its own
  garage/<chip>/update   what it did with an offer

The offering itself is hub/bridge_updates.py's, where a garage board is a third kind beside a
bridge and a light strip. The board's half is the light strip's own code
(strip/firmware/main/fwupdate.h).
"""
import asyncio

from .strip import subscribe_until_answered

BASE = "garage"


class Garages:
    def __init__(self, hub):
        self.hub = hub
        self.boards: dict[str, dict] = {}
        self._sub = None

    async def listen(self):
        self._sub = await subscribe_until_answered(self.hub, "garage", self._on_mqtt, f"{BASE}/#")

    def _on_mqtt(self, ev):
        topic = (ev or {}).get("topic") or ""
        payload = (ev or {}).get("payload")
        parts = topic.split("/")
        # A board that works two doors says the second's with a 2 after the leaf (said.h): door2, door2/said.
        which = {"door": 0, "door2": 1}
        if len(parts) == 4 and parts[0] == BASE and parts[2] in which and parts[3] == "said":
            # What a board that moves its door has seen it do (garage/firmware/main/said.h, detail).
            # Read here only while that door is being set up (hub/strip.py, heard_detail).
            if door := getattr(self.hub, "strip", None): door.heard_detail(parts[1], str(payload or ""), which[parts[2]])
            return
        if len(parts) != 3 or parts[0] != BASE: return
        id_, leaf = parts[1], parts[2]
        if leaf in which:
            # The door's own news, which the house already takes from the board's announcement. Read
            # here only while the door is being watched for the first time (hub/strip.py, heard_door).
            if door := getattr(self.hub, "strip", None): door.heard_door(id_, str(payload or "").strip(), which[leaf])
            return
        if leaf == "doors":
            self.boards.setdefault(id_, {})["doors"] = 2 if str(payload or "").strip() == "2" else 1
            return
        if leaf not in ("status", "fw", "board", "update"): return
        b = self.boards.setdefault(id_, {})
        if leaf == "status":
            b["online"] = str(payload).strip() == "online"
            # A board being let in by a press is waited for by the one who opened the door (hub/strip.py).
            if b["online"] and (door := getattr(self.hub, "strip", None)): door.arrived(BASE, id_)
        elif leaf == "board": b["board"] = str(payload or "").strip() or None
        elif fw := getattr(getattr(self.hub, "bridge", None), "firmware", None):
            if leaf == "fw": fw.heard_fw(id_, str(payload or "").strip(), kind="garage")
            else: asyncio.ensure_future(fw.heard(id_, str(payload or ""), kind="garage"))
