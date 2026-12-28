# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Rules: signals in, room intents out.

A rule is one row in ../rules.json: `when <trigger> [if <conditions>] then <outcome>`. The Engine
turns state changes and the clock into firings, and every firing goes through the same path the
panel uses, logged with source="rule" and enough detail to say why. Deterministic on purpose: the
assistant may draft a rule, a person approves it, this code runs it. Design: docs/phase4-intelligence.md.
"""
import asyncio, json, logging, os, shutil, time
from datetime import datetime, timedelta, time as dtime
from pathlib import Path
from . import sun
from .intents import RoomState, SERVICE
from .messages import stream as message
from .presence import word as presence_word
from .settings import DATA
from .signals import KINDS as SIGNAL_KINDS, TOWARD as SIGNAL_TOWARD
from .words import wording

log = logging.getLogger("hub.rules")
SEED = Path(__file__).resolve().parent.parent / "rules.json"   # the repo's copy: a new hub starts from it
RULES_PATH = DATA / "rules.json"                                # the hub's own, in the data volume; panel switches and drafts live here
ENTRY = "entry"   # a rule's room may be "entry": every room the family comes in through, chosen on the panel

TRIGGERS = ("motion", "contact", "device", "idle", "time", "sun", "bedtime", "presence", "intent")
CLOCKS = ("time", "sun", "bedtime")       # the triggers that have a moment of their own, which an `until` may also be
BEDTIME = "22:30"                         # the house's bedtime until somebody says theirs (design/routines/)
OUTCOMES = ("intent", "device", "notify", "signal")
SUBJECTS = ("sun", "time", "weekday", "intent", "home", "presence", "light", "device", "quiet")
OPS = ("is", "not", "below", "above", "between", "in")
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def bedtime_of(settings) -> str:
    """The home's bedtime: the one somebody set, or BEDTIME. Routines and urgent.py's night read this one answer."""
    return settings.get("bedtime") or BEDTIME


def _hhmm(s):
    h, m = str(s).split(":")
    h, m = int(h), int(m)
    if not (0 <= h < 24 and 0 <= m < 60): raise ValueError(wording("rules.badTime", time=repr(s)))
    return h, m


def _num(s):
    try: float(s); return True
    except (TypeError, ValueError): return False


def _compare(op, actual, val) -> bool:
    try:
        if op == "is": return str(actual) == str(val)
        if op == "not": return str(actual) != str(val)
        if op == "below": return float(actual) < float(val)
        if op == "above": return float(actual) > float(val)
        if op == "in": return actual in val
        if op == "between":
            a, b = val
            if isinstance(actual, str) and ":" in actual:        # a time window, possibly across midnight
                return a <= actual <= b if a <= b else (actual >= a or actual <= b)
            return float(a) <= float(actual) <= float(b)
    except (TypeError, ValueError):
        return False
    return False


def _wait(when: dict) -> float:
    """A trigger's `for`: how long the thing has to have been true before the rule counts. Seconds, and
    zero means none. Shared by the two triggers that take one, so they cannot drift apart -- and `bool`
    is refused by hand, because in Python `True` is an int and "for": true is a typo, not three seconds."""
    w = when.get("for", 0)
    if isinstance(w, bool) or not isinstance(w, (int, float)) or w < 0: raise ValueError(wording("rules.forSeconds"))
    return float(w)


def rooms_of(r) -> list:
    """A rule's rooms, always a list. `room` is one id, "home", "entry", or a list of ids -- and the list is
    what keeps "the hallway, the stairs and the landing" one rule instead of three copies drifting apart."""
    room = r.get("room") if isinstance(r, dict) else None
    return [x for x in room if isinstance(x, str)] if isinstance(room, list) else [room]


def outcomes_of(r) -> list:
    """A rule's outcomes, always a list. `then` is one object or a list of them, run in order."""
    then = r.get("then") if isinstance(r, dict) else None
    if isinstance(then, list): return [t for t in then if isinstance(t, dict)]
    return [then] if isinstance(then, dict) else []


def _condition_parts(c):
    """[subject, op, value], or [device, id, value] / [device, id, op, value] / [quiet, rooms, op, seconds]
    -> (subject, arg, op, value). A `quiet` with no rooms named means the rule's own room."""
    if c[0] == "device":
        return "device", c[1], (c[2] if len(c) == 4 else "is"), c[-1]
    if c[0] == "quiet" and len(c) >= 4:
        return "quiet", c[1], c[2], c[3]
    return c[0], None, c[1], c[2]


def _signal_ok(t):
    """A routine's `{"signal": ...}`: something shown along the lights and over (hub/signals.py). Held to
    the same four the house's own use, so an assistant's draft cannot invent a fifth motion."""
    if t["signal"] not in SIGNAL_KINDS: raise ValueError(wording("rules.signalKinds", kinds=", ".join(SIGNAL_KINDS)))
    for k in ("toward", "end"):
        if k in t and t[k] not in SIGNAL_TOWARD: raise ValueError(wording("rules.signalToward", field=k))
    rgb = t.get("rgb")
    if rgb is not None and not (isinstance(rgb, list) and len(rgb) == 3 and all(isinstance(x, int) and not isinstance(x, bool) and 0 <= x <= 255 for x in rgb)):
        raise ValueError(wording("rules.signalRgb"))
    times = t.get("times")
    if times is not None and (isinstance(times, bool) or not isinstance(times, int) or not 1 <= times <= 20):
        raise ValueError(wording("rules.signalTimes"))
    level = t.get("level")
    if level is not None and (isinstance(level, bool) or not isinstance(level, (int, float)) or not 0 <= level <= 1):
        raise ValueError(wording("rules.signalLevel"))


def _outcomes_ok(then):
    if isinstance(then, list) and not then: raise ValueError(wording("rules.thenListEmpty"))
    if not isinstance(then, (dict, list)): raise ValueError(wording("rules.needsThen"))
    for t in (then if isinstance(then, list) else [then]):
        if not isinstance(t, dict): raise ValueError(wording("rules.outcomeObject"))
        outs = [k for k in t if k in OUTCOMES]
        if len(outs) != 1: raise ValueError(wording("rules.oneOutcome", outcomes=", ".join(OUTCOMES)))
        if outs[0] == "intent": RoomState(t["intent"])
        if outs[0] == "device" and not t.get("action"): raise ValueError(wording("rules.deviceAction"))
        if outs[0] == "signal": _signal_ok(t)


def _clock_ok(w: dict, kind: str):
    if kind == "time": _hhmm(w[kind])
    if kind == "sun" and w[kind] not in ("rise", "set"): raise ValueError(wording("rules.sunRiseSet"))
    if kind == "bedtime" and w[kind] is not True: raise ValueError(wording("rules.bedtimeTrue"))
    off = w.get("offset", 0)
    if isinstance(off, bool) or not isinstance(off, (int, float)): raise ValueError(wording("rules.offsetSeconds"))


def _until_ok(r):
    """A routine that undoes itself: `until` is when (a clock, or `for` seconds after it began) and `after` is
    what then happens, so "on at 6, off at bedtime" is ONE routine that is switched off, changed and removed
    as one, rather than two that drift apart."""
    u = r.get("until")
    if u is None:
        if "after" in r: raise ValueError(wording("rules.afterNeedsUntil"))
        return
    if not isinstance(u, dict): raise ValueError(wording("rules.untilObject"))
    kinds = [k for k in u if k in CLOCKS or k == "for"]
    if len(kinds) != 1: raise ValueError(wording("rules.untilOne"))
    if kinds[0] == "for":
        if isinstance(u["for"], bool) or not isinstance(u["for"], (int, float)) or u["for"] <= 0: raise ValueError(wording("rules.forSeconds"))
    else: _clock_ok(u, kinds[0])
    if "after" not in r: raise ValueError(wording("rules.untilNeedsAfter"))
    _outcomes_ok(r["after"])


def _once_ok(r):
    once = r.get("once")
    if once is None: return
    try: datetime.strptime(str(once), "%Y-%m-%d")
    except ValueError: raise ValueError(wording("rules.onceDate"))


def after_of(r) -> list:
    """What a routine does when its `until` comes, always a list."""
    then = r.get("after") if isinstance(r, dict) else None
    if isinstance(then, list): return [t for t in then if isinstance(t, dict)]
    return [then] if isinstance(then, dict) else []


def validate(raw, rooms: set) -> tuple[list, list]:
    """The rules that can run and one message per problem. A bad rule is dropped; the rest still run."""
    good, errors, seen = [], [], set()
    if not isinstance(raw, dict) or not isinstance(raw.get("rules"), list):
        return [], [wording("rules.needsList")]
    for i, r in enumerate(raw["rules"]):
        label = (r.get("id") if isinstance(r, dict) and r.get("id") else None) or wording("rules.ruleNumber", n=i + 1)
        try:
            if not isinstance(r, dict): raise ValueError(wording("rules.notObject"))
            rid = r.get("id")
            if not rid or not isinstance(rid, str): raise ValueError(wording("rules.needsId"))
            if rid in seen: raise ValueError(wording("rules.duplicateId"))
            room = r.get("room")
            if isinstance(room, list):
                if not room: raise ValueError(wording("rules.roomListEmpty"))
                if len(set(room)) != len(room): raise ValueError(wording("rules.roomTwice"))
                for x in room:
                    # "home" and "entry" already mean a set of rooms; nesting one inside a list would give
                    # two ways to say the same thing and a question about what the overlap means.
                    if x in ("home", ENTRY): raise ValueError(wording("rules.roomOnItsOwn", room=repr(x)))
                    if x not in rooms: raise ValueError(wording("rules.unknownRoom", room=repr(x)))
            elif room not in ("home", ENTRY) and room not in rooms:
                raise ValueError(wording("rules.unknownRoom", room=repr(room)))
            when = r.get("when")
            if not isinstance(when, dict): raise ValueError(wording("rules.needsWhen"))
            kinds = [k for k in when if k in TRIGGERS]
            if len(kinds) != 1: raise ValueError(wording("rules.oneTrigger"))
            kind = kinds[0]
            if kind in ("motion", "contact", "idle", "device") and "home" in rooms_of(r):
                raise ValueError(wording("rules.needsRoom", trigger=kind))
            if kind == "motion" and when[kind] != "on": raise ValueError(wording("rules.motionOn"))
            if kind == "contact" and when[kind] not in ("open", "closed"): raise ValueError(wording("rules.contactOpenClosed"))
            if kind == "idle" and not (isinstance(when[kind], (int, float)) and when[kind] > 0): raise ValueError(wording("rules.idleSeconds"))
            if kind in CLOCKS: _clock_ok(when, kind)
            if kind == "presence":
                if when[kind] not in ("somebody", "nobody"): raise ValueError(wording("rules.presenceWho"))
                _wait(when)
            if kind == "intent": RoomState(when[kind])
            if kind == "device":
                if not (isinstance(when[kind], str) and when.get("state") is not None):
                    raise ValueError(wording("rules.deviceTrigger"))
                # and it may WAIT, which turns an event into a standing condition: "the front door has
                # been unlocked for three hours" is a different rule from "the front door unlocked".
                _wait(when)
            for c in r.get("if") or []:
                if not (isinstance(c, list) and len(c) >= 3 and c[0] in SUBJECTS): raise ValueError(wording("rules.badCondition", condition=c))
                subject, arg, op, val = _condition_parts(c)
                if op not in OPS: raise ValueError(wording("rules.badOperator", op=repr(op), condition=c))
                if subject == "quiet":
                    if op not in ("above", "below"): raise ValueError(wording("rules.quietAboveBelow"))
                    if isinstance(val, bool) or not isinstance(val, (int, float)) or val < 0:
                        raise ValueError(wording("rules.quietSeconds"))
                    named = [arg] if isinstance(arg, str) else arg if isinstance(arg, list) else []
                    if arg is not None and not named: raise ValueError(wording("rules.quietNames"))
                    for x in named:
                        if x not in rooms: raise ValueError(wording("rules.unknownRoomIn", room=repr(x), condition=c))
            _outcomes_ok(r.get("then"))
            _until_ok(r)
            _once_ok(r)
        except (ValueError, KeyError, TypeError) as e:
            errors.append(wording("rules.problem", rule=label, problem=e)); continue
        seen.add(rid); good.append(r)
    return good, errors


def unrunnable(raw, good: list) -> list[dict]:
    """The routines validate() dropped, as a person knows them: {"name"} when the routine has one, else {"n"}, its place.

    The guards validate() writes are for whoever edits the file or drafts a routine, and go to the log; the Routines page
    names what can't run instead (design/words-history/: nothing raw reaches these pages).
    """
    kept = {id(r) for r in good}
    out = []
    for i, r in enumerate(raw["rules"]):
        if id(r) in kept: continue
        name = r.get("name") if isinstance(r, dict) else None
        out.append({"name": name} if isinstance(name, str) and name.strip() else {"n": i + 1})
    return out


class Engine:
    def __init__(self, hub):
        self.hub = hub
        self.raw, self.rules, self.errors, self._mtime = {"rules": []}, [], [], None
        self.unreadable, self.broken = False, []   # what the Routines page says of self.errors, in a person's words
        self._last_tick = None      # when the tick last ran, so time and sun triggers fire exactly once
        self._idle_done = {}        # (rule id, room id) -> the last-seen time an idle rule already fired for
        self._cleared = {}          # room id -> when a motion sensor there last stopped seeing somebody
        self._presence_done = {}    # rule id -> the presence `since` a waiting presence rule already fired for
        self._device_done = {}      # rule id -> the device `since` a waiting device rule already fired for: once per spell, not once a second
        self._sun_cache = {}        # (date, lat, lon) -> (sunrise, sunset)
        self._once = set()          # rule ids whose absolute outcomes have run THIS wake-up: see _pass()
        self._began = {}            # rule id -> when a routine with an `until` last began, so its end undoes only what it did
        self._born = time.time()    # a routine that began before the hub came up has an end it cannot vouch for: see _ends()
        self._tidied = None         # the day once-only routines that are over were last cleared away

    # ---- the file ----
    def load(self, force=False):
        """Re-read rules.json when it changed. A file that will not parse keeps the previous rules running."""
        if not RULES_PATH.exists() and SEED.exists() and SEED.resolve() != RULES_PATH.resolve():
            try: RULES_PATH.parent.mkdir(parents=True, exist_ok=True); shutil.copy(SEED, RULES_PATH); log.info("rules seeded from %s", SEED)
            except OSError as e: log.warning("could not seed rules.json: %s", e)
        try:
            mtime = RULES_PATH.stat().st_mtime
        except FileNotFoundError:
            self.raw, self.rules, self.errors, self._mtime = {"rules": []}, [], [], None
            self.unreadable, self.broken = False, []
            return
        if mtime == self._mtime and not force: return
        try:
            raw = json.loads(RULES_PATH.read_text())
        except Exception as e:
            self.errors = [wording("rules.notJson", error=e)]; self._mtime = mtime
            self.unreadable, self.broken = True, []
            log.warning("rules.json is not usable (%s); keeping the previous rules", e); return
        self.raw = raw
        self.rules, self.errors = validate(raw, set(self.hub.home.rooms))
        self.unreadable = not (isinstance(raw, dict) and isinstance(raw.get("rules"), list))
        self.broken = [] if self.unreadable else unrunnable(raw, self.rules)
        self._mtime = mtime
        log.info("rules loaded: %d active, %d problems", len(self.rules), len(self.errors))
        for e in self.errors: log.warning("rules.json: %s", e)

    def save(self, raw):
        """Replace the file, but only with something every rule of which can run."""
        raw = {k: v for k, v in raw.items() if k not in ("valid", "errors", "unreadable", "broken", "bedtime")}
        _, errors = validate(raw, set(self.hub.home.rooms))
        if errors: raise ValueError("; ".join(errors))
        tmp = RULES_PATH.with_suffix(".tmp")
        tmp.write_text(json.dumps(raw, indent=2) + "\n")
        os.replace(tmp, RULES_PATH)
        self.load(force=True)

    def as_data(self):
        self.load()
        return {**self.raw, "valid": not self.errors, "errors": self.errors, "unreadable": self.unreadable, "broken": self.broken,
                "bedtime": self.bedtime_info()}

    # ---- bedtime: one time for the house, which routines, the TV's night face and "off at bedtime" share ----
    def bedtime(self) -> str:
        return bedtime_of(self.hub.settings)

    def bedtime_info(self) -> dict:
        return {"at": self.bedtime(), "set": bool(self.hub.settings.get("bedtime"))}

    def set_bedtime(self, at: str):
        _hhmm(at)
        self.hub.settings.set(bedtime=at)
        self.hub.log.add("home", "bedtime", None, at, source="user")

    # ---- one routine at a time: what the card keeps, changes and takes away ----
    def _file(self) -> dict:
        raw = self.as_data()
        return {k: v for k, v in raw.items() if k not in ("valid", "errors", "unreadable", "broken", "bedtime")}

    def add(self, rule: dict) -> dict:
        raw = self._file()
        rows = raw.setdefault("rules", [])
        rule = {**rule, "enabled": rule.get("enabled", True), "created": rule.get("created") or int(time.time())}
        base = rule.get("id") or "routine"
        rid, n = base, 2
        while any(isinstance(r, dict) and r.get("id") == rid for r in rows): rid, n = f"{base}-{n}", n + 1
        rule["id"] = rid
        rows.append(rule)
        self.save(raw)
        return rule

    def replace(self, rule_id: str, rule: dict) -> dict:
        """The whole routine as the card now has it. Who made it and what they said stay with it."""
        raw = self._file()
        rows = raw.get("rules", [])
        i = next((i for i, r in enumerate(rows) if isinstance(r, dict) and r.get("id") == rule_id), None)
        if i is None: raise KeyError(rule_id)
        kept = {k: rows[i][k] for k in ("created", "by", "said") if k in rows[i]}
        rows[i] = {**kept, **{k: v for k, v in rule.items() if v is not None}, "id": rule_id}
        self.save(raw)
        return rows[i]

    def remove(self, rule_id: str) -> dict:
        raw = self._file()
        rows = raw.get("rules", [])
        gone = next((r for r in rows if isinstance(r, dict) and r.get("id") == rule_id), None)
        if gone is None: raise KeyError(rule_id)
        raw["rules"] = [r for r in rows if r is not gone]
        self.save(raw)
        return gone

    def get(self, rule_id):
        self.load()
        return next((r for r in self.rules if r["id"] == rule_id), None)

    def _concrete(self, r):
        """One rule per room it runs in. A list of rooms is that list; "entry" is every room the family comes
        in through, and with none chosen it is nothing. Everything downstream sees a rule with one room."""
        out = []
        for rid in rooms_of(r):
            if rid == ENTRY:
                out += [{**r, "room": x} for x in self.hub.entry if x in self.hub.home.rooms]
            else:
                out.append({**r, "room": rid})
        return out

    def _active(self, kind=None, room_id=None, any_day=False):
        self.load()
        today = self.now().date().isoformat()
        for r in self.rules:
            if not r.get("enabled", True): continue
            if kind and kind not in r["when"]: continue
            if r.get("once") and not any_day and r["once"] != today: continue
            for rr in self._concrete(r):
                if room_id and rr["room"] != room_id: continue
                yield rr

    # ---- signals ----
    def now(self) -> datetime:
        return datetime.now(self.hub.tz)

    def _sun_times(self, day):
        loc = self.hub.location
        if not loc: return None, None
        key = (day, loc["lat"], loc["lon"])
        if key not in self._sun_cache:
            start = datetime.combine(day, dtime(0, 0), tzinfo=self.hub.tz)
            self._sun_cache = {key: sun.crossings(start, loc["lat"], loc["lon"])}
        return self._sun_cache[key]

    def value(self, subject, arg, room, now):
        """What a condition's subject is right now, or None when the house cannot tell."""
        if subject == "sun":
            loc = self.hub.location
            return round(sun.elevation(now, loc["lat"], loc["lon"]), 1) if loc else None
        if subject == "time": return now.strftime("%H:%M")
        if subject == "weekday": return WEEKDAYS[now.weekday()]
        if subject == "intent": return room.intent if room else None
        if subject == "home": return self.hub.home.intent
        if subject == "presence": return presence_word(self.hub.presence.somebody)
        if subject == "light":
            vals = [float(d.state) for d in (room.devices if room else []) if d.capability == "sensor.illuminance" and _num(d.state)]
            return round(sum(vals) / len(vals), 1) if vals else None
        if subject == "device":
            d = self.hub.home.devices.get(arg)
            return d.state if d else None
        if subject == "quiet":
            # Seconds since anything last moved in the rooms named -- the LEAST quiet of them governs, so
            # "above 1200" means every one of them has been still that long. A room the house cannot speak
            # for (no motion sensor, or none seen since the hub came up) makes the whole thing unknown, and
            # an unknown condition never passes: the failure lands on leaving lights ON, never on putting a
            # house dark around somebody it could not see.
            ids = [arg] if isinstance(arg, str) else list(arg) if isinstance(arg, list) else [room.id if room else None]
            now_ts, seen = time.time(), []
            for rid in ids:
                rm = self.hub.home.rooms.get(rid)
                at = self.seen_at(rm, now_ts) if rm else None
                if not at: return None
                seen.append(now_ts - at)
            return round(min(seen), 1) if seen else None
        return None

    def check(self, cond, room, now):
        """A condition with what it saw: [..., actual, ok]. An unknown subject never passes."""
        subject, arg, op, val = _condition_parts(cond)
        actual = self.value(subject, arg, room, now)
        ok = actual is not None and _compare(op, actual, val)
        shown = [subject, arg, op, val] if arg is not None else [subject, op, val]
        return shown + [actual, ok]

    # ---- deciding ----
    def _consider(self, rules, trigger):
        """Every rule's verdict now, as (concrete rule, why, verdict). The first that sets a room's intent
        wins it; the rest are shadowed.

        The verdict matters to the timer triggers. "wait" means the conditions were not ready, and a rule
        that is merely not ready keeps its turn -- *everything off upstairs once the landing is still too*
        must get another look when the landing goes still, not be spent on the first tick where it did not
        hold. "held" and "shadowed" mean the room has already spoken, and asking again each second would
        only write the same line to the log over and over."""
        now, ts, taken, out = self.now(), time.time(), set(), []
        sg = getattr(self.hub, "signals", None)
        for r in rules:
            target = self.hub.home.rooms.get(r["room"])          # None for "home"
            checked = [self.check(c, target, now) for c in r.get("if") or []]
            why = {"rule": r["id"], "trigger": trigger, "checked": checked}
            # SOMEBODY IS TRYING THIS ONE ("What the lights tell you", wait for the real thing). Its
            # trigger is a step they are watching for, and its conditions are set aside -- a test at noon
            # must not fail for being at noon -- but only its SIGNAL runs then: a try is not a licence for
            # the rest of the rule to set a room at lunchtime.
            watched = bool(sg and sg.watching_rule(r["id"]))
            if watched: sg.rule_heard(r, trigger)
            if watched and not all(c[-1] for c in checked):
                shown = [t for t in outcomes_of(r) if "signal" in t]
                if shown:
                    out.append(({**r, "then": shown}, {**why, "set_aside": True}, "fire")); continue
            if not all(c[-1] for c in checked):
                log.debug("rule %s: conditions not met %s", r["id"], checked)
                out.append((r, why, "wait")); continue
            # A rule claims a room if ANY of its outcomes sets that room's intent; the rest of the
            # outcomes ride with it, so a shadowed or held rule does none of its work rather than half.
            wants = next((t["intent"] for t in outcomes_of(r) if "intent" in t), None)
            if wants is not None:
                if r["room"] in taken:
                    self.hub.log.add("shadowed", r["room"], None, wants, source="rule", detail=why)
                    out.append((r, why, "shadowed")); continue
                if target and target.hold_until and target.hold_until > ts:
                    self.hub.log.add("held", r["room"], target.intent, wants, source="rule",
                                     detail={**why, "until": target.hold_until, "set_by": target.set_by})
                    out.append((r, why, "held")); continue
                taken.add(r["room"])
            keep = []
            for t in outcomes_of(r):
                if "intent" in t: keep.append(t); continue
                # A rule naming several rooms is several concrete rules by here, and only `intent` varies by
                # room: a device outcome names an absolute id and a notify is one sentence. Running those
                # once per room would turn a light on twice and say the same thing to the panel three times.
                if r["id"] in self._once: continue
                # And a hand beats a rule here too, not only on an intent. Without this a rule that names a
                # light directly turns it straight back on at the next flicker of motion, seconds after
                # somebody switched it off -- the one thing a hold exists to stop. The room that governs is
                # the one the DEVICE is in, which is not always the room the rule is filed under.
                d = "device" in t and self.hub.home.devices.get(t["device"])
                held = d and self.hub.home.rooms.get(d.room_id)
                if held and held.hold_until and held.hold_until > ts:
                    self.hub.log.add("held", d.id, None, t.get("action"), source="rule",
                                     detail={**why, "until": held.hold_until, "set_by": held.set_by})
                    continue
                keep.append(t)
            self._once.add(r["id"])
            if not keep: out.append((r, why, "done")); continue
            out.append(({**r, "then": keep}, why, "fire"))
        return out

    def _pass(self):
        """Start a fresh evaluation pass. `_once` spans one wake-up rather than one `_consider`, because the
        timer triggers evaluate a multi-room rule one room at a time -- `tick` loops over concrete rules and
        calls `_run` for each, since every room carries its own idle clock. Without this, one rule saying
        "everything off upstairs, and tell me" would tell you once per room."""
        self._once = set()

    @staticmethod
    def _decided(verdicts) -> bool:
        """Did the rule get a real answer, or was it only not ready yet? A timer trigger spends its
        once-per-spell turn on the first, and keeps it on the second."""
        return any(v != "wait" for _, _, v in verdicts)

    def _run(self, rules, trigger, depth=0):
        """Schedules what fires and hands back every verdict, so a caller holding a once-per-spell latch can
        tell "it did not hold yet" from "the room said no"."""
        out = self._consider(list(rules), trigger)
        for r, why, verdict in out:
            if verdict != "fire": continue
            if "until" not in trigger and r.get("until"): self._began[r["id"]] = self.now().timestamp()
            asyncio.get_running_loop().create_task(self.fire(r, why, depth))
        return out

    async def fire(self, rule, why, depth=0):
        """Run a rule's outcomes in the order they are written. One that fails is logged and the rest still
        run: a rule that lights the hall and opens the blind should not lose the hall to a dead blind."""
        for then in outcomes_of(rule):
            try:
                if "intent" in then:
                    state = RoomState(then["intent"])
                    if rule["room"] == "home":
                        await self.hub.set_home_intent(state, source="rule", detail=why, depth=depth)
                    else:
                        await self.hub.set_intent(self.hub.home.rooms[rule["room"]], state, source="rule", detail=why, depth=depth)
                elif "device" in then:
                    d = self.hub.home.devices.get(then["device"])
                    data = then.get("data") or {}
                    if d and then["action"] == "sound":
                        await self.hub.sounds.play(d, str(data.get("sound", "")), data.get("minutes"), data.get("volume"), source="rule"); continue
                    if d and then["action"] == "sound_off":
                        await self.hub.sounds.stop(d, source="rule"); continue
                    key = (d.capability.split(".")[0], then["action"]) if d else None
                    if key not in SERVICE: raise ValueError(f"{then['device']} cannot {then.get('action')}")
                    domain, service = SERVICE[key]
                    await self.hub.ha.call(domain, service, d.id, **data)
                    self.hub.log.add("action", d.id, None, then["action"], source="rule", detail=why)
                elif "signal" in then:
                    await self.hub.signals.outcome(rule, then, why, set_aside=bool(why.get("set_aside")))
                elif "notify" in then:
                    self.hub.log.add("notify", rule["room"], None, then["notify"], source="rule", detail=why)
                    self.hub._broadcast(message("rule.note", rule["id"], note=then["notify"]))
            except Exception as e:
                log.warning("rule %s failed: %s", rule["id"], e)
                self.hub.log.add("failed", rule["room"], None, str(e), source="rule", detail=why)

    def seen_at(self, room, now_ts=None):
        """When somebody was last seen in a room: now, while any sensor there still sees them, and otherwise
        the later of the last one to notice and the last one to stop. `motion_at` alone is when a sensor
        NOTICED, and a sensor that holds for minutes (a wall switch's holds about five) goes on once and
        stays on, so a room counted quiet from that moment went dark around whoever was still in it."""
        if any(d.capability == "motion" and d.state == "on" for d in room.devices):
            return now_ts or time.time()
        return max(filter(None, (room.motion_at, self._cleared.get(room.id))), default=None)

    # ---- what wakes rules ----
    def on_state(self, dev, old):
        """A device changed. Motion stamps its room and wakes motion rules; contact and device rules likewise."""
        self._pass()
        room = self.hub.home.rooms.get(dev.room_id)
        if not room or old == dev.state: return
        if dev.capability == "motion" and old == "on": self._cleared[room.id] = time.time()
        if dev.capability == "motion" and dev.state == "on":
            room.motion_at = time.time()
            self._run(self._active("motion", room.id), {"motion": "on", "device": dev.id})
        elif dev.capability == "contact" and dev.state in ("on", "off"):
            want = "open" if dev.state == "on" else "closed"
            self._run((r for r in self._active("contact", room.id) if r["when"]["contact"] == want),
                      {"contact": want, "device": dev.id})
        self._run((r for r in self._active("device")
                   if r["when"]["device"] == dev.id and str(r["when"]["state"]) == dev.state and not r["when"].get("for")),
                  {"device": dev.id, "state": dev.state})

    def on_presence(self):
        """Who is home changed. Presence rules with no wait fire now; those with `for` arm, and the tick decides."""
        self._pass()
        p = self.hub.presence
        if p.somebody is None: return
        now = presence_word(p.somebody)
        self._run((r for r in self._active("presence") if not r["when"].get("for") and r["when"]["presence"] == now),
                  {"presence": now})

    def on_intent(self, subject, state: RoomState, depth=0):
        """A room, or the home, was set to a state. Rules waiting on that run once; they cannot chain."""
        self._pass()
        if depth >= 1: return
        self._run((r for r in self._active("intent")
                   if r["when"]["intent"] == state.value and r["when"].get("in") in (None, subject)),
                  {"intent": state.value, "in": subject}, depth=depth + 1)

    def seed(self):
        """After a (re)connect, rooms remember their last motion, so idle rules count from something real."""
        last = self.hub.log.last_by_subject("state", "on")
        now = time.time()
        for room in self.hub.home.rooms.values():
            motion = [d for d in room.devices if d.capability == "motion"]
            if any(d.state == "on" for d in motion): room.motion_at = now
            elif not room.motion_at:
                ts = [last[d.id] for d in motion if d.id in last]
                if ts: room.motion_at = max(ts)

    async def run(self):
        while True:
            try:
                if self.hub.driver == "ready": self.tick()
            except Exception:
                log.exception("rules tick")
            await asyncio.sleep(1)

    def tick(self, now=None):
        """Once a second: clock times, sunrise and sunset, and rooms that have gone quiet."""
        self._pass()
        now = now or self.now()
        last, self._last_tick = self._last_tick, now
        if last is None or now - last > timedelta(minutes=5):
            return     # first tick, or the clock jumped (sleep, NTP): a whole day's triggers are not replayed
        days = (now.date(), (now - timedelta(days=1)).date())
        for r in self._active("time", any_day=True):
            h, m = _hhmm(r["when"]["time"])
            for day in days:
                if not self._on_day(r, day): continue
                t = datetime.combine(day, dtime(h, m), tzinfo=now.tzinfo)
                if last < t <= now:
                    self._run([r], {"time": r["when"]["time"]}); break
        for r in self._active("sun", any_day=True):
            for day in days:
                if not self._on_day(r, day): continue
                t = self.moment(r["when"], day)
                if t and last < t <= now:
                    self._run([r], {"sun": r["when"]["sun"], "offset": r["when"].get("offset", 0), "at": t.isoformat(timespec="minutes")}); break
        for r in self._active("bedtime", any_day=True):
            for day in days:
                if not self._on_day(r, day): continue
                t = self.moment(r["when"], day)
                if t and last < t <= now:
                    self._run([r], {"bedtime": self.bedtime(), "at": t.isoformat(timespec="minutes")}); break
        self._ends(last, now, days)
        self._tidy(now)
        ts = time.time()
        for r in self._active("idle"):
            room = self.hub.home.rooms.get(r["room"])
            seen = self.seen_at(room, ts) if room else None
            if not seen: continue
            key = (r["id"], room.id)
            if ts - seen >= r["when"]["idle"] and self._idle_done.get(key) != seen:
                if self._decided(self._run([r], {"idle": r["when"]["idle"], "since": seen})):
                    self._idle_done[key] = seen
        p = self.hub.presence
        if p.somebody is not None and p.since:
            now_word = presence_word(p.somebody)
            for r in self._active("presence"):
                wait = r["when"].get("for") or 0
                if not wait or r["when"]["presence"] != now_word: continue
                if ts - p.since >= wait and self._presence_done.get(r["id"]) != p.since:
                    if self._decided(self._run([r], {"presence": now_word, "for": wait, "since": p.since})):
                        self._presence_done[r["id"]] = p.since
        # and a device that has STAYED somewhere. `d.since` is HA's own last_changed, so a brain that
        # restarts an hour in still fires at three hours rather than at four: the wait is the door's,
        # not this process's. Dedupe on that same `since`, so one spell unlocked says it once.
        for r in self._active("device"):
            wait = r["when"].get("for") or 0
            d = self.hub.home.devices.get(r["when"]["device"]) if wait else None
            if not d or str(r["when"]["state"]) != d.state: continue
            if ts - d.since >= wait and self._device_done.get(r["id"]) != d.since:
                if self._decided(self._run([r], {"device": d.id, "state": d.state, "for": wait, "since": d.since})):
                    self._device_done[r["id"]] = d.since

    @staticmethod
    def _on_day(r, day) -> bool:
        return not r.get("once") or r["once"] == day.isoformat()

    def moment(self, when: dict, day):
        """When a clock trigger falls on a day, offset included, or None (no location for the sun)."""
        off = timedelta(seconds=when.get("offset", 0) or 0)
        if "time" in when or "bedtime" in when:
            h, m = _hhmm(when["time"] if "time" in when else self.bedtime())
            return datetime.combine(day, dtime(h, m), tzinfo=self.hub.tz) + off
        if "sun" in when:
            rise, set_ = self._sun_times(day)
            t = rise if when["sun"] == "rise" else set_
            return t + off if t else None
        return None

    def _end_of(self, r, day, began=None):
        """When a routine that began on `day` (or at `began`, for one started by something happening) ends."""
        u = r["until"]
        start = self.moment(r["when"], day) if any(k in r["when"] for k in CLOCKS) else began
        if start is None: return None, None
        if "for" in u: return start, start + timedelta(seconds=u["for"])
        end = self.moment(u, start.date())
        if end is not None and end <= start: end = self.moment(u, start.date() + timedelta(days=1))
        return start, end

    def _ends(self, last, now, days):
        """The second half of a routine with an `until`: what it did, undone when its time comes. Only what the
        routine itself began -- a weekday routine's end does not switch off on Saturday what somebody switched
        on by hand -- unless the hub was not running when it began, when the end is kept anyway, because a tree
        left on all night is the worse of the two mistakes."""
        for r in self._active(any_day=True):
            if not r.get("until"): continue
            clock = any(k in r["when"] for k in CLOCKS)
            began = self._began.get(r["id"])
            if clock:
                tries = [d - timedelta(days=1) for d in days] + list(days)
                spans = [self._end_of(r, d) for d in dict.fromkeys(tries) if self._on_day(r, d)]
            else:
                if not began: continue
                b = datetime.fromtimestamp(began, tz=self.hub.tz)
                spans = [self._end_of(r, b.date(), b)]
            for start, end in spans:
                if not end or not (last < end <= now): continue
                ours = began is not None and start.timestamp() - 60 <= began <= end.timestamp()
                if not (ours or self._born > start.timestamp()): continue
                self._began.pop(r["id"], None)
                self._run([{**r, "if": [], "then": r["after"]}], {"until": r["until"], "at": end.isoformat(timespec="minutes")})
                break

    def _tidy(self, now):
        """Once-only routines are cleared away the day after their day, so the list holds what will still happen."""
        if self._tidied == now.date(): return
        self._tidied = now.date()
        if not any(r.get("once") for r in self.rules): return
        raw = self._file()
        rows = raw.get("rules", [])
        cutoff = (now.date() - timedelta(days=1)).isoformat()
        keep = [r for r in rows if not (isinstance(r, dict) and r.get("once") and str(r["once"]) < cutoff)]
        if len(keep) != len(rows):
            raw["rules"] = keep
            try: self.save(raw)
            except (ValueError, OSError) as e: log.warning("could not clear past routines: %s", e)

    def dry_run(self, rule_id):
        """What a rule would do, with every condition's current value. `would` is off, not yet, wait (a condition
        fails), held (a hand set the room), fire (an event rule, the moment its trigger comes) or armed (a timer
        rule, at `next`). Changes nothing."""
        r = self.get(rule_id)
        if not r: return None
        now, ts = self.now(), time.time()
        concrete = self._concrete(r)
        if not concrete: return {"rule": r, "would": "wait", "next": None, "checked": [], "time": now.strftime("%H:%M"),
                                 "sun": self.value("sun", None, None, now), "room": None, "note": "no entry rooms chosen yet"}
        r = concrete[0]                                  # the first room stands for them all here
        target = self.hub.home.rooms.get(r["room"])
        checked = [self.check(c, target, now) for c in r.get("if") or []]
        held = bool(target and target.hold_until and target.hold_until > ts and any("intent" in t for t in outcomes_of(r)))
        when, nxt = r["when"], None                      # timer triggers also say when they would next go off
        if "idle" in when:
            seen = self.seen_at(target, ts) if target else None
            nxt = seen + when["idle"] if seen else None
        elif "time" in when:
            h, m = _hhmm(when["time"]); t = datetime.combine(now.date(), dtime(h, m), tzinfo=now.tzinfo)
            nxt = (t if t > now else t + timedelta(days=1)).timestamp()
        elif "sun" in when or "bedtime" in when:
            for day in (now.date(), (now + timedelta(days=1)).date()):
                t = self.moment(when, day)
                if t and t > now:
                    nxt = t.timestamp(); break
        elif "presence" in when and when.get("for"):
            p = self.hub.presence
            nxt = p.since + when["for"] if p.since and presence_word(p.somebody) == when["presence"] else None
        elif "device" in when and when.get("for"):
            d = self.hub.home.devices.get(when["device"])
            nxt = d.since + when["for"] if d and str(when["state"]) == d.state else None
        timer = any(k in when for k in ("idle", "time", "sun", "bedtime")) or (bool(when.get("for")) and any(k in when for k in ("presence", "device")))
        if not r.get("enabled", True): would = "off"
        elif "presence" in when and self.hub.presence.somebody is None: would = "wait"   # the house cannot tell who is home yet
        elif not all(c[-1] for c in checked): would = "wait"
        elif held: would = "held"
        elif timer: would = "armed" if nxt else "wait"   # conditions hold; it fires at `next`, or never without motion
        else: would = "fire"                             # the moment the trigger happens
        return {"rule": r, "would": would, "next": nxt, "checked": checked, "time": now.strftime("%H:%M"),
                "sun": self.value("sun", None, None, now),
                "room": target and {"intent": target.intent, "set_by": target.set_by, "hold_until": target.hold_until, "motion_at": target.motion_at}}
