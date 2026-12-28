# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""What may wake somebody (design/urgent/, A with B's list, 21 December 2026).

The house's short list of `alert` messages, and the only things in it that sound on a phone at any hour: a way
into the house left open or unlocked while it is night or nobody is home, somebody at the door, and smoke, carbon
monoxide or water. Each phone has a switch for the lot and one for each (phones.py, `tells`).

A door is told once it has been left for ten minutes, or as night falls or the last person leaves if it had been
left by then. Something put right says so, once, in the same notification and without a sound (pusher.py), so
nobody reads an old worry as a new one. A thing that stops answering has not been put right.
"""
import re, time
from datetime import datetime

from .happened import lasted
from .health import when as day_of
from .messages import said
from .rules import BEDTIME, bedtime_of

LEFT = 600                 # a door open this long has been left open
NIGHT = tuple(int(x) for x in BEDTIME.split(":"))   # night is from the home's bedtime until seven
MORNING = (7, 0)
AGAIN = 12 * 3600          # the same door, still not seen to, is told again no sooner than this
RING_EVERY = 60            # one press or five in a minute is one person at the door

KINDS = ("door_open", "door_unlocked", "garage_open", "doorbell", "smoke", "water")
STARTS = {"urgent": True, "look": True, "kinds": {k: k != "doorbell" for k in KINDS}}
AT_ONCE = ("smoke", "water")

KIND_OF = {"smoke": "smoke", "co": "smoke", "water": "water"}
MESSAGE = {"door_open": "door.left_open", "door_unlocked": "door.unlocked", "garage_open": "garage.left_open",
           "smoke": "smoke.found", "co": "co.found", "water": "water.found"}
# A contact on one of these is not a way into the house. The driver says "window" when it knows; the rest only a name can.
NOT_A_DOOR = re.compile(r"\b(windows?|fridge|refrigerator|freezer|cabinet|cupboard|closet|wardrobe|pantry|drawer|mail ?box|safe|oven|dishwasher|washer|dryer)\b", re.I)
UNKNOWN = (None, "", "unknown", "unavailable")


def checked(tells) -> dict:
    """What a phone asked for, over what every phone starts with. ValueError when it is not that shape."""
    if not isinstance(tells, dict): raise ValueError("tells must be an object")
    kinds = tells.get("kinds", {})
    if not isinstance(kinds, dict): raise ValueError("kinds must be an object")
    out = {k: tells.get(k, STARTS[k]) for k in ("urgent", "look")}
    out["kinds"] = {k: kinds.get(k, STARTS["kinds"][k]) for k in KINDS}
    if not all(isinstance(v, bool) for v in (out["urgent"], out["look"], *out["kinds"].values())): raise ValueError("a switch is on or off")
    return out


def wants(phone: dict, kind: str | None) -> bool:
    """Whether this phone is told a thing of this kind; None is an ordinary Needs a look line."""
    tells = checked(phone.get("tells") or {})
    return tells["look"] if kind is None else tells["urgent"] and tells["kinds"].get(kind, True)


def is_night(now: float, tz, bedtime: str | None = None) -> bool:
    t = datetime.fromtimestamp(now, tz)
    at, start = (t.hour, t.minute), NIGHT
    if bedtime:
        h, m = (int(x) for x in bedtime.split(":")[:2])
        if h >= 18 or (h, m) < MORNING: start = (h, m)      # a bedtime in the day is a night worker's, not the night
    return start <= at < MORNING if start < MORNING else at >= start or at < MORNING


def clock(ts: float, tz, now: float) -> str:
    """'2:04 AM', or the day when it was longer ago than a clock can say."""
    return datetime.fromtimestamp(ts, tz).strftime("%-I:%M %p") if now - ts < 20 * 3600 else day_of(ts, tz, now)


class Urgent:
    def __init__(self, hub):
        self.hub = hub
        self.open: dict[str, dict] = {}       # "kind|id" -> {"since", "told", "phones"}; pusher.py keeps it across a restart
        self._rang: dict[str, float] = {}

    # ---- what the house can see ----
    def things(self) -> list[dict]:
        """Everything that could be left open, each {key, kind, what, id, name, bad: True | False | None, since}."""
        out = []
        def add(what, id, name, state, bad, since):
            kind = KIND_OF.get(what, what)
            out.append({"key": f"{what}|{id}", "kind": kind, "what": what, "id": id, "name": name,
                        "bad": None if state in UNKNOWN else bad, "since": since})
        for d in self.hub.home.devices.values():
            if d.capability == "contact":
                if d.attrs.get("device_class") != "window" and not NOT_A_DOOR.search(d.name): add("door_open", d.id, d.name, d.state, d.state == "on", d.since)
            elif d.capability == "lock":
                add("door_unlocked", d.id, d.name, d.state, d.state in ("unlocked", "open"), d.since)
            elif d.capability == "cover" and d.attrs.get("device_class") == "garage":
                add("garage_open", d.id, d.name, d.state, d.state != "closed", d.since)
        for eid, h in self.hub.home.hazards.items():
            add(h["what"], eid, h["name"], h["state"], h["state"] == "on", h["since"])
        return out

    def has(self) -> dict:
        """Which of the list anything in this house reports, so a phone can say so of the rest."""
        kinds = {t["kind"] for t in self.things()} | ({"doorbell"} if self.hub.home.bells else set())
        return {k: k in kinds for k in KINDS}

    def matters(self, now: float) -> bool:
        return self.hub.presence.somebody is False or is_night(now, self.hub.tz, bedtime_of(self.hub.settings))

    # ---- what is new ----
    def take(self, now: float) -> tuple[list[dict], list[dict]]:
        """(what to tell now, what was put right since it was told). Each is a line, with its `kind` and `key`."""
        things, news, righted = self.things(), [], []
        matters = self.matters(now)
        for t in things:
            o = self.open.get(t["key"])
            if t["bad"] is None: continue
            if not t["bad"]:
                if o:
                    del self.open[t["key"]]
                    if o.get("told"): righted.append({**self._line(t, o, now, right=True), "phones": o.get("phones") or []})
                continue
            if not o: o = self.open[t["key"]] = {"since": min(t["since"] or now, now), "told": None, "phones": []}
            if t["kind"] not in AT_ONCE and (now - o["since"] < LEFT or not matters): continue
            if o["told"] and now - o["told"] < AGAIN: continue
            o["told"] = now
            news.append(self._line(t, o, now))
        here = {t["key"] for t in things}
        for k, o in list(self.open.items()):
            if k not in here and now - (o["told"] or o["since"]) > AGAIN: del self.open[k]
        return news, righted

    def _line(self, t: dict, o: dict, now: float, right: bool = False) -> dict:
        holes = {"name": t["name"], "when": clock(now if right else o["since"], self.hub.tz, now), "lasted": lasted(now - o["since"])}
        return {**said(MESSAGE[t["what"]], "right" if right else None, **holes), "subject": t["id"], "kind": t["kind"], "open": t["key"]}

    def rang(self, camera: str, now: float | None = None) -> dict | None:
        """The line for a press of the doorbell, or None for one more press by the same person."""
        now = now or time.time()
        if now - self._rang.get(camera, 0) < RING_EVERY: return None
        self._rang[camera] = now
        d = self.hub.home.devices.get(camera)
        return {**said("door.rang", name=d.name if d else camera), "subject": camera, "kind": "doorbell"}
