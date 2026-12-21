# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Everything the house says on its own, in one table. docs/messages.md.

A message used to be a string built where it was needed, so nothing could count the house's sentences,
route them, hold one back, or read them all in one sitting. Here each one has an id that never changes
(the log line, a push's tag and the panel's way of collapsing two about the same thing all key on it), a
class, a template with named holes, the sort of thing it is about, and its way back: the words on the
buttons that answer it. Call sites decide WHEN a message exists and fill its holes; the words are only
ever here.

The class is the one thing that will decide where a message goes, never the call site:

  receipt    the screen that asked, for a breath. The only class the panel may raise on its own
  house      a toast on every screen at home, and the log
  attention  the band until somebody answers it, and the log
  alert      a push that sounds at any hour, to the phones that want it. A short list of the house's own, each with
             a switch on every phone (design/urgent/, A with B's list; urgent.py)

A message with more than one way of being said keeps them together under `also`, because they are one
message -- a light that has gone quiet is the same news whether or not the house knows since when.
"""
import json, string, time
from dataclasses import dataclass, field

CLASSES = ("receipt", "house", "attention", "alert")


@dataclass(frozen=True)
class Message:
    """`head` is the thing, `state` its state in the words its tile uses, and `text` the sentence under them: what
    still works and what to do (design/words-band-messages/, B). A message with no state is somebody else's words,
    and `text` is the whole of it. `also` holds the other ways of saying it, each overriding any of the three."""
    id: str
    cls: str
    text: str
    subject: str
    back: dict = field(default_factory=dict)
    more: str | None = None
    also: dict = field(default_factory=dict)
    head: str | None = None
    state: str | None = None


class _Fill(string.Formatter):
    """`{name!u}` starts a sentence with it, `{name!l}` puts it mid-sentence, `{why!S}` makes a reason
    somebody else wrote into a sentence of ours: a capital, and a full stop unless it has its own. `{why!E}`
    only adds the full stop, for a reason quoted after "It said:"."""
    def convert_field(self, value, conversion):
        if conversion == "u": return value[:1].upper() + value[1:]
        if conversion == "l": return value[:1].lower() + value[1:]
        if conversion in ("S", "E"):
            end = "" if value[-1:] in (".", "!", "?") else "."
            return (value[:1].upper() + value[1:] if conversion == "S" else value) + end
        return super().convert_field(value, conversion)


_FILL = _Fill()

GONE_FOR_GOOD = {"do": "It’s gone, remove it", "act": "forget", "yes": "Yes, remove {name}",
                 "ask": "Remove {name} from the house? It comes off the app or account it came from too."}
PART_WAYS = {"restart": {"do": "Restart {name}", "act": "part"},
             "quick": {"do": "Quick restart", "act": "restart", "ask": "{name} didn’t come back. Restart the hub? Lights and switches keep working.",
                       "yes": "Quick restart", "no": "Not now"}}
UPDATE_AGAIN = {"again": {"do": "Try again", "act": "update"}}
BACK_UP = {"backup": {"do": "Back up", "act": "backup"}}
BRIDGE_STILL = "Its switches still work, but the hub can’t see them. Plug it into the hub for a minute to fix it."
SIGN_IN_SO = "Its devices don’t update until you do."
NOT_INSTALLED = "The hub couldn’t check it, so it kept the version it has. Nothing has changed, and the house is working normally."

TABLE = (
    Message("device.offline", "attention", "", "device", head="{name}", state="Not answering since {when}",
            back={"check": {"do": "Check again", "act": "check"}, "forget": GONE_FOR_GOOD},
            also={"unsure": {"state": "Not answering"}}),
    Message("bridge.quiet", "attention", BRIDGE_STILL, "bridge", head="{name}", state="Not answering since {when}",
            back={"forget": {"do": "It’s gone, remove it", "act": "bridge", "yes": "Yes, remove it", "no": "Keep it",
                             "ask": "Remove {name!l}? Its switches stop showing here, but they still work."}},
            also={"moved": {"state": "Not answering since the Wi‑Fi changed to {network}"},
                  "unsure": {"state": "Not answering"}}),
    # A placed bridge that has found no light switch for five minutes says so on its light (breathing red,
    # design/puck-light/, C); the wall screen says it too, because the wall screen is what a household reads (B's line).
    Message("bridge.far", "attention", "They still work, but the hub can’t see or change them. A socket nearer one of them usually fixes it.",
            "bridge", head="{name}", state="Out of reach of the light switches since {when}"),
    Message("storage.low", "attention", "{left} left.", "hub", head="The hub", state="Storage nearly full"),
    Message("account.signed_out", "attention", SIGN_IN_SO, "account", head="{name}", state="Needs you to sign in",
            back={"sign_in": {"do": "Sign in again", "act": "flow"}},
            also={"titled": {"head": "{name} ({title})"}}),
    Message("account.check", "attention", "", "account", head="{name}", state="Needs a setting checked",
            back={"check": {"do": "Check it", "act": "flow"}},
            also={"titled": {"head": "{name} ({title})"}}),
    Message("part.signed_out", "attention", "", "part", head="{name}", state="Needs you to sign in"),
    Message("part.stopped", "attention", "{why!S}", "part", head="{name}", state="Stopped", back=PART_WAYS,
            also={"quiet": {"text": ""}}),
    Message("part.unplugged", "attention", "{then}", "part", head="{name}", state="Not plugged in", back=PART_WAYS,
            also={"bare": {"text": ""}}),
    Message("entry.failed", "attention", "It said: {reason!E}", "entry", head="{name}", state="Couldn’t connect",
            back={"again": {"do": "Try again", "act": "entry"}},
            also={"bare": {"text": ""}}),
    Message("hub.restarts", "attention", "Restarting hasn’t fixed it. A full restart goes one step deeper.", "hub",
            head="The hub", state="Restarted {count} times in the past hour",
            back={"full": {"do": "Full restart", "act": "restart", "ask": "A quick restart hasn’t helped. Try the next one up?",
                           "yes": "Yes, try that", "no": "Not now"},
                  "power": {"do": "Power off and on", "act": "restart", "ask": "A full restart hasn’t helped. Try the next one up?",
                            "yes": "Yes, try that", "no": "Not now"}}),
    Message("hub.restarted_itself", "attention", "It stopped answering, and nobody asked it to restart.", "hub",
            head="The hub", state="Restarted itself at {when}"),
    Message("hub.power_lost", "attention", "Each time, {part} didn’t start again by itself.", "hub",
            head="The hub", state="Lost power {count} times this week",
            back=BACK_UP, more="A power cut can wear out the hub's memory card. A backup now means nothing is lost if it goes.",
            also={"several": {"text": "Each time, part of the hub didn’t start again by itself."}}),
    Message("hub.part_restarted", "attention", "The hub had to start it each time.", "hub",
            head="{part!u}", state="Didn’t start by itself {count} times this week",
            back=BACK_UP, more="Starting it again hasn’t fixed what’s wrong. A backup now means nothing is lost if it gets worse.",
            also={"several": {"head": "Part of the hub"}}),
    Message("update.refused", "house", NOT_INSTALLED, "hub", head="Version {version}", state="Not installed",
            also={"unnamed": {"head": "The last update"}}),
    Message("update.put_back", "attention", "The hub went back to the version it was on, and everything is working. You can try it again from here.",
            "hub", head="Version {version}", state="Didn’t start", back=UPDATE_AGAIN,
            also={"unnamed": {"head": "The last update"}}),
    Message("update.stuck", "attention", "The hub couldn’t go back to the version it was on. Try it again, and if this keeps happening, get in touch with us.",
            "hub", head="Version {version}", state="Didn’t start", back=UPDATE_AGAIN,
            also={"unnamed": {"head": "The last update"}}),
    Message("update.unfinished", "attention", "You can try it again from here.", "hub", head="The last update", state="Didn’t finish",
            back=UPDATE_AGAIN),
    # What may wake somebody (urgent.py). `right` is said in the same notification, without a sound, once it is put right.
    Message("door.left_open", "alert", "", "door", head="{name}", state="Open since {when}",
            also={"right": {"state": "Closed at {when}", "text": "It was open for {lasted}."}}),
    Message("door.unlocked", "alert", "", "door", head="{name}", state="Unlocked since {when}",
            also={"right": {"state": "Locked at {when}", "text": "It was unlocked for {lasted}."}}),
    Message("garage.left_open", "alert", "", "door", head="{name}", state="Open since {when}",
            also={"right": {"state": "Closed at {when}", "text": "It was open for {lasted}."}}),
    Message("door.rang", "alert", "", "door", head="{name}", state="Somebody is at the door"),
    Message("smoke.found", "alert", "", "sensor", head="{name}", state="Smoke since {when}",
            also={"right": {"state": "Clear at {when}", "text": "It reported smoke for {lasted}."}}),
    Message("co.found", "alert", "", "sensor", head="{name}", state="Carbon monoxide since {when}",
            also={"right": {"state": "Clear at {when}", "text": "It reported carbon monoxide for {lasted}."}}),
    Message("water.found", "alert", "", "sensor", head="{name}", state="Water since {when}",
            also={"right": {"state": "Dry at {when}", "text": "It reported water for {lasted}."}}),
    # The words of these three are somebody else's: the controller's (controller.py), the printer's own
    # screen, and the person who wrote the routine. The catalog gives them an id and a class, not a sentence.
    Message("strip.held", "attention", "{row}", "strip", back={"open": {"do": "Show me", "act": "open"}}),
    Message("printer.needs_you", "attention", "{headline}", "printer", back={"open": {"do": "Open {name}", "act": "printer"}}),
    Message("rule.note", "house", "{note}", "rule"),
)

CATALOG = {m.id: m for m in TABLE}


def parts(mid: str, how: str | None = None, /, **holes) -> tuple[str | None, str | None, str]:
    """The thing, its state and the sentence under them, filled. The first two are None for somebody else's words."""
    m = CATALOG[mid]
    o = m.also.get(how, {}) if how else {}
    fill = lambda t: None if t is None else _FILL.vformat(t, (), holes)
    return fill(o.get("head", m.head)), fill(o.get("state", m.state)), fill(o.get("text", m.text))


def say(mid: str, how: str | None = None, /, **holes) -> str:
    """The message as one line, for wherever one line is all there is: the log, a toast, a push."""
    head, state, text = parts(mid, how, **holes)
    if state is None: return text
    line = f"{head}: {state[:1].lower()}{state[1:]}."
    return f"{line} {text}" if text else line


def said(mid: str, how: str | None = None, /, **holes) -> dict:
    """The fields every message carries wherever it is shown: what it is, its class, its line, and its parts."""
    m = CATALOG[mid]
    head, state, text = parts(mid, how, **holes)
    out = {"id": mid, "class": m.cls, "text": say(mid, how, **holes)}
    if state is not None: out.update(head=head, state=state, sub=text)
    if m.more is not None: out["more"] = _FILL.vformat(m.more, (), holes)
    return out


def way(mid: str, button: str, to, /, **holes) -> dict:
    """One button that answers a message: its words, filled, and what it acts on."""
    w = CATALOG[mid].back[button]
    out = {"do": _FILL.vformat(w["do"], (), holes), "act": w["act"], "to": to}
    out.update({k: _FILL.vformat(v, (), holes) for k, v in w.items() if k not in ("do", "act")})
    return out


def stream(mid: str, subject, how: str | None = None, /, **holes) -> str:
    """A message as it goes down the stream to every screen."""
    s = said(mid, how, **holes)
    return json.dumps({"type": "message", "id": mid, "class": s["class"], "text": s["text"], "subject": subject, "at": time.time()})
