# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""When, in plain words: the part of a sentence that turns a command into a routine.

"Christmas tree on at 6 and off at bedtime, every day" is two halves. What to do ("Christmas tree on") is the
command grammar's, and when (the rest) is this file's. `read()` takes the when out of a sentence and hands
back what is left, so commands.py can read the what exactly as it reads a command, without running it.

A sentence with a time in it is never run now (design/routines/, the tree that came on at 2:14 PM). So
`timed()` answers whether a sentence has a time in it at all, and a sentence that does but cannot be read
is refused rather than carried out without its time.

Deterministic, like the rest of the grammar: the same words make the same routine on every hub, and no
model is involved.
"""
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta

HOUR_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
              "ten": 10, "eleven": 11, "twelve": 12}
MINUTE_WORDS = {"oh five": 5, "ten": 10, "fifteen": 15, "twenty": 20, "thirty": 30, "forty": 40, "forty five": 45, "fifty": 50}
DAY_WORDS = {"monday": "mon", "tuesday": "tue", "wednesday": "wed", "thursday": "thu", "friday": "fri", "saturday": "sat", "sunday": "sun"}
WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"]
WEEKEND = ["sat", "sun"]

_HW = "|".join(sorted(HOUR_WORDS, key=len, reverse=True))
_MW = "|".join(sorted(MINUTE_WORDS, key=len, reverse=True))
CLOCK = (rf"(?P<h>[01]?\d|2[0-3]|{_HW})(?:(?::|\.| )(?P<m>\d{{2}})|(?: (?P<mw>{_MW})))?"
         r"(?: ?(?P<ap>a\.? ?m\.?|p\.? ?m\.?|o'?clock|in the morning|in the evening|at night|tonight))?(?!\s*(?:%|percent|degrees|°|\d))")
SUN = r"(?P<sun>sunset|sundown|dusk|sunrise|dawn|daybreak)"
SPAN = r"(?P<n>\d+|an?|half an|one|two|three|ten|fifteen|twenty|thirty|forty five) (?P<unit>minutes?|mins?|hours?|hrs?)"
# A moment with its groups unnamed, so two can sit in one pattern ("from sunset to bedtime"); moment() reads one.
MOMENT = re.sub(r"\(\?P<\w+>", "(?:", rf"(?:noon|midday|midnight|bed ?time|{SUN}|{SPAN} (?:before|after) (?:sunset|sundown|dusk|sunrise|dawn)|{CLOCK})")
DAYNAMES = "|".join(f"{d}s?" for d in DAY_WORDS)

# Anything here means the sentence is about later, not now.
TIMED = re.compile(
    rf"\b(?:at|from|until|till|til|by) {MOMENT}"
    r"|\b\d{1,2}(?::\d{2})? ?(?:a\.? ?m\.?|p\.? ?m\.?)(?!\w)|\b\d{1,2} o'?clock\b"
    r"|\b(?:every|each) (?:day|night|evening|morning|weekday|weekend|" + DAYNAMES + r")\b"
    r"|\b(?:on )?(?:weekdays|weekends)\b|\bon (?:" + DAYNAMES + r")\b"
    r"|\btonight\b|\btomorrow\b|\bthis evening\b|\bin (?:\d+|an?|half an|a few|ten|twenty|thirty|five|fifteen) (?:minutes?|mins?|hours?)\b"
    r"|\bwhen (?:i|we|someone|somebody|anyone|anybody|everyone|everybody|nobody|no one|it gets dark|the sun)\b|\bwhen (?:the |my |our )?[a-z' ]+ (?:opens|is opened|is left open)\b"
    r"|\b(?:before|after) (?:sunset|sunrise|dusk|dawn)\b")
# Words that make a bare "at 21" a level, not a time: "heat at 21", "volume at 20".
LEVEL = re.compile(r"\b(thermostat|heat|heating|cool|cooling|ac|a/c|temperature|temp|degrees|volume|brightness|percent)\b")


class NotWhen(ValueError):
    """The sentence had a time in it that could not be read. The message is the area.key of the words."""


@dataclass
class When:
    """What `read()` found. `start` and `end` are rule triggers; `end_word` is the action said with the end
    ("and off at bedtime"), or None when it was implied ("until bedtime")."""
    start: dict | None = None
    end: dict | None = None
    end_word: str | None = None
    days: list | None = None
    once: str | None = None
    conditions: list = field(default_factory=list)
    opens: str | None = None          # "when the back door opens": named here, found by commands.py
    opens_for: int = 0
    walks_in: str | None = None       # "when someone walks into the kitchen": "" for the room on screen
    rest: str = ""


def timed(text: str) -> bool:
    found = [m.group(0) for m in TIMED.finditer(text)]
    if found and LEVEL.search(text) and all(re.fullmatch(r"(?:at|by) \d{1,2}", f) for f in found): return False
    return bool(found)


def _span(n: str, unit: str) -> int:
    n = n.strip()
    count = {"a": 1, "an": 1, "one": 1, "half an": 0.5, "two": 2, "three": 3, "ten": 10, "fifteen": 15, "twenty": 20,
             "thirty": 30, "forty five": 45}.get(n)
    if count is None: count = int(n)
    return int(count * (3600 if unit.startswith("h") else 60))


def _clock(m: re.Match, evening: bool) -> str:
    """An hour as said into HH:MM. With no am or pm, 1 to 6 is the evening and 7 to 11 the morning unless the
    sentence says tonight or evening: the card shows the time it chose, and a tap changes it."""
    h = m["h"]
    h = HOUR_WORDS.get(h) or int(h)
    mins = int(m["m"]) if m["m"] else MINUTE_WORDS.get(m["mw"] or "", 0)
    ap = (m["ap"] or "").replace(".", "").replace(" ", "")
    if h > 23 or mins > 59: raise NotWhen("commands.whenTime")
    if h <= 12:
        if ap in ("pm", "intheevening", "atnight", "tonight"): h = h % 12 + 12
        elif ap in ("am", "inthemorning"): h = h % 12
        elif h == 12: pass
        elif 1 <= h <= 6 or evening: h += 12
    return f"{h:02d}:{mins:02d}"


def moment(said: str, evening: bool = False) -> dict:
    """One moment as a rule trigger: {"time": "18:00"}, {"sun": "set", "offset": -1800} or {"bedtime": True}."""
    s = said.strip()
    if re.fullmatch(r"bed ?time", s): return {"bedtime": True}
    if s in ("noon", "midday"): return {"time": "12:00"}
    if s == "midnight": return {"time": "00:00"}
    m = re.fullmatch(rf"{SPAN} (?P<dir>before|after) (?P<ev>sunset|sundown|dusk|sunrise|dawn)", s)
    if m:
        secs = _span(m["n"], m["unit"])
        return {"sun": "rise" if m["ev"] in ("sunrise", "dawn") else "set", "offset": -secs if m["dir"] == "before" else secs}
    m = re.fullmatch(SUN, s)
    if m: return {"sun": "rise" if m["sun"] in ("sunrise", "dawn", "daybreak") else "set"}
    m = re.fullmatch(CLOCK, s)
    if m: return {"time": _clock(m, evening)}
    raise NotWhen("commands.whenTime")


def _take(pattern: str, t: str):
    m = re.search(pattern, t)
    if not m: return None, t
    return m, re.sub(r"\s+", " ", (t[:m.start()] + " " + t[m.end():])).strip()


def read(text: str, now: datetime) -> When | None:
    """The when out of a sentence, and the sentence without it. None when there is no time in it at all."""
    if not timed(text): return None
    t = " " + text + " "
    w = When()
    # Words that put a bare hour in the evening: "movie at 8" is not breakfast.
    evening = re.search(r"\b(tonight|this evening|evening|night|nightly|movie|film|dinner|guests|party|sleep|bed ?time|bed)\b", t) is not None

    # only if: a condition rather than a moment
    m, t = _take(r",? ?\b(?:but )?(?:only )?(?:if|when|while|once) (?:it'?s|it is|it gets) dark\b|,? \bafter dark\b", t)
    if m: w.conditions.append(["sun", "below", 0])
    m, t = _take(r",? ?\b(?:but )?(?:only )?(?:if|while) (?:someone|somebody|anyone|anybody|we|i)(?:'?s| is| are|'re|'m| am) (?:home|here|in)\b", t)
    if m: w.conditions.append(["presence", "is", "somebody"])
    m, t = _take(r",? ?\b(?:but )?(?:only )?(?:if|while) (?:nobody|no one|we|i)(?:'?s| is| are|'re|'m| am) (?:home|here|away|out|not home)\b", t)
    if m: w.conditions.append(["presence", "is", "nobody"])

    # which days
    m, t = _take(r",? ?\b(?:every|each) ?(?:day|night|evening)\b|\bdaily\b|\bnightly\b", t)
    m, t = _take(r",? ?\b(?:on |every )?weekdays?\b|\bmonday (?:to|through|thru) friday\b", t)
    if m: w.days = WEEKDAYS
    m, t = _take(r",? ?\b(?:on |every |at )?(?:the )?weekends?\b", t)
    if m: w.days = WEEKEND
    m, t = _take(rf",? ?\b(?:on |every )((?:{DAYNAMES})(?:(?:,? and |, )(?:{DAYNAMES}))*)\b", t)
    if m: w.days = [DAY_WORDS[d.rstrip("s")] for d in re.findall(rf"\b({'|'.join(DAY_WORDS)})s?\b", m.group(1))]
    m, t = _take(r",? ?\b(?:tonight|this evening|today)\b", t)
    if m: w.once = now.date().isoformat()
    m, t = _take(r",? ?\btomorrow(?: (?:morning|evening|night))?\b", t)
    if m: w.once = (now.date() + timedelta(days=1)).isoformat()

    # in a little while: once, from now
    m, t = _take(r"\bin (\d+|an?|half an|a few|ten|twenty|thirty|five|fifteen) (minutes?|mins?|hours?)\b", t)
    if m:
        n = {"a few": "5", "five": "5"}.get(m.group(1), m.group(1))
        at = now + timedelta(seconds=_span(n, m.group(2)))
        at = at.replace(second=0, microsecond=0) + (timedelta(minutes=1) if at.second else timedelta())
        w.start, w.once = {"time": at.strftime("%H:%M")}, at.date().isoformat()

    # a door left open: before the end, whose "for 10 minutes" would otherwise take its wait
    if not w.start:
        m, t = _take(r"\bwhen (?:the |my |our )?(?P<what>.+?) (?:is left open|stays open) for (?P<span>(?:\d+|an?|half an|ten|fifteen|twenty|thirty) (?:minutes?|mins?|hours?))\b", t)
        if m:
            parts = m.group("span").rsplit(" ", 1)
            w.opens, w.opens_for, w.start = m.group("what"), _span(parts[0], parts[1]), {"opens": True}
    # the end: "and off at bedtime", "until 11", "from sunset to bedtime", "for an hour"
    m, t = _take(rf",? ?\b(?:and |then )+(?:turn |switch |put )?(?:it |them |everything )?(?P<word>off|on|out|open|close|closed|shut)(?: again)? (?:at|by) (?P<when>{MOMENT})\b", t)
    if m: w.end, w.end_word = moment(m.group("when"), evening), m.group("word")
    if not w.end:
        m, t = _take(rf"\bfrom (?P<a>{MOMENT}) (?:to|until|till|til) (?P<b>{MOMENT})\b", t)
        if m: w.start, w.end = moment(m.group("a"), evening), moment(m.group("b"), True)
    if not w.end:
        m, t = _take(rf",? ?\b(?:until|till|til) (?P<when>{MOMENT})\b", t)
        if m: w.end = moment(m.group("when"), True)
    if not w.end:
        m, t = _take(rf"\bfor {SPAN}\b", t)
        if m: w.end = {"for": _span(m.group("n"), m.group("unit"))}

    # the start
    if not w.start:
        m, t = _take(rf"\b(?:at|by) (?P<when>{MOMENT})\b", t)
        if m: w.start = moment(m.group("when"), evening)
    if not w.start:
        m, t = _take(rf"\b(?P<when>{SPAN} (?:before|after) (?:sunset|sundown|dusk|sunrise|dawn))\b", t)
        if m: w.start = moment(m.group("when"), evening)
    if not w.start:
        m, t = _take(r"\b(?:when|once) (?:it gets dark|the sun (?:goes down|sets))\b", t)
        if m: w.start = {"sun": "set"}
    if not w.start:
        m, t = _take(r"\b(?:when|once|as soon as) (?:i|we|someone|somebody|anyone|anybody) (?:comes?|gets?|arrives?|am|is|are) (?:back )?(?:home|back|in)\b", t)
        if m: w.start = {"presence": "somebody"}
    if not w.start:
        m, t = _take(r"\b(?:when|once) (?:i|we|everyone|everybody) (?:leaves?|left|go out|goes out|am out|are out|is out|have left|has left)\b|\bwhen (?:nobody|no one)(?:'?s| is) (?:home|here|in)\b", t)
        if m: w.start = {"presence": "nobody"}
    if not w.start:
        m, t = _take(r"\bwhen (?:the |my |our )?(?P<what>.+?) (?:opens|is opened|gets opened)\b", t)
        if m: w.opens, w.start = m.group("what"), {"opens": True}
    if not w.start:
        m, t = _take(r"\bwhen (?:someone|somebody|anyone|anybody|i|we) (?:walks?|comes?|goes?|gets?) in(?:to)?(?: (?:the |my |our )?(?P<room>[a-z' ]+?))?(?= |$)", t)
        if m: w.walks_in, w.start = (m.group("room") or "").strip(), {"motion": "on"}
    # a bare clock time with am or pm and no "at": "tree on 6pm"
    if not w.start:
        m, t = _take(r"\b(?P<when>\d{1,2}(?::\d{2})? ?(?:a\.? ?m\.?|p\.? ?m\.?))", t)
        if m: w.start = moment(m.group("when"), evening)
    if not w.start and w.end and "for" not in w.end:
        raise NotWhen("commands.whenStart")
    if not w.start: raise NotWhen("commands.whenTime")
    if w.once and w.days: w.days = None

    t = re.sub(r"\b(and|then|,)\s*$", "", t.strip(" ,")).strip(" ,")
    t = re.sub(r"\s+(and|then)$", "", t).strip()
    w.rest = re.sub(r"\s+", " ", t).strip()
    return w


def weekday_condition(days: list | None) -> list:
    return [["weekday", "in", list(days)]] if days else []

