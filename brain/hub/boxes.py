# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A streaming box beside the TV: an Apple TV, a Google TV, a Roku or a Fire TV (design/tv-box/, A).

The hub never plays Netflix, Apple TV+ or the rest itself. Those services stream in full only on devices they have
certified, and the hub is not one. What it can do is drive the box the household already has: open an app on it,
and remember what was last on, so the TV's home can lead with a row to watch from. Switching the TV over to the box
and back is the screen's own job, over HDMI (startup/cec.sh), because only the screen is plugged into the TV.

Which integrations are boxes is the brain's to know; the panel only ever sees a player with apps."""
import time
from datetime import date

# A TV with apps built in counts too (a Google TV is androidtv_remote). An LG TV's list mixes its HDMI inputs in with
# its apps, so it waits until there is one to try it on.
BOXES = {"apple_tv", "roku", "androidtv", "androidtv_remote"}

# Not things to watch: Roku lists its own home screen among its channels, and an Apple TV lists its own store,
# settings and search.
NOT_APPS = {"Home", "App Store", "Settings", "Search", "Arcade", "TestFlight"}

# A box lists its apps alphabetically, which puts games and odd channels first. Until the house has seen some used,
# the ones people mostly open come first, by name only.
WATCH_FIRST = ["Netflix", "YouTube", "Disney+", "Prime Video", "Max", "Hulu", "TV", "Apple TV", "Peacock", "Paramount+",
               "Plex", "YouTube TV", "Sling TV", "Tubi", "Pluto TV", "ESPN", "Crunchyroll", "Music", "Spotify"]

USED_KEEP = 12

# The keys a remote passes on to the box, in the panel's words, and what each integration's remote calls them: a remote
# plugged into the hub while the box is on the TV, and the remote page on a phone (design/phone-remote/, A). A box
# whose integration is not here keeps its own remote and nothing is passed on. Only the keys a box has are offered.
KEYS = {
    "apple_tv": {"up": "up", "down": "down", "left": "left", "right": "right", "ok": "select", "back": "menu", "home": "home",
                 "play_pause": "play_pause", "play": "play", "pause": "pause", "next": "next", "previous": "previous",
                 "forward": "skip_forward", "rewind": "skip_backward", "louder": "volume_up", "quieter": "volume_down"},
    # A Google TV, or a TV with Google TV built in: Android's own key names.
    "androidtv_remote": {"up": "DPAD_UP", "down": "DPAD_DOWN", "left": "DPAD_LEFT", "right": "DPAD_RIGHT", "ok": "DPAD_CENTER",
                         "back": "BACK", "home": "HOME", "play_pause": "MEDIA_PLAY_PAUSE", "play": "MEDIA_PLAY", "pause": "MEDIA_PAUSE",
                         "next": "MEDIA_NEXT", "previous": "MEDIA_PREVIOUS", "forward": "MEDIA_FAST_FORWARD", "rewind": "MEDIA_REWIND",
                         "louder": "VOLUME_UP", "quieter": "VOLUME_DOWN", "mute": "VOLUME_MUTE"},
    # A Roku's play is play and pause both; it has no next or previous, only skipping through.
    "roku": {"up": "up", "down": "down", "left": "left", "right": "right", "ok": "select", "back": "back", "home": "home",
             "play_pause": "play", "forward": "forward", "rewind": "reverse", "louder": "volume_up", "quieter": "volume_down",
             "mute": "volume_mute"},
}


def keys_of(platform: str) -> list[str]:
    return list(KEYS.get(platform, {}))


def is_box(entity: dict) -> bool:
    return entity.get("entity_id", "").startswith("media_player.") and entity.get("platform") in BOXES


def remotes_of(entities: list[dict]) -> dict[str, str]:
    """Each box that takes keys, and the remote that sends them: the integration's remote on the same hardware."""
    found = {}
    for e in entities:
        if not is_box(e) or e.get("platform") not in KEYS or not e.get("device_id"): continue
        found[e["entity_id"]] = next((r["entity_id"] for r in entities if r["entity_id"].startswith("remote.")
                                      and r.get("device_id") == e["device_id"] and r.get("platform") == e["platform"]), None)
    return {eid: r for eid, r in found.items() if r}


def command_for(platform: str, key: str) -> str | None:
    return KEYS.get(platform, {}).get(key)


def apps_of(attrs: dict) -> list[str]:
    # Compared with its spaces tidied (an Apple TV writes "App Store" with a no-break space), but kept as the box spells
    # it, because that spelling is what opens it.
    plain = lambda n: " ".join(n.split())
    apps = [n for n in dict.fromkeys(attrs.get("source_list") or []) if isinstance(n, str) and plain(n) and plain(n) not in NOT_APPS]
    first = {n: i for i, n in enumerate(WATCH_FIRST)}
    return sorted(apps, key=lambda n: first.get(plain(n), len(first)))


class Watched:
    """What each box last had on and which apps the house has seen used, newest first, kept in settings so the row
    reads the same after a restart."""

    def __init__(self, settings):
        self.settings = settings
        kept = settings.get("boxes") or {}
        self.last = dict(kept.get("last") or {})
        self.used = {k: list(v) for k, v in (kept.get("used") or {}).items()}

    def attrs(self, eid: str) -> dict:
        return {"last_on": self.last.get(eid), "used_apps": self.used.get(eid, [])}

    def _keep(self):
        self.settings.set(boxes={"last": self.last, "used": self.used})

    def _use(self, eid: str, app: str):
        self.used[eid] = [app] + [a for a in self.used.get(eid, []) if a != app][:USED_KEEP - 1]

    def opened(self, eid: str, app: str):
        self._use(eid, app)
        self._keep()

    def seen(self, eid: str, state: str, attrs: dict, apps: list[str]) -> bool:
        """A box playing a film or a show is what was last on. Music through it is the room's music, already first on
        the TV, so it is not. Returns True when that changed."""
        if state != "playing" or attrs.get("media_content_type") == "music": return False
        title, app = attrs.get("media_title") or None, attrs.get("app_name") or None
        if not title and not app: return False
        was = self.last.get(eid) or {}
        if was.get("title") == title and was.get("app") == app: return False
        self.last[eid] = {"title": title, "app": app, "at": int(time.time())}
        if app in apps: self._use(eid, app)
        self._keep()
        return True


PRESSED_KEEP = 120     # days

class Pressed:
    """How often each key of a remote plugged into the hub is pressed, a day at a time, and whether the box had the TV
    or the house did. It is there to learn which keys a remote of our own needs (design/remote/): nothing on the hub
    acts on it, and it is read by a person deciding that. Keys are named as the screen's browser names them, so one it
    cannot name still shows up, as Unidentified."""

    def __init__(self, settings, today=lambda: date.today().isoformat()):
        self.settings = settings
        self.today = today
        self.days = {d: {on: dict(keys) for on, keys in by.items()} for d, by in (settings.get("pressed") or {}).items()}

    def count(self, key: str, on: str):
        if on not in ("box", "house") or not key or len(key) > 40 or not key.isprintable():
            raise ValueError("That is not a key.")
        keys = self.days.setdefault(self.today(), {}).setdefault(on, {})
        keys[key] = keys.get(key, 0) + 1
        for old in sorted(self.days)[:-PRESSED_KEEP]: del self.days[old]
        self.settings.set(pressed=self.days)

    def summary(self) -> dict:
        total: dict[str, dict[str, int]] = {}
        for by in self.days.values():
            for on, keys in by.items():
                for k, n in keys.items(): total.setdefault(on, {})[k] = total.get(on, {}).get(k, 0) + n
        most = {on: dict(sorted(keys.items(), key=lambda kv: (-kv[1], kv[0]))) for on, keys in total.items()}
        return {"since": min(self.days, default=None), "total": most, "days": dict(sorted(self.days.items()))}
