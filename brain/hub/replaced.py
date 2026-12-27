# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A new thermostat in place of the old one (design/matter-thermostat/, C).

Taking a thermostat off the wall takes its power, so the old one stops answering within minutes of the
swap. A thermostat that joins while exactly one other thermostat has stopped answering takes over from
it, and the Added. screen says so: the old one's name, room, routines, the sensor it followed and its
sharing move to the new one, and the old one comes off the home. Off the home means hidden in the
engine's registry, never deleted, because Keep both has to be able to bring it back as it was.

The house guesses only when the guess is one it can check. With the old one still answering, or more
than one gone quiet, it asks which (B's question), and Instead of it comes back here as `take_over`.

Keep both is remembered since the hub started, as Bring it back is for a room (rooms.py): the undo is for
the person still looking at the screen, and the panel drops it when the wall rests.
"""
import copy

from .words import wording


class ReplaceError(Exception):
    def __init__(self, status: int, words: str):
        super().__init__(words)
        self.status, self.words = status, words


KEPT = 8                 # how many takeovers Keep both can still undo
MODES = {"mode": ("hvac_mode", "hvac_modes"), "preset": ("preset_mode", "preset_modes"), "fan": ("fan_mode", "fan_modes")}


def thermostats(hub) -> list:
    return [d for d in hub.home.devices.values() if d.capability == "climate"]


def parts_of(hub, dev) -> list:
    """The old one's humidity and temperature readings go with it: left behind they would sit in the room
    saying Not answering, under a name that now belongs to the new one."""
    if not dev.hw: return [dev]
    return [d for d in hub.home.devices.values() if d.hw == dev.hw]


def swap_ids(value, old: str, new: str):
    """Every place a routine names a device is a bare string equal to its id (a trigger, a condition's
    subject, an outcome), and ids are unique, so swapping the whole string is the whole job."""
    if isinstance(value, str): return new if value == old else value
    if isinstance(value, list): return [swap_ids(v, old, new) for v in value]
    if isinstance(value, dict): return {k: swap_ids(v, old, new) for k, v in value.items()}
    return value


def names(value, dev_id: str) -> bool:
    if isinstance(value, str): return value == dev_id
    if isinstance(value, list): return any(names(v, dev_id) for v in value)
    if isinstance(value, dict): return any(names(v, dev_id) for v in value.values())
    return False


def missing(rules: list, old: str, new_attrs: dict) -> list[dict]:
    """A routine step the new one can't do: a mode, preset or fan setting it doesn't list. The step stays,
    and the screen says so with the way to change it, rather than dropping part of a routine quietly."""
    out = []
    for r in rules:
        for then in (r.get("then") if isinstance(r.get("then"), list) else [r.get("then")]):
            if not isinstance(then, dict) or then.get("device") != old or then.get("action") not in MODES: continue
            key, offered = MODES[then["action"]]
            wanted = (then.get("data") or {}).get(key)
            if wanted and wanted not in (new_attrs.get(offered) or []):
                out.append({"routine": r.get("name") or r.get("id"), "id": r.get("id"), "what": str(wanted)})
    return out


class Replaced:
    def __init__(self, hub):
        self.hub = hub
        self.kept: dict[str, dict] = {}      # new thermostat -> what Keep both needs to put back

    async def look(self, new_id: str) -> dict:
        """Asked by the Added. screen once a thermostat is in. Takes over when the answer is plain."""
        new = self._thermostat(new_id)
        others = [d for d in thermostats(self.hub) if d.id != new.id and (not d.hw or d.hw != new.hw)]
        quiet = [d for d in others if d.state == "unavailable"]
        if len(quiet) == 1: return {"took": await self.take_over(new.id, quiet[0].id)}
        ask = quiet or others
        return {"ask": [self._candidate(d) for d in ask]} if ask else {}

    async def take_over(self, new_id: str, old_id: str) -> dict:
        new, old = self._thermostat(new_id), self._thermostat(old_id)
        if new.id == old.id: raise ReplaceError(400, wording("replaced.itself"))
        hub = self.hub
        room = hub.home.rooms.get(old.room_id)
        follows = hub.comfort.describe(old.id).get("sense_name")
        raw = copy.deepcopy(hub.engine._file())
        touched = [r.get("id") for r in raw.get("rules") or [] if names(r, old.id)]
        record = {"old": old.id, "name": old.name, "new_name": new.name, "unit": bool(new.hw),
                  "touched": touched, "drafts": [r.get("id") for r in raw.get("drafts") or [] if names(r, old.id)],
                  "hidden": [d.id for d in parts_of(hub, old)], "comfort": hub.comfort.cfg.get(old.id),
                  "stood_for": (hub.share.settings.get("stands_for") or {}).get(old.id, old.id)}
        summary = {"from": old.id, "name": old.name, "quiet_since": old.since if old.state == "unavailable" else None,
                   "room": room.name if room and room.id != "unassigned" else None, "room_id": old.room_id,
                   "routines": [r.get("name") or r.get("id") for r in raw.get("rules") or [] if r.get("id") in touched],
                   "follows": follows, "missing": missing(raw.get("rules") or [], old.id, new.attrs)}

        if touched or record["drafts"]:
            for key in ("rules", "drafts"):
                raw[key] = [swap_ids(r, old.id, new.id) for r in raw.get(key) or []]
            hub.engine.save(raw)
        if record["comfort"]:
            hub.comfort.cfg[new.id] = hub.comfort.cfg.pop(old.id)
            hub.comfort._save()
        self._swap_share(old.id, new.id)
        await self._place(new, old.room_id)
        await self._name(new, old.name)
        for part in record["hidden"]:
            await hub.ha.send("config/entity_registry/update", entity_id=part, hidden_by="user")

        self.kept[new.id] = record
        while len(self.kept) > KEPT: self.kept.pop(next(iter(self.kept)))
        hub.log.add("home", "replaced", old.name, new.id, source="user", detail={"from": old.id})
        return summary

    async def keep_both(self, new_id: str) -> dict:
        """The undo. The old one comes back as it was; the new one keeps the room it was put up in and goes
        back to its own name, and the routines point at the old one again."""
        record = self.kept.pop(new_id, None)
        if not record: raise ReplaceError(409, wording("replaced.cannotKeepBoth"))
        hub, old = self.hub, record["old"]
        for part in record["hidden"]:
            await hub.ha.send("config/entity_registry/update", entity_id=part, hidden_by=None)
        raw = copy.deepcopy(hub.engine._file())
        back = {"rules": set(record["touched"]), "drafts": set(record["drafts"])}
        if any(back.values()):
            for key, ids in back.items():
                raw[key] = [swap_ids(r, new_id, old) if r.get("id") in ids else r for r in raw.get(key) or []]
            hub.engine.save(raw)
        if record["comfort"] and new_id in hub.comfort.cfg:
            hub.comfort.cfg[old] = hub.comfort.cfg.pop(new_id)
            hub.comfort._save()
        self._swap_share(new_id, old, record["stood_for"])
        new = hub.home.devices.get(new_id)
        if new: await self._name(new, None)
        hub.log.add("home", "kept-both", None, record["name"], source="user", detail={"new": new_id})
        return {"ok": True, "name": record["name"]}

    # ---- the parts ----
    def _thermostat(self, dev_id: str):
        d = self.hub.home.devices.get(dev_id)
        if not d or d.capability != "climate": raise ReplaceError(404, wording("replaced.notAThermostat"))
        return d

    def _candidate(self, d) -> dict:
        room = self.hub.home.rooms.get(d.room_id)
        return {"id": d.id, "name": d.name, "room": room.name if room and room.id != "unassigned" else None,
                "answering": d.state != "unavailable", "quiet_since": d.since if d.state == "unavailable" else None}

    def _swap_share(self, old: str, new: str, stood_for: str | None = None):
        """Left out of the other apps stays left out. The bridge keeps the old one's endpoint for the new
        one (`stands_for`), so Apple Home sees the same thermostat in the same room rather than a new one.
        Keep both passes `stood_for`, what the old one itself stood for before, so that comes back too."""
        s = dict(self.hub.share.settings)
        if old in (s.get("left_out") or []): s["left_out"] = [new if i == old else i for i in s["left_out"]]
        stands = dict(s.get("stands_for") or {})
        endpoint = stands.pop(old, old)
        if stood_for is None: stands[new] = endpoint
        elif stood_for != new: stands[new] = stood_for
        s["stands_for"] = stands
        self.hub.settings.set(share=s)

    async def _place(self, dev, room_id):
        ha = self.hub.ha
        if dev.hw: await ha.send("config/device_registry/update", device_id=dev.hw, area_id=room_id)
        if dev.own_room or not dev.hw: await ha.send("config/entity_registry/update", entity_id=dev.id, area_id=None if dev.hw else room_id)

    async def _name(self, dev, name):
        """None gives a thing back the name its maker gave it, which is what it had before it took over."""
        ha = self.hub.ha
        if dev.hw: await ha.send("config/device_registry/update", device_id=dev.hw, name_by_user=name)
        await ha.send("config/entity_registry/update", entity_id=dev.id, name=name)
