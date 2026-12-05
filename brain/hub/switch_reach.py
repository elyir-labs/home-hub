# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Whether each wall switch is reaching the hub, and how far its messages travel (design/switch-reach/, B).

Until this, the house had one sentence for every switch together ("Strong, and hears 9 switches"), and a
switch that stopped getting through showed only as a light that did not respond. Finding out which one took
the hub's log and a laptop. This keeps, per switch, when the bridge last heard it and how many other
switches passed its message on, and can ask them all on request.

WHAT THE BRIDGE SAYS. A bridge that can (the word `reach` on its caps) publishes, not retained:

    mesh/<net>/<addr>/reach   {"hops": 1}              heard, about once a minute while it answers
                              {"hops": 1, "tries": 2}  asked by a check, answered on the second try
                              {"tries": 0}             asked by a check, no answer

`hops` is how many switches passed the message on before the bridge had it. A bridge talks to the switches
through one of them, so 0 is that switch and there is only ever one. Only `reach` counts as hearing a
switch: the bridge republishes every switch's last state whenever it reconnects, which says nothing about
the switch.

A check is the bridge's `check <addr>` (`check 0000` for all of them): a question to each switch, up to
three times, that changes no light. Each answer arrives on `reach` as it comes, so the picture fills in.

TWO THINGS A REAL HOUSE SHOWED (30 November). The same switch arrives by different ways from one minute to
the next, so its count moves between two neighboring rings; it is held at the nearest it has been in the last
ten minutes. And a switch that was added more than once has an address for every time, of which only the
newest is the switch: the older ones are left out, and one that joined but was never finished is said as not
set up, which is a different thing from not reaching.

WHO HEARS WHOM (design/switch-links/, B). A switch can be told to call out, unrepeated, while the others
count what they hear; whoever hears it is beside it. What comes of that arrives as

    mesh/<net>/<addr>/hears   ["0024", "0031"]         the switches this one hears directly

and is kept with the switch. Hearing goes both ways, so a line is drawn if either end said so. From the
lines the house works out A way to the hub, the shortest there is, and says when a switch has only one
switch to go through. The asking is `links()` here and the rounds are switch_links.py's; the house does the
arithmetic, so the lines are kept the same way whether they came from the bridge's topic or from a survey.

HOW FAR, EXACTLY. The bridge's `hops` is a guess: it takes the highest counter it has seen on any message
as where every message started, and whichever copy arrived first as the way it came. On the real house that
put two switches a ring further out than the switch they sit beside. So once the lines are known, a
switch's ring is the fewest switches between it and the one the bridge talks to, counted along the lines,
which also stays right when the bridge moves to another switch. The bridge's count is kept for a switch
nobody has measured, and for saying which switch the bridge talks to: 0 is the one count that is not a guess.
The sheet offers it once, in words (design/switch-links-ask/, B): what the hub can find out, how long it takes
and that no light changes, with the asking counted while it runs and one line afterward saying when.

TAKING OUT A SWITCH THAT IS GONE (design/switch-remove/, B with A's button). The hub cannot tell a switch that
is gone from one that is out of reach or has lost power, so a person says. When more than one is not answering
the sheet lists them, each with since when, and one that has never answered reads differently from one that
stopped. One button takes out every switch that has never answered a check; one that ever answered is only
removed by name. Removing is `forget_switch`, with the row kept and marked so Put it back can undo it.

WHAT THIS NEVER SAYS: which switch passed a message on, because switches repeat everything they hear to
everybody and there is no route; and why a switch went silent, which is as likely a breaker as distance,
so the card gives both.
"""
import asyncio, json, logging, time

from . import switch_links
from .health import when

log = logging.getLogger("hub.switch_reach")

SILENT = 300        # the bridge asks every switch every few seconds, so five minutes without a word is not a pause
SAVE_EVERY = 60
HOLD = 600          # a switch stays at the nearest it has been for this long, so it does not hop between rings
NTH = {1: "first", 2: "second", 3: "third"}
PER_SWITCH = 40     # seconds a round takes, for telling somebody how long the asking will be
COUNT = "zero one two three four five six seven eight nine ten eleven twelve".split()
STEPS = {0: "the bridge talks to it directly", 1: "through one other switch", 2: "through two other switches"}


def ago(seconds: float) -> str:
    if seconds < 90: return "just now"
    if seconds < 3600: return f"{round(seconds / 60)} minutes ago"
    if seconds < 5400: return "an hour ago"
    if seconds < 86400: return f"{round(seconds / 3600)} hours ago"
    return ""


def minutes(switches: int) -> str:
    m = max(1, round(switches * PER_SWITCH / 60))
    return "a minute" if m == 1 else f"{COUNT[m] if m < len(COUNT) else m} minutes"


class SwitchReach:
    def __init__(self, hub, bridge, wallswitch, now=time.time):
        self.hub, self.bridge, self.wallswitch, self.now = hub, bridge, wallswitch, now
        self.seen: dict[str, dict] = self._load()
        self.checking: dict | None = None     # {"left": the switches not answered for yet}
        self.checked: float | None = None
        self.trouble: str | None = None       # why the last check did not finish, until the next one
        self.linking: dict | None = None      # {"round": 3, "of": 9} while the switches are asked who they hear
        self.linked: dict | None = None       # what the last asking came to, for whoever started it
        self._able_at: float | None = None    # when a bridge that reports reach was first seen this run
        self._saved = 0.0

    def _path(self):
        return self.hub.settings.path.parent / "switch-reach.json"

    def _load(self) -> dict:
        try: return {a: dict(r) for a, r in json.loads(self._path().read_text()).items()}
        except Exception: return {}

    def _save(self, force: bool = False) -> None:
        if not force and self.now() - self._saved < SAVE_EVERY: return
        self._saved = self.now()
        try: self._path().write_text(json.dumps(self.seen))
        except OSError as e: log.warning("switch reach: not kept (%s)", e)

    # ---- what the bridge says ----
    def can(self) -> bool:
        chip = self.bridge._our_puck()
        able = "reach" in ((self.bridge.pucks.get(chip or "") or {}).get("caps") or "").split()
        if able and self._able_at is None: self._able_at = self.now()
        return able

    def heard(self, net: str, addr: str, leaf: str, payload: str, retained: bool) -> None:
        if retained or leaf not in ("reach", "hears") or net != self.wallswitch.net(): return
        try: body = json.loads(payload)
        except ValueError: return
        if leaf == "hears":
            if isinstance(body, list):
                self.seen.setdefault(addr.lower(), {})["hears"] = sorted({str(a).lower() for a in body} - {addr.lower()})
                self._save(force=True)
            return
        if not isinstance(body, dict): return
        addr, now = addr.lower(), self.now()
        rec = self.seen.setdefault(addr, {})
        asked, tries = "tries" in body, body.get("tries")
        if asked:
            rec["asked"], rec["tries"] = now, int(tries or 0)
            if self.checking: self.checking["left"].discard(addr)
        if not asked or rec["tries"]:
            rec["at"] = now
            if isinstance(body.get("hops"), int):
                recent = [r for r in rec.get("recent") or [] if now - r[0] < HOLD] + [[now, max(0, body["hops"])]]
                rec["recent"], rec["hops"] = recent, min(h for _, h in recent)
        self._save(force=asked)

    # ---- what the house makes of it ----
    def addrs(self) -> list[str]:
        net = self.wallswitch.net()
        rows = self.wallswitch.all()
        known = {a.lower() for a in rows} | {a.lower() for (n, a) in self.bridge.switches if n == net}
        return sorted(known - self._old() - {a.lower() for a, r in rows.items() if r.get("removed")})

    def _old(self) -> set[str]:
        """Addresses a switch had before it was added again, until the house has forgotten them (wallswitch.tidy())."""
        return set(self.wallswitch.old())

    def forget(self, addrs: list[str]) -> None:
        for a in addrs: self.seen.pop(a, None)
        for rec in self.seen.values():
            if rec.get("hears"): rec["hears"] = [b for b in rec["hears"] if b not in addrs]
        self._save(force=True)

    def _unset(self, addr: str) -> bool:
        row = self.wallswitch.all().get(addr)
        return row is not None and not row.get("finished")

    def state(self, addr: str) -> str:
        """ok, slow (the last check took more than one try), none, waiting (a check has not got to it),
        or unknown: the hub has no way to say yet, which is never drawn as either answer."""
        if not self.can(): return "unknown"
        if self._unset(addr) and not (self.seen.get(addr) or {}).get("at"): return "unset"
        if self.checking and addr in self.checking["left"]: return "waiting"
        rec, now = self.seen.get(addr) or {}, self.now()
        at, asked = rec.get("at"), rec.get("asked")
        if asked and not rec.get("tries") and (at or 0) <= asked: return "none"
        if not at or now - at > SILENT:
            return "none" if now - (self._able_at or now) > SILENT else "unknown"
        return "slow" if (rec.get("tries") or 1) > 1 else "ok"

    async def _names(self, addrs: list[str]) -> dict[str, tuple[str | None, str]]:
        """Each switch as a household says it: the room, and the light it works."""
        net, home = self.wallswitch.net(), getattr(self.hub, "home", None)
        out = {a: (None, "A switch") for a in addrs}
        if not net or not home: return out
        try: rows = list(await self.hub.ha.send("config/device_registry/list") or [])
        except Exception: return out

        def device(addr):
            want = f"mesh_{net}_{addr}"
            hw = next((r.get("id") for r in rows
                       if any(want in (i if isinstance(i, (list, tuple)) else [i]) for i in r.get("identifiers") or [])), None)
            parts = [d for d in home.devices.values() if hw and d.hw == hw]
            return next((d for d in parts if d.capability.startswith("light")), parts[0] if parts else None)

        for a in addrs:
            dev, other = device(a), False
            if not dev and (main := self.wallswitch.main_of(a)) != a: dev, other = device(main), True
            if not dev: continue
            room = getattr(home.rooms.get(dev.room_id), "name", None) if dev.room_id != "unassigned" else None
            out[a] = (room, f"{dev.name}, other switch" if other else dev.name)
        return out

    def _lines(self, addrs: list[str]) -> dict[str, list[str]]:
        """Who hears whom among the switches drawn. Either end saying so is enough."""
        out: dict[str, set] = {a: set() for a in addrs}
        for a in addrs:
            for b in (self.seen.get(a) or {}).get("hears") or []:
                if b in out and b != a: out[a].add(b); out[b].add(a)
        return {a: sorted(v) for a, v in out.items()}

    @staticmethod
    def _way(start: str, lines: dict, home: set) -> list[str]:
        """The switches a message from `start` passes on its shortest way to the one the bridge talks to."""
        if start in home: return []
        came, queue = {start: None}, [start]
        while queue:
            at = queue.pop(0)
            if at in home:
                path = []
                while at != start: path.append(at); at = came[at]
                return path[::-1]
            for nxt in lines.get(at, []):
                if nxt not in came: came[nxt] = at; queue.append(nxt)
        return []

    def _home(self, addrs: list[str]) -> set[str]:
        """The switch the bridge talks to. It is held at 0 for a while after the bridge moves on, so the one
        whose newest word is 0 is it."""
        was = [a for a in addrs if (self.seen.get(a) or {}).get("hops") == 0 and self.state(a) in ("ok", "slow")]
        now = [a for a in was if ((self.seen[a].get("recent") or [[0, 0]])[-1][1]) == 0]
        return set(now or was)

    def _step(self, addr: str, way: list[str], home: set) -> int | None:
        guess = (self.seen.get(addr) or {}).get("hops")
        if addr in home: return 0
        if way: return len(way)
        return max(1, guess) if home and guess is not None else guess

    def _card(self, label: str, room: str | None, state: str, rec: dict, hears=(), way=(), called=None, step=None) -> dict:
        there = f"the {room.lower()}" if room else "it"
        rows = []
        if rec.get("at") and state in ("ok", "slow"):
            nth = NTH.get(rec.get("tries") or 0)
            rows.append(["Last answered", (ago(self.now() - rec["at"]) or when(rec["at"], self.hub.tz))
                         + (f", on the {nth} try" if nth and state == "slow" else "")])
        if step is not None and state in ("ok", "slow"):
            rows.append(["Reaches the hub", STEPS.get(step, f"through {step} other switches")])
        if state == "none":
            since = f"No answer since {when(rec['at'], self.hub.tz)}." if rec.get("at") else "It has not answered."
            out = f"the {room.lower()}" if room else "the house"
            return {"title": f"{label} isn’t reaching the hub", "bad": True, "rows": [], "text": [
                since, "It may have no power, or be too far from the other switches for them to pass its messages on. "
                       f"If its light works from the wall, a bridge nearer {there} would bring it in."],
                "remove": {"button": "Remove it from the house",
                           "text": "If this switch is gone, or was added again under a new name, take it out. "
                                   f"Its light leaves {out} and the hub stops waiting for it."},
                "removed": {"title": f"{label} was removed", "button": "Put it back", "text": [
                    f"Just now. Its light is out of {out}, and the hub no longer waits for it.",
                    "A switch still on the wall keeps working its light by hand. To use it from the hub, add it again."]}}
        leans = None
        if hears and state in ("ok", "slow"):
            names = [called(a) for a in hears]
            rows.append(["Hears directly", f"{names[0]}, and no other switch" if len(names) == 1 else ", ".join(names)])
            if way:
                rows.append(["A way to the hub", ", then ".join([called(a) for a in way] + ["the bridge"])])
                if len(hears) == 1:
                    leans = (f"Everything from this switch goes through {names[0]}. If that one loses power, this one "
                             f"drops out with it. A bridge nearer {there} would give it a second way.")
        if state == "slow":
            return {"title": label, "rows": rows, "text": ["It gets through, but not every time."],
                    "after": leans or f"It is at the edge of reach. A bridge nearer {there} would steady it."}
        if state == "ok":
            return {"title": label, "rows": rows, "text": ["It is reaching the hub."], **({"after": leans} if leans else {})}
        if state == "unset":
            return {"title": f"{label} isn’t set up yet", "rows": [], "text": [
                "It joined the house, but setting it up did not finish, so it can’t answer the hub yet."]}
        if state == "waiting": return {"title": label, "rows": [], "text": ["Asking it now."]}
        return {"title": label, "rows": [], "text": ["The hub can’t say yet."]}

    def _say(self, states: list[str]) -> tuple[str, str]:
        unset = states.count("unset")
        states = [s for s in states if s != "unset"]
        m, reaching = len(states), sum(s in ("ok", "slow") for s in states)
        more = "" if not unset else " 1 more isn’t set up yet." if unset == 1 else f" {unset} more aren’t set up yet."
        if not self.bridge._our_puck():
            return "look", "No bridge of this house is answering, so the hub can’t see the light switches."
        if not self.can():
            return "look", "The bridge needs newer software before the hub can say which switches reach it."
        if not m: return ("look", "No switch is set up yet.") if unset else ("ok", "No light switches yet.")
        if self.linking:
            return "busy", f"Asking each switch in turn. {self.linking['round']} of {self.linking['of']} done."
        if self.checking:
            done = m - len(self.checking["left"] & set(self.addrs()))
            return "busy", f"Asking each switch. {done} of {m} have answered." if m > 1 else "Asking the switch."
        if self.trouble: return "look", self.trouble
        if "unknown" in states: return "busy", f"Listening for the switches. {reaching} of {m} heard so far."
        if reaching == m:
            return "ok", ("Your switch is reaching the hub." if m == 1 else f"All {m} switches are reaching the hub.") + more
        return "look", f"{reaching} of {m} switches are reaching the hub." + more

    def _never(self, addr: str) -> bool:
        """A check asked it and it has never once answered. Only these are ever removed together."""
        rec = self.seen.get(addr) or {}
        return bool(rec.get("asked")) and not rec.get("at")

    def _gone(self, out: list[dict], label: dict) -> dict | None:
        """Every switch that is not answering, in one list (design/switch-remove/, B)."""
        if not self.can(): return None
        rows = []
        for s in out:
            if s["state"] != "none": continue
            at = (self.seen.get(s["switch"]) or {}).get("at")
            rows.append({"switch": s["switch"], "label": label[s["switch"]],
                         "since": f"No answer since {when(at, self.hub.tz)}" if at else "Has never answered"})
        n, never = len(rows), [r["switch"] for r in rows if self._never(r["switch"])]
        title = ("All the rest are reaching the hub" if not n else "1 switch isn’t reaching the hub" if n == 1
                 else f"{n} switches aren’t reaching the hub")
        return {"title": title, "rows": rows, "remove": "Remove", "removed": "Removed just now", "back": "Put it back",
                "text": "One that answered before may have lost power. One that never has is most likely gone, "
                        "or was added again as another switch.",
                "all": {"button": f"Remove the {len(never)} that never answered", "switches": never} if len(never) > 1 else None}

    async def remove(self, addrs: list[str]) -> dict:
        if self.checking or self.linking: raise ValueError("The hub is asking the switches. Try again when it is done.")
        known = set(self.addrs())
        if any(a not in known or self.state(a) != "none" for a in addrs):
            raise ValueError("Only a switch that isn’t reaching the hub can be removed here.")
        for a in addrs: await self.wallswitch.remove(a)
        return await self.status()

    async def restore(self, addrs: list[str]) -> dict:
        for a in addrs: await self.wallswitch.restore(a)
        return await self.status()

    async def status(self) -> dict:
        addrs = self.addrs()
        names = await self._names(addrs)
        out, lines = [], self._lines(addrs)
        label = {a: (f"{names[a][0]} · {names[a][1]}" if names[a][0] else names[a][1]) for a in addrs}
        home = self._home(addrs)
        for a in addrs:
            room, name = names[a]
            state, rec = self.state(a), self.seen.get(a) or {}
            way = self._way(a, lines, home) if home else []
            step = self._step(a, way, home) if state not in ("none", "unset") else None
            out.append({"switch": a, "room": room, "name": name, "state": state, "step": step,
                        "hears": lines[a], "way": way,
                        "card": self._card(label[a], room, state, rec, lines[a], way, label.get, step)})
        out.sort(key=lambda s: (s["step"] is None, s["step"] or 0, (s["room"] or "~").lower(), s["name"].lower()))
        tone, say = self._say([s["state"] for s in out])
        reaching = sum(s["state"] in ("ok", "slow") for s in out)
        return {"can": self.can(), "checking": bool(self.checking), "linking": self.linking,
                "links": self._offer(reaching), "gone": self._gone(out, label), "tone": tone, "say": say,
                "checked": (ago(self.now() - self.checked) or None) if self.checked else None, "switches": out}

    # ---- asking ----
    async def check(self, addr: str | None = None) -> dict:
        if self.checking or self.linking: return await self.status()
        if not self.can(): raise ValueError("The bridge needs newer software before it can check the switches.")
        want = [addr.lower()] if addr else [a for a in self.addrs() if self.state(a) != "unset"]
        if addr and want[0] not in self.addrs(): raise ValueError("That is not one of this house’s switches.")
        if not want: raise ValueError("There are no light switches to check yet.")
        self.checking, self.trouble = {"left": set(want)}, None
        task = asyncio.get_running_loop().create_task(self._run(want[0] if addr else "0000"))
        self._task = task       # held so the loop does not drop it part way
        return await self.status()

    async def _run(self, target: str) -> None:
        try:
            body = await self.wallswitch._config(f"check {target}")
            if not body.get("ok"):
                self.trouble = "The bridge stopped answering before it had asked every switch. Try again in a minute."
                log.info("switch reach: check did not finish (%s)", body.get("why") or body.get("step"))
            else:
                # Whatever the bridge finished without a word about did not answer it.
                for a in self.checking["left"]:
                    self.seen.setdefault(a, {}).update(asked=self.now(), tries=0)
        except Exception as e:
            self.trouble = "The bridge could not be asked. Try again in a minute."
            log.info("switch reach: check failed (%s)", e)
        finally:
            self.checking, self.checked = None, self.now()
            self._save(force=True)

    # ---- asking who hears whom ----
    def can_links(self) -> bool:
        chip = self.bridge._our_puck()
        return "links" in ((self.bridge.pucks.get(chip or "") or {}).get("caps") or "").split()

    def _offer(self, reaching: int) -> dict | None:
        """What the sheet says about finding who hears whom: the offer, how far it has got, or when it was found."""
        if not self.can_links(): return None
        if self.linking:
            i, n = self.linking["round"], self.linking["of"]
            return {"running": {"title": "Finding which switches hear each other", "part": round(i / n, 2),
                                "text": f"About {minutes(n - i)} left. No light changes, and every switch works as usual. "
                                        "You can close this; it carries on."}}
        at = (self.seen.get("_links") or {}).get("at")
        if at:
            return {"found": f"Which switches hear each other was found {ago(self.now() - at) or when(at, self.hub.tz)}."}
        if reaching < 2: return None
        return {"offer": {"title": "See what each switch talks through", "button": "Find out", "text": [
            "The hub can ask each switch in turn to call out while the others listen. Then tapping a switch shows which "
            "switches it hears, and a way its messages get to the hub.",
            f"It takes about {minutes(reaching)} for {reaching} switches. No light changes, and every switch works as usual."]}}

    async def links(self) -> dict:
        """Ask every switch that is reaching the hub which of the others it hears. Minutes, not seconds."""
        if self.linking or self.checking: return await self.status()
        if not self.can_links(): raise ValueError("The bridge needs newer software before it can ask the switches who they hear.")
        if self.wallswitch.adding: raise ValueError("A switch is being added. Try again when that is done.")
        rows = self.wallswitch.all()
        keys = {a: rows[a]["devkey"] for a in self.addrs()
                if (rows.get(a) or {}).get("devkey") and self.state(a) in ("ok", "slow")}
        if len(keys) < 2: raise ValueError("It takes two switches that are reaching the hub.")
        self.linking, self.linked, self.trouble = {"round": 0, "of": len(keys)}, None, None
        task = asyncio.get_running_loop().create_task(self._link(keys))
        self._task = task
        return await self.status()

    async def _link(self, keys: dict) -> None:
        def progress(i, n): self.linking = {"round": i, "of": n}
        try:
            got = await switch_links.survey(self.wallswitch._config, keys, progress)
            for a, who in got["hears"].items():
                self.seen.setdefault(a, {})["hears"] = who
            self.linked = {"at": self.now(), "measured": got["measured"], "left_out": got["left_out"]}
            self.seen["_links"] = {"at": self.now()}
            log.info("switch links: %d of %d measured, left out %s", len(got["measured"]), len(keys), got["left_out"] or "none")
        except Exception as e:
            self.linked = {"at": self.now(), "failed": str(e)}
            self.trouble = "The hub could not finish finding which switches hear each other. Try again in a minute."
            log.info("switch links: did not finish (%s)", e)
        finally:
            self.linking = None
            self._save(force=True)
