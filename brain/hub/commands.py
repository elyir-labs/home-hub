# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Plain words into the house's own moves, with no model in the way.

The command box on Home (and, later, a microphone) hands every sentence here first. A fixed grammar over the
house's own names — its rooms, devices, kinds, scenes and sounds — runs at once, the way a tap does: "kitchen
lights off", "movie in the den", "lock the front door", "rain in the bedroom for an hour", "is the garage
closed?". Whatever the grammar cannot place goes to the assistant, which may only propose: an action a person
confirms, or a routine a person approves. So the model is never in the control loop; what runs on its own is
this file, and this file is deterministic. Every sentence is logged, understood or not, so the grammar can grow
from what people actually say. The plan for the microphone is docs/voice.md.
"""
import difflib, json, re, time
from datetime import datetime, timedelta
from .intents import RoomState, SERVICE
# What a thing is SHOWN as. The grammar reads the owner's word throughout, and that is the whole reason
# kinds exist: a lamp on a plug shown as a light has to go off at "kitchen lights off", or only the picture
# was ever fixed. What is then CALLED on it is picked from its capability, over in api.act(). docs/kinds.md.
from .model import CONTROLS, kind_of
from .words import wording
from . import when as when_words

# The numbers people SAY, as against the ones they type. A typed sentence has "72" in it; a spoken one
# never does, and speech-to-text hands over "seventy two". Reading the longest single word out of that
# gives 2, which is worse than not understanding: the thermostat goes somewhere nobody asked for and
# the house sounds confident about it. So the whole run of number words is read as one number.
WORD_NUM = {"a": 1, "an": 1, "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
            "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
            "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60,
            "seventy": 70, "eighty": 80, "ninety": 90}
# Other words for a room, by the words a room is usually called. An alias only counts when no room's own name matched
# and a room whose name contains the canonical words exists ("hall" finds "Hallway"; "den" is only ever a room called Den).
ROOM_ALIASES = {"living room": ("lounge", "family room", "front room", "sitting room", "tv room", "living"),
                "hallway": ("hall", "landing", "corridor", "entryway", "foyer"),
                "bedroom": ("master", "master bedroom", "main bedroom", "our room"),
                "kids": ("kids room", "kid's room", "children's room", "nursery", "playroom"),
                "bathroom": ("bath", "loo", "toilet", "washroom", "ensuite", "en suite", "restroom"),
                "office": ("study",), "dining room": ("dining",), "backyard": ("yard", "back yard", "garden", "patio"),
                "basement": ("cellar",), "porch": ("front porch", "stoop"), "theatre": ("theater", "cinema"), "theater": ("theatre", "cinema")}
EVERYWHERE = r"(everywhere|in every room|in all( the)? rooms|in the (whole )?(house|home)|(the )?whole (house|home)|all over( the (house|home))?|downstairs and upstairs)"
POLITE = r"^((hey|ok|okay|please|hi|house|hub|home|alexa|siri|computer)[, ]+|(can|could|would|will) you (please )?|i('?d| would) like (you )?to |i want (you )?to |let'?s |go ahead and )+"
KINDS = (   # words for a kind of thing, in the order they are tried; the garage door is a cover before "door" is a lock
    (r"garage( door)?|blinds?|shades?|curtains?|shutters?|awnings?", "cover", None),
    (r"lights?|lamps?|lighting", "light", None),
    (r"tvs?|telly|television|screen|projector", "media", "tv"),
    (r"speakers?|music|radio|stereo|sound system|audio|sonos|homepod|echo", "media", "speaker"),
    (r"fans?", "fan", None),
    # Before the plugs, and the order is the point: a siren is a switch entity, so without its own word
    # here "turn on the plugs" would reach it. Shown as an alarm it leaves the plug bucket entirely.
    (r"alarms?|sirens?|klaxons?", "alarm", None),
    # The same shape: a fridge's ice maker is a switch entity, and shown as an appliance it is out of the
    # plug bucket. "Turn off the plugs" walks past it; "turn off the ice maker" reaches it by name.
    (r"appliances?", "appliance", None),
    (r"plugs?|outlets?|sockets?|switch(es)?", "switch", None),
    (r"doors?|locks?|deadbolt", "lock", None),
    (r"thermostat|heat(ing|er)?|ac|a/c|air ?con(ditioning|ditioner)?|temperature|temp|furnace", "climate", None),
)
# The words a sentence is built from rather than the words that say WHICH thing: what the grammar reads to decide
# what to do, and the small words around them. A word left over once these, the kind and the room are taken out
# is a name, and the house either knows whose (a word of one thing's name: "Christmas lights" is the Christmas
# Tree) or must ask rather than act on whatever else of that kind is in the room.
SENTENCE_WORDS = set("""
a an the my our your this that these those it its them they all every each both some any just only also too and or but so
i me we you us please thanks thank now here there in on off out up down to of for at from by with into onto over around about
turn switch shut put set make let get go do have give keep can could would will should want need like be is are was
kill start wake stop hold pause play resume continue unpause next skip previous back last track again mute silence silent
dim dimmer lower low soft softer bright brighter brighten full max way bit little lot more less half
volume louder quieter loud quiet warmer cooler hotter colder higher hot cold warm chilly cool heat auto mode degrees degree
percent open opened close closed raise lift drop lock locked unlock unlocked secure sound trigger panic cancel enough
on running playing paused one
""".split()) | set(WORD_NUM)
YES = r"(yes|yeah|yep|yup|ya|sure|correct|right|that'?s right|that'?s it|that one|do it|go ahead|ok|okay)( please| thanks| thank you)*"
NO = r"(no|nope|nah|not that( one)?|wrong|neither|never ?mind)\b[, ]*(i meant |i said |it'?s |the )?"
TV = re.compile(r"\b(tv|television|telly|roku|apple tv|fire tv|chromecast|shield|screen|projector|theatre|theater)\b", re.I)
STATE_WORDS = {"on": "on", "off": "off", "open": "open", "opened": "open", "closed": "closed", "shut": "closed", "locked": "locked", "unlocked": "unlocked",
               "playing": "playing", "paused": "paused", "running": "on", "home": "home", "in": "home", "here": "home", "out": "away", "away": "away"}
SCENES = ((r"movie( time| night)?|film( night)?", RoomState.movie), (r"guests?|party( mode)?|company|entertain(ing)?", RoomState.guests),
          (r"sleep|asleep|bed ?time|good ?night|night night|lights out", RoomState.asleep))
LABEL = {"occupied": wording("commands.sceneHere"), "empty": wording("commands.sceneAllOff"), "asleep": wording("commands.sceneSleep"),
         "away": wording("commands.sceneAway"), "movie": wording("commands.sceneMovie"), "guests": wording("commands.sceneGuests")}


class NotUnderstood(Exception):
    """The grammar has nothing for this sentence. The message is for the person."""

    @property
    def spoken(self) -> str:
        """Said out loud, always -- docs/voice.md: silence here reads as the house ignoring you, and
        `Say.vue` has already learned that lesson once on the screen. Most of these are one short
        sentence and are read as they are. The one that lists phrases to TYPE is not a thing to say
        to somebody whose hands are full, so past a breath's worth it falls back to the short form."""
        return refusal_aloud(str(self))


class Ask(NotUnderstood):
    """The sentence named something the house cannot be sure of. It asks rather than acts, with the things it might be."""

    def __init__(self, things):
        self.things = list(things)[:3]
        names = [d.name for d in self.things]
        super().__init__(wording("commands.didYouMean", name=names[0]) if len(names) == 1 else
                         wording("commands.didYouMeanOr", names=", ".join(names[:-1]), last=names[-1]))


def _plain(w: str) -> str:
    return w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w


def _kind_word(w: str) -> bool:
    return any(re.fullmatch(pat, w) for pat, _, _ in KINDS)


def _unplaced(t: str) -> set:
    """The words of a sentence that are neither grammar nor a kind: what is left to say which thing."""
    return {_plain(w) for w in re.findall(r"[a-z][a-z']*", t) if w not in SENTENCE_WORDS and not _kind_word(w)}


def _name_words(d) -> set:
    return {_plain(w) for w in re.findall(r"[a-z][a-z']*", norm(d.name))}


def _can(d) -> bool:
    """A thing that can be worked, as against one that only reads."""
    return kind_of(d).split(".")[0] in CONTROLS


def _fits(d, t: str) -> int:
    kind = kind_of(d).split(".")[0]
    if _has("lock|locked|unlock|unlocked", t): return 2 if kind == "lock" else 0
    if re.match(r"^(is|are)\b", t) and _has("open|opened|closed|shut", t): return 2 if kind in ("contact", "cover") else 0
    return 1 if _can(d) else 0


def norm(s: str) -> str:
    s = (s or "").replace("’", "'").replace("‘", "'").lower()
    s = re.sub(r"\bx-?mas\b", "christmas", s)    # a thing named "Outdoor Xmas Light" is said with "Christmas"
    s = re.sub(r"[^\w\s'%/-]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _tidy(text: str) -> str:
    """Lower case, no punctuation, no politeness on either end."""
    t = norm(text)
    t = re.sub(POLITE, "", t)
    t = re.sub(r"( please| thanks| thank you| for me| now| right now)+$", "", t).strip()
    return t


def _has(word: str, text: str) -> bool:
    return re.search(rf"(?<![\w'])(?:{word})(?![\w'])", text) is not None


def _cut(word: str, text: str) -> str:
    """Take a phrase out, with the little words that introduced it."""
    return re.sub(r"\s+", " ", re.sub(rf"(\b(in|for|of|at|to|from|through) )?(the |my |our )?(?<![\w'])(?:{word})(?![\w'])", " ", text, count=1)).strip()


def _number(text: str):
    m = re.search(r"(\d+(?:\.\d+)?)", text)
    if m: return float(m.group(1))
    return _spoken(text)


def _spoken(text: str):
    """The first run of number words, added up the way it was said: "seventy two" is 72, not 2.

    A run is adjacent words and nothing else -- one ordinary word ends it -- so "turn on one lamp and
    two fans" is still 1 and not 3. "hundred" multiplies what came before it, which is the only word
    in spoken English up to a hundred that is not simply added on."""
    run = []
    for token in re.findall(r"[\w']+", text.lower()):
        if token in WORD_NUM or token == "hundred": run.append(token)
        elif run: break
    if not run: return None
    n = 0
    for w in run: n = (n or 1) * 100 if w == "hundred" else n + WORD_NUM[w]
    return float(n)


def _pct(text: str):
    """A percentage, typed ("40%") or said ("forty percent", "forty per cent")."""
    m = re.search(r"(\d+)\s*(%|percent|per cent)", text)
    if m: return int(m.group(1))
    m = re.search(rf"((?:\b(?:{'|'.join(w for w in WORD_NUM if len(w) > 2)}|hundred)\s+)+)(?:percent|per cent)\b", text)
    return int(_spoken(m.group(1))) if m else None


def _minutes(text: str):
    """"for an hour", "for 20 minutes", "for half an hour" -> minutes and the text without them."""
    m = re.search(r"\bfor (half an hour|an hour and a half|(?:(\w+(?: \w+)?) )?(hours?|hrs?|minutes?|mins?))\b", text)
    if not m: return None, text
    whole = m.group(1)
    if whole == "half an hour": mins = 30
    elif whole == "an hour and a half": mins = 90
    else:
        n = _number(m.group(2) or "") if m.group(2) else 1
        if n is None: return None, text
        mins = n * 60 if m.group(3).startswith("h") else n
    return int(mins), re.sub(r"\s+", " ", text[:m.start()] + text[m.end():]).strip()


def room_names(room) -> list:
    """The ways a room is written: its name, and without an apostrophe-s."""
    n = norm(room.name)
    out = [n]
    if "'" in n: out.append(n.replace("'s", "s").replace("'", ""))
    return out


def find_room(text: str, rooms: dict):
    """The room a sentence names, longest match first, aliases only when no room's own name is there. (room, text without it)."""
    best = None
    for r in rooms.values():
        if r.id == "unassigned": continue
        for n in room_names(r):
            if n and _has(re.escape(n), text) and (best is None or len(n) > len(best[1])): best = (r, n)
    if best is None:
        for canon, aliases in ROOM_ALIASES.items():
            for r in rooms.values():
                if r.id == "unassigned" or canon not in norm(r.name): continue
                for a in aliases:
                    if _has(re.escape(a), text) and (best is None or len(a) > len(best[1])): best = (r, a)
    if best is None: return None, text
    return best[0], _cut(re.escape(best[1]), text)


def _noun(kind: str, targets) -> str:
    """The word for several things of one kind. TVs and speakers are one kind to the house, as garage doors
    and blinds are, so the word comes from the things themselves; a mix of the two is just things."""
    if kind == "media":
        tvs = sum(1 for d in targets if TV.search(d.name))
        if tvs == len(targets): return wording("commands.nounTV")
        if tvs: return wording("commands.nounThing")
    if kind == "cover":
        garages = sum(1 for d in targets if (d.attrs or {}).get("device_class") == "garage")
        if garages == len(targets): return wording("commands.nounGarage")
        if garages: return wording("commands.nounThing")
    return NOUN.get(kind) or wording("commands.nounThing")


def _plural(n: int, one: str, many: str | None = None) -> str:
    return one if n == 1 else (many or one + "s")


# ---------- the same answer, said instead of shown ----------
#
# docs/voice.md, *What to answer, and how*. Every reply here is written for the glass, and the glass
# carries things a voice cannot pronounce: a degree sign, a middle dot, a per-cent, two sentences at
# once. So a reply may carry a `spoken` beside its `text`, and where it does not, `aloud()` reads the
# text. Nothing in here changes a word of what the panel shows -- the screen keeps its own line, and
# the voice is a second rendering of the same answer, never a different answer.

NOUN = {"light": wording("commands.nounLight"), "switch": wording("commands.nounPlug"), "fan": wording("commands.nounFan"),
        "media": wording("commands.nounSpeaker"), "climate": wording("commands.nounThermostat"), "lock": wording("commands.nounDoor"),
        "cover": wording("commands.nounBlind"), "alarm": wording("commands.nounAlarm"), "appliance": wording("commands.nounAppliance")}
# Which half of a split set is worth saying. A person asking "are the lights off?" is asking to find
# out about the ones that are ON; the others are not news. docs/voice.md's own worked example.
NOTABLE = {"light": "on", "switch": "on", "fan": "on", "media": "playing", "lock": "unlocked",
           "cover": "open", "contact": "open", "alarm": "on", "appliance": "on"}
# A count somebody hears rather than reads. Small numbers only: past a dozen, "fourteen" is no clearer
# than "14", and a set that big was never going to be read out as a list anyway.
COUNT = ("no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve")


def _state_word(d) -> str:
    """What the state of a thing is called when somebody asks. Lifted out of `_state_line` so the
    spoken summary counts the very same words the written line prints."""
    s = d.state
    if s in ("unavailable", "unknown"): return wording("commands.notResponding")
    # "open" stays here: NOTABLE compares against it for a contact
    if kind_of(d) == "contact": return "open" if s == "on" else "closed"
    if kind_of(d) == "motion": return wording("commands.seeingMotion") if s == "on" else wording("commands.seeingNoMotion")
    if kind_of(d) == "alarm": return wording("commands.alarmSounding") if s == "on" else wording("commands.alarmSilent")
    return s.replace("_", " ")


def _count(n: int) -> str:
    return COUNT[n] if 0 <= n < len(COUNT) else str(n)


def aloud(text: str) -> str:
    """A line written for the screen, said instead: the typography becomes words, or goes."""
    t = (text or "").replace("\u00b7", ",").replace("%", " percent")
    t = t.replace('"', "").replace("\u201c", "").replace("\u201d", "")   # quotation marks are not pronounced
    t = t.replace("\u00b0", " degrees")
    return re.sub(r"\s+([,.;])", r"\1", re.sub(r"\s+", " ", t)).strip()


# What a voice says for the three kinds that must not be read out. docs/voice.md: refusing to read
# them leaves a person standing there with their hands full hearing nothing at all, which is worse
# than either -- so each gets a sentence saying WHERE the answer is, and never the answer.
POINTERS = {"explain": wording("commands.pointerExplain"),
            "action": wording("commands.pointerAction"),
            "rule": wording("commands.pointerRule"),
            "look": wording("commands.pointerLook")}


# ---------------------------------------------------------------- a look, said (design/roofline/SaidC)
#
# "Christmas: red and green, chasing." Colors, one of five words of motion, slowly or quickly -- read by
# this grammar and nothing else, the way simple commands stay deterministic. The draft plays on the roof
# while it is open and is kept only when told. The colors are hub/roofline.py's emitter colors by name,
# and a word that is not one of them is not a color here.
LOOK_COLORS = {"red": "red", "green": "green", "orange": "orange", "purple": "purple", "white": "white",
               "blue": "blue", "pink": "pink", "mint": "mint", "lilac": "lilac", "gold": "gold",
               "golden": "gold", "warm": "warm", "violet": "purple"}
# Words that only carry the sentence: "make the roofline red and white, twinkling, for christmas".
LOOK_FILLER = {"make", "set", "do", "have", "show", "put", "give", "turn", "the", "a", "roof", "roofline",
               "rooflines", "outside", "on", "for", "it", "its", "be", "please", "and", "with", "in", "colors",
               "colours", "then", "this", "year", "lights", "look", "looks", "like", "each", "other", "slow"}
# Asked for one of these, the house answers with the five words it has rather than guessing -- so the
# vocabulary cannot grow from the screen. Words people reach for, matched rather than written.
LOOK_NOT = ("meteor", "meteors", "fire", "rainbow", "rainbows", "strobe", "strobing", "fading", "pulsing",
            "breathing", "sparkling", "running", "wave", "waving", "flashing", "blinking")
LOOK_PACE = {"slowly": False, "gently": False, "quickly": True, "fast": True, "quick": True}
LOOK_MOTIONS = ("still", "drifting", "flickering", "chasing", "twinkling")


def read_look(text: str):
    """(occasion, colors, motion, quick) from a sentence that is a look, or None for one that is not.

    Not a look unless it names a motion or an occasion, AND every word in it is a look's word: one room
    name or device word left over means somebody meant something else, and the rest of the grammar
    gets the sentence. Raises NotUnderstood for a motion the house does not have."""
    from .roofline import MOTIONS, OCCASION_WORDS
    t = f" {norm(text).replace('-', ' ')} "
    occasion = None
    for occ, words in OCCASION_WORDS.items():
        for w in sorted(words, key=len, reverse=True):
            if f" {w} " in t:
                occasion, t = occ, t.replace(f" {w} ", " ", 1)
                break
        if occasion: break
    t = t.replace(" warm white ", " warm ").replace(" warm whites ", " warm ")
    colors, motion, quick, rest, refused = [], None, False, [], None
    for w in t.split():
        if w in LOOK_COLORS: colors.append(LOOK_COLORS[w])
        elif w in MOTIONS:
            if motion and MOTIONS[w] != motion: return None
            motion = MOTIONS[w]
        elif w in ("chase", "chasing", "chases"): motion = "chase"
        elif w in ("twinkle", "twinkles"): motion = "twinkle"
        elif w in LOOK_PACE: quick = LOOK_PACE[w]
        elif w in LOOK_NOT: refused = w
        elif w in LOOK_FILLER: continue
        else: rest.append(w)
    if rest: return None
    if refused and colors:
        raise NotUnderstood(wording("commands.lookUnknownMotion", word=refused[0].upper() + refused[1:]))
    if not colors or not (motion or occasion): return None
    return occasion, colors, motion, quick


def read_occasion_verb(text: str):
    """("start" | "end" | "dates", occasion or None) for the sentences that start, end or un-start an occasion
    (design/roofline-early/, C's sentences): "start Christmas", "Christmas now", "Halloween early", "no more
    Christmas", "back to the dates". None for anything else."""
    from .roofline import OCCASION_WORDS
    t = " ".join(norm(text).replace("-", " ").split())
    t = re.sub(r"^(please |can you |let'?s )", "", t)
    t = re.sub(r" (please|on the roof|on the roofline)$", "", t)
    if re.fullmatch(r"(go |put it |go back |back )?(back )?to the dates|by the dates|follow the dates", t): return "dates", None
    words = {w: occ for occ, ws in OCCASION_WORDS.items() for w in ws}
    alt = "|".join(sorted((re.escape(w) for w in words), key=len, reverse=True))
    m = (re.fullmatch(rf"(?:start|begin) (?:the )?({alt})(?: now| early| already)?", t)
         or re.fullmatch(rf"(?:it'?s )?({alt}) (?:now|early|already)", t))
    if m: return "start", words[m.group(1)]
    m = re.fullmatch(rf"(?:no more|stop|end|that'?s enough) (?:the )?({alt})(?: now)?", t)
    if m: return "end", words[m.group(1)]
    return None


def spoken_line(out: dict) -> str:
    """The one sentence a reply is worth out loud."""
    if out.get("kind") in POINTERS: return POINTERS[out["kind"]]
    return aloud(out.get("spoken") or out.get("text") or "")


def refusal_aloud(message: str) -> str:
    """A refusal, said out loud -- docs/voice.md: the 422 is spoken ALWAYS, because silence when the
    house did not catch you reads as being ignored, and `Say.vue` has already learned that lesson once
    on the screen. Most refusals are one short sentence and are said as they are. The ones that list
    phrases to TYPE are not things to say to somebody whose hands are full, so past a breath's worth
    they fall back to the short form rather than reading out an essay nobody asked for."""
    line = aloud(message)
    return line if 0 < len(line) <= 100 else wording("commands.didntCatch")



ANYTHING_ON = "is anything on?"
# The kinds an example is drawn from, in order, so three examples are three different things to say.
EXAMPLE_SHAPES = (r" lights off$", r"^movie in the ", r"^is the .+ locked\?$", r"^close the ", r" fan on$", r"^play ")


def _pick(sentences: list[str], n: int, have: list[str] = ()) -> list[str]:
    out = list(have)
    for shape in EXAMPLE_SHAPES:
        if any(re.search(shape, s) for s in out): continue
        s = next((s for s in sentences if re.search(shape, s)), None)
        if s and len(out) < n: out.append(s)
    return out


def _room_sentences(r) -> list[str]:
    name, kinds, out = r.name.lower(), {kind_of(d) for d in r.devices}, []
    if "light" in kinds: out += [f"{name} lights off", f"{name} lights on", f"dim the {name} lights"]
    if any(kind_of(d) == "media" and TV.search(d.name) for d in r.devices):
        out += [f"movie in the {name}", f"{name} tv off"]
    if "fan" in kinds: out += [f"{name} fan on", f"{name} fan off"]
    for d in r.devices:
        if kind_of(d) == "lock": out += [f"lock the {d.name.lower()}", f"is the {d.name.lower()} locked?"]
        if kind_of(d) == "cover" and not d.attrs.get("watches"): out += [f"open the {d.name.lower()}", f"close the {d.name.lower()}"]
    return out


HEARD_MAX = 60


def heard_rows(rows: list[dict], rooms: dict) -> list[dict]:
    """The log's `said` lines that arrived out loud, as the page shows them: what was heard, what came of it, and
    who heard it -- the screen or phone by name where the house knows it, otherwise the room it was said in."""
    out = []
    for r in rows:
        d = r.get("detail") or {}
        if isinstance(d, str):
            try: d = json.loads(d)
            except ValueError: d = {}
        if not d.get("spoken") or not r.get("new"): continue
        room = rooms.get(r.get("subject"))
        out.append({"at": r["ts"], "said": r["new"], "understood": bool(d.get("understood")),
                    "text": d.get("text") if d.get("understood") else None,
                    "who": r.get("who"), "room": room.name if room else None})
    return out


# What a routine's end does to what its start did: "on at 6 until bedtime" goes off at bedtime.
UNDO = {"on": "off", "off": "on", "open": "close", "close": "open"}
END_WORD = {"off": "off", "out": "off", "on": "on", "open": "open", "close": "close", "closed": "close", "shut": "close"}


def _slug(name: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", name.lower())).strip("-")[:40] or "routine"


class Commands:
    def __init__(self, hub):
        self.hub = hub
        self._capture = None      # while a sentence with a time in it is read: what it would do, instead of doing it
        self._dry = False

    # ---- what the panel calls ----
    async def say(self, text: str, room_id: str | None = None, spoken: bool = False, meant: str | None = None,
                  answering: dict | None = None) -> dict:
        """One sentence in, one answer out: {"kind": "done" | "answer" | "explain" | "action" | "rule", ...}.
        done and answer come from the grammar and have already happened; action and rule are the assistant's
        proposals and have not. Raises NotUnderstood with words for the person.

        `spoken` is how the sentence ARRIVED, not what to do about it: true when a microphone heard it,
        false when somebody typed it. It changes nothing here beyond the log -- every reply carries its
        `spoken` line either way, and whether anything reads that line out is `voice.py`'s decision and
        docs/voice.md's rule. Keeping it in the log is what lets the grammar grow from speech separately
        from typing, which it will have to: people do not type the sentences they say.

        `meant` runs the sentence on one thing the house asked about ("Did you mean ...?"), and `answering` is a
        spoken reply to that question: {"said": the sentence, "options": the ids of the things offered}."""
        said = " ".join((text or "").split())
        if len(said) < 2: raise NotUnderstood(wording("commands.sayWhat"))
        here = self.hub.home.rooms.get(room_id) if room_id and room_id != "unassigned" else None
        if answering:
            out = await self._answer(said, answering, room_id, spoken)
            if out is not None: return out
        try:
            if meant: out = await self._meant(said, meant)
            else:
                out = await self._grammar(said, here)
                if out is None: out = await self._assistant(said, here)
        except Ask as e:
            out = await self._asking(e, said)
            self._log(said, here, {"understood": False, "reason": out["text"], "spoken": spoken})
            return {**out, "said": said, "spoken": spoken_line(out)}
        except Exception as e:
            self._log(said, here, {"understood": False, "reason": str(e), "spoken": spoken})
            raise
        self._log(said, here, {"understood": out["kind"] in ("done", "answer", "explain", "look", "routine"), "kind": out["kind"],
                               "text": out.get("text") or out.get("name") or out.get("answer"), "spoken": spoken})
        return {**out, "said": said, "spoken": spoken_line(out)}

    def complete(self, text: str, room_id: str | None = None, limit: int = 6) -> list[str]:
        """What the sentence being typed could finish as, in this house's own words: the wall's keyboard shows these
        above its letters (design/keyboard/, C). Read-only -- nothing is run. Every sentence offered is one the
        grammar understands, which tests/test_commands.py holds it to, so a tap on one is never a refusal."""
        typed = " ".join(norm(text or "").split())
        here = self.hub.home.rooms.get(room_id) if room_id and room_id != "unassigned" else None
        found = []
        for i, s in enumerate(self._sentences(here)):
            n = norm(s)
            if not typed: score = 0
            elif n.startswith(typed): score = 1
            elif re.search(r"\b" + re.escape(typed), n): score = 2
            else: continue
            found.append((score, i, s))
        seen, out = set(), []
        for _, _, s in sorted(found):
            if s not in seen: seen.add(s); out.append(s)
        return out[:limit]

    def examples(self, room_id: str | None = None, n: int = 3) -> list[str]:
        """A few sentences to show as examples: different kinds of thing, the room on screen first, and the question
        anybody can ask last. All of them run in this house now, so no example names a room or thing it lacks."""
        here = self.hub.home.rooms.get(room_id) if room_id and room_id != "unassigned" else None
        timed = self._timed_sentences(here)[:1] if n >= 3 else []   # one routine said, so the time words are seen
        mine = _pick(_room_sentences(here), n - 1 - len(timed)) if here else []
        return _pick(self._sentences(here), n - 1 - len(timed), mine) + timed + [ANYTHING_ON]

    def _timed_sentences(self, here) -> list[str]:
        """A routine to say for each room with lights, the room on screen first (design/routines/): a sentence with a
        time in it is read back as a routine, never done now."""
        rooms = [r for r in self.hub.home.rooms.values() if r.id != "unassigned" and any(kind_of(d) == "light" for d in r.devices)]
        rooms.sort(key=lambda r: r is not here)
        return [f"{r.name.lower()} lights on at sunset" for r in rooms]

    def _try(self, sentences: list[str]) -> str:
        key = ("commands.try1", "commands.try2", "commands.try3")[len(sentences) - 1]
        return wording(key, **dict(zip("abc", sentences)))

    def _sentences(self, here) -> list[str]:
        """The house's sentences, the room on screen first: a light, a screen, a fan, a door or a lock per room, by the
        words the grammar reads for them, then the questions anybody can ask."""
        rooms = [r for r in self.hub.home.rooms.values() if r.id != "unassigned" and r.devices]
        rooms.sort(key=lambda r: r is not here)
        out = self._roof_sentences()
        for r in rooms: out += _room_sentences(r)
        return out + self._music_sentences(here) + self._timed_sentences(here) + [ANYTHING_ON]

    def _music_sentences(self, here) -> list[str]:
        """Music by the house's own names: what it has played, here, everywhere, and in each room with a speaker. Only
        things the house has played before are offered -- a name it has never heard is not a completion, it is a guess."""
        m = getattr(self.hub, "music", None)
        if not m or not m.players(): return []
        rooms = [self.hub.home.rooms[r] for r in m.rooms() if r in self.hub.home.rooms]
        out = []
        for item in m.known()[:3]:
            name = item["name"]
            if here and here.id in m.rooms(): out.append(f"play {name} here")
            out.append(f"play {name} everywhere")
            out += [f"play {name} in the {r.name.lower()}" for r in rooms if r is not here]
        if any(m.playing_in(r.id) for r in rooms): out += ["stop the music", "music everywhere"]
        return out

    def _roof_sentences(self) -> list[str]:
        """Only the ones that would run now: the coming occasion before it starts, and the way back after."""
        from .roofline import OCCASIONS
        rl = getattr(self.hub, "roofline", None)
        if rl is None or not rl.exists(): return []
        out = []
        offer, on = rl.offer(), rl.showing()
        if offer: out.append(f"start {offer['name'].lower()}")
        if on: out.append(f"no more {OCCASIONS[on]['name'].lower()}")
        if rl.off_dates(): out.append("back to the dates")
        return out

    async def _meant(self, said: str, meant: str) -> dict:
        d = self.hub.home.devices.get(meant)
        if d is None or d.room_id == "unassigned": raise NotUnderstood(wording("commands.sayWhat"))
        _, t = find_room(self._spell(_tidy(said)), self.hub.home.rooms)
        return await self._device([d], t, kind_of(d).split(".")[0], None, said, self.hub.home.rooms.get(d.room_id), False)

    async def _asking(self, e: "Ask", said: str) -> dict:
        """The question, with each thing offered as what saying yes to it would do ("Living Room Nightlight on")."""
        options = []
        self._dry = True
        try:
            for d in e.things:
                try: label = (await self._meant(said, d.id))["text"].rstrip(".")
                except NotUnderstood: label = d.name
                options.append({"id": d.id, "name": d.name, "label": label})
        finally:
            self._dry = False
        return {"kind": "ask", "text": str(e), "options": options}

    async def _answer(self, reply: str, answering: dict, room_id, spoken: bool) -> dict | None:
        """A spoken answer to "Did you mean ...?". Yes runs the sentence on the one thing offered, a name runs it on
        that thing, and a bare no asks once what was meant -- nothing is done on a guess. Anything else is a new
        sentence, which is None here."""
        said = str(answering.get("said") or "")
        offered = [self.hub.home.devices[i] for i in answering.get("options") or [] if i in self.hub.home.devices]
        if not said or not offered: return None
        t = self._spell(_tidy(reply))
        if re.fullmatch(YES, t):
            if len(offered) == 1: return await self.say(said, room_id, spoken, meant=offered[0].id)
            return self._again(wording("commands.whichOne"), offered)
        no = re.match(NO, t)
        rest = t[no.end():].strip() if no else t
        words = _unplaced(rest)
        picked = [d for d in offered if words and words <= _name_words(d)]
        if len(picked) != 1 and rest:
            placed = [d for d in self.hub.home.devices.values() if d.room_id != "unassigned" and _can(d)]
            d, _ = self._by_name(rest, placed)
            if d is None:
                try: d = self._by_words(rest, placed)
                except Ask: d = None
            picked = [d] if d else []
        if len(picked) == 1: return await self.say(said, room_id, spoken, meant=picked[0].id)
        if no and not rest: return self._again(wording("commands.whatDidYouMean"))
        if no: return await self.say(rest, room_id, spoken)
        return None

    def _spell(self, t: str) -> str:
        """The sentence with words run together or split the way the house's own names have them. Speech-to-text
        writes "night light" for the Nightlight and "doorbell" for the Door Bell, and neither is a mishearing."""
        names = [norm(d.name) for d in self.hub.home.devices.values() if d.room_id != "unassigned"]
        names += [norm(r.name) for r in self.hub.home.rooms.values() if r.id != "unassigned"]
        whole = {w for n in names for w in n.split() if len(w) >= 6}
        apart = {a + b: f"{a} {b}" for n in names for a, b in zip(n.split(), n.split()[1:]) if len(a) >= 3 and len(b) >= 3}
        words, out, i = t.split(), [], 0
        while i < len(words):
            pair = "".join(words[i:i + 2]) if i + 1 < len(words) else ""
            if pair and (pair in whole or _plain(pair) in whole):
                out.append(pair); i += 2; continue
            w = words[i]
            if w not in whole and _plain(w) in apart and _plain(w) not in whole:
                out.append(apart[_plain(w)] + w[len(_plain(w)):])
            else: out.append(w)
            i += 1
        return " ".join(out)

    def _again(self, text: str, offered=()) -> dict:
        out = {"kind": "again", "text": text, "options": [{"id": d.id, "name": d.name, "label": d.name} for d in offered]}
        return {**out, "spoken": spoken_line(out)}

    def _log(self, said, here, detail):
        self.hub.log.add("said", here.id if here else "home", None, said, source="user", detail=detail)

    def heard(self, now: float | None = None) -> list[dict]:
        """What the house heard said to it today and yesterday, newest first (design/listening/, What the house heard).
        Only spoken sentences: the point is to check the ear, and typing says nothing about it."""
        now = now or time.time()
        midnight = datetime.fromtimestamp(now).replace(hour=0, minute=0, second=0, microsecond=0)
        rows = self.hub.log.recent(HEARD_MAX * 4, kinds=("said",), since=(midnight - timedelta(days=1)).timestamp())
        return heard_rows(rows, self.hub.home.rooms)[:HEARD_MAX]

    async def _assistant(self, said, here) -> dict:
        a = self.hub.assistant
        if not a.status()["configured"]:
            raise NotUnderstood(wording("commands.notCaughtNoAssistant", examples=self._try(self.examples(here.id if here else None))))
        if re.match(r"^(why|what|how|when|who|where|which|did|does|do|is|are|was|were|has|have|can|should)\b", _tidy(said)):
            room, _ = find_room(_tidy(said), self.hub.home.rooms)
            out = await a.explain(room.id if room else here.id if here else "home", said)
            return {"kind": "explain", **out}
        return await a.draft(said)

    # ---- the grammar ----
    async def _grammar(self, said: str, here):
        t = self._spell(_tidy(said))
        if not t: raise NotUnderstood(wording("commands.sayWhat"))
        # A time in the sentence makes it a routine, read back on a card and kept only when told: never done now
        # (design/routines/). It is read before anything else can act on the words around it.
        if self._capture is None and when_words.timed(t):
            try: w = when_words.read(t, self.hub.engine.now())
            except when_words.NotWhen as e: raise NotUnderstood(wording(str(e)))
            return await self._routine(w, said, here)
        reading = self._capture is not None
        home = self.hub.home
        # whole-house phrases first
        if re.fullmatch(r"(good ?night|bed ?time|night night|everyone to bed|time for bed|(i'?m |we'?re )?(going|off) to bed)", t):
            return await self._home(RoomState.asleep, said)
        if re.fullmatch(r"((turn |switch |shut )?(everything|it all|all|the house|the home) (off|down)|all off|(i'?m |we'?re )?(leaving|heading out|going out|off out|out of here)|goodbye|bye)( now)?", t):
            return await self._home(RoomState.away, said)
        if re.fullmatch(r"(lock|secure) (the |all the |all |every )?(doors?|locks?|house|home|up)( please)?", t):
            return await self._all_locks("lock", said)
        if re.fullmatch(r"unlock (the |all the |all )?(doors?|locks?|house|home)", t):
            return await self._all_locks("unlock", said)
        # starting, ending or un-starting an occasion on the roofline (design/roofline-early/)
        verb = None if reading else read_occasion_verb(t)
        if verb: return await self._occasion(*verb)
        # a look for the roofline, said rather than chosen (design/roofline/SaidC.dc.html)
        look = None if reading else read_look(t)
        if look: return await self._look(*look)
        # where: a named room, "everywhere", or the room the panel is showing
        everywhere = re.search(EVERYWHERE, t) is not None
        if everywhere: t = re.sub(r"\s+", " ", re.sub(EVERYWHERE, " ", t)).strip()
        placed = [d for r in home.rooms.values() if r.id != "unassigned" for d in r.devices]
        question = not reading and re.match(r"^(is|are|what|who|how|why|when|which|does|do|did)\b", t) is not None
        named, phrase = (None, "") if question or (not reading and self._sound_in(t)) else self._by_name(t, placed)
        room, cut = find_room(t, home.rooms)
        # a thing named in full beats a room hiding inside its name: "garage door" is the door, not the Garage
        if named and (room is None or len(phrase) >= len(t) - len(cut) - 4):
            room, t = home.rooms.get(named.room_id), _cut(re.escape(phrase), t)
            return await self._device([named], t, kind_of(named).split(".")[0], None, said, room, False)
        t = cut
        if room is None and not everywhere: room = here
        scope = [room] if room else [r for r in home.rooms.values() if r.id != "unassigned"]
        devices = [d for r in scope for d in r.devices]
        # questions
        if question: return await self._question(t, said, room, scope, devices, everywhere)
        # a sound on a speaker, and music: things that happen now, which a routine does not do yet
        if not reading:
            out = await self._sound(t, said, room, scope, devices)
            if out: return out
            # music: "play Dinner in the kitchen", "music everywhere" (design/music/, A with C's sentences)
            out = await self._music(t, said, room, everywhere)
            if out: return out
        # a scene for a room, or the house
        for pat, state in SCENES:
            if re.fullmatch(rf"(set |put |make |start |go |it'?s |time for )?(the |a |to )?({pat})( mode| time| in here| here| now)?( please)?", t):
                if room: return await self._room(room, state, said)
                if state is RoomState.asleep: return await self._home(RoomState.asleep, said)
                raise NotUnderstood(wording("commands.sceneWhichRoom", scene=LABEL[state.value]))
        # a room and a plain on/off: "kitchen off" is the All off scene; "kitchen on" is its lights
        if room and re.fullmatch(r"((turn |switch |shut |put )?(it |everything |all |things )?(off|out|down)|all off|everything off|off please|quiet)", t):
            return await self._room(room, RoomState.empty, said)
        if room and re.fullmatch(r"((turn |switch |put )?(it |everything |all )?(on|up)|on please|wake up|come on)", t):
            lights = [d for d in room.devices if kind_of(d) == "light"]
            if lights: return await self._do(lights, "on", {}, said, wording("commands.roomLightsOn", room=room.name, n=len(lights)))
        # a room and a bare verb: the kind is in the verb
        if room:
            for pat, kind in ((r"(open|close|shut|raise|lower)( up| it| them| the blinds)?", "cover"), (r"(lock|unlock)( it| them| up)?", "lock"),
                              (r"(make( it)? |a bit |a little |turn( it)? |it'?s )?(warmer|cooler|hotter|colder|too (hot|cold|warm|chilly)|up a bit|down a bit)( in here)?", "climate")):
                if re.fullmatch(pat, t):
                    found = [d for d in room.devices if kind_of(d) == kind]
                    if not found:
                        thing = {"cover": wording("commands.thingBlindOrDoor"), "lock": wording("commands.thingLock"),
                                 "climate": wording("commands.thingThermostat")}[kind]
                        raise NotUnderstood(wording("commands.noThingInRoom", thing=thing, room=room.name))
                    return await self._device(found, t, kind, None, said, room, False)
        # a thing, or a kind of thing, and what to do with it
        target, rest, kind, flavor = self._target(t, devices, room)
        if target is not None:
            return await self._device(target, rest, kind, flavor, said, room, everywhere or (room is None and len(scope) > 1))
        if room and not t:
            mine = _pick(_room_sentences(room), 2)
            if not mine: raise NotUnderstood(wording("commands.whatShouldRoomDoBare", room=room.name))
            raise NotUnderstood(wording("commands.whatShouldRoomDo", room=room.name, examples=self._try(mine)))
        return None

    # ---- routines, said ----
    async def _routine(self, w, said, here) -> dict:
        """A sentence with a time in it, as a routine for a person to keep: the what read by the same grammar as a
        command, with nothing done. {"kind": "routine", "routine": the rule, "bedtime": the house's}."""
        home, engine = self.hub.home, self.hub.engine
        rest = w.rest
        then, rooms, names = [], [], []
        if re.fullmatch(r"(tell|let|warn|remind) (me|us)( know)?|(send|give) (me|us) a (note|message)|let me know|tell me", rest or ""):
            then = [{"notify": ""}]
        elif rest:
            self._capture = []
            try: await self._grammar(rest, here)
            except Ask as e: raise NotUnderstood(wording("commands.routineMeant", name=e.things[0].name))
            except NotUnderstood as e: raise NotUnderstood(wording("commands.routineWhat", why=str(e)))
            finally: captured, self._capture = self._capture, None
            for kind, a, b, data in captured:
                if kind == "device":
                    key = (a.capability.split(".")[0], b)
                    if key not in SERVICE: raise NotUnderstood(wording("commands.routineCant", name=a.name))
                    then.append({"device": a.id, "action": b, **({"data": data} if data else {})})
                    rooms.append(a.room_id); names.append(a.name)
                else:
                    then.append({"intent": b}); rooms.append(a)
                    names.append(wording("commands.routineSceneName", scene=LABEL[b], room=home.rooms[a].name) if a != "home" else LABEL[b])
        if not then: raise NotUnderstood(wording("commands.routineWhat", why=wording("commands.sayWhat")))

        trigger = dict(w.start)
        if "opens" in trigger:
            watched = [d for d in home.devices.values() if kind_of(d).split(".")[0] in ("contact", "cover", "garage", "lock") and d.room_id != "unassigned"]
            door, _ = self._by_name(norm(w.opens or ""), watched)
            if not door: raise NotUnderstood(wording("commands.noThing", thing=w.opens))
            trigger = {"device": door.id, "state": "on" if door.capability == "contact" else "open", **({"for": w.opens_for} if w.opens_for else {})}
            rooms.append(door.room_id)
            if then[0].get("notify") == "":
                then = [{"notify": wording("commands.routineDoorNote", door=door.name, n=w.opens_for // 60) if w.opens_for else wording("commands.routineDoorOpened", door=door.name)}]
                names = [wording("commands.routineDoorName", door=door.name)]
        elif then and then[0].get("notify") == "":
            raise NotUnderstood(wording("commands.routineNoteWhen"))
        where = None
        if "motion" in trigger:
            room, _ = find_room(norm(w.walks_in or ""), home.rooms) if w.walks_in else (here, "")
            room = room or (home.rooms.get(rooms[0]) if rooms else None)
            if not room: raise NotUnderstood(wording("commands.routineWhichRoom"))
            where = room.id

        after = []
        if w.end:
            for t in then:
                if "device" in t:
                    want = END_WORD.get(w.end_word or "") or UNDO.get(t["action"])
                    if not want: raise NotUnderstood(wording("commands.routineCantUndo"))
                    after.append({"device": t["device"], "action": want})
                elif "intent" in t and (w.end_word in ("off", "out")):
                    after.append({"intent": "empty"})
                else: raise NotUnderstood(wording("commands.routineCantUndo"))

        rooms = list(dict.fromkeys(r for r in rooms if r and r != "unassigned"))
        room = where or (rooms[0] if len(rooms) == 1 else rooms if rooms else "home")
        name = names[0] if len(names) == 1 else wording("commands.routineNames", first=", ".join(names[:-1]), last=names[-1]) if names else wording("commands.routineName")
        rule = {"id": _slug(name), "name": name, "room": room, "when": trigger,
                "if": w.conditions + when_words.weekday_condition(w.days), "then": then if len(then) > 1 else then[0],
                **({"until": w.end, "after": after if len(after) > 1 else after[0]} if after else {}),
                **({"once": w.once} if w.once else {}), "enabled": True, "by": "said", "said": said}
        if not rule["if"]: del rule["if"]
        from .rules import validate
        _, errors = validate({"rules": [rule]}, set(home.rooms))
        if errors: raise NotUnderstood(wording("commands.routineCantKeep"))
        return {"kind": "routine", "routine": rule, "bedtime": engine.bedtime_info(),
                "text": wording("commands.routineReady"), "spoken": wording("commands.routineReadySpoken")}

    # ---- scenes ----
    async def _room(self, room, state, said):
        if self._capture is not None:
            self._capture.append(("intent", room.id, state.value, None)); return {"kind": "done"}
        await self.hub.set_intent(room, state, source="user", detail={"said": said})
        return {"kind": "done", "text": wording("commands.sceneSet", room=room.name, scene=LABEL[state.value]),
                "spoken": wording("commands.sceneSetSpoken", room=room.name, scene=LABEL[state.value].lower()),
                "room": room.id, "intent": state.value}

    async def _look(self, occasion, colors, motion, quick):
        """Play a said look on the roof, as a draft. Nothing is kept until somebody says Keep it."""
        from .roofline import OCCASIONS, said_look
        rl = getattr(self.hub, "roofline", None)
        if rl is None or not rl.exists(): raise NotUnderstood(wording("commands.noRoofline"))
        # No occasion named: it is for the one showing now, and with none showing it can still be played
        # and looked at -- keeping it is what needs an occasion to keep it for.
        if not occasion: occasion = rl.showing()
        if not motion: motion = OCCASIONS.get(occasion or "", {}).get("motion") or "still"
        look = said_look(colors, motion, quick)
        rl.draft(occasion, look)
        await rl.send_looks()
        name = OCCASIONS.get(occasion or "", {}).get("name")
        return {"kind": "look", "occasion": occasion, "occasion_name": name, "colors": colors, "motion": motion,
                "pace": "quickly" if quick else ("slowly" if motion != "still" else ""), "words": look["words"],
                "text": wording("commands.lookPlaying", look=look["words"], occasion=name) if name else wording("commands.lookPlayingNoOccasion", look=look["words"]),
                "spoken": wording("commands.lookPlayingSpoken")}

    async def _occasion(self, verb, occasion):
        from .roofline import OCCASIONS
        rl = getattr(self.hub, "roofline", None)
        if rl is None or not rl.exists(): raise NotUnderstood(wording("commands.noRoofline"))
        name = OCCASIONS.get(occasion or "", {}).get("name")
        try:
            if verb == "start":
                s = rl.start_early(occasion)
                text = wording("commands.occasionStarted", occasion=name, end=s["occasion_dates"].split("– ")[-1])
            elif verb == "end":
                rl.end_now(occasion)
                text = wording("commands.occasionEnded", occasion=name)
            else:
                rl.back_to_dates()
                occ = rl.showing()
                text = wording("commands.backToDates", occasion=OCCASIONS[occ]["name"]) if occ else wording("commands.backToDatesNone")
        except ValueError as e:
            raise NotUnderstood(str(e))
        await rl.send_looks()
        broadcast = getattr(self.hub, "_broadcast", None)
        if broadcast: broadcast(json.dumps({"type": "roofline", "roofline": rl.status()}))
        return {"kind": "done", "text": text, "spoken": text}

    async def _home(self, state, said):
        if self._capture is not None:
            self._capture.append(("intent", "home", state.value, None)); return {"kind": "done"}
        await self.hub.set_home_intent(state, source="user", detail={"said": said})
        text = wording("commands.goodNight") if state is RoomState.asleep else wording("commands.everythingOff")
        return {"kind": "done", "text": text, "room": "home", "intent": state.value}

    async def _all_locks(self, action, said):
        locks = [d for d in self.hub.home.devices.values() if kind_of(d) == "lock" and d.room_id != "unassigned"]
        if not locks: raise NotUnderstood(wording("commands.noLocks"))
        text = wording("commands.doorsUnlocked", n=len(locks)) if action == "unlock" else wording("commands.doorsLocked", n=len(locks))
        return await self._do(locks, action, {}, said, text)

    # ---- devices ----
    def _by_name(self, t: str, devices: list, about: str = ""):
        """The device whose name (or its name without its room's) is in the sentence, longest first. (device, the words matched).
        Two things can share a name -- a lock and the sensor on the same door are both "Front door" -- and then the one
        the sentence is about wins: the lock for locking, the sensor for whether it is open, anything that can be worked
        over a reading otherwise."""
        best, rank = None, None
        for d in devices:
            if d.room_id == "unassigned": continue
            names = [norm(d.name)]
            r = self.hub.home.rooms.get(d.room_id)
            if r:
                for rn in room_names(r):
                    # "Kitchen counter" is also "counter", inside the Kitchen. But a device called
                    # after its room and its kind -- "Backyard Light", "Den TV" -- is left with a
                    # short name that is only the kind word, and a kind word is not a name: it is in
                    # every sentence about that kind anywhere in the house. "Turn off bathroom light"
                    # matched the Backyard Light on the strength of the word "light" and turned off a
                    # floodlight in the garden. Kinds are what KINDS is for, and it is tried next.
                    if names[0].startswith(rn + " "):
                        short = names[0][len(rn) + 1:]
                        if not any(re.fullmatch(pat, short) for pat, _, _ in KINDS): names.append(short)
            # And the same again for the unit it is part of: a fridge names its features after itself,
            # so "Refrigerator Ice Maker" is also "ice maker" -- and nobody at a panel says the first.
            unit = norm(d.hw_name or "")
            if unit and names[0].startswith(unit + " "):
                short = names[0][len(unit) + 1:]
                if not any(re.fullmatch(pat, short) for pat, _, _ in KINDS): names.append(short)
            for n in names:
                if not (n and len(n) > 1 and _has(re.escape(n), t)): continue
                r = (len(n), _fits(d, about or t))
                if rank is None or r > rank: best, rank = (d, n), r
        return best if best else (None, "")

    def _target(self, t: str, devices: list, room, about: str = ""):
        """A device by name, else a kind of thing by its word. (devices, the rest of the sentence, kind, flavor)."""
        d, n = self._by_name(t, devices, about)
        # A longer name said in full is that thing wherever it is: "is the left door open?" asked in a room with a
        # speaker called Left is about the door.
        far, said_far = self._by_name(t, [x for x in self.hub.home.devices.values() if x.room_id != "unassigned"], about)
        if far and len(said_far) > len(n): d, n = far, said_far
        if d: return [d], _cut(re.escape(n), t), kind_of(d).split(".")[0], None
        d = self._by_words(t, devices)
        if d: return [d], t, kind_of(d).split(".")[0], None
        for pat, kind, flavor in KINDS:
            m = re.search(rf"(?<![\w'])(?:{pat})(?![\w'])", t)
            if not m: continue
            found = [d for d in devices if kind_of(d).split(".")[0] == kind and d.room_id != "unassigned"]
            if flavor == "tv": found = [d for d in found if TV.search(d.name)] or found
            elif flavor == "speaker": found = [d for d in found if not TV.search(d.name)] or found
            rest = _cut(re.escape(m.group(0)), t)
            if _unplaced(rest):
                # "Turn on the disco light" is not a sentence about every light in the room. Acting on them is worse
                # than asking: the person is left undoing what they never said.
                maybe = self._near(_unplaced(rest), devices) or found
                if maybe: raise Ask(maybe)
            if not found:
                thing = m.group(0).rstrip("s") if kind != "media" else wording("commands.thingScreenOrSpeaker")
                raise NotUnderstood(wording("commands.noThingInRoom", thing=thing, room=room.name) if room else wording("commands.noThing", thing=thing))
            return found, rest, kind, flavor
        return None, t, None, None

    def _by_words(self, t: str, devices: list):
        """The one thing whose name holds every word of the sentence that is not grammar, kind or room: "Christmas
        lights" is the Christmas Tree, and "the tree" is too. The room's things first, then the house's. A word of
        more than one name with nothing to choose between them is asked, never guessed."""
        words = _unplaced(t)
        if not words: return None
        mine = [d for d in devices if d.room_id != "unassigned" and _can(d)]
        house = [d for d in self.hub.home.devices.values() if d.room_id != "unassigned" and _can(d)]
        named = words & {w for d in house for w in _name_words(d)}
        if not named: return None
        for pool in (mine, house):
            found = [d for d in pool if named <= _name_words(d)]
            # A word nobody's name has beside one that does ("done of Christmas light") is a mishearing, and the
            # thing is only a guess until the person says so.
            if len(found) == 1 and named == words: return found[0]
            if found: raise Ask(found)
        return None

    def _near(self, words: set, devices: list) -> list:
        """Things whose names are a near miss for the words: "chrismas" for Christmas."""
        house = [d for d in self.hub.home.devices.values() if d.room_id != "unassigned" and _can(d)]
        out = []
        for pool in ([d for d in devices if _can(d)], house):
            for d in pool:
                names = _name_words(d)
                if d not in out and all(difflib.get_close_matches(w, names, 1, 0.75) for w in words): out.append(d)
            if out: return out
        return out

    async def _device(self, targets, rest, kind, flavor, said, room, spread):
        """What to do with the thing named. `rest` is the sentence with the thing taken out."""
        first = targets[0]
        who = self._who(targets, kind, room, spread)
        # Before the generic on/off, because the generic one ends `or rest == ""` -- a bare "the alarm"
        # would turn it on, which is the sentence-shaped version of the accident this kind exists to stop.
        # Silencing answers to every word for it; sounding one needs a word that means it, and nothing else.
        if kind == "alarm":
            if _has("off|out|kill|down|shut|stop|silence|quiet|mute|cancel|enough", rest) and not _has("on", rest):
                return await self._do(targets, "off", {}, said, wording("commands.silenced", who=who))
            if _has("sound|trigger|set off|go off|panic", rest) or _has("on", rest):
                return await self._do(targets, "on", {}, said, wording("commands.sounding", who=who))
            raise NotUnderstood(wording("commands.alarmHow"))
        if kind in ("light", "switch", "fan", "media", "climate", "appliance"):
            pct = _pct(rest)
            if kind == "light":
                if pct is not None: return await self._do(targets, "on", {"brightness_pct": max(1, min(100, pct))}, said, wording("commands.toPercent", who=who, pct=max(1, min(100, pct))))
                if _has("dim|dimmer|lower|low|soft|softer|down", rest): return await self._do(targets, "on", {"brightness_pct": 30}, said, wording("commands.dimmed", who=who))
                if _has("bright|brighter|brighten|full|up|max|all the way", rest): return await self._do(targets, "on", {"brightness_pct": 100}, said, wording("commands.upBright", who=who))
            if kind == "media":
                if _has("pause|stop|hold", rest): return await self._do(targets, "pause", {}, said, wording("commands.paused", who=who))
                if _has("play|resume|continue|unpause|start", rest) and not _has("off", rest): return await self._do(targets, "play", {}, said, wording("commands.playing", who=who))
                if _has("next|skip", rest): return await self._do(targets, "next", {}, said, wording("commands.nextTrack"))
                if _has("previous|back|last track|again", rest): return await self._do(targets, "previous", {}, said, wording("commands.previousTrack"))
                if _has("mute|silence|silent", rest): return await self._do(targets, "volume", {"volume_level": 0.0}, said, wording("commands.muted", who=who))
                if pct is not None or _has("volume|louder|quieter|softer|turn (it )?up|turn (it )?down|up|down", rest):
                    if pct is not None: level = pct / 100
                    else:
                        now = float(first.attrs.get("volume_level") or 0.3)
                        level = now + (0.1 if _has("up|louder|more", rest) else -0.1)
                    level = max(0.0, min(1.0, round(level, 2)))
                    return await self._do(targets, "volume", {"volume_level": level}, said, wording("commands.volume", who=who, pct=int(level * 100)))
            if kind == "climate":
                n = _number(re.sub(r"\bac\b|a/c", "", rest))
                if n is not None and 40 <= n <= 95 or (n is not None and 5 <= n <= 35):
                    return await self._do(targets, "set", {"temperature": n}, said, wording("commands.setTo", who=who, temp=f"{n:g}"))
                if _has("warmer|hotter|up|higher|more heat|too cold|too chilly", rest) or _has("cooler|colder|down|lower|too hot|too warm", rest):
                    cur = first.attrs.get("temperature")
                    if cur is None: raise NotUnderstood(wording("commands.noSetTemperature", name=first.name))
                    want = float(cur) + (2 if _has("warmer|hotter|up|higher|more heat|too cold|too chilly", rest) else -2)
                    return await self._do(targets, "set", {"temperature": want}, said, wording("commands.setTo", who=who, temp=f"{want:g}"))
                for mode in ("heat", "cool", "auto", "off"):
                    if re.fullmatch(rf"(set |switch |put )?(to |on )?{mode}( mode)?", rest) and mode in (first.attrs.get("hvac_modes") or [mode]):
                        if mode == "off": return await self._do(targets, "off", {}, said, wording("commands.off", who=who))
                        return await self._do(targets, "mode", {"hvac_mode": mode}, said, wording("commands.setToMode", who=who, mode=mode))
            if _has("off|out|kill|down|shut", rest) and not _has("on", rest): return await self._do(targets, "off", {}, said, wording("commands.off", who=who))
            if _has("on|up|start|wake", rest) or rest == "": return await self._do(targets, "on", {}, said, wording("commands.on", who=who))
        if kind == "lock":
            if _has("unlock|unlocked|open", rest): return await self._do(targets, "unlock", {}, said, wording("commands.unlocked", who=who))
            if _has("lock|locked|close|shut|secure", rest) or rest == "": return await self._do(targets, "lock", {}, said, wording("commands.locked", who=who))
        if kind == "cover":
            # A door the house can only watch (design/garage-door-watched/) is said to be, never asked.
            if watched := [d for d in targets if d.attrs.get("watches")]:
                if len(watched) == len(targets) and _has("open|raise|up|lift|close|shut|lower|down|drop", rest):
                    raise NotUnderstood(wording("commands.watchedDoor", door=watched[0].name[0].lower() + watched[0].name[1:]))
                targets = [d for d in targets if not d.attrs.get("watches")]
            if _has("open|raise|up|lift", rest): return await self._do(targets, "open", {}, said, wording("commands.opening", who=who))
            if _has("close|shut|lower|down|drop", rest): return await self._do(targets, "close", {}, said, wording("commands.closing", who=who))
        raise NotUnderstood(wording("commands.whatShouldThingDo", who=who if len(targets) == 1 else who[0].lower() + who[1:], name=first.name))

    def _who(self, targets, kind, room, spread) -> str:
        if len(targets) == 1:
            d = targets[0]
            r = self.hub.home.rooms.get(d.room_id)
            return d.name if not r or norm(d.name).startswith(norm(r.name)) or not spread else f"{r.name} {d.name[0].lower() + d.name[1:]}"
        noun = _noun(kind, targets)
        if room: return f"{room.name} {_plural(len(targets), noun)}"
        return wording("commands.whoAll", n=len(targets), things=_plural(len(targets), noun))

    async def _do(self, targets, action, data, said, text):
        if self._capture is not None:
            for d in targets: self._capture.append(("device", d, action, data))
            return {"kind": "done"}
        if self._dry: return {"kind": "done", "text": text}
        failed = []
        for d in targets:
            try: await self.hub.act(d, action, data, source="user", said=said)
            except Exception: failed.append(d.name)
        if failed and len(failed) == len(targets):
            raise NotUnderstood(wording("commands.notAnswering", name=failed[0]) if len(failed) == 1 else wording("commands.noneAnswering"))
        if failed: text = wording("commands.someDidntAnswer", done=text[:-1], names=", ".join(failed))
        return {"kind": "done", "text": text, "devices": [d.id for d in targets], "action": action, "count": len(targets) - len(failed)}

    # ---- music ----
    async def _music(self, t, said, room, everywhere):
        """Play something by name, in a room, here or everywhere; or take what is playing here everywhere. A device named
        in full was dealt with before this ("play the Sonos" carries on what it was playing)."""
        from .music import MusicError
        m = getattr(self.hub, "music", None)
        if not m or not m.players(): return None
        rooms = m.rooms()
        if everywhere and re.fullmatch(r"((play|put|put on|start|turn on) )?(the |some )?music( on)?", t):
            here = room.id if room else None
            source = next((d for d in (m.in_room(here) if here else []) if d.state in ("playing", "paused")), None) \
                or next((m.playing_in(r) for r in rooms if m.playing_in(r)), None)
            try:
                if source:
                    for r in rooms:
                        if r != source.room_id and not m.playing_in(r): await m.join(r, source.room_id)
                    title = source.attrs.get("media_title") or wording("commands.theMusic")
                    return {"kind": "done", "text": wording("commands.musicEverywhere", name=title), "devices": [source.id], "action": "music"}
                last = m.again(None, 1)
                if not last: raise NotUnderstood(wording("commands.nothingPlayingSayWhat"))
                await m.play(last[0], rooms, said=said)
                return {"kind": "done", "text": wording("commands.musicEverywhere", name=last[0]["name"]), "action": "music"}
            except MusicError as e: raise NotUnderstood(str(e))
        g = re.fullmatch(r"(play|put on|listen to)( some| the)? (.+?)( here| in here)?", t)
        if not g: return None
        name = g.group(3).strip()
        if re.fullmatch(r"(the )?(music|something|anything|radio|speakers?|it)", name): return None   # carrying on, not choosing
        where = rooms if everywhere else [room.id] if room else []
        if not where: raise NotUnderstood(wording("commands.musicWhere", name=name))
        if room and not everywhere and room.id not in rooms: raise NotUnderstood(wording("commands.noMusicSpeaker", room=room.name))
        try:
            item = await m.resolve(name)
            if not item: raise NotUnderstood(wording("commands.musicNotFound", name=name))
            await m.play(item, where, said=said)
        except MusicError as e: raise NotUnderstood(str(e))
        if everywhere: text, spoken = wording("commands.musicEverywhere", name=item["name"]), wording("commands.musicEverywhereSpoken", name=item["name"])
        else: text, spoken = wording("commands.musicInRoom", name=item["name"], room=room.name), wording("commands.musicInRoomSpoken", name=item["name"], room=room.name)
        return {"kind": "done", "text": text, "spoken": spoken, "action": "music"}

    # ---- sounds on a speaker ----
    def _sound_in(self, t) -> bool:
        return _has("noise", t) or any(_has(re.escape(n), t) for s in self.hub.sounds.catalog() for n in (norm(s["name"]), norm(s["id"].replace("-", " "))) if n)

    async def _sound(self, t, said, room, scope, devices):
        catalog = self.hub.sounds.catalog()
        if re.fullmatch(r"((stop|turn off|switch off|kill|end|no more) (the |that )?(sound|noise|rain|music|it)|sound off|noise off|(quiet|silence|shh+)( please)?)", t):
            playing = [d for d in devices if d.id in self.hub.sounds.sessions]
            m = getattr(self.hub, "music", None)
            music = [r.id for r in scope if m and m.playing_in(r.id)]
            if not playing and not music: raise NotUnderstood(wording("commands.nothingPlaying"))
            for d in playing: await self.hub.act(d, "sound_off", {}, source="user", said=said)
            stopped = await m.stop(music, said=said) if music else []
            if not playing:
                return {"kind": "done", "text": wording("commands.musicOff"), "devices": [d.id for d in stopped], "action": "music_stop", "count": len(stopped)}
            return {"kind": "done", "text": wording("commands.soundsOff", n=len(playing)), "devices": [d.id for d in playing], "action": "sound_off", "count": len(playing)}
        minutes, t2 = _minutes(t)
        best = None
        for s in catalog:
            for n in {norm(s["name"]), norm(s["id"].replace("-", " "))}:
                if n and _has(re.escape(n), t2) and (best is None or len(n) > len(best[1])): best = (s, n)
        if best is None and _has("noise", t2):
            white = next((s for s in catalog if s["id"] in ("white", "white-noise")), None)
            if white: best = (white, "noise")
        if best is None: return None
        sound, word = best
        rest = _cut(re.escape(word), t2)
        rest = re.sub(r"^(play|put on|put|start|turn on|some|a bit of|a little|the|on)\b\s*", "", rest).strip()
        speakers = [d for d in devices if kind_of(d) == "media" and not TV.search(d.name)] or [d for d in devices if kind_of(d) == "media"]
        named = [d for d in speakers if _has(re.escape(norm(d.name)), rest)]
        if named: speakers = named
        if not speakers: raise NotUnderstood(wording("commands.noSpeakerInRoom", room=room.name) if room else wording("commands.noSpeaker"))
        if len(speakers) > 1 and not room:
            raise NotUnderstood(wording("commands.whichSpeaker", sound=sound["name"].lower(), room=self.hub.home.rooms[speakers[0].room_id].name))
        dev = speakers[0]
        await self.hub.act(dev, "sound", {"sound": sound["id"], **({"minutes": minutes} if minutes else {})}, source="user", said=said)
        r = self.hub.home.rooms.get(dev.room_id)
        span = (wording("commands.hoursFor", n=minutes // 60) if minutes % 60 == 0 else wording("commands.minutesFor", n=minutes)) if minutes else None
        if r: text = wording("commands.soundInRoomFor", sound=sound["name"], room=r.name, time=span) if span else wording("commands.soundInRoom", sound=sound["name"], room=r.name)
        else: text = wording("commands.soundFor", sound=sound["name"], time=span) if span else wording("commands.sound", sound=sound["name"])
        return {"kind": "done", "text": text, "devices": [dev.id], "action": "sound", "count": 1}

    # ---- questions answered from what the house knows right now ----
    async def _question(self, t, said, room, scope, devices, everywhere):
        p = self.hub.presence
        m = re.fullmatch(r"(is|are) (anyone|anybody|someone|somebody|everyone|everybody|nobody) (home|in|here|out|away|around)\??", t) or re.fullmatch(r"(who'?s|who is|whos) (home|in|here|out|away|around)\??", t)
        if m:
            if p.somebody is None: return {"kind": "answer", "text": wording("commands.cantTellWhoHome")}
            names = [x["name"] for x in p.as_dict().get("people", []) if x.get("home")]
            if names: return {"kind": "answer", "text": wording("commands.peopleHome", names=" and ".join(names), n=len(names))}
            return {"kind": "answer", "text": wording("commands.someoneHome") if p.somebody else wording("commands.nobodyHome")}
        if re.fullmatch(r"(what'?s|what is|whats|how (warm|cold|hot)( is)?|how is) (it |the temperature |the temp |temperature )?(like )?(outside|out|outdoors)\??", t):
            w = self.hub.weather
            if not w or w.get("temperature") is None: return {"kind": "answer", "text": wording("commands.noWeather")}
            temp = f"{round(w['temperature'])}{(w.get('unit') or '°')[:1]}"
            return {"kind": "answer", "text": wording("commands.weatherOutside", temp=temp, sky=str(w.get("condition") or "").replace("-", " "))}
        if re.fullmatch(r"(what'?s|what is|whats|how (warm|cold|hot)) (is )?(it |the temperature|the temp|temperature)( in here| here)?\??", t) or re.fullmatch(r"(what'?s|what is) (the )?(temperature|temp)\??", t):
            reads = [d for d in devices if d.capability == "sensor.temperature" and _num(d.state) is not None]
            if not reads:
                reads = [d for d in devices if d.capability == "climate" and _num(d.attrs.get("current_temperature")) is not None]
                vals = [(d, _num(d.attrs.get("current_temperature"))) for d in reads]
            else: vals = [(d, _num(d.state)) for d in reads]
            if not vals: raise NotUnderstood(wording("commands.noTempInRoom", room=room.name) if room else wording("commands.noTempInHouse"))
            if len(vals) == 1 or room:
                d, v = vals[0]; r = self.hub.home.rooms.get(d.room_id)
                return {"kind": "answer", "text": wording("commands.tempInRoom", temp=round(v), room=r.name) if r else wording("commands.tempInHouse", temp=round(v))}
            return {"kind": "answer", "text": ", ".join(wording("commands.tempReading", room=self.hub.home.rooms[d.room_id].name, temp=round(v))
                                                        for d, v in vals if d.room_id in self.hub.home.rooms) + "."}
        # "Is anything on?" is the command box's own hint, so it has to be asked the same way as "what's on?" -- it
        # used to fall through to "is the <thing> on" and come back as nothing called "anything".
        m = re.fullmatch(r"(what'?s|what is|whats|is anything|is there anything|anything) (still )?(on|playing|open|unlocked)( in here| here| at the moment)?\??", t)
        if m:
            want = m.group(3)
            active = {"on": ("on", "playing"), "playing": ("playing",), "open": ("open",), "unlocked": ("unlocked",)}[want]
            hits = [d for d in devices if d.state in active and kind_of(d).split(".")[0] not in ("camera", "motion", "contact", "sensor")]
            if want == "open": hits += [d for d in devices if kind_of(d) == "contact" and d.state == "on"]
            if not hits: return {"kind": "answer", "text": wording("commands.nothingIsInRoom", state=want, room=room.name) if room else wording("commands.nothingIs", state=want)}
            things = ", ".join(self._named(d, room) for d in hits[:6])
            return {"kind": "answer", "text": wording("commands.listedMore", things=things, n=len(hits) - 6) if len(hits) > 6 else wording("commands.listed", things=things)}
        m = room and re.fullmatch(r"(is|are) (it |everything |anything )?(open|opened|closed|shut|locked|unlocked|on|off)\??", t)
        if m:
            want = m.group(3)
            kinds = ("cover", "contact") if want in ("open", "opened", "closed", "shut") else ("lock",) if want in ("locked", "unlocked") else ("light",)
            found = [d for d in room.devices if kind_of(d) in kinds]
            if not found: raise NotUnderstood(wording("commands.nothingCanBe", room=room.name, state=want))
            return self._state_reply(found, kind_of(found[0]), room)
        m = re.fullmatch(r"(is|are) (the |my |our )?(.+?) (on|off|open|opened|closed|shut|locked|unlocked|playing|paused|running|still on|still open)\??", t)
        if m:
            target, _, kind, _ = self._target(m.group(3), devices, room, t)
            if target is None: raise NotUnderstood(wording("commands.nothingCalledInRoom", name=m.group(3), room=room.name) if room else wording("commands.nothingCalled", name=m.group(3)))
            return self._state_reply(target, kind, room)
        m = re.fullmatch(r"(is|are) (the |my |our )?(.+?)\??", t)
        if m and not t.startswith(("is it", "is there", "is anything")):
            target, _, kind, _ = self._target(m.group(3), devices, room, t)
            if target is not None: return self._state_reply(target, kind, room)
        if t.startswith("why"): return None       # the assistant explains from the log
        return None

    def _named(self, d, room) -> str:
        r = self.hub.home.rooms.get(d.room_id)
        if room or not r or norm(d.name).startswith(norm(r.name)): return d.name
        return f"{r.name} {d.name[0].lower() + d.name[1:]}"

    def _state_line(self, targets, kind, room) -> str:
        if len(targets) == 1:
            d = targets[0]
            return wording("commands.isState", name=d.name, state=_state_word(d))
        states = {}
        for d in targets: states.setdefault(_state_word(d), []).append(d)
        noun = _noun(kind, targets)
        if len(states) == 1: return wording("commands.allAre", n=len(targets), things=_plural(len(targets), noun), state=next(iter(states)))
        return ". ".join(wording("commands.groupIs", names=", ".join(self._named(d, room) for d in ds), state=s, n=len(ds)) for s, ds in states.items()) + "."

    def _state_spoken(self, targets, kind, room) -> str:
        """The written line answers about each thing; out loud, answer the question instead.

        docs/voice.md's own worked example is this method's whole reason: "Kitchen ceiling is on.
        Kitchen counter is off." is right on the glass and wrong in the air, where it wants to be
        "One of the two kitchen lights is on." A single thing, and a set that agrees with itself,
        already say themselves well enough and are read as they are."""
        states = {}
        for d in targets: states.setdefault(_state_word(d), []).append(d)
        if len(targets) == 1 or len(states) == 1: return self._state_line(targets, kind, room)
        want = NOTABLE.get(kind)
        if want not in states: want = max(states, key=lambda s: len(states[s]))
        n = len(states[want])
        where = f"{room.name.lower()} " if room else ""
        things = where + _plural(len(targets), _noun(kind, targets))
        return wording("commands.someOfAre", count=_count(n).capitalize(), total=_count(len(targets)), things=things, state=want, n=n)

    def _state_reply(self, targets, kind, room) -> dict:
        return {"kind": "answer", "text": self._state_line(targets, kind, room),
                "spoken": self._state_spoken(targets, kind, room)}


def _num(v):
    try: return float(v)
    except (TypeError, ValueError): return None
