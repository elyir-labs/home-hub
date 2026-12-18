# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""What a plug draws, and the most it may draw before it cuts out.

design/plug-power/: a plug's card says what it draws only while it is working ("Using 1.2 kW"), and On
otherwise, so a heater left running finds a person and a lamp or a charger stays quiet (C). Its pane says
what it draws now and since when, today hour by hour, and the totals today and this month. A plug that can
switch itself off when what is plugged in draws too much has one line under its name for it, "Cuts out
above 1,800 W", which opens into Never, 1,200 W and 1,800 W (A).

design/plug-cutout/, A in amber (18 December 2026): a plug that cut out says so on its card and its pane until
somebody presses its button, because only that button turns it back on.

The readings are other entities on the plug's own unit, found here and folded into the plug: none of them
is a device in a room. A unit with more than one outlet measures them together, so a strip gets none.
"""
import re

FLOOR = 5.0          # watts: below this a plug is never working, and the line until its idle is known
MARGIN = 5.0         # watts over what it draws idle before it counts as working
LEARN = 86400        # seconds of readings before its lowest one is believed to be its idle
LIMITS = (0, 1200, 1800)   # the answers the pane offers; 0 is Never
NEAR = 0.75          # of its limit: a load that trips one jumps past it faster than the plug reports

# Zigbee2MQTT names each reading `<address>_<property>_zigbee2mqtt`. The SONOFF plug's overload lock is
# `outlet_control_protect`; its power limit is `ac_power_max_overload` with an on/off of its own.
Z2M = re.compile(r"^0x[0-9a-f]{16}_(.+)_zigbee2mqtt$")
Z2M_ROLES = {"power": "power", "energy_today": "today", "energy_month": "month", "total_energy_consumption": "total",
             "switch_outlet_control_protect": "protect", "switch_ac_power_max_overload_enable": "limit_on",
             "ac_power_max_overload": "limit"}


def _role(e: dict, s: dict | None) -> str | None:
    m = e.get("platform") == "mqtt" and Z2M.match(str(e.get("unique_id") or ""))
    if m and m.group(1) in Z2M_ROLES: return Z2M_ROLES[m.group(1)]
    if e["entity_id"].startswith("sensor.") and ((s or {}).get("attributes") or {}).get("device_class") == "power": return "power"
    return None


def readings(entities: list, states: dict, outlets: set[str]) -> dict[str, dict[str, str]]:
    """Plug id -> role -> the entity that carries it, for every plug whose unit measures what it draws.
    `outlets` are the entities the house shows as a plug's switch."""
    by_unit: dict[str, dict[str, str]] = {}
    switches: dict[str, list[str]] = {}
    for e in entities:
        unit = e.get("device_id")
        if not unit or e.get("disabled_by"): continue
        if e["entity_id"] in outlets: switches.setdefault(unit, []).append(e["entity_id"])
        role = _role(e, states.get(e["entity_id"]))
        if role: by_unit.setdefault(unit, {}).setdefault(role, e["entity_id"])
    return {sw[0]: by_unit[unit] for unit, sw in switches.items() if len(sw) == 1 and "power" in by_unit.get(unit, {})}


def number(s: dict | None) -> float | None:
    try: return float(s["state"])
    except (TypeError, ValueError, KeyError): return None


def watts(s: dict | None) -> float | None:
    v = number(s)
    if v is None: return None
    unit = ((s or {}).get("attributes") or {}).get("unit_of_measurement") or "W"
    return v * 1000 if unit == "kW" else v


def limit(parts: dict[str, str], states: dict) -> int | None:
    """The most it may draw before it cuts out, 0 when it never does, None when it cannot be told."""
    if not {"protect", "limit_on", "limit"} <= parts.keys(): return None
    on = lambda role: (states.get(parts[role]) or {}).get("state") in ("on", "ON")
    if not (on("protect") and on("limit_on")): return 0
    v = number(states.get(parts["limit"]))
    return int(round(v)) if v is not None else None


class Idle:
    """What each plug draws when it is on and doing nothing: the lowest reading seen while on. Believed
    after a day of readings; until then a plug is working above FLOOR, so on its first day a lamp may say
    Using. Kept in settings, and only ever lowered, so it is written rarely."""
    def __init__(self, kept: dict | None = None):
        self.seen: dict[str, dict] = {k: dict(v) for k, v in (kept or {}).items()}
        self.changed = False

    def see(self, eid: str, on: bool, w: float | None, now: float):
        if not on or w is None: return
        mine = self.seen.get(eid)
        if mine is None: self.seen[eid] = {"w": w, "from": now}; self.changed = True
        elif w < mine["w"]: mine["w"] = w; self.changed = True

    def above(self, eid: str, now: float) -> float:
        mine = self.seen.get(eid)
        if not mine or now - mine["from"] < LEARN: return FLOOR
        return max(FLOOR, mine["w"] + MARGIN)

    def working(self, eid: str, on: bool, w: float | None, now: float) -> bool:
        return on and w is not None and w >= self.above(eid, now)


class Cuts:
    """Plugs that cut out, and when and at what. Nothing the plug sends says it tripped, so a cut-out is
    a plug that went off when nobody asked (no person, no hub, no automation in Home Assistant's context)
    while what it last drew was near its limit. It ends when the plug is on again. Kept in settings, so a
    restarted hub still says it."""
    def __init__(self, kept: dict | None = None):
        self.seen: dict[str, dict] = {k: dict(v) for k, v in (kept or {}).items()}
        self.changed = False
        self._drew: dict[str, list[tuple[float, float]]] = {}

    def drew(self, eid: str, on: bool, w: float | None, now: float):
        if not on or w is None: return
        r = self._drew.setdefault(eid, [])
        r.append((w, now)); del r[:-2]

    def went(self, eid: str, was: str | None, state: str, context: dict | None, lim: int | None, at: float, now: float):
        if state == "on":
            self._drew.pop(eid, None)
            if self.seen.pop(eid, None) is not None: self.changed = True
            return
        if was != "on" or state != "off": return
        drew = self._drew.pop(eid, [])
        ctx = context or {}
        if not lim or not drew or ctx.get("user_id") or ctx.get("parent_id"): return
        w, when = drew[-1]
        # The trip and its 0 W come in one message, and Home Assistant may hand on the reading first.
        if w < FLOOR and len(drew) > 1 and now - when < 5: w = drew[-2][0]
        if w >= NEAR * lim:
            self.seen[eid] = {"at": at, "watts": round(w)}
            self.changed = True

    def of(self, eid: str, on: bool) -> dict | None:
        if on and self.seen.pop(eid, None) is not None: self.changed = True
        return None if on else self.seen.get(eid)
