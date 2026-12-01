# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Setting up a wall switch once it has joined, by trying it on the real light (design/switch-setup/, C).

Joining is only the first step. Until a switch is finished it holds no key to take commands with and
tells nobody when it is pressed, so it is on the network without being a light anybody can use. The
bridge finishes it (`setup`), and from then on every question is answered on the light itself, with
the person standing next to it: a light came on or it didn't, it dimmed or it didn't, this is the
other switch because I just pressed it. Nobody is asked what their bulbs are.

The bridge owns the switches' settings and takes them in plain words (`dims`, `pair`); what each
means on a particular maker's switch is the bridge's to know, never this file's. Walking in is the
house's own routine, not a setting on the switch.

A switch's own key comes back once, when it joins, and is the only way to set it up again later.
It is kept beside the house's mesh keys and never leaves the hub.

AN ADDRESS A SWITCH HAD BEFORE. The house hands out a fresh address every time a switch is let in, and a
switch can only be let in again after it was started over at the wall, which is when it stops being its
old address. So the moment a switch has a newer address, every older one is nobody: a light in a room that
no switch works, and a line on the Light switches sheet that never answers. A real house had 22 addresses
for 12 switches (1 December 2026). `tidy()` forgets them the way that holds (hub/bridge.py
forget_switch()) and drops their rows, after a switch is let in and once each time the bridge is first
heard. It only ever acts on the same switch's own word, its uuid: an address the house cannot tie to a
newer one is a person's to remove.
"""
import asyncio, json, logging, os, time

log = logging.getLogger("hub.wallswitch")

BUSY_TRIES, BUSY_WAIT = 12, 5
CONFIG_WAIT = 300         # a `setup` waits for the bridge's link, then nine acknowledged exchanges and ten reads, each retried
# A bridge that has just let a switch in has dropped its link to do it, and answers "link" when the link
# is not back in time. That says nothing about the switch, so the house asks again before telling anybody.
LINK_TRIES, LINK_WAIT = 3, 10
APPEAR_WAIT = 25          # from finished to a light the panel can name
LISTEN_WAIT = 30          # how long somebody gets to walk to the other switch
LEAVE_AFTER = 600         # On, then off: off after ten minutes with nobody in the room
DIM_DOWN = [100, 75, 50, 30, 15, 6, 2]   # the dim test's way down; back up is the same, reversed
DIM_EVERY = 0.7          # seconds per level: about five seconds each way
WALKIN = ("nothing", "on", "on_off")


def said(r: dict, otherwise: str) -> str:
    """The bridge's reason, as a sentence somebody reads on a screen."""
    why = str(r.get("why") or otherwise).strip().rstrip(".")
    return why[:1].upper() + why[1:] + "."


class WallSwitches:
    def __init__(self, hub, bridge):
        self.hub, self.bridge = hub, bridge
        self._listeners: list[tuple[str, asyncio.Future]] = []
        self._shows: dict[str, asyncio.Task] = {}
        self._one_at_a_time = asyncio.Lock()
        self._tidied = False
        self.adding: dict | None = None   # the switch being added and the part the house is on, for the screen that waits

    # ---- what the house keeps about each switch ----
    def _path(self):
        return self.hub.settings.path.parent / "mesh-keys.json"

    def all(self) -> dict:
        try: return dict(json.loads(self._path().read_text()).get("switches") or {})
        except Exception: return {}

    def get(self, addr: str) -> dict:
        return dict(self.all().get(addr.lower()) or {})

    def remember(self, addr: str, **fields) -> dict:
        p = self._path()
        try: k = json.loads(p.read_text())
        except Exception: k = {}
        sw = k.setdefault("switches", {})
        row = {**(sw.get(addr.lower()) or {}), **fields}
        sw[addr.lower()] = row
        p.write_text(json.dumps(k, indent=1)); os.chmod(p, 0o600)
        return row

    def old(self) -> dict[str, str]:
        """Each address a switch had before it was let in again, and the address it has now."""
        rows = {a.lower(): r for a, r in self.all().items() if r.get("uuid")}
        newest: dict[str, str] = {}
        for a, r in rows.items():
            b = newest.get(r["uuid"])
            if not b or (r.get("since") or 0, int(a, 16)) > (rows[b].get("since") or 0, int(b, 16)): newest[r["uuid"]] = a
        return {a: newest[r["uuid"]] for a, r in rows.items() if newest[r["uuid"]] != a}

    def _drop(self, addr: str) -> None:
        p = self._path()
        k = json.loads(p.read_text())
        sw = k.get("switches") or {}
        sw.pop(addr, None)
        for r in sw.values():
            if r.get("partner") == addr: r["partner"] = None
        p.write_text(json.dumps(k, indent=1)); os.chmod(p, 0o600)

    async def remove(self, addr: str, net: str | None = None) -> None:
        """Somebody said this switch is gone (design/switch-remove/, B). Its row is kept, marked, so it can be put back."""
        addr = addr.lower()
        await self.bridge.forget_switch(net or self.net(), addr)
        if addr in self.all(): self.remember(addr, removed=time.time())

    async def restore(self, addr: str) -> None:
        addr = addr.lower()
        await self.bridge.restore_switch(self.net(), addr)
        if addr in self.all(): self.remember(addr, removed=None)

    async def tidy(self) -> list[str]:
        """Forget every address a switch had before. One the bridge could not be told about is kept for next time."""
        net, gone = self.net(), []
        if not net or self.adding: return gone
        self._tidied = True
        for addr, now in sorted(self.old().items()):
            try: await self.bridge.forget_switch(net, addr, source="hub")
            except Exception as e:
                log.info("wallswitch: %s, an older address of %s, could not be forgotten yet (%s)", addr, now, e)
                continue
            self._drop(addr)
            gone.append(addr)
            log.info("wallswitch: forgot %s, the address %s had before", addr, now)
        if gone:
            if (reach := getattr(self.hub, "switch_reach", None)): reach.forget(gone)
            self.fold()
        return gone

    def tidy_soon(self) -> None:
        """Once each run, the first time the house's bridge is there to be told."""
        if self._tidied or not self.net(): return
        try: loop = asyncio.get_running_loop()
        except RuntimeError: return
        self._tidying = loop.create_task(self.tidy())

    # ---- one light in its room ----
    def fold(self) -> None:
        """Tell the house which switches have no light of their own and whose light they work, and rebuild.
        Read from what setup recorded, so a pair made before the house knew to do this is put right by a
        restart and nobody sets it up again."""
        home = getattr(self.hub, "home", None)
        if home is None or not hasattr(home, "far_ends"): return
        rows = self.all()
        home.far_ends = {a: r["partner"] for a, r in rows.items()
                         if r.get("light") is False and r.get("partner") in rows}
        rebuild = getattr(self.hub, "rebuild_soon", None)
        if rebuild: rebuild()

    def main_of(self, addr: str) -> str:
        """The switch with the light, asked from any switch that works it."""
        a, row = addr.lower(), self.get(addr)
        return row["partner"] if row.get("light") is False and row.get("partner") else a

    def ends(self, main: str) -> list[str]:
        """Every switch with no light of its own that works this one's light. A light can have several:
        each is told the switch with the light, and that switch is told nothing."""
        main = main.lower()
        return sorted(a for a, r in self.all().items() if r.get("light") is False and r.get("partner") == main)

    async def switches(self, addr: str) -> list[dict]:
        """Every switch of one light for the light's own screen, the one with the light first: what each is
        called and what its sensor last saw. Nothing for a light with one switch."""
        main = self.main_of(addr)
        ends = self.ends(main)
        if not ends: return []
        out = []
        for a in [main, *ends]:
            row, dev = self.get(a), await self.device_of(a)
            eye = next((d for d in self.hub.home.devices.values()
                        if dev and d.hw == dev.hw and d.capability == "motion"), None)
            sees = "none" if not eye else "now" if eye.state == "on" else "before" if eye.state == "off" else "silent"
            out.append({"switch": a, "light": row.get("light") is not False, "name": row.get("name") or None,
                        "sees": sees, "since": eye.since if eye and sees in ("now", "before") else None})
        return out

    async def name(self, addr: str, name: str) -> dict:
        """What a switch is called on its light's screen ("Top of the stairs"). Empty takes the name away."""
        if addr.lower() not in self.all(): raise ValueError("The house doesn't know that switch.")
        self.remember(addr, name=" ".join(name.split())[:40] or None)
        return {"state": "done", "switches": await self.switches(addr)}

    # ---- talking to the bridge ----
    def can_setup(self) -> bool:
        chip = self.bridge._our_puck()
        caps = ((self.bridge.pucks.get(chip or "") or {}).get("caps") or "").split()
        return "setup" in caps

    def net(self) -> str | None:
        return (self.bridge.pucks.get(self.bridge._our_puck() or "") or {}).get("net")

    async def _config(self, cmd: str, timeout: float | None = None) -> dict:
        """The bridge sets up one switch at a time and refuses a second while it works; the house waits its
        turn rather than passing that refusal on to whoever tapped."""
        op, addr = cmd.split()[0], cmd.split()[1].lower()
        async with self._one_at_a_time:
            for _ in range(BUSY_TRIES):
                body = await self.bridge._ask(cmd, "configured", timeout or CONFIG_WAIT, topic="config",
                                              match=lambda b: isinstance(b, dict) and b.get("op") == op
                                              and str(b.get("addr", "")).lower() == addr)
                if body is None:
                    return {"ok": False, "why": "The bridge stopped answering. It may be out of range of the switch."}
                if body.get("step") != "busy": return body
                await asyncio.sleep(BUSY_WAIT)
        return {"ok": False, "why": "The bridge is still busy with another switch. Try again in a minute."}

    # ---- joining, finished ----
    def _at(self, part: str | None, addr: str | None = None) -> None:
        """Which part of adding a switch the house is on (design/adding-wait/, B): join, setup, find."""
        self.adding = {"at": part, "switch": addr, "since": time.time()} if part else None

    async def let_in(self, uuid: str, oob: str | None = None) -> dict:
        self._at("join")
        try:
            r = await self.bridge.let_in(uuid, oob)
            if r.get("state") != "done": return {**r, "stopped": "join"}
            addr = str(r.get("unicast") or "").lower()
            if not addr:
                return {"state": "failed", "stopped": "join",
                        "text": "The bridge didn't say where the switch joined. Try adding it again."}
            return await self.finish(addr)
        finally:
            self._at(None)
            try: await self.tidy()
            except Exception as e: log.info("wallswitch: older addresses not tidied (%s)", e)

    async def finish(self, addr: str) -> dict:
        """The bridge's half: the key to take commands with, its controls, and telling the house when it is
        pressed. Safe to run again on a switch that is already finished."""
        row = self.get(addr)
        if not row.get("devkey"):
            return {"state": "failed", "switch": addr, "stopped": "setup",
                    "text": "The house doesn't have this switch's key, so it can't finish it. Start the switch over "
                            "(pull its tab out and back in, then hold a finger on it until it blinks) and add it again."}
        if not self.can_setup():
            # A bridge from before setup could be finished cannot do it, and saying "added" over a switch
            # nobody can use is the thing this file exists to stop.
            return {"state": "failed", "switch": addr, "retry": True, "stopped": "setup",
                    "text": "The switch joined, but the bridge needs an update before it can finish setting it up. "
                            "It updates on its own; try again once it has."}
        self._at("setup", addr)
        try:
            for left in range(LINK_TRIES, 0, -1):
                r = await self._config(f"setup {addr} {row['devkey']}")
                if r.get("ok") or r.get("step") != "link" or left == 1: break
                log.info("wallswitch: the bridge had no link to finish %s; asking again", addr)
                await asyncio.sleep(LINK_WAIT)
            if not r.get("ok"):
                log.warning("wallswitch: %s joined and was not finished (%s): %s", addr, r.get("step") or "no answer", r.get("why"))
                return {"state": "failed", "switch": addr, "retry": True, "stopped": "setup",
                        "text": said(r, "The switch didn't finish setting up")}
            # 1 is passing messages on for the other switches, 0 is not, 2 is a switch that can't, -1 is no answer.
            relays = {k: r[k] for k in ("relay", "relay_was", "absent") if k in r}
            log.info("wallswitch: %s finished %s", addr, relays or "")
            self.remember(addr, finished=time.time(), **relays)
            self._at("find", addr)
            dev = await self.appears(addr)
            return {"state": "done", "switch": addr, "device_id": dev.id if dev else None,
                    "name": dev.name if dev else None, "setup": True}
        finally: self._at(None)

    async def device_of(self, addr: str):
        net = self.net()
        if not net or not getattr(self.hub, "home", None): return None
        want = f"mesh_{net}_{addr.lower()}"
        try: rows = list(await self.hub.ha.send("config/device_registry/list") or [])
        except Exception: return None
        hw = next((r.get("id") for r in rows
                   if any(want in (i if isinstance(i, (list, tuple)) else [i]) for i in r.get("identifiers") or [])), None)
        if not hw: return None
        parts = [d for d in self.hub.home.devices.values() if d.hw == hw]
        return next((d for d in parts if d.capability.startswith("light")), parts[0] if parts else None)

    async def appears(self, addr: str, wait: float | None = None):
        end = time.time() + (wait or APPEAR_WAIT)
        while True:
            dev = await self.device_of(addr)
            if dev or time.time() >= end: return dev
            await asyncio.sleep(1)

    # ---- trying it on the light ----
    async def _set(self, addr: str, payload: str) -> None:
        await self.hub.ha.call("mqtt", "publish", None, topic=f"mesh/{self.net()}/{addr}/set", payload=payload)

    async def show(self, addr: str, what: str) -> dict:
        """On and off three times, or slowly down to almost off and back, twice. Runs while the person
        watches; the panel says what is happening and asks what they saw.

        The dim goes all the way down because half proves nothing: many bulbs that can't dim ignore half and
        only give themselves away near the bottom, where they cut out (design/switch-setup/, dim test A)."""
        if what not in ("light", "dim"): raise ValueError("Nothing to show.")
        if not self.net(): raise ValueError("No bridge of this house is on.")
        old = self._shows.pop(addr, None)
        if old: old.cancel()
        if what == "light":
            steps, every, levels = ["on", "off"] * 3 + ["on"], 1.2, []
        else:
            sweep = DIM_DOWN + DIM_DOWN[-2::-1]
            levels = sweep + sweep[1:]
            steps, every = [f"dim:{n}" for n in levels], DIM_EVERY

        async def go():
            for s in steps:
                await self._set(addr, s)
                await asyncio.sleep(every)
        self._shows[addr] = asyncio.create_task(go())
        return {"state": "showing", "seconds": round(len(steps) * every), "every": every, "levels": levels}

    async def has_light(self, addr: str, yes: bool) -> dict:
        self.remember(addr, light=bool(yes))
        return self.summary(addr)

    async def dims(self, addr: str, yes: bool, found: bool | None = None, alone: bool = False) -> dict:
        """What the switch does, chosen; and, from the dim test, what its bulbs can do, found. The two are kept
        apart because a light that can dim is not always one somebody wants dimmed (design/switch-setup/,
        dimming is your choice, A). The test's answer repeats a choice already sent, so that is not sent again.
        The other end of a pair is told the same: its slider only reaches the light when it is set to dim too.
        `alone` is the moment before the dim test, when only the switch with the light has to be ready."""
        if found is not None:
            self.remember(addr, can_dim=bool(found))
            if not found and yes: return {"state": "failed", "text": "Its bulbs can't dim, so it stays on and off."}
        elif yes and self.get(addr).get("can_dim") is False:
            return {"state": "failed", "text": "Its bulbs can't dim, so it stays on and off."}
        restart = False
        if found is None or self.get(addr).get("dims") != bool(yes):
            r = await self._config(f"dims {addr} {'yes' if yes else 'no'}")
            if not r.get("ok"):
                return {"state": "failed", "text": said(r, "The switch didn't take that")}
            self.remember(addr, dims=bool(yes))
            restart = bool(r.get("restart", True))
        if not alone:
            other = await self._same_on_partner(addr, bool(yes))
            if other is None:
                return {"state": "failed", "text": "This switch took it, but another switch for this light didn't. Try again."}
            restart = restart or other
        return {"state": "done", "restart": restart}

    async def _same_on_partner(self, addr: str, yes: bool) -> bool | None:
        """True when the partner was changed and needs restarting, False when it had nothing to change, None when
        it refused. A partner never told either way is still as a reset left it: on and off."""
        main = self.main_of(addr)
        restart = False
        for other in [a for a in (main, *self.ends(main)) if a != addr.lower()]:
            if bool(self.get(other).get("dims")) == yes: continue
            r = await self._config(f"dims {other} {'yes' if yes else 'no'}")
            if not r.get("ok"): return None
            self.remember(other, dims=yes)
            restart = restart or bool(r.get("restart", True))
        return restart

    # ---- the other switch for the same light ----
    def heard(self, net: str, addr: str, leaf: str, retained: bool) -> None:
        """Every switch's stream passes here. A press or a change of state while somebody is listening is
        an answer to "press the other one"."""
        if retained or leaf not in ("state", "press") or net != self.net(): return
        for who, fut in list(self._listeners):
            if addr.lower() != who and not fut.done(): fut.set_result(addr.lower())

    async def listen(self, addr: str, wait: float | None = None) -> dict:
        fut = asyncio.get_running_loop().create_future()
        entry = (addr.lower(), fut)
        self._listeners.append(entry)
        try: other = await asyncio.wait_for(fut, wait or LISTEN_WAIT)
        except TimeoutError: other = None
        finally: self._listeners.remove(entry)
        if not other: return {"heard": None}
        dev = await self.device_of(other)
        return {"heard": {"switch": other, "device_id": dev.id if dev else None, "name": self.called(dev, other)}}

    def called(self, dev, addr: str) -> str:
        if not dev: return "another switch"
        room = getattr(self.hub.home.rooms.get(dev.room_id), "name", None) if getattr(self.hub, "home", None) else None
        return f"the switch in the {room.lower()}" if room and dev.room_id != "unassigned" else dev.name

    async def pair(self, addr: str, other: str) -> dict:
        """The switch with no light of its own is the one told who its partner is. The light keeps working
        with the hub switched off: the two switches talk to each other."""
        a, b = addr.lower(), other.lower()
        if a == b: raise ValueError("A switch can't be paired with itself.")
        companion, main = (a, b) if self.get(a).get("light") is False else (b, a)
        # A third switch for the same light is added by pressing "the other one", and the one pressed may
        # be a switch that has no light either. It is told the switch that does, like the one before it.
        if self.get(main).get("light") is False and self.get(main).get("partner"):
            main = self.get(main)["partner"]
        elif self.get(companion).get("partner") and self.get(main).get("light") is False:
            companion, main = main, self.get(companion)["partner"]
        if companion == main: raise ValueError("Those two already work the same light.")
        r = await self._config(f"pair {companion} {main}")
        if not r.get("ok"):
            return {"state": "failed", "text": said(r, "The switch wasn't joined to this light")}
        self.remember(companion, partner=main, light=False)
        self.remember(main, partner=companion)
        restart = await self._same_on_partner(main, bool(self.get(main).get("dims")))
        self.fold()
        if restart is None:
            return {"state": "failed", "text": "The switches work together, but one of them couldn't be set to dim. Try again."}
        return {"state": "done", "companion": companion, "main": main, "restart": restart, "count": 1 + len(self.ends(main))}

    async def unpair(self, addr: str) -> dict:
        """Asked of a switch with no light, it alone lets go. Asked of the switch with the light, every
        switch that worked it does."""
        a, me = addr.lower(), self.get(addr)
        main = self.main_of(a)
        going = [a] if me.get("light") is False and me.get("partner") else self.ends(main)
        if not going and not me.get("partner"): return {"state": "done"}
        for companion in going:
            r = await self._config(f"unpair {companion}")
            if not r.get("ok"):
                self.fold()
                return {"state": "failed", "text": said(r, "The switches weren't separated")}
            self.remember(companion, partner=None)
        left = self.ends(main)
        self.remember(main, partner=left[-1] if left else None)
        self.fold()
        return {"state": "done"}

    # ---- walking in: the house's routine, kept beside the light ----
    async def walkin(self, addr: str, mode: str, room: str | None = None, name: str | None = None) -> dict:
        """`room` and `name` are what the screen has just put the light in and called it. The house's own
        picture of the light catches up a moment after a move, and until it does it still says no room."""
        if mode not in WALKIN: raise ValueError("Walking in is nothing, on, or on then off.")
        dev = await self.device_of(addr)
        if not dev: raise ValueError("The house can't see that light yet.")
        rules = getattr(self.hub, "engine", None)
        if not rules: raise ValueError("Routines aren't running.")
        mine = (f"switch-{addr}-walkin", f"switch-{addr}-leave")
        raw = dict(rules.as_data()); raw.pop("valid", None); raw.pop("errors", None)
        kept = [r for r in raw.get("rules") or [] if r.get("id") not in mine]
        if mode != "nothing":
            where = room if room and room != "unassigned" and room in self.hub.home.rooms else dev.room_id
            called = " ".join((name or "").split()) or dev.name
            if not where or where == "unassigned":
                raise ValueError("Say which room it's in first, so the house knows where somebody walking in is.")
            kept.append({"id": mine[0], "name": f"{called} comes on when someone walks in", "room": where,
                         "when": {"motion": "on"}, "then": {"device": dev.id, "action": "on"},
                         "enabled": True, "by": "user"})
            if mode == "on_off":
                kept.append({"id": mine[1], "name": f"{called} goes off ten minutes after the room empties",
                             "room": where, "when": {"idle": LEAVE_AFTER},
                             "then": {"device": dev.id, "action": "off"}, "enabled": True, "by": "user"})
        rules.save({**raw, "rules": kept})
        self.remember(addr, walkin=mode)
        return self.summary(addr)

    async def of_device(self, device_id: str) -> str | None:
        """The wall switch behind a light, for the light's own screen to say how it is set up."""
        for addr in self.all():
            dev = await self.device_of(addr)
            if dev and dev.id == device_id: return addr
        return None

    def summary(self, addr: str) -> dict:
        row = self.get(addr)
        return {"switch": addr.lower(), "light": row.get("light"), "dims": row.get("dims"), "can_dim": row.get("can_dim"),
                "partner": row.get("partner"), "walkin": row.get("walkin") or "nothing",
                "finished": bool(row.get("finished"))}
