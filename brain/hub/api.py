# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
import asyncio, json, logging, os, re, shutil, time, urllib.parse, urllib.request
from contextlib import asynccontextmanager
from datetime import date, datetime
from zoneinfo import ZoneInfo
from pathlib import Path
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import Response, JSONResponse, FileResponse, StreamingResponse
from starlette.background import BackgroundTask
from fastapi import Request
from . import ha_setup
from . import boxes, doorbell, meter, urgent
from .ha_adapter import HAAdapter, AuthError
from .rekey import Rekey
from . import forecast as forecast_of
from .model import CONTROLS, Home, kinds_for, kind_of, default_kind
from .events import EventLog, asked_by
from .intents import RoomState, SERVICE, plan, rules_as_data, holds
from .onboarding import Onboarding
from .provision import Provision
from .comfort import Comfort
from .replaced import Replaced, ReplaceError
from .thermostat_door import ThermostatDoor, DoorError
from .outdoors import Outdoors
from .rules import Engine
from . import rooms as rooms_mod
from .presence import Presence, WATCHED, word as presence_word
from .assistant import Assistant, AssistantError
from . import notes as notes_mod
from .updates import Updates
from .address import Address, Unreachable
from .health import Health
from .glance import glance as glance_of
from .happened import Happened, Changes
from .healed import Healed
from .backup import Backup
from .handover import Handover
from .network import Network
from .nearby import Nearby
from .drive import Drive
from .restart import Restart
from .developer import Developer
from .sounds import Sounds, DIR as SOUNDS_DIR
from .music import Music, MusicError
from .stereo import Stereo
from .commands import Commands, NotUnderstood, refusal_aloud
from .voice import Voice
from .ear import Ear, EarError, MAX_BYTES as HEAR_MAX
from .suggest import Suggestions
from .settings import Settings, DATA, env_file
from .nest_setup import NestSetup, COOKIE as NEST_COOKIE
from .lock import Lock, needs_code
from .pairing import Pairing
from .bridge import Bridges
from .strip import Strips, StripError
from .door_sensor import DoorSensors
from .garage import Garages
from .roofline import Roofline
from .glow import Glow, GlowError
from . import glow as glow_mod
from .printers import Printers
from .photos import Photos, MAX_BYTES as PHOTO_MAX
from .backgrounds import Backgrounds, RoomPictures
from .screens import Screens
from .art import Art
from .board import Board
from . import words
from .words import wording
from .power import Power
from .signals import Signals
from . import things
from .things import Things
from .share import Share
from .nightlight import Nightlight
from .ears import Ears
from .relay import Relay
from .wallswitch import WallSwitches
from .switch_reach import SwitchReach
from .elyir import ElyirAccount, AccountError
from .door import Door
from .phones import Phones, COOKIE, holds_keys, signed_in_to_change, open_to_strangers, from_away, from_setup, from_screen, SETUP_OPEN, away_refused, away_refusal
from .pusher import NEEDS_ADDRESS as PUSH_NEEDS_ADDRESS, Pusher, checked as push_checked
from . import camera
from .recording import Recording

log = logging.getLogger("hub")
DEFAULT_HA = "http://localhost:8123"
SERVICE_HEADER = "x-hub-service"   # how the Matter bridge says it is the Matter bridge: hub/share.py
# How the panel looks. The keys are the whole vocabulary: anything else a screen
# sends is dropped, so an old panel cannot teach the house a setting it will not
# understand. Values are checked in the panel, which owns what they mean.
#
# "feel" is the one a person actually picks -- one of three whole looks. The rest
# are what a feel resolves to, written out beside it so a panel that predates
# feels still finds a face and a tone it understands. "auto" means the screen
# arranges itself, which is what a phone and a wall have always needed and never
# had; any other value there is somebody's deliberate answer under Customize, so
# a house that set its look by hand before feels existed keeps exactly what it
# chose. "face" was missing from this list, which quietly dropped every Glass a
# panel ever sent: the panel showed it, the house never kept it.
LOOK = {"style": "sky", "night": "dim", "feel": "nightfall", "tone": "follow", "face": "glass", "layout": "auto", "nav": "auto"}
# What a house looks like before anybody picks: glass, and automatic for everything that can be --
# `follow` takes the tone from the light, and layout and nav are the screen's own to work out.
# nav: where the way around the house lives -- a list down the side, or tabs across the top.
# A stored key still wins (see self.look below), so this moves only houses that never chose.
US_ZONES = ("America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage",
            "America/Juneau", "America/Sitka", "America/Nome", "America/Adak", "America/Boise", "America/Detroit", "America/Menominee",
            "America/Indiana/", "America/Kentucky/", "America/North_Dakota/", "Pacific/Honolulu", "US/")


def unit_system_for(tz: str) -> str:
    return "us_customary" if tz.startswith(US_ZONES) else "metric"


def qr_svg_bytes(text: str) -> bytes:
    """A QR code as SVG paths in the panel's colors; the panel puts it on a light card."""
    import io, qrcode
    from qrcode.image.svg import SvgPathImage
    q = qrcode.QRCode(box_size=10, border=2, error_correction=qrcode.constants.ERROR_CORRECT_M, image_factory=SvgPathImage)
    q.add_data(text); q.make(fit=True)
    b = io.BytesIO(); q.make_image().save(b)
    return b.getvalue()



def tell_host_zone(zone: str) -> None:
    """The house's time zone, for the computer's own clock: a screen on the hub draws the time in it (host/zone.sh)."""
    try: (DATA / "zone.request").write_text(json.dumps({"zone": str(zone)}))
    except OSError as e: log.warning("could not tell the host the time zone: %s", e)

class Hub:
    """Keeps the house model alive whatever the driver layer is doing.

    driver: "down" (HA not answering) → "fresh" (HA has no owner yet) → "needs-login" (HA is set up
    but we hold no token) → "connecting" → "ready", or "stuck" when HA refuses the hub and it could not let
    itself back in (hub/rekey.py). Setup endpoints move it along; the loop keeps
    retrying on its own, and the panel is told every time it changes.
    """
    def __init__(self):
        self.settings = Settings()
        self.env = env_file()
        self.ha: HAAdapter | None = None
        self.home = Home()
        self.home.kinds = dict(self.settings.get("kinds") or {})   # what the owner said things are; kept in settings so a restore brings it back with the rest of the house
        self.home.color_pinned = set(self.settings.get("color_pinned") or [])   # and which lights somebody chose a color for, rather than leaving to the house
        self.home.watched = boxes.Watched(self.settings)
        self.pressed = boxes.Pressed(self.settings)
        self.home.room_colors = {k: list(v) for k, v in (self.settings.get("room_colors") or {}).items()}
        self.home.speaker_pairs = list(self.settings.get("speaker_pairs") or [])
        self.home.idle = meter.Idle(self.settings.get("plug_idle"))   # what each plug draws doing nothing (hub/meter.py)
        self.home.cuts = meter.Cuts(self.settings.get("plug_cut"))     # and which of them cut out
        self.home.off_home = set(self.settings.get("off_home") or [])   # what is never on Home, on any screen (design/home-keep/)
        self.home.leads = dict(self.settings.get("leads") or {})   # which part of a fan-with-a-light is the tile, where the owner has said (docs/units.md)
        self.log = EventLog(DATA / "events.db")
        self.streams: set[WebSocket] = set()
        self.driver, self.reason = "down", ""
        self.location = self.settings.get("location")   # {"name", "lat", "lon"}: chosen in the panel, else HA's config, else HOME_LAT/HOME_LON in .env
        self.entry: list = list(self.settings.get("entry") or [])   # room ids the family comes in through; rules for "entry" run there
        self.look = self.settings.initial_look(LOOK)   # how the panel looks: one house, one answer, every screen
        # What language the house is in. One answer for the whole house, like the look and the
        # location -- not a per-screen preference, because a phone and the wall must not disagree
        # about what the thermostat's maker calls itself. It is NOT what the panel's own words are
        # in (those are English); it is what everything the house did not write is asked for in:
        # HA's integration names and form labels, place names, dates, and the voice.
        self.language = self.settings.get("language") or "en"
        self.weather = None
        self.forecast = None        # what is coming, asked for rather than watched: forecast.py says why
        self._forecast_task = None
        self.temp_unit = "°F"
        self.tz = datetime.now().astimezone().tzinfo   # the home's zone, from HA's config once connected
        self.add = Onboarding(self)
        self.lock = Lock(self.settings)
        self.pair = Pairing(self)
        self.nest_setup = NestSetup(self)
        self.ears = Ears()                 # who can hear a strip knocking: the hub's radio and every puck's
        self.errand = None                 # the one errand a bridge is running for us, if any: hub/errand.py
        self.bridge = Bridges(self)        # a puck on the cable, and the ones the house has
        self.strip = Strips(self)          # a light strip knocking over Bluetooth: hub/strip.py
        self.thermostat_door = ThermostatDoor(self)   # a Nest on our software asking over the network, through the same door
        self.outdoors = Outdoors(self)                # and the weather outside, which its heat pump chooses by
        self._outdoors_task = None
        self.door_sensor = DoorSensors(self)   # a door sensor of our own, asking and let in: hub/door_sensor.py
        self.garage = Garages(self)        # our garage door boards, as the broker shows them: hub/garage.py
        self.glow = Glow(self)             # the light behind the TV, following the picture (design/tv-glow/)
        self.roofline = Roofline(self)     # several strip controllers as one light outside, its evenings and its holidays
        self.printers = Printers(self)     # 3D printers on the Wi-Fi, let in at the printer and followed: hub/printers.py
        self.backgrounds = Backgrounds()
        self.room_pictures = RoomPictures()
        self.photos = Photos()             # the household's own photos, for a TV at rest: design/rest-tv/
        self.screens = Screens()           # the house's screens, which are TVs and which show photos: design/which-tv/
        self.board = Board()               # notes and countdowns the household leaves for its screens: design/tv-moments/
        self.art = Art(arrived=self.rest_changed)   # paintings between the photos, or all day: design/tv-art/
        self.power = Power()               # the sun on the roof, the battery and the grid: hub/power.py
        self._power_sent: tuple[float, tuple | None] = (0.0, None)
        self.net = Network(self)           # how this hub is connected, and what it hands out: docs/network.md
        self.nearby = Nearby(self)         # set up from a phone beside it, over Bluetooth, while on no network: design/app-setup/
        self.drive = Drive(self)           # what it runs from, and the drive beside it: design/move-to-drive/
        self.share = Share(self)           # what this house lets a Matter bridge publish: docs/matter.md
        self.share_status: dict = {}       # what the bridge last said about itself (pairing codes, who holds it)
        self.relay = Relay(self)           # two switches on one light: the hub carries the press across
        self.wallswitch = WallSwitches(self, self.bridge)   # a switch that joined, set up by trying it on the light
        self.switch_reach = SwitchReach(self, self.bridge, self.wallswitch)   # which switches are getting through: design/switch-reach/
        self.nightlight = Nightlight(self)  # a bridge's own light, lifted when somebody walks past it
        self.phones = Phones(self)                     # which phones belong to the house, once it has a code
        self.door = Door(self.phones, DATA / "door.json")   # the direct connection's end on this hub: door/
        self._soon_tasks: set = set()
        self.urgent = urgent.Urgent(self)              # what may wake somebody
        self.pusher = Pusher(self)                     # what needs a look, told once to the phones that can act on it
        self.engine = Engine(self)                     # rules: signals in, room intents out
        self.signals = Signals(self)                   # what the lights tell you: arriving, leaving, a door left open
        self.presence = Presence(self)                 # who is home, from HA's persons and the alarm's mode
        self.assistant = Assistant(self)               # writes drafts and explains from the log; never runs anything
        self.updates = Updates(self)                   # which build this is, whether a newer one exists, and the panel's ask
        self.health = Health(self)                     # what needs a look, as sentences
        self.happened = Happened(self)                 # what the house did while nobody watched
        self.healed = Healed(self)                     # a part the host had to start again, said once and then when it repeats
        self.changes = Changes(self)                   # who changed what, behind the code
        self.backup = Backup(self)                     # the house as one file, and back
        self.handover = Handover(self)                 # moving out: the house to the next people, kept as it is (design/leaving/)
        self.restart = Restart(self)                   # turning it off and on again, at the smallest rung that could help
        self.rekey = Rekey(self)                       # back into its own engine when its key is refused
        self.address = Address(self)                   # the house's own name outside, and the switch for it: hub/address.py
        self.elyir = ElyirAccount(self)                # the house on an Elyir account, so people sign in rather than type codes
        self.developer = Developer(self)               # for working on the hub: what it follows, SSH, the screens (design/developer/)
        self.sounds = Sounds(self)                     # noise and rain on a speaker, looped here, with a sleep timer
        self.music = Music(self)                       # radio and the household's own music, on any speaker the engine reaches
        self.recording = Recording(self, DATA / "frigate")   # what the cameras saw, kept on Hub Plus (design/camera-recording/)
        self.stereo = Stereo(self._stereo_changed)     # speakers that say they are one pair
        self.commands = Commands(self)                 # plain words into moves, by a fixed grammar first and the assistant after
        self.voice = Voice(self)                       # the same answers, said out loud -- inert until a hub has an engine
        self.ear = Ear(self)                           # a spoken sentence into words -- inert until a hub has a speech model
        self.suggest = Suggestions(self)               # names and rooms for things not placed yet; proposes, never moves
        self._timers: dict[str, asyncio.Task] = {}     # things the brain will do later for a device (switch a fan off)
        self.comfort = Comfort(self)                   # a thermostat sensing its room from another sensor
        self.replaced = Replaced(self)                 # a new thermostat in place of the old one: design/matter-thermostat/
        self._comfort_task = None
        self.provision = Provision(self)               # connects the radios, Matter and MQTT to HA itself
        self.frames = camera.Frames()                  # when each camera's picture last changed, so the panel can date it
        self._tick_task = self._drivers_task = None
        self._wake = asyncio.Event()
        self._rebuild_task = None
        self._music_task = None
        self._recording_task = None
        self._stereo_task = None
        self._loop_task = None
        self._loop: asyncio.AbstractEventLoop | None = None   # the server's loop, for broadcasts from worker threads
        self.roofline._fold()                          # the boxes folded into the roofline's one tile, before the first build
        self.wallswitch.fold()                         # and the switch with no light folded into the light it works

    def rebuild_soon(self):
        """Rebuild the house from the driver's registry, once, a moment from now -- the same debounce a
        registry change gets. Nothing to do before the house has been built the first time."""
        if self.driver != "ready": return
        try: asyncio.get_running_loop()
        except RuntimeError: return
        if self._rebuild_task: self._rebuild_task.cancel()
        self._rebuild_task = asyncio.create_task(self._rebuild())

    async def _roofline_loop(self):
        """Every half minute: the roofline's evenings, and each box's look and clock."""
        while True:
            await asyncio.sleep(30)
            try:
                if self.driver == "ready":
                    await self.roofline.tick()
                    self._broadcast(json.dumps({"type": "roofline", "roofline": self.roofline.status()}))
            except Exception:
                log.exception("roofline tick")

    # ---- where HA is and how to get in ----
    @property
    def ha_url(self) -> str:
        return (self.settings.get("ha") or {}).get("url") or self.env.get("HA_URL") or DEFAULT_HA

    @property
    def ha_token(self) -> str | None:
        return (self.settings.get("ha") or {}).get("token") or self.env.get("HA_TOKEN")

    def status(self) -> dict:
        return {"driver": self.driver, "reason": self.reason, "setup_done": bool(self.settings.get("setup_done")),
                "owner": (self.settings.get("owner") or {}).get("name"), "home": self.settings.get("home_name"),
                "location": bool(self.location), "rooms": sum(1 for r in self.home.rooms.values() if r.id != "unassigned"),
                "devices": len(self.home.devices), "drivers": self.provision.summary(), "problems": self.provision.problems,
                "locked": self.lock.locked, "version": self.updates.version, "update": self.updates.summary(),
                "language": self.language, "handed_over": bool(self.settings.get("handed_over")) and not self.settings.get("setup_done"),
                "screens": len(self.screens.listed())}

    def _set(self, driver, reason=""):
        if (driver, reason) == (self.driver, self.reason): return
        self.driver, self.reason = driver, reason
        log.info("driver %s %s", driver, reason)
        self._broadcast(json.dumps({"type": "status", "status": self.status()}))

    def wake(self):
        self._wake.set()

    async def _nap(self, seconds):
        try: await asyncio.wait_for(self._wake.wait(), seconds)
        except TimeoutError: pass
        self._wake.clear()

    # ---- the lifecycle loop ----
    async def run(self):
        while True:
            try:
                try: state = await asyncio.to_thread(ha_setup.driver_state, self.ha_url)
                except Exception:
                    self._set("down", wording("api.driverStarting")); await self._nap(3); continue
                if state == "fresh":
                    self._set("fresh"); await self._nap(10); continue
                if not self.ha_token:
                    self._set("needs-login", wording("api.driverSetUpSeparately")); await self._nap(10); continue
                if self.driver != "stuck": self._set("connecting")
                ha = HAAdapter(self.ha_url, self.ha_token)
                try: await ha.connect()
                except AuthError:
                    # design/reconnecting/, A: the hub lets itself back in, and a person is asked only when it can't.
                    if self.driver != "stuck": self._set("down", wording("api.driverStarting"))
                    how = await self.rekey.let_in()
                    if how:
                        self.log.add("home", "engine", None, how, source="hub"); continue
                    self._set("stuck", wording("api.driverStuck")); await self._nap(30); continue
                except Exception as e:
                    log.warning("the home engine did not answer: %s", e)
                    self._set("down", wording("api.driverStarting")); await self._nap(3); continue
                self.ha = ha
                try:
                    await self._connected()
                except Exception:
                    log.exception("could not read the house"); await ha.close(); await self._nap(3); continue
                await ha.wait_closed()
                self._set("connecting")
                await self._nap(1)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("lifecycle loop"); await self._nap(3)

    async def _connected(self):
        cfg = await self.ha.send("get_config")
        self.temp_unit = (cfg.get("unit_system") or {}).get("temperature", "°F")
        if cfg.get("time_zone"):
            try: self.tz = ZoneInfo(cfg["time_zone"]); tell_host_zone(cfg["time_zone"])
            except Exception: log.warning("unknown time zone %r; using the host's", cfg["time_zone"])
        lat, lon = cfg.get("latitude") or 0, cfg.get("longitude") or 0
        if self.settings.get("location"): self.location = self.settings.get("location")
        elif lat and lon: self.location = {"name": cfg.get("location_name") or wording("api.placeNameFallback"), "lat": lat, "lon": lon}
        elif self.env.get("HOME_LAT") and self.env.get("HOME_LON"): self.location = {"name": wording("api.placeNameFallback"), "lat": float(self.env["HOME_LAT"]), "lon": float(self.env["HOME_LON"])}
        else: log.info("no home location yet: the panel will ask for one")
        snap = await self.ha.snapshot()
        self.home.build(*snap)
        self.power.load(snap[2], snap[3])
        self.presence.load(snap[3]); self.presence.seed(self.log)
        self.engine.load(force=True); self.engine.seed()
        self.comfort.load()
        self._pick_weather(snap[3])
        self._ask_forecast()
        self.ha.on_event(self._on_event)
        self._set("ready")
        asyncio.create_task(self.provision.refresh())   # look at the driver layer now, not at the next half-minute
        asyncio.create_task(self.sounds.ensure())        # the generated noises, once
        if not self._music_task or self._music_task.done(): self._music_task = asyncio.create_task(self._keep_music())   # the music engine, set up unseen
        if not self._stereo_task or self._stereo_task.done(): self._stereo_task = asyncio.create_task(self.stereo.watch())
        if not self._recording_task or self._recording_task.done(): self._recording_task = asyncio.create_task(self.recording.keep_up())   # the recorder's cameras, kept in step
        asyncio.create_task(self.bridge.watch())         # what appears on the USB from now on
        asyncio.create_task(self.bridge.firmware.watch())   # a build parked by tools/dev.sh puck
        asyncio.create_task(self.strip.listen())         # the strips the house already has
        asyncio.create_task(self.garage.listen())        # and the garage door boards, so a fix can reach them
        asyncio.create_task(self.thermostat_door.listen())   # and a thermostat coming online after its Yes
        if not self._outdoors_task or self._outdoors_task.done(): self._outdoors_task = asyncio.create_task(self.outdoors.keep())
        asyncio.create_task(self.strip.watch())          # and any that start knocking
        if not getattr(self, "_elyir_task", None) or self._elyir_task.done(): self._elyir_task = asyncio.create_task(self.elyir.watch())
        self._broadcast(json.dumps({"type": "home", "home": self.home_dict()}))
        self._broadcast(json.dumps({"type": "ambient", "ambient": self.ambient()}))
        self.power_changed(force=True)
        log.info("home: %d rooms, %d devices, weather=%s", len(self.home.rooms), len(self.home.devices), self.weather and self.weather["id"])

    async def _keep_music(self):
        """The music engine comes up on its own clock, so it is looked for until it answers and then twice a day,
        which is what catches its yearly key running out before anybody reaches for a speaker."""
        while self.driver == "ready":
            state = await self.music.ensure()
            await asyncio.sleep(12 * 3600 if state == "ready" else 60)

    def ready(self):
        if self.driver != "ready": raise HTTPException(503, wording("api.stillStarting"))

    def home_dict(self):
        hears = {"hears": True, **({"hears_live": True} if self.ear.live else {})} if self.ear.enabled else {}    # absent on a hub with no speech model, which is most of them
        return {"name": self.settings.get("home_name"), "temp_unit": self.temp_unit, "entry": self.entry, **hears, **self.home.to_dict()}

    def set_entry(self, rooms):
        """Which rooms people come in through. Unknown ids are dropped rather than refused: a room may be renamed later."""
        self.entry = [r for r in dict.fromkeys(rooms or []) if isinstance(r, str) and r in self.home.rooms and r != "unassigned"]
        self.settings.set(entry=self.entry)
        self.log.add("home", "entry", None, ",".join(self.entry), source="user")
        self._broadcast(json.dumps({"type": "home", "home": self.home_dict()}))
        return self.entry

    KEPT_COLORS = 6

    def keep_color(self, room_id: str, hue: float, amount: float):
        """Keep a color somebody tuned against the lamps in this room, so it is one tap next time.

        Deliberately explicit rather than read off the event log, which is where the three brightness
        levels are eventually going. A log fills with every color that was tried and put back; this
        list only ever holds the ones somebody said to keep."""
        room = self.home.rooms.get(room_id)
        if not room or room_id == "unassigned": raise ValueError(wording("api.noSuchRoomColor"))
        h, a = round(float(hue)) % 360, max(0, min(100, round(float(amount))))
        # near enough is the same color: a lamp answers with what it managed, not what it was asked
        kept = [c for c in room.colors if not (min(abs(c[0] - h), 360 - abs(c[0] - h)) <= 8 and abs(c[1] - a) <= 8)]
        room.colors = ([[h, a]] + kept)[:self.KEPT_COLORS]
        self.home.room_colors[room_id] = room.colors
        self.settings.set(room_colors=self.home.room_colors)
        self.log.add("home", room_id, None, f"{h},{a}", source="user", detail={"kept_color": True})
        self._broadcast(json.dumps({"type": "home", "home": self.home_dict()}))
        return room.colors

    # ---- setup, driven by the panel ----
    async def create_owner(self, name: str, home: str, language: str = ""):
        # The engine's own account is made once and carries a language it is never asked for again,
        # so this is the last moment it can be got right. The panel sends the screen's own language
        # here rather than anybody being asked for one: nobody sets up a hub in order to answer a
        # question about locales.
        if language:
            try: self.set_language(language)
            except ValueError: pass   # a browser sent something odd; English is still a fine house
        if self.driver == "fresh":
            acct = await ha_setup.onboard(self.ha_url, name, self.language)
            self.settings.set(ha={"url": self.ha_url, **acct})
            self.log.add("home", "setup", None, "owner created", source="user")
        self.settings.set(owner={"name": name}, home_name=home)
        self.wake()

    async def sign_in(self, username: str, password: str):
        acct = await ha_setup.sign_in(self.ha_url, username, password)
        self.settings.set(ha={"url": self.ha_url, **acct})
        self.wake()

    # ---- weather and the sky ----
    def _pick_weather(self, states):
        """Prefer the plain 'home' forecast over hourly/daily variants; any weather entity beats none."""
        ws = [s for s in states if s["entity_id"].startswith("weather.")]
        ws.sort(key=lambda s: ("hourly" in s["entity_id"] or "daily" in s["entity_id"], s["entity_id"]))
        self.weather = self._weather_of(ws[0]) if ws else None

    def _ask_forecast(self):
        """Go and get what is coming, without making anybody wait for it. Every caller of this is on
        a path that has something else to broadcast first -- the panel gets the weather immediately
        and the forecast a moment later, which is the right way round: the current condition is what
        the screen draws and the forecast is what one pane reads."""
        if self._forecast_task and not self._forecast_task.done(): self._forecast_task.cancel()
        self._forecast_task = asyncio.create_task(self._forecast_now())

    async def _forecast_now(self):
        eid = self.weather and self.weather["id"]
        had = self.forecast
        try:
            self.forecast = await forecast_of.fetch(self.ha, eid) if eid else None
        except Exception:
            log.exception("forecast")
            return
        # only when it actually says something new: this runs on the hour and most hours the rows
        # are the same rows, and a broadcast is every open panel re-rendering a pane
        if self.forecast != had: self._broadcast(json.dumps({"type": "ambient", "ambient": self.ambient()}))

    async def _address_loop(self):
        """A paid web address is carried a month at a time; the hub asks for the next ticket well before it runs out."""
        while True:
            await asyncio.sleep(6 * 3600)
            try: await asyncio.to_thread(self.address.renew)
            except Exception: log.exception("address renew")

    async def _forecast_loop(self):
        """On the hour, near enough. A forecast that is an hour stale is still a forecast; one that
        is a day stale is a lie, and asking more often than the integration itself refreshes is the
        panel making work for somebody's weather API."""
        while True:
            await asyncio.sleep(3600)
            try:
                if self.driver == "ready" and self.weather: await self._forecast_now()
            except Exception:
                log.exception("forecast tick")

    def _weather_of(self, s):
        a = s["attributes"]
        return {"id": s["entity_id"], "condition": s["state"], "temperature": a.get("temperature"),
                "unit": a.get("temperature_unit", self.temp_unit), "humidity": a.get("humidity"),
                "wind_speed": a.get("wind_speed"), "wind_unit": a.get("wind_speed_unit")}

    def ambient(self):
        return {"location": self.location, "weather": self.weather, "forecast": self.forecast, "look": self.look,
                "backgrounds": self.backgrounds.choices() if hasattr(self, "backgrounds") else {},
                "pictures": dict(self.room_pictures.chosen) if hasattr(self, "room_pictures") else {}}

    def set_look(self, look):
        """How the panel looks, kept by the house rather than by the screen: one
        feel, and what it resolves to. Every screen in the house shows the same
        feel, and a new screen is already right. Arrangement is the exception and
        deliberately so -- see look.ts -- so "auto" is a real answer here, not a
        missing one."""
        self.look = {**self.look, **{k: v for k, v in look.items() if k in LOOK}}
        self.settings.set(look=self.look)
        self._broadcast(json.dumps({"type": "ambient", "ambient": self.ambient()}))
        return self.look

    def set_language(self, code: str) -> str:
        """The house's language. A BCP-47 tag -- "en", "pt-BR" -- kept as given but for the primary
        subtag, which is lowercased so "EN" and "en" are not two languages.

        Onboarding's caches are dropped on the way out: it keeps every integration's form labels by
        handler, and those were fetched in whatever the language was a moment ago. Without this the
        Add screen would go on speaking the old language until the brain restarted."""
        code = (code or "").strip()
        if not re.fullmatch(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*", code):
            raise ValueError(wording("api.notALanguageTag"))
        parts = code.split("-")
        self.language = "-".join([parts[0].lower(), *parts[1:]])
        self.settings.set(language=self.language)
        self.add._strings.clear(); self.add._names.clear()
        self._broadcast(json.dumps({"type": "status", "status": self.status()}))
        return self.language

    async def set_location(self, place):
        """Remember the home's location, tell HA (fixes sun.sun), and set up Met.no weather if there is none yet."""
        self.location = {"name": place["name"], "lat": place["lat"], "lon": place["lon"]}
        self.settings.set(location=self.location)
        core = {"latitude": place["lat"], "longitude": place["lon"], "location_name": place["name"]}
        if place.get("tz"):
            core["time_zone"] = place["tz"]
            tell_host_zone(place["tz"])
            core["unit_system"] = unit_system_for(place["tz"])   # a house in the US reads in °F; everyone else in °C
        weather = None
        if self.driver == "ready":
            try:
                await self.ha.send("config/core/update", **core)
                cfg = await self.ha.send("get_config")
                unit = (cfg.get("unit_system") or {}).get("temperature", self.temp_unit)
                if unit != self.temp_unit:
                    self.temp_unit = unit
                    if self._rebuild_task: self._rebuild_task.cancel()
                    self._rebuild_task = asyncio.create_task(self._rebuild())   # thermostats now report in the new unit
            except Exception as e: log.warning("HA would not take the location: %s", e)
            if not self.weather:
                weather = await asyncio.to_thread(self._setup_met, place)
        self._broadcast(json.dumps({"type": "ambient", "ambient": self.ambient()}))
        return weather

    def _setup_met(self, place):
        """Create the Met.no config entry through HA's REST config-flow API. Free, no key, local forecast."""
        def post(path, data):
            r = urllib.request.Request(f"{self.ha_url}{path}", data=json.dumps(data).encode(), method="POST",
                                       headers={"Authorization": f"Bearer {self.ha_token}", "Content-Type": "application/json"})
            with urllib.request.urlopen(r, timeout=30) as resp: return json.loads(resp.read())
        try:
            r = post("/api/config/config_entries/flow", {"handler": "met"})
            if r.get("type") == "form":
                r = post(f"/api/config/config_entries/flow/{r['flow_id']}", {"name": place["name"], "latitude": place["lat"], "longitude": place["lon"], "elevation": 0})
            log.info("met.no setup: %s %s", r.get("type"), r.get("reason") or r.get("title") or r.get("errors") or "")
            return r.get("title") if r.get("type") == "create_entry" else None
        except Exception as e:
            log.warning("met.no setup failed: %s", e); return None

    # ---- live updates ----
    def _broadcast(self, msg):
        """Push to every open panel. Safe from a worker thread too: a plain `def` route runs off the loop."""
        async def fan_out():
            for ws in list(self.streams): asyncio.create_task(self._push(ws, msg))
        try: asyncio.get_running_loop(); asyncio.create_task(fan_out())
        except RuntimeError:
            if self._loop: asyncio.run_coroutine_threadsafe(fan_out(), self._loop)

    def _stereo_changed(self, pairs):
        for d in self.home.set_stereo(pairs): self._broadcast(json.dumps({"type": "device", "device": d.__dict__}))

    def rest_changed(self):
        """Photos, the board, the paintings or what a screen shows changed. A screen already resting would otherwise
        keep what it had until it next woke and rested, so each is nudged to ask again; like the phones' nudge, it
        carries nothing, since what a screen shows depends on which screen it is."""
        self._broadcast(json.dumps({"type": "rest"}))

    def _on_event(self, ev):
        if ev["event_type"] == "state_changed":
            return self._on_state(ev)
        # registry changed (new device, renamed, moved rooms): rebuild once, debounced
        if self._rebuild_task: self._rebuild_task.cancel()
        self._rebuild_task = asyncio.create_task(self._rebuild())

    async def _rebuild(self):
        await asyncio.sleep(1.0)
        snap = await self.ha.snapshot()
        if await self.handover.welcome_back(snap[1]): snap = await self.ha.snapshot()   # devices came home to their rooms
        self.home.build(*snap)
        self.power.load(snap[2], snap[3])
        self.power_changed(force=True)
        self.presence.load(snap[3])
        self.engine.load(force=True); self.engine.seed()
        self.comfort.load()
        had = self.weather and self.weather["id"]
        self._pick_weather(snap[3])
        if (self.weather and self.weather["id"]) != had:
            self.forecast = None       # the old entity's rows are not this one's
            self._ask_forecast()
            self._broadcast(json.dumps({"type": "ambient", "ambient": self.ambient()}))
        self.log.add("home", "registry", None, "rebuilt", source="system",
                     detail={"rooms": len(self.home.rooms), "devices": len(self.home.devices)})
        self._broadcast(json.dumps({"type": "home", "home": self.home_dict()}))
        log.info("home rebuilt: %d rooms, %d devices", len(self.home.rooms), len(self.home.devices))

    def ring(self, camera: str):
        """Somebody pressed a doorbell: every screen shows that door (design/tv-doorbell/, A)."""
        self.log.add("camera", camera, None, "rang", source="device")
        self._broadcast(json.dumps({"type": "ring", "ring": {"camera": camera, "at": time.time()}}))
        self._soon(self.pusher.rang(camera))

    def _soon(self, coro):
        try: task = asyncio.get_running_loop().create_task(coro)
        except RuntimeError: return coro.close()
        self._soon_tasks.add(task)
        task.add_done_callback(self._soon_tasks.discard)

    POWER_EVERY = 10.0   # the gateway reports every few seconds; the panel is told at most this often unless the band changes

    def power_changed(self, force=False):
        now, (at, said) = time.time(), self._power_sent
        if not force and said == self.power.said() and now - at < self.POWER_EVERY: return
        self._power_sent = (now, self.power.said())
        self._broadcast(json.dumps({"type": "power", "power": self.power.now()}))

    def _on_state(self, ev):
        d = ev["data"]
        if self.power.on_state(d["entity_id"], d.get("new_state")):
            return self.power_changed()
        if d["entity_id"].startswith("weather.") and d.get("new_state"):
            if not self.weather or self.weather["id"] == d["entity_id"]:
                self.weather = self._weather_of(d["new_state"])
                self._broadcast(json.dumps({"type": "ambient", "ambient": self.ambient()}))
            return
        if d["entity_id"].startswith(WATCHED):
            was, people = self.presence.somebody, {k: dict(v) for k, v in self.presence.people.items()}
            changed = self.presence.on_state(d["entity_id"], d.get("new_state"))
            self.signals.on_people(people, self.presence.people)    # one phone coming home, not only the house's answer
            if changed:
                self.log.add("presence", "home", presence_word(was), presence_word(self.presence.somebody), source="device", detail=self.presence.as_dict())
                self._broadcast(json.dumps({"type": "presence", "presence": self.presence.as_dict()}))
                self.engine.on_presence()
            return
        if d["entity_id"] in self.home.bells:
            # The doorbell's button is not a thing of its own: a press brings its camera up on the screens.
            if doorbell.rang(d["entity_id"], d.get("old_state"), d.get("new_state")): self.ring(self.home.bells[d["entity_id"]])
            return
        if (h := self.home.hazards.get(d["entity_id"])) is not None:
            if new := d.get("new_state"):
                if new["state"] != h["state"]: h.update(state=new["state"], since=time.time())
                if new["state"] == "on": self._soon(self.pusher.look())     # smoke and water do not wait for the half-minute look
            return
        if d["entity_id"] in self.home.pick_readings and (t := self.home.repick(d["entity_id"], d.get("new_state"))):
            self._broadcast(json.dumps({"type": "device", "device": t.__dict__}))    # and on to the sensor's own card below
        if d["entity_id"] in self.home.companions:
            # Away, Sleep or the air, said beside a thermostat: news for the pane, and not a change in the
            # thermostat's own state for the log or the rules to read as one.
            dev = self.home.apply_state(d["entity_id"], d.get("new_state"))
            if dev: self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))
            return
        if d["entity_id"] in self.home.metered_by:
            # One reading of a plug: news for its card and pane. Only starting or stopping work goes in the log,
            # or a plug that reports every few seconds would fill it.
            plug = self.home.devices.get(self.home.metered_by[d["entity_id"]])
            was = plug.attrs.get("working") if plug else None
            dev = self.home.apply_state(d["entity_id"], d.get("new_state"))
            if not dev: return
            if was is not None and dev.attrs.get("working") != was:
                self.log.add("state", dev.id, dev.state, dev.state, source="device", detail={"working": dev.attrs.get("working"), "watts": dev.attrs.get("watts")})
            if self.home.idle.changed:
                self.home.idle.changed = False
                self.settings.set(plug_idle=self.home.idle.seen)
            self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))
            return
        old_state = d.get("old_state") or {}
        part = d["entity_id"] in self.home.part_of   # one reading of a car charger: compare the charger, not the reading
        before = self.home.devices.get(self.home.part_of.get(d["entity_id"], d["entity_id"]))
        if part and before: old_attrs, old = dict(before.attrs), before.state
        else: old_attrs, old = (self.home._keep_attrs(before.capability, old_state.get("attributes", {})) if before else None), old_state.get("state")
        dev = self.home.apply_state(d["entity_id"], d.get("new_state"))
        if self.home.cuts.changed:
            self.home.cuts.changed = False
            self.settings.set(plug_cut=self.home.cuts.seen)
        if dev and dev.attrs.get("box") and self.home.watched.seen(dev.id, dev.state, (d.get("new_state") or {}).get("attributes") or {}, dev.attrs.get("apps") or []):
            dev.attrs.update(self.home.watched.attrs(dev.id))
        if not dev:
            # A thing's first reading. The registry's own event set off a rebuild a second ago, and when the
            # reading lands after it the thing was not in the house yet and this state had nowhere to go: a
            # newly paired thermostat stayed off the wall until somebody refreshed (reported 8 October).
            if d.get("new_state") and not d.get("old_state"): self.rebuild_soon()
            return
        # Cameras and media players re-announce the same state constantly; only real changes go in the log.
        if old != dev.state or old_attrs != dev.attrs:
            self.log.add("state", dev.id, old, dev.state, source="device", detail=dev.attrs)
        self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))
        self.engine.on_state(dev, old)
        self.signals.on_state(dev, old)     # after the engine: it stamps a room's motion, which decides in from out
        self.sounds.on_state(dev, old)
        self.nightlight.on_state(dev, old)
        if dev.capability in ("climate", "sensor.temperature"): asyncio.create_task(self.comfort.on_state(dev))
        # The roofline coming on, by anybody: each box is told its look and its place now, not at the
        # next half-minute, so a chase starts with the light rather than thirty seconds after it.
        if old != dev.state and dev.capability == "light" and self.roofline.exists():
            lead = self.roofline.lead()
            if lead is not None and lead.id == dev.id: asyncio.create_task(self.roofline.send_looks(force=True))

    async def _comfort_loop(self):
        while True:
            await asyncio.sleep(120)
            try:
                if self.driver == "ready": await self.comfort.tick()
            except Exception:
                log.exception("comfort tick")

    # ---- intents: the one path that changes a room, for taps and rules alike ----
    async def _run_plan(self, room, state: RoomState):
        """Run a room's plan, skipping devices that refuse. A scene does as much as it can."""
        done, failed = 0, []
        for domain, service, eid, data in plan(room, state):
            try:
                await self.ha.call(domain, service, eid, **data); done += 1
            except Exception as e:
                failed.append(eid); log.warning("%s %s failed: %s", eid, service, e)
        return done, failed

    def hold_for(self, state: RoomState) -> float | None:
        secs = holds().get(state.value, 0)
        return time.time() + secs if secs else None

    def _mark(self, room, state: RoomState, source, detail):
        if not room.devices: return
        room.intent = state.value
        room.set_by = f"rule:{detail['rule']}" if source == "rule" else source
        room.hold_until = self.hold_for(state) if source == "user" else None
        self._broadcast(json.dumps({"type": "intent", "room": room.id, "intent": room.intent, "set_by": room.set_by, "hold_until": room.hold_until}))

    async def set_intent(self, room, state: RoomState, source="user", detail=None, depth=0):
        """Move one room into a state. A tap holds the room against rules; a rule records why it fired."""
        done, failed = await self._run_plan(room, state)
        old = room.intent
        self._mark(room, state, source, detail or {})
        self.log.add("intent", room.id, old, state.value, source=source, detail={**(detail or {}), "calls": done, "failed": failed})
        self.engine.on_intent(room.id, state, depth)
        return done, failed

    async def set_home_intent(self, state: RoomState, source="user", detail=None, depth=0):
        """The same intent in every room at once: good night, everything off."""
        done, failed = 0, []
        for room in self.home.rooms.values():
            n, f = await self._run_plan(room, state); done += n; failed += f
            self._mark(room, state, source, detail or {})
        old, self.home.intent = self.home.intent, state.value
        self.log.add("intent", "home", old, state.value, source=source, detail={**(detail or {}), "calls": done, "failed": failed})
        self.engine.on_intent("home", state, depth)
        return done, failed

    # ---- the fan on a thermostat, for a while ----
    async def fan(self, dev, minutes: int):
        """Run a thermostat's fan for `minutes`, then switch it off; 0 switches it off now. HA only knows on and off,
        and its "on" means hours, so the timer lives here. A restart forgets it, and the fan then runs HA's length."""
        if t := self._timers.pop(dev.id, None): t.cancel()
        if minutes <= 0:
            await self.ha.call("climate", "set_fan_mode", dev.id, fan_mode="off")
            self.home.extras.pop(dev.id, None)
            self.log.add("action", dev.id, None, "fan off", source="user")
        else:
            await self.ha.call("climate", "set_fan_mode", dev.id, fan_mode="on")
            self.home.extras[dev.id] = {"fan_until": time.time() + minutes * 60}
            self._timers[dev.id] = asyncio.create_task(self._fan_off_later(dev.id, minutes * 60))
            self.log.add("action", dev.id, None, f"fan {minutes} min", source="user", detail={"minutes": minutes})
        dev.attrs = {**{k: v for k, v in dev.attrs.items() if k != "fan_until"}, "fan_mode": "on" if minutes > 0 else "off", **self.home.extras.get(dev.id, {})}
        self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))

    async def _fan_off_later(self, eid: str, seconds: int):
        await asyncio.sleep(seconds)
        self._timers.pop(eid, None); self.home.extras.pop(eid, None)
        dev = self.home.devices.get(eid)
        try:
            await self.ha.call("climate", "set_fan_mode", eid, fan_mode="off")
            self.log.add("action", eid, None, "fan off", source="timer")
        except Exception as e:
            log.warning("could not switch the fan off on %s: %s", eid, e)
        if dev:
            dev.attrs = {k: v for k, v in dev.attrs.items() if k != "fan_until"}
            self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))

    async def run_for(self, dev, minutes: int):
        """Switch something on and off again `minutes` later; 0 cancels a running timer and leaves the thing as it is.
        The same shape as the thermostat's fan above, and for the same reason: the driver has no timer, so it lives
        here, a restart forgets it, and what is left behind is a thing that is simply on."""
        if t := self._timers.pop(dev.id, None): t.cancel()
        if minutes <= 0:
            self.home.extras.pop(dev.id, None)
        else:
            await self.act(dev, "on")
            self.home.extras[dev.id] = {"off_at": time.time() + minutes * 60}
            self._timers[dev.id] = asyncio.create_task(self._off_later(dev.id, minutes * 60))
            self.log.add("action", dev.id, None, f"on for {minutes} min", source="user", detail={"minutes": minutes})
        dev.attrs = {**{k: v for k, v in dev.attrs.items() if k != "off_at"}, **self.home.extras.get(dev.id, {})}
        self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))

    async def _off_later(self, eid: str, seconds: int):
        await asyncio.sleep(seconds)
        self._timers.pop(eid, None); self.home.extras.pop(eid, None)
        dev = self.home.devices.get(eid)
        if not dev: return
        try: await self.act(dev, "off", source="timer")
        except Exception as e:
            log.warning("could not switch %s off at the end of its timer: %s", eid, e)
        dev.attrs = {k: v for k, v in dev.attrs.items() if k != "off_at"}
        self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))

    async def act(self, dev, action: str, data: dict | None = None, source="user", said: str | None = None):
        """One device, one action: the path a tile's tap, a typed command and a confirmed proposal all take.
        Raises ValueError when the thing cannot do that; whatever the driver raises comes through as it is."""
        data = dict(data or {})
        if action == "set" and dev.capability == "climate" and self.comfort.sensing(dev.id) and data.get("temperature") is not None:
            await self.comfort.want(dev, float(data["temperature"]))     # while sensing from elsewhere, the number is what the other room should reach
        elif action == "app":
            # A box opening one of its apps: woken first, because a sleeping box does not take a source.
            app = str(data.get("source") or "")
            if dev.id not in self.home.boxes or app not in (dev.attrs.get("apps") or []): raise ValueError(wording("api.boxNoApp", name=dev.name, app=app))
            if dev.state in ("off", "standby"): await self.ha.call("media_player", "turn_on", dev.id)
            await self.ha.call("media_player", "select_source", dev.id, source=app)
            self.home.watched.opened(dev.id, app)
            # Said to every screen at once, so the TV's own switches over to a box that was already awake when the app
            # was opened from the wall or a phone (design/box-card/, B).
            dev.attrs.update(self.home.watched.attrs(dev.id), opened={"app": app, "at": time.time()})
            self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))
            self.log.add("action", dev.id, None, action, source=source, detail={"source": app})
        elif action in ("sound", "sound_off"):
            if action == "sound": await self.sounds.play(dev, str(data.get("sound", "")), data.get("minutes"), data.get("volume"), source=source)
            else: await self.sounds.stop(dev, source=source)
        else:
            # capability, never kind_of(dev), and this is the point rather than an oversight. The owner may
            # say a plug is a light; the entity behind it is still a switch, and light.turn_on on a switch
            # is refused by HA. What a thing is SHOWN as belongs to the panel and the grammar; what is
            # CALLED on it belongs to the driver. See docs/kinds.md and model.kind_of().
            #
            # The extras go with the kind they were written for, so a re-typed thing gets the bare action:
            # "dim the kitchen lights" reaches a lamp on a plug as an on, because a plug has no 30%, and a
            # brightness sent to switch.turn_on is refused outright. Turning on is the part it can do.
            if dev.kind and dev.kind != dev.capability: data = {}
            # A light's color is the house's own record and not a service parameter, so it comes off
            # here rather than going to HA: a bulb at 2700K cannot be told from one somebody set to
            # 2700K by looking at it, and only the house knows which happened. See art.ts/color.ts.
            pinned = data.pop("color_pinned", None)
            if pinned is not None:
                if pinned: self.home.color_pinned.add(dev.id)
                else: self.home.color_pinned.discard(dev.id)
                self.settings.set(color_pinned=sorted(self.home.color_pinned))
            key = (dev.capability.split(".")[0], action)
            if key not in SERVICE: raise ValueError(wording("api.cannotDo", capability=dev.capability, action=action))
            domain, service = SERVICE[key]
            await self.ha.call(domain, service, dev.id, **data)
            # THE ROOFLINE IS ONE LIGHT ON THE WALL AND SEVERAL TO THE DRIVER (hub/roofline.py). A tap
            # on its tile -- or a scene, a routine, a sentence -- reaches every box, so one Off is one Off.
            for part in self.roofline.members(dev.id):
                try: await self.ha.call(domain, service, part.id, **data)
                except Exception as e: log.warning("roofline: %s did not take %s (%s)", part.id, action, e)
            self.log.add("action", dev.id, None, action, source=source, detail={**data, **({"said": said} if said else {})} or None)
        if dev.capability != "camera" and dev.room_id in self.home.rooms: self.hold(self.home.rooms[dev.room_id])

    async def press(self, dev, key: str):
        """A key for a streaming box, from a remote plugged into the hub or the remote page on a phone. Not logged and no
        hold on the room: it is somebody finding their way around an app, not doing something to the house."""
        remote = dev.attrs.get("keys") and self.home.box_remotes.get(dev.id)
        command = remote and boxes.command_for(self.home.box_platform.get(dev.id, ""), key)
        if not command: raise ValueError(wording("api.boxNoKey", name=dev.name, key=key))
        await self.ha.call("remote", "send_command", remote, command=command)

    async def rename_unit(self, dev, name: str):
        """Name the hardware a device is part of, and carry its parts along.

        Two kinds of part. One HA names after the unit ("Garage Left Light" + "Motion"), and renaming the
        unit renames it for free; giving that one a name of its own would make it "Garage Left Light
        Garage Left Light Motion". The other carries its own name, and follows only where that name began
        with the unit's -- a part somebody has already renamed by hand keeps what they called it."""
        was = (dev.hw_name or "").strip()
        await self.ha.send("config/device_registry/update", device_id=dev.hw, name_by_user=name)
        for part in [d for d in self.home.devices.values() if d.hw == dev.hw]:
            if part.named_by_unit or not was: continue
            n = part.name.strip()
            if n.lower() == was.lower(): await self.ha.send("config/entity_registry/update", entity_id=part.id, name=name)
            elif n.lower().startswith(was.lower() + " "): await self.ha.send("config/entity_registry/update", entity_id=part.id, name=f"{name} {n[len(was) + 1:]}")
        self.log.add("home", dev.id, was or None, name, source="user", detail={"renamed_unit": dev.hw})

    def show_as(self, dev, kind: str | None):
        """Say what a device IS. Presentation and grammar follow; the service call never does.

        Clearing it, and saying the driver's own word, are the same move: the record goes, and the house
        is back to what the driver says. Raises ValueError when the kind is not one this thing can serve."""
        offer = kinds_for(dev.capability)
        if kind and kind not in offer: word = KIND_WORD.get(kind, kind).lower(); raise ValueError(wording("api.cannotShowAs", name=dev.name, kind=f"{'an' if word[:1] in 'aeiou' else 'a'} {word}"))
        was = kind_of(dev)
        # Against what it would be shown as anyway, not the driver's word: on a switch the house took
        # for an appliance, "plug" is a disagreement worth keeping, and "appliance" is the way back.
        if kind and kind != default_kind(dev): self.home.kinds[dev.id] = kind
        else: self.home.kinds.pop(dev.id, None)
        self.settings.set(kinds=self.home.kinds)
        dev.kind = self.home.shown_as(dev.id, dev.capability, dev.guess)
        self.log.add("home", dev.id, was, kind_of(dev), source="user", detail={"shown_as": True})
        self._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))
        return dev

    def hold(self, room, state: RoomState = RoomState.occupied):
        """Someone touched a device in this room by hand: rules leave it alone for a while."""
        until = self.hold_for(state)
        if until and (room.hold_until or 0) < until:
            room.hold_until = until
            self._broadcast(json.dumps({"type": "intent", "room": room.id, "intent": room.intent, "set_by": room.set_by, "hold_until": room.hold_until}))

    async def _push(self, ws, msg):
        try: await ws.send_text(msg)
        except Exception: self.streams.discard(ws)


hub = Hub()


@asynccontextmanager
async def lifespan(app):
    hub._loop = asyncio.get_running_loop()
    hub._loop_task = asyncio.create_task(hub.run())
    hub._tick_task = asyncio.create_task(hub.engine.run())
    hub._signals_task = asyncio.create_task(hub.signals.run())
    hub._drivers_task = asyncio.create_task(hub.provision.run())
    hub._comfort_task = asyncio.create_task(hub._comfort_loop())
    hub._forecast_ticker = asyncio.create_task(hub._forecast_loop())
    hub._update_task = asyncio.create_task(hub.updates.run())
    hub._suggest_task = asyncio.create_task(hub.assistant.run())
    hub._nearby_task = asyncio.create_task(hub.nearby.run())
    hub._prune_task = asyncio.create_task(hub.log.run())      # the diary, kept a diary: events.py
    hub._roofline_task = asyncio.create_task(hub._roofline_loop())
    hub._address_task = asyncio.create_task(hub._address_loop())
    hub._printers_task = asyncio.create_task(hub.printers.run())   # needs no engine: a printer is its own
    hub._art_task = asyncio.create_task(hub.art.run(hub.screens.want_art))
    yield
    for t in (hub._loop_task, hub._tick_task, hub._signals_task, hub._drivers_task, hub._comfort_task, hub._update_task,
              hub._suggest_task, hub._nearby_task, hub._prune_task, hub._roofline_task, hub._printers_task, hub._art_task): t.cancel()
    await hub.nearby.stop()
    if hub.ha: await hub.ha.close()


app = FastAPI(title="home-hub brain", lifespan=lifespan)


@app.middleware("http")
async def settings_lock(request: Request, call_next):
    """Once the house has a code: only its own phones get in, and changing the house needs the code. Driving it never does.

    From away, on top of all of that: only a phone the house has let out, and never the way in. A house with
    no code has no phones and so lets nobody in from outside, which is the right answer -- the door to the
    outside is something a house turns on, not something it starts with.
    """
    request.state.phone = None
    request.state.away = from_away(request.headers)   # off the Wi-Fi, or in through the relay: docs/away.md piece 2
    request.state.setup = from_setup(request.headers)  # on the hub's own setup Wi-Fi: docs/network.md piece 5
    request.state.screen = from_screen(request.headers, request.client.host if request.client else None)  # plugged into the hub
    m, path = request.method, request.url.path
    if request.state.setup and ((m, path) in SETUP_OPEN or open_to_strangers(m, path)):
        return await call_next(request)
    phone = hub.phones.identify(_phone_token(request)) if hub.lock.locked else None
    # Who is asking, for anything this request writes down. Set before call_next so the copy the
    # endpoint's task starts with has it, and only ever read for source="user" (events.py). A house
    # with no code has no phones to tell apart, so it stays unset and the log says nothing rather
    # than guessing -- which is what `Who changed what` draws its "before the code was set" line from.
    if phone: asked_by.set(phone["name"])
    let_out = bool(phone and phone.get("remote"))
    # The Nest steps on a computer (design/nest/): a grant for that one job, from the passcode at home or a helper's
    # link from anywhere, opens /nest/setup and nothing else, and stands in for the phone and the passcode there.
    request.state.nest = None
    if path.startswith("/nest/setup/") or path == "/nest/setup":
        grant = hub.nest_setup.grant_for(request.cookies.get(NEST_COOKIE))
        if grant and (grant["helper"] or not request.state.away):
            request.state.nest = grant
            return await call_next(request)
    if request.state.away and away_refused(m, path, let_out):
        return JSONResponse(away_refusal(phone, let_out), status_code=403)
    # The Matter bridge is a container on this host, not a phone. It comes in on its own routes with
    # the token install.sh gave both containers, and it gets nothing else: `open_to_strangers` is not
    # widened for it, because that list is the front door for everything. docs/matter.md.
    if path.startswith("/share/bridge/") and hub.share.is_bridge(request.headers.get(SERVICE_HEADER)):
        return await call_next(request)
    if hub.lock.locked:
        if not open_to_strangers(m, path):
            if not phone: return JSONResponse({"detail": "phone"}, status_code=401)
            request.state.phone = phone
            if phone.get("kind") == "screen" and request.client: hub.developer.saw_screen(phone, request.client.host)
        if needs_code(m, path) and not signed_in_to_change(phone):
            who = request.client.host if request.client else ""
            wait = hub.lock.waiting(who)
            if wait > 0: return JSONResponse({"detail": wording("api.tooManyTries", n=int(wait) + 1)}, status_code=429)
            if not hub.lock.check(request.headers.get("x-hub-code"), who):
                return JSONResponse({"detail": "code"}, status_code=401)
    return await call_next(request)


# How long a phone may keep a copy. Left unsaid, a browser is free to guess -- RFC 9111 lets it treat
# a response with no Cache-Control as fresh for a slice of the time since Last-Modified -- and a home
# screen app on iOS keeps its own copy, in its own store, separate from the same phone's Safari. That
# is how somebody ends up tapping the icon and getting the build the hub stopped serving days ago
# while Safari beside it shows the new one, with no way in from the wall to clear it.
#
# So the panel says it plainly. The files under /assets/ have the build's hash in their names and can
# never mean anything else, so they are kept for good; index.html and the few beside it are checked
# every time, which the ETag turns into a 304 and not a download. Anything that already asked for
# something specific (a camera frame, the QR) keeps what it asked for.
PANEL_FOREVER = "public, max-age=31536000, immutable"   # hashed by the build: a new build is a new name
PANEL_FRESH = "no-cache"                                # keep a copy, but ask before using it


@app.middleware("http")
async def panel_caching(request: Request, call_next):
    r = await call_next(request)
    path = request.url.path
    # Sounds are their own thing: a speaker fetches them by byte range and re-fetches on its own.
    if "cache-control" in r.headers or path.startswith("/sounds/"):
        return r
    r.headers["Cache-Control"] = PANEL_FOREVER if path.startswith("/assets/") else PANEL_FRESH
    return r


def across_origins() -> set[str]:
    """The origins that may call this hub from another name, and frame it: the house's own name, and the app every
    house lives in (design/houses/). Both follow from the house's address and nothing else, so no setting can talk
    a house into trusting some other site; the app's dev server talks to the mock brain, not to a house."""
    return {o for o in (hub.address.public_origin(), *hub.address.app_origins()) if o}


@app.middleware("http")
async def framed_by(request: Request, call_next):
    """Who may show the panel inside a page of their own: the house itself, and the app every house lives in.
    Nobody else -- until 3 October nothing said so, and any site could frame the panel and lay its own buttons over it."""
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = "frame-ancestors " + " ".join(["'self'", *sorted(across_origins())])
    return response


@app.middleware("http")
async def across_names(request: Request, call_next):
    """The app on the house's own name (https://<house>.elyir.app) calling the hub's name at home directly
    (https://192-168-…-….<house>.home.elyir.app): two origins, so the browser asks first. Answered for that
    one origin only -- not a wildcard, and not for any other site a phone has open -- including Chrome's
    private-network question, since a public page is reaching a private address. Registered last so it
    wraps the door: a refusal from settings_lock reaches the app with these headers, readable as a refusal
    rather than as a network error. design/away/, C; docs/away.md."""
    origin = request.headers.get("origin")
    ok = bool(origin) and origin in across_origins()
    if ok and request.method == "OPTIONS" and request.headers.get("access-control-request-method"):
        headers = {"Access-Control-Allow-Origin": origin, "Vary": "Origin", "Access-Control-Max-Age": "600",
                   "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
                   "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Hub-Code"}
        if request.headers.get("access-control-request-private-network") == "true":
            headers["Access-Control-Allow-Private-Network"] = "true"
        return Response(status_code=204, headers=headers)
    response = await call_next(request)
    if ok:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
    return response


def _phone_token(request) -> str | None:
    """Which phone is asking: its cookie, or the same token as `Authorization: Bearer`. The bearer form is how a
    phone on the house's own name talks to the hub's name at home across origins (design/away/, C), where its
    cookie -- kept per name by the browser -- is not sent. Same token, same phone, same rules."""
    auth = request.headers.get("authorization") or ""
    if auth[:7].lower() == "bearer ": return auth[7:].strip() or None
    return request.cookies.get(COOKIE)


def _with_cookie(body: dict, request: Request, phone: dict, token: str) -> JSONResponse:
    """The phone's token, in a cookie the page's scripts cannot read. Secure when the front door was https."""
    r = JSONResponse(body)
    life = int(phone["expires"] - time.time()) if phone.get("expires") else 10 * 365 * 24 * 3600
    https = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    r.set_cookie(COOKIE, token, max_age=max(life, 60), httponly=True, samesite="lax", secure=https, path="/")
    return r


def _device_kind(request: Request, body: dict | None = None) -> str:
    # A wall screen says so: the wall unit and the tablet open the panel with ?screen=1 (design/companion/).
    if (body or {}).get("kind") == "screen": return "screen"
    ua = request.headers.get("user-agent", "")
    return "wall" if "Mobile" not in ua and "iPhone" not in ua and "Android" not in ua else "phone"


# ---------- setup ----------
@app.get("/setup/status")
def setup_status(): return hub.status()


@app.post("/setup/owner")
async def setup_owner(body: dict):
    name, home = (body.get("name") or "").strip(), (body.get("home") or "").strip()
    if not name: raise HTTPException(400, wording("api.ownerNameNeeded"))
    if hub.driver not in ("fresh", "ready", "connecting", "needs-login"): raise HTTPException(503, wording("api.stillStartingSetup"))
    try: await hub.create_owner(name, home or wording("api.houseNameFallback"), (body.get("language") or "").strip())
    except ha_setup.SetupError as e: raise HTTPException(502, str(e))
    return hub.status()


@app.post("/setup/login")
async def setup_login(body: dict):
    u, p = (body.get("username") or "").strip(), body.get("password") or ""
    if not u or not p: raise HTTPException(400, wording("api.loginBothNeeded"))
    try: await hub.sign_in(u, p)
    except ha_setup.SetupError as e: raise HTTPException(401, str(e))
    return hub.status()


@app.post("/setup/home")
async def setup_home(body: dict):
    hub.settings.set(home_name=(body.get("name") or "").strip() or wording("api.houseNameFallback"))
    hub._broadcast(json.dumps({"type": "home", "home": hub.home_dict()}))
    return hub.status()


@app.post("/setup/drivers")
async def setup_drivers():
    """Look at the driver layer now rather than at the next half-minute: the panel asks after a stick was plugged in."""
    hub.ready()
    await hub.provision.refresh()
    return hub.status()


@app.post("/setup/retry/{entry_id}")
async def setup_retry(entry_id: str):
    """Try an integration HA could not set up again (after the person fixed what it complained about)."""
    hub.ready()
    try: await hub.provision.retry(entry_id)
    except Exception as e: raise HTTPException(502, str(e))
    return hub.status()


@app.post("/setup/pin")
def setup_pin(body: dict, request: Request):
    """Set, change or (with an empty pin) remove the code. Changing one needs the old one, like any setting.
    The screen that sets the first code becomes the house's first paired phone: the door turns on and it is inside."""
    was = hub.lock.locked
    try: hub.lock.set(str(body.get("pin") or "").strip())
    except ValueError as e: raise HTTPException(400, str(e))
    hub.log.add("home", "setup", None, "code set" if hub.lock.locked else "code removed", source="user")
    hub._broadcast(json.dumps({"type": "status", "status": hub.status()}))
    if hub.lock.locked and not was and not request.state.phone:
        phone, token = hub.phones.from_setup(_device_kind(request))
        return _with_cookie(hub.status(), request, phone, token)
    return hub.status()


@app.get("/setup/advanced")
def setup_advanced():
    """The engine's own sign-in, for the Advanced door. Behind the code."""
    ha = hub.settings.get("ha") or {}
    return {"url": hub.ha_url, "username": ha.get("username") or hub.env.get("HA_USER"), "password": ha.get("password") or hub.env.get("HA_PASSWORD")}


@app.post("/setup/done")
async def setup_done():
    hub.settings.set(setup_done=True)
    hub.log.add("home", "setup", None, "finished", source="user")
    hub._broadcast(json.dumps({"type": "status", "status": hub.status()}))
    return hub.status()


# ---------- the house ----------
@app.get("/home")
def get_home(): return hub.home_dict()


@app.get("/scenes")
def get_scenes():
    """Scene rules as data: the app uses them to tell whether a room still matches the scene it was set to."""
    return rules_as_data()


@app.get("/ambient")
def get_ambient():
    """What the sky should look like: the home's location (the app computes the sun) and the current weather."""
    return hub.ambient()


@app.post("/rooms")
async def add_room(body: dict):
    hub.ready()
    name = (body.get("name") or "").strip()
    if not name: raise HTTPException(400, wording("api.roomNameNeeded"))
    for r in hub.home.rooms.values():
        if r.name.lower() == name.lower(): return {"id": r.id, "name": r.name}
    try: a = await hub.ha.send("config/area_registry/create", name=name)
    except Exception as e: raise HTTPException(502, wording("api.couldNotAddRoom", why=e))
    hub.log.add("home", "room", None, name, source="user")
    return {"id": a["area_id"], "name": a["name"]}


@app.post("/rooms/{room_id}/rename")
async def rename_room(room_id: str, body: dict):
    hub.ready()
    try: return await rooms_mod.rename(hub, room_id, body.get("name") or "")
    except rooms_mod.RoomError as e: raise HTTPException(e.status, e.words)


@app.get("/rooms/{room_id}/removing")
def removing_room(room_id: str):
    """What taking this room away would touch, for the question asked before it is done."""
    hub.ready()
    try: return rooms_mod.follows(hub, room_id)
    except rooms_mod.RoomError as e: raise HTTPException(e.status, e.words)


@app.delete("/rooms/{room_id}")
async def remove_room(room_id: str, to: str | None = None):
    """Take a room away. Its things go to `to` first, or wait in New devices when it is left out (design/room-edit/, A)."""
    hub.ready()
    try: return await rooms_mod.remove(hub, room_id, to)
    except rooms_mod.RoomError as e: raise HTTPException(e.status, e.words)


@app.post("/rooms/{room_id}/back")
async def bring_room_back(room_id: str):
    """Bring it back: the drained card's undo, for a room removed since the hub started."""
    hub.ready()
    try: return await rooms_mod.bring_back(hub, room_id)
    except rooms_mod.RoomError as e: raise HTTPException(e.status, e.words)


@app.post("/devices/{device_id}/move")
async def move_device(device_id: str, body: dict):
    """Put a device in a room. Moves the physical thing when there is one, so its other parts follow."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    room = body.get("room_id") or None
    if room == "unassigned": room = None
    if room and room not in hub.home.rooms: raise HTTPException(404, wording("api.unknownRoom"))
    try:
        if dev.hw: await hub.ha.send("config/device_registry/update", device_id=dev.hw, area_id=room)
        if dev.own_room or not dev.hw: await hub.ha.send("config/entity_registry/update", entity_id=dev.id, area_id=None if dev.hw else room)
    except Exception as e: raise HTTPException(502, wording("api.couldNotMove", why=e))
    hub.log.add("home", dev.id, dev.room_id, room or "unassigned", source="user", detail={"moved": True})
    return {"ok": True}


@app.post("/devices/{device_id}/rename")
async def rename_device(device_id: str, body: dict):
    """Call a thing something. `{"name": ...}` names this one device; `{"name": ..., "unit": true}` names the
    hardware it is part of, and its parts follow -- "Garage Left Light" is one thing on the wall, and a person
    renaming it did not mean to leave its motion sensor called after the old name. docs/units.md."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    name = (body.get("name") or "").strip()
    if not name: raise HTTPException(400, wording("api.deviceNameNeeded"))
    try:
        if body.get("unit") and dev.hw: await hub.rename_unit(dev, name)
        else: await hub.ha.send("config/entity_registry/update", entity_id=dev.id, name=name)
    except Exception as e: raise HTTPException(502, wording("api.couldNotRename", why=e))
    return {"ok": True}


# ---------- what a thing is, when the house has it wrong (docs/kinds.md) ----------
# The third field a person can see and disagree with, after its name and its room. A lamp on a smart plug
# is a switch as far as the driver is concerned and HA is not wrong -- but it is a light in the only sense
# the person living there cares about, and until they can say so "kitchen lights off" does not touch it.

# The panel's own words for a kind, because "capability" and "domain" are not words this panel uses.
KIND_WORD = {"light": wording("api.kindLight"), "switch": wording("api.kindPlug"), "fan": wording("api.kindFan"),
             "alarm": wording("api.kindAlarm"), "appliance": wording("api.kindAppliance"), "media": wording("api.kindSpeaker"),
             "cover": wording("api.kindBlind"), "climate": wording("api.kindThermostat"), "lock": wording("api.kindLock"),
             "camera": wording("api.kindCamera"), "vacuum": wording("api.kindVacuum")}
# Why the list is short, said in the panel's own words rather than in HA's. One line per group of kinds
# that share their controls; the offer is computed, and this only explains it.
WHY = {("onoff",): wording("api.whyOnOff")}


@app.get("/devices/{device_id}/kinds")
async def device_kinds(device_id: str):
    """What this thing may be shown as. Empty where there is nothing to choose: the panel offers no menu
    with one entry in it, and none at all for a reading or a lock."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    offer = kinds_for(dev.capability)
    return {"capability": dev.capability, "kind": kind_of(dev), "offer": offer,
            "words": {k: KIND_WORD.get(k, k) for k in offer},
            "why": WHY.get(CONTROLS.get(dev.capability.split(".")[0], ()), "") if offer else ""}


@app.post("/devices/{device_id}/lead")
async def set_device_lead(device_id: str, body: dict):
    """A fan with a light in it is one tile, and this says which part the tile is: `{"lead": "fan"}` (the default,
    and saying it clears the record) or `{"lead": "light"}`. Either part of the fixture may be asked. docs/units.md."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    lead = (body.get("lead") or "fan").strip()
    try: parts = hub.home.set_lead(dev, lead)
    except ValueError as e: raise HTTPException(400, str(e))
    hub.settings.set(leads=hub.home.leads)
    hub.log.add("home", dev.id, None, lead, source="user", detail={"leads": True})
    for part in parts: hub._broadcast(json.dumps({"type": "device", "device": part.__dict__}))
    return {"ok": True, "leads": lead}


@app.get("/devices/{device_id}/day")
async def device_day(device_id: str):
    """What a plug drew today, hour by hour in kWh, from Home Assistant's own statistics (design/plug-power/, C)."""
    hub.ready()
    parts = hub.home.meters.get(device_id)
    if not parts: raise HTTPException(404, wording("api.unknownDevice"))
    midnight = datetime.now(hub.tz).replace(hour=0, minute=0, second=0, microsecond=0)
    hours: list = [None] * 24
    # The lifetime total first, then today's and the month's: a plug may leave any of them unanswered
    # (the SONOFF plug's lifetime total stayed unknown after it rejoined), and one with no hours says nothing.
    for eid in [parts[r] for r in ("total", "today", "month") if r in parts]:
        if not hub.ha: break
        try:
            rows = (await hub.ha.send("recorder/statistics_during_period", start_time=midnight.isoformat(), statistic_ids=[eid],
                                      period="hour", types=["change"], units={"energy": "kWh"}) or {}).get(eid, [])
        except Exception: continue
        for r in rows:
            at = datetime.fromtimestamp(r["start"] / 1000, hub.tz)
            if at.date() == midnight.date() and r.get("change") is not None: hours[at.hour] = round(max(0.0, r["change"]), 3)
        if any(h is not None for h in hours): break
    return {"since": midnight.timestamp(), "hours": hours}


@app.post("/devices/{device_id}/limit")
async def set_device_limit(device_id: str, body: dict):
    """The most a plug may draw before it switches itself off: `{"watts": 0}` for never, or one of the others
    the pane offers. The lock that keeps it off until its own button is pressed goes with it (design/plug-power/, A)."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    parts = hub.home.meters.get(device_id) or {}
    if not dev or "cuts_out" not in dev.attrs: raise HTTPException(404, wording("api.unknownDevice"))
    try: w = int(body.get("watts"))
    except (TypeError, ValueError): w = -1
    if w not in meter.LIMITS: raise HTTPException(400, wording("api.limitChoices"))
    if w:
        await hub.ha.call("number", "set_value", parts["limit"], value=w)
        await hub.ha.call("switch", "turn_on", parts["limit_on"])
        await hub.ha.call("switch", "turn_on", parts["protect"])
    else:
        await hub.ha.call("switch", "turn_off", parts["protect"])
        await hub.ha.call("switch", "turn_off", parts["limit_on"])
    hub.log.add("home", dev.id, dev.attrs.get("cuts_out"), w, source="user", detail={"cuts_out": w})
    return {"ok": True, "watts": w}


@app.post("/devices/{device_id}/home")
async def set_device_home(device_id: str, body: dict):
    """Whether this shows on Home: `{"show": "never"}` leaves it off every screen's Home, `{"show": "on"}` puts
    it back to showing while it is on. Always is a screen's own and is kept on the screen (design/home-keep/)."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    show = (body.get("show") or "").strip()
    if show not in ("never", "on"): raise HTTPException(400, wording("api.onHomeChoices"))
    never = show == "never"
    if never: hub.home.off_home.add(dev.id); dev.attrs["off_home"] = True
    else: hub.home.off_home.discard(dev.id); dev.attrs.pop("off_home", None)
    hub.settings.set(off_home=sorted(hub.home.off_home))
    hub.log.add("home", dev.id, None, show, source="user", detail={"off_home": never})
    hub._broadcast(json.dumps({"type": "device", "device": dev.__dict__}))
    return {"ok": True, "show": show}


@app.post("/devices/{device_id}/kind")
async def set_device_kind(device_id: str, body: dict):
    """Show this as something else. `{"kind": "light"}`, or the driver's own word (or null) to put it back."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    try: hub.show_as(dev, (body.get("kind") or "").strip() or None)
    except ValueError as e: raise HTTPException(400, str(e))
    return {"ok": True, "kind": kind_of(dev)}


# What can be made to say where it is, and how the blink goes. A camera cannot blink, a lock must not,
# and a blind takes half a minute to say anything -- what is offered is what a person can stand in a
# doorway and watch. Three is enough to catch somebody looking the other way when the first one goes.
CAN_BLINK = {"light", "switch", "fan"}
BLINKS, BLINK_ON, BLINK_OFF = 3, 0.6, 0.45
_blinking: set[str] = set()      # one blink per thing at a time: two overlapping runs would put it back wrong


@app.post("/devices/{device_id}/identify")
async def identify_device(device_id: str):
    """Make a thing say which one it is, by doing the one thing a person can see from the doorway.

    The other half of "go and press one" (SortView.vue). Pressing answers for the switches somebody can
    reach; this answers for the eleven bulbs in a ceiling that nobody has ever touched and that arrive
    called "Wiz RGBW Tunable ABC123" apiece. The house blinks one, the person watching sees which, and
    the row it came from is the one to name. design/puck/Which.dc.html already makes this move when the
    house cannot tell two switches apart; this is the same move offered to the person instead.

    It puts the thing back exactly as it found it, brightness and speed with it: identifying a lamp at
    3am must not leave it burning. Driving a device, so no code -- and deliberately not through hub.act,
    which would log three taps a blink and tell the room somebody was in it.
    """
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    domain = dev.capability.split(".")[0]
    if domain not in CAN_BLINK: raise HTTPException(400, wording("api.cannotBlink", name=dev.name))
    if dev.state == "unavailable": raise HTTPException(409, wording("api.blinkNotAnswering", name=dev.name))
    if device_id in _blinking: return {"ok": True, "text": wording("api.blinkingNow", name=dev.name)}
    # read before the first call: the blink's own state events land on this device a moment later
    was, bright, pct = dev.state, dev.attrs.get("brightness"), dev.attrs.get("percentage")
    # a brightness sent to a light that has none is refused outright, the same trap hub.act names
    dims = domain == "light" and any(m not in ("onoff", "unknown") for m in (dev.attrs.get("supported_color_modes") or []))
    _blinking.add(device_id)
    try:
        for i in range(BLINKS):
            # all the way up on the way up, whatever it was sitting at: a lamp blinking between 4% and
            # off is not visible from the door, which is the only place this is ever watched from
            await hub.ha.call(domain, "turn_on", dev.id, **({"brightness_pct": 100} if dims else {}))
            await asyncio.sleep(BLINK_ON)
            await hub.ha.call(domain, "turn_off", dev.id)
            if i < BLINKS - 1: await asyncio.sleep(BLINK_OFF)
        if was == "on":
            back = {"brightness": int(bright)} if dims and bright is not None else {"percentage": int(pct)} if domain == "fan" and pct else {}
            await hub.ha.call(domain, "turn_on", dev.id, **back)
    except Exception as e:
        log.warning("could not blink %s: %s", device_id, e)
        raise HTTPException(502, wording("api.blinkFailed", name=dev.name))
    finally:
        _blinking.discard(device_id)
    hub.log.add("action", dev.id, None, "identify", source="user")
    # Short enough for one line under a name, because it is drawn on the row and a second line would
    # shove every row below it down while somebody is still reaching for one. The name is not in it:
    # the row it is written on is already wearing the name. The caveat is, though -- a companion
    # switch with no load wired to it blinks nothing at all, and being told that plainly beats
    # standing under the wrong lamp twice.
    return {"ok": True, "text": wording("api.blinkDone")}


@app.post("/devices/{device_id}/check")
async def check_device(device_id: str):
    """Ask a thing that has gone quiet whether it is there, now rather than whenever the driver next tries.

    This is the first of the two ways out of Needs a look (the other is forgetting it). It is deliberately
    honest: the answer comes back as the device's state and the panel says what it found, because a button
    that spins and tells you nothing is what the page had before. A thing that is genuinely unplugged will
    still be quiet after this, and being told so plainly is the point -- that is when "It's gone, remove it"
    is the right next tap. Defined above the catch-all /devices/{id}/{action} so it stays its own thing.
    """
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    try: await hub.ha.call("homeassistant", "update_entity", dev.id)
    except Exception as e:
        log.warning("could not check %s: %s", device_id, e)
        raise HTTPException(502, wording("api.checkFailed", name=dev.name))
    await asyncio.sleep(2)     # give the driver a moment to answer before the panel reads the state back
    fresh = hub.home.devices.get(device_id)
    answering = bool(fresh) and fresh.state != "unavailable"
    return {"ok": True, "answering": answering,
            "text": wording("api.checkAnswering", name=dev.name) if answering else wording("api.checkStillQuiet", name=dev.name)}


@app.delete("/devices/{device_id}")
async def forget_device(device_id: str, gone: bool = False):
    """Forget a device: out of the driver's registry, and out of the house with it.

    A thing with hardware behind it goes by being taken off whatever brought it, which is what removing
    it from its integration means; a thing that is only an entry goes from the entity registry. Not
    everything can go one at a time -- what brought a device decides whether it may leave without the
    account it came with -- and when that is the answer the house says so in its own words rather than
    passing on the engine's. The account is the bigger hammer and it is a door of its own (docs/settings.md,
    Accounts).

    The model is not edited here. Forgetting changes the registry, the registry says so, and the rebuild
    that every other change goes through picks it up -- the same path rename and move take.
    """
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    name = dev.name
    entries: list[str] = []
    kept_by = ""
    try:
        if dev.hw:
            rows = await hub.ha.send("config/device_registry/list") or []
            row = next((d for d in rows if d.get("id") == dev.hw), None)
            # A wall switch on the mesh is not the registry's to let go. Its bridge announces it
            # again every time it connects, so taking it out here lasted only as long as the puck
            # stayed plugged in -- the row was back by morning and nothing said why. The house says
            # this to the bridge instead, where it holds; hub/bridge.py forget_switch().
            mine = things.ours(row)
            if mine and mine[0] == "switch":
                await hub.wallswitch.remove(mine[1][1], mine[1][0])
            elif mine and mine[0] == "strip":
                # A LIGHT STRIP IS OURS, NOT AN ACCOUNT'S, and it leaves the way things.py already
                # offers on the page of everything the house has: the strip is told to forget the
                # house, and its retained topics and its Home Assistant entry go with it. Asked from
                # the light's own pane it used to fall through to the line below, find no account to
                # take it off, and tell the household to remove "the account that brought it" --
                # which does not exist (reported 23 September).
                try:
                    await hub.strip.forget(mine[1][0])
                except StripError as e:
                    raise HTTPException(409, str(e))
            elif any(hub.provision.domains.get(e) == "zwave_js" for e in (row or {}).get("config_entries") or []):
                # A Z-WAVE SWITCH HAS TO HEAR THAT IT IS LEAVING. The registry will not drop one, and one
                # dropped without being told stays tied to this hub and can be added nowhere. So this
                # answers `tell`, the panel asks for three taps, and the session in pairing.py says when
                # it has gone. `gone` is for one that is broken or off the wall (design/other-switch/).
                if not gone:
                    told = await hub.pair.leave(dev.hw, name)
                    if told["state"] != "leaving": raise HTTPException(502, wording("api.radioNotAnswering", name=name))
                    return {"ok": True, "tell": True}
                try: await hub.pair.gone(dev.hw, name)
                except ValueError as e: raise HTTPException(409, str(e))
                return {"ok": True, "untold": True}
            else:
                entries = list((row or {}).get("config_entries") or [])
                if not entries: raise RuntimeError("nothing owns it")
                try:
                    await hub.ha.send("config/device_registry/remove", device_id=dev.hw)
                    if (ieee := things.zigbee(row)):
                        # Out of the registry alone, a Zigbee device is still on the radio's network, and
                        # Zigbee2MQTT announces it again at its next start. Told to leave, it goes.
                        try: await hub.ha.call("mqtt", "publish", None, topic="zigbee2mqtt/bridge/request/device/remove",
                                               payload=json.dumps({"id": ieee, "force": gone}))
                        except Exception as e: log.warning("could not tell the radio %s is leaving: %s", ieee, e)
                except Exception as e:
                    # Some accounts never let one thing go (Nest has no way to), and the only door left
                    # took everything else on the account with it: a thermostat taken off the wall
                    # could not leave without the cameras. Switched off in the registry, it leaves
                    # every screen, routine and command, and the account keeps it until the maker's
                    # own app lets it go. Reported 7 October.
                    log.info("%s will not leave %s on its own (%s); switching it off instead", device_id, entries, e)
                    await hub.ha.send("config/device_registry/update", device_id=dev.hw, disabled_by="user")
                    kept_by = await _account_named(entries)
        else:
            await hub.ha.send("config/entity_registry/remove", entity_id=dev.id)
    except HTTPException:
        raise                  # already in the house's own words, and not about an account
    except Exception as e:
        log.warning("could not forget %s: %s", device_id, e)
        raise HTTPException(502, wording("api.cannotRemoveAlone", name=name, account=await _account_named(entries)))
    hub.log.add("home", dev.id, dev.room_id, "forgotten", source="user", detail={"name": name})
    return {"ok": True, "kept_by": kept_by} if kept_by else {"ok": True}


async def _account_named(entries: list[str]) -> str:
    """What brought a device, in the words the Accounts page uses for it.

    The refusal above has always said the true thing -- some integrations will not give a device up
    one at a time -- and then left somebody standing on a row with no idea which of their accounts
    was being talked about. "It goes when Ring does" is the same sentence with the one fact in it
    that makes it actionable. "the account that brought it" is the honest fallback when the engine
    will not say, and it is what the sentence said before."""
    generic = wording("api.accountFallback")
    if not entries: return generic
    try: rows = list(await hub.ha.send("config_entries/get"))
    except Exception: return generic
    names = [r.get("title") or r.get("domain") for r in rows
             if r.get("entry_id") in entries and r.get("domain") not in PLUMBING]
    return names[0] if len(names) == 1 else generic


@app.get("/things")
async def what_this_house_has():
    """Everything the hub knows about, grouped by what brought it. hub/things.py, design/forget/.

    Every word on this page is written there, including the words on the buttons and the question
    asked before the one act in this panel that cannot be undone. The panel draws what it is given
    and invents nothing, because which kinds may leave on their own is the one thing only the brain
    knows."""
    hub.ready()
    return await Things(hub).everything()


# ---------- the accounts the house has signed into ----------
PLUMBING = {"mqtt", "zwave_js", "matter"}   # the brain set these up itself: they are the engine, not somebody's account


@app.get("/accounts")
async def accounts():
    """Every service the house has signed into: how it stands, and how much of the house came in with it.

    What counts as an account is what brought something in or wants something from a person -- an entry with
    devices behind it, a sign-in waiting, or a complaint. That rule keeps the weather and the clock off a page
    about accounts without a list of names to maintain, and it keeps the driver layer's own plumbing off it too,
    which the brain added and no person ever signed into.

    Three states and no more, in the house's words rather than the engine's: it is signed in, it needs signing
    in, or it is not answering (docs/settings.md, Accounts).
    """
    hub.ready()
    try: rows = list(await hub.ha.send("config_entries/get"))
    except Exception as e: raise HTTPException(502, wording("api.couldNotReadAccounts", why=e))
    try: devices = list(await hub.ha.send("config/device_registry/list") or [])
    except Exception: devices = []
    waiting = {w["handler"]: w for w in hub.provision.sign_ins}
    stopped = {q["entry_id"]: q for q in hub.provision.problems}
    count: dict[str, int] = {}
    for d in devices:
        for e in d.get("config_entries") or []: count[e] = count.get(e, 0) + 1

    out = []
    for r in rows:
        entry, domain = r.get("entry_id"), r.get("domain")
        if domain in PLUMBING: continue
        flow = waiting.get(domain)
        things, bad = count.get(entry, 0), stopped.get(entry)
        if not things and not flow and not bad: continue
        out.append({"id": entry, "kind": await hub.add.name_of(domain), "name": r.get("title") or domain,
                    "state": "signin" if flow else "stopped" if bad else "on",
                    "why": (bad or {}).get("reason") or "", "flow": (flow or {}).get("flow_id"), "things": things})
    return {"accounts": sorted(out, key=lambda a: (a["state"] == "on", a["kind"].lower()))}


@app.delete("/accounts/{entry_id}")
async def remove_account(entry_id: str):
    """Sell the camera, or be done with the account: everything it brought goes with it.

    The engine owns the removal -- one call, and every device and entity that came in under this entry goes
    from its registries. The house then rebuilds off the registry the way it does after any other change, so
    the rooms lose those tiles on their own and nothing here has to hunt them down.
    """
    hub.ready()
    try: rows = list(await hub.ha.send("config_entries/get"))
    except Exception as e: raise HTTPException(502, wording("api.couldNotReadAccounts", why=e))
    row = next((r for r in rows if r.get("entry_id") == entry_id), None)
    if not row: raise HTTPException(404, wording("api.unknownAccount"))
    name = row.get("title") or row.get("domain")
    try:
        await asyncio.to_thread(hub.add._rest, "DELETE", f"/api/config/config_entries/entry/{entry_id}")
    except Exception as e:
        log.warning("could not remove account %s: %s", entry_id, e)
        raise HTTPException(502, wording("api.accountNotRemoved", name=name))
    hub.log.add("home", entry_id, None, "account removed", source="user", detail={"name": name, "integration": row.get("domain")})
    return {"ok": True}


# ---------- adding things ----------
@app.get("/discovered")
async def discovered():
    if hub.driver != "ready": return []
    return await hub.add.discovered()


@app.get("/catalog")
async def catalog():
    hub.ready()
    return await hub.add.catalog()


@app.post("/flows")
async def start_flow(body: dict):
    hub.ready()
    handler = body.get("handler")
    if not handler: raise HTTPException(400, wording("api.whatToAdd"))
    try: return await hub.add.start(handler)
    except Exception as e: raise HTTPException(502, str(e))


@app.get("/flows/{flow_id}")
async def get_flow(flow_id: str):
    hub.ready()
    try: return await hub.add.step(flow_id)
    except Exception as e: raise HTTPException(502, str(e))


@app.post("/flows/{flow_id}")
async def submit_flow(flow_id: str, body: dict | None = None):
    hub.ready()
    try: r = await hub.add.submit(flow_id, body or {})
    except Exception as e: raise HTTPException(502, str(e))
    if r.get("type") == "create_entry": hub.log.add("home", "device", None, r.get("entry_title") or r["kind"], source="user", detail={"added": r["handler"]})
    return r


@app.post("/credentials")
async def set_credentials(body: dict):
    """The key an account-based integration needs (OAuth client ID and secret); then its flow begins."""
    hub.ready()
    h, cid, sec = body.get("handler"), (body.get("client_id") or "").strip(), (body.get("client_secret") or "").strip()
    if not (h and cid and sec): raise HTTPException(400, wording("api.clientIdAndSecret"))
    hints = body.get("hints") if isinstance(body.get("hints"), dict) else None
    try: return await hub.add.set_credentials(h, cid, sec, hints)
    except Exception as e: raise HTTPException(502, str(e))


# ---------- adding Nest on a computer (design/nest/, A with B's button) ----------
def _nest_helper(request: Request) -> bool:
    return bool(getattr(request.state, "nest", None) and request.state.nest.get("helper"))


@app.get("/nest")
def nest_page():
    """The Nest steps are the panel's own page, at an address short enough to type on a computer."""
    if not (DIST / "index.html").exists(): raise HTTPException(404)
    return FileResponse(DIST / "index.html", headers={"Cache-Control": PANEL_FRESH})


@app.get("/nest/setup")
async def nest_setup(request: Request):
    hub.ready()
    return await hub.nest_setup.state(helper=_nest_helper(request))


@app.post("/nest/setup/open")
async def nest_setup_open(request: Request, body: dict | None = None):
    """A computer asks to do the Nest steps: with a helper's link from anywhere, or at home with the passcode, a phone
    that may change the house, or nothing at all in a house with no passcode. What it gets is a grant for this job."""
    body, who = body or {}, request.client.host if request.client else ""
    link = (body.get("link") or "").strip() or None
    if link:
        got = hub.nest_setup.open(link)
        if not got: raise HTTPException(403, wording("nest_setup.linkSpent"))
    else:
        if request.state.away: raise HTTPException(403, wording("nest_setup.notHere"))
        phone = hub.phones.identify(_phone_token(request)) if hub.lock.locked else None
        if hub.lock.locked and not signed_in_to_change(phone):
            if (wait := hub.lock.waiting(who)) > 0: raise HTTPException(429, wording("api.tooManyTries", n=int(wait) + 1))
            if not hub.lock.check(body.get("code"), who): raise HTTPException(401, "code")
        got = hub.nest_setup.open()
    token, grant = got
    r = JSONResponse({"helper": grant["helper"], "until": grant["until"]})
    https = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    r.set_cookie(NEST_COOKIE, token, max_age=int(grant["until"] - time.time()), httponly=True, samesite="lax", secure=https, path="/nest/setup")
    return r


@app.post("/nest/setup/said")
async def nest_setup_said(request: Request, body: dict):
    hub.ready()
    try: await hub.nest_setup.said(body.get("step") or "")
    except ValueError as e: raise HTTPException(400, str(e))
    return await hub.nest_setup.state(helper=_nest_helper(request))


@app.post("/nest/setup/key")
async def nest_setup_key(request: Request, body: dict):
    hub.ready()
    cid, sec = (body.get("client_id") or "").strip(), (body.get("client_secret") or "").strip()
    if not (cid and sec): raise HTTPException(400, wording("api.clientIdAndSecret"))
    hints = body.get("hints") if isinstance(body.get("hints"), dict) else None
    try: await hub.add.set_credentials("nest", cid, sec, hints)
    except Exception as e: raise HTTPException(502, str(e))
    return await hub.nest_setup.state(helper=_nest_helper(request))


@app.post("/nest/setup/answer")
async def nest_setup_answer(request: Request, body: dict | None = None):
    """An answer to the Nest conversation where it stands: the project IDs, or a topic pasted into Google's console."""
    hub.ready()
    st = await hub.nest_setup.state(helper=_nest_helper(request))
    step = st.get("flow")
    if not step or not step.get("flow_id") or step.get("type") != "form": raise HTTPException(409, wording("api.whatToAdd"))
    try: await hub.add.submit(step["flow_id"], (body or {}).get("data") or {})
    except Exception as e: raise HTTPException(502, str(e))
    return await hub.nest_setup.state(helper=_nest_helper(request))


@app.post("/nest/setup/helper")
async def nest_setup_helper(request: Request):
    """Ask someone to do it: a link that opens these steps and nothing else, once, for a day. On the house's web
    address when it has one, so the helper can be anywhere; otherwise at home only."""
    if _nest_helper(request) or getattr(request.state, "nest", None): raise HTTPException(403, wording("nest_setup.helperOnly"))
    token, until = hub.nest_setup.make_link()
    origin = hub.address.public_origin()
    return {"url": f"{origin or 'http://' + (os.environ.get('HUB_HOST') or 'hub.local')}/nest?h={token}", "until": until, "anywhere": bool(origin)}


@app.delete("/nest/setup/helper")
async def nest_setup_stop(request: Request):
    if getattr(request.state, "nest", None): raise HTTPException(403, wording("nest_setup.helperOnly"))
    hub.nest_setup.stop_helping()
    return {"ok": True, "text": wording("nest_setup.stopped")}


@app.delete("/flows/{flow_id}")
async def cancel_flow(flow_id: str):
    await hub.add.cancel(flow_id)
    return {"ok": True}


# ---------- a bridge on the cable ----------
# The state the panel draws (app/src/BridgeSheet.vue) and the two answers a person gives. Adopting is
# behind the code, which is what "nothing has been let in yet" on the wall means: until then the hub has
# only noticed a thing on its USB, and none of the house's keys have gone anywhere.
@app.get("/bridge")
def bridge_status(): return hub.bridge.status()


@app.get("/bridge/firmware/{name}")
def bridge_firmware(name: str):
    """The image a bridge was offered over the broker, fetched by the hash it was told. Anything else
    is a 404: this is not a file server, and yesterday's image is not on it."""
    body = hub.bridge.firmware.served(name)
    if body is None: raise HTTPException(404)
    return Response(body, media_type="application/octet-stream", headers={"Cache-Control": "no-store"})


@app.post("/bridge/adopt")
async def bridge_adopt():
    hub.ready()
    try: return await hub.bridge.adopt()
    except ValueError as e: raise HTTPException(409, str(e))


@app.post("/bridge/dismiss")
async def bridge_dismiss(): return await hub.bridge.dismiss()


@app.post("/bridge/wifi")
async def bridge_wifi(body: dict):
    """The house's Wi‑Fi, for bridges: asked once, on the wall, the first time a hub on a cable needs it."""
    hub.ready()
    try: return await hub.bridge.wifi(str(body.get("ssid") or ""), str(body.get("password") or ""))
    except ValueError as e: raise HTTPException(400, str(e))


# ---------- 3D printers: found on the Wi-Fi, let in at the printer, and followed (docs/printers.md) ----------
@app.get("/printers")
def printers_status(): return hub.printers.status()


@app.get("/power")
def power_now():
    """The sun, the house, the battery and the grid right now; null where the house has no such system."""
    return hub.power.now()


@app.get("/power/day")
async def power_day():
    """Today so far, for the pane: made and used since midnight, and the sun and the house through the day."""
    if not hub.power.exists() or not hub.ha: return None
    return await hub.power.day(hub.ha, hub.tz)


@app.post("/printers/look")
async def printers_look():
    """Ask again which printers are on the Wi-Fi, now: the Add door is open. Opening it is also when last
    time's answers are done with -- each was said in the row that asked, and the rows leave with the page."""
    hub.printers.clear_answers()
    await hub.printers.look()
    return hub.printers.status()


@app.post("/printers/{pid}/add")
async def printers_add(pid: str):
    """Ask a printer to let the house in. The answer comes on the printer's screen, so this returns at once
    and the panel follows `asking` on the stream."""
    try: hub.printers.ask(pid)
    except KeyError as e: raise HTTPException(404, str(e.args[0]) if e.args else str(e))
    return hub.printers.status()


@app.delete("/printers/{pid}/add")
async def printers_stop_asking(pid: str):
    """Stop asking: somebody walked to the wrong printer."""
    hub.printers.stop(pid)
    return hub.printers.status()


@app.post("/printers/{pid}/room")
async def printers_room(pid: str, body: dict):
    """Put a printer in a room, or in none (`room: null`). Chosen on its pane; never asked when it is added."""
    room = body.get("room")
    try: return hub.printers.set_room(pid, str(room) if room else None)
    except KeyError as e: raise HTTPException(404, str(e.args[0]) if e.args else str(e))
    except ValueError as e: raise HTTPException(400, str(e))


@app.delete("/printers/{pid}")
async def printers_forget(pid: str):
    try: await hub.printers.forget(pid)
    except KeyError as e: raise HTTPException(404, str(e.args[0]) if e.args else str(e))
    return hub.printers.status()


@app.post("/printers/{pid}/action")
async def printers_action(pid: str, body: dict):
    try: await hub.printers.act(pid, str(body.get("action") or ""), body.get("args") or {})
    except KeyError as e: raise HTTPException(404, str(e.args[0]) if e.args else str(e))
    except PermissionError as e: raise HTTPException(403, str(e))
    except (ConnectionError, RuntimeError, TimeoutError) as e: raise HTTPException(503, str(e) or wording("api.printerNoAnswer"))
    return hub.printers.view(pid)


def _printer_stream(pid: str, what: str, query: str = ""):
    """A printer's camera or thumbnail, passed through: the panel never holds a printer's token."""
    try: status, headers, resp = hub.printers.fetch(pid, what, query)
    except KeyError as e: raise HTTPException(404, str(e.args[0]) if e.args else str(e))
    except OSError: raise HTTPException(503, wording("api.printerNotAnswering"))
    if status != 200: resp.close(); raise HTTPException(502 if status >= 500 else 404, wording("api.printerSaidNo"))
    def chunks():
        try:
            while (b := resp.read(64 * 1024)): yield b
        finally: resp.close()
    ctype = next((v for k, v in headers.items() if k.lower() == "content-type"), "application/octet-stream")
    return StreamingResponse(chunks(), media_type=ctype, headers={"Cache-Control": "no-store"})


@app.get("/printers/{pid}/thumbnail")
def printers_thumbnail(pid: str): return _printer_stream(pid, "thumbnail")


@app.get("/printers/{pid}/camera")
def printers_camera(pid: str, still: bool = False):
    return _printer_stream(pid, "camera", "action=snapshot" if still else "action=stream")


# ---------- a light strip, knocking over Bluetooth ----------
# The state the panel draws and the answers a person gives. design/strip/Spine.dc.html is six beats
# and these are them. Adopting is behind the code for the same reason a bridge is: until somebody
# says yes the hub has only heard a thing advertising, and none of the house's keys have gone
# anywhere. Saying it is NOT yours is open, because refusing gives nothing away.
@app.get("/strip")
def strip_status(): return hub.strip.status()


@app.post("/strip/adopt")
async def strip_adopt(body: dict | None = None):
    """Yes, that one is mine.

    A strip at OUR door goes on to be asked for a press on the button, and needs no code at all.
    One at Matter's door still needs its setup code, which an advertisement does not carry and so is
    the one thing somebody has to hand over. docs/strip.md item 1a."""
    hub.ready()
    try: return await hub.strip.adopt(str((body or {}).get("code") or ""))
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/reach")
async def strip_reach():
    """It has no button anybody can reach. Drops to the rung below: the strip mints four counts and
    flashes them, and those become the proof instead (design/strip/ReachRhythm.dc.html)."""
    hub.ready()
    try: return await hub.strip.reach()
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/counted")
async def strip_counted(body: dict):
    """How many times the strip flashed, in four groups. The proof of possession on the rung below
    the press, read off the light rather than off a label (design/strip/ReachRhythm.dc.html)."""
    hub.ready()
    try: return await hub.strip.counted(str(body.get("rhythm") or ""))
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/looking")
async def strip_looking():
    """Somebody is standing on Add, waiting. Scan back to back for as long as they keep saying so.

    The one moment when a Bluetooth scan is free is the moment somebody asked for it, so this is
    where the looking happens and the background loop can be the quiet one (design/knock/Look.dc.html
    and hub/strip.py LOOK_HOLD). It lapses on its own: a wall that goes to rest simply stops saying
    it."""
    return await hub.strip.looking()


@app.post("/strip/tune")
async def strip_tune(body: dict):
    """Light a strip at the length it believes, with a cool tail on the last few, so somebody can
    move its end (design/strip/Nudge.dc.html). The afterwards half of the length question."""
    try: return await hub.strip.tune(str(body.get("id") or ""))
    except StripError as e: raise HTTPException(status_code=400, detail=str(e))


@app.post("/strip/tune/by")
async def strip_tune_by(body: dict):
    """Move the end by a few lights. Nothing is written down until /strip/tune/done."""
    try: return await hub.strip.tune_by(str(body.get("id") or ""), int(body.get("by") or 0))
    except StripError as e: raise HTTPException(status_code=400, detail=str(e))


@app.post("/strip/tune/done")
async def strip_tune_done(body: dict):
    """Put it back to being a light, keeping the new length unless asked not to."""
    try: return await hub.strip.tune_done(str(body.get("id") or ""), bool(body.get("keep", True)))
    except StripError as e: raise HTTPException(status_code=400, detail=str(e))


@app.post("/strip/dismiss")
async def strip_dismiss(): return await hub.strip.dismiss()


@app.post("/strip/wifi")
async def strip_wifi(body: dict):
    hub.ready()
    try: return await hub.strip.wifi(str(body.get("ssid") or ""), str(body.get("password") or ""))
    except StripError as e: raise HTTPException(400, str(e))


@app.post("/strip/saw")
async def strip_saw(body: dict):
    """What the household can see on the strip: red, green, blue, stripes, or nothing at all."""
    hub.ready()
    try: return await hub.strip.saw(str(body.get("saw") or ""))
    except StripError as e: raise HTTPException(400, str(e))


@app.post("/strip/ends")
async def strip_ends():
    """That's the whole of it. The strip latches where the fill had got to when it hears this."""
    hub.ready()
    try: return await hub.strip.ends()
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/again")
async def strip_again():
    hub.ready()
    try: return await hub.strip.again()
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/room")
async def strip_room(body: dict):
    hub.ready()
    try: return await hub.strip.put(str(body.get("room") or ""))
    except StripError as e: raise HTTPException(400, str(e))
    except DoorError as e: raise HTTPException(e.status, e.words)


@app.post("/strip/door")
async def strip_door(body: dict):
    """A garage door's name and room, the beat after the press (design/garage-door-setup/)."""
    hub.ready()
    try: return await hub.strip.door(str(body.get("name") or ""), str(body.get("room") or ""))
    except StripError as e: raise HTTPException(400, str(e))


@app.post("/strip/nobeam")
async def strip_nobeam():
    """There is nothing across a garage door's doorway to turn it back (design/garage-door-setup/)."""
    hub.ready()
    try: return await hub.strip.no_beam()
    except StripError as e: raise HTTPException(400, str(e))


@app.post("/strip/open")
async def strip_open():
    """Open a garage door from the house, once, at the end of setting it up. Tapped, never sent unasked."""
    hub.ready()
    try: return await hub.strip.open_here()
    except StripError as e: raise HTTPException(400, str(e))


@app.post("/strip/done")
async def strip_done(): return await hub.strip.done()


# Afterwards. Both setup answers go stale -- a strip gets cut down, extended, or replaced by a
# different make -- and asking again is the same conversation restarted at the question that went
# wrong. design/strip/Later.dc.html. Reading the list is open, like every other read; asking a strip
# to light itself up in somebody's room is a change, and is gated.
@app.get("/strip/list")
async def strip_list(): return {"strips": await hub.strip.each()}


@app.post("/strip/revisit")
async def strip_revisit(body: dict):
    hub.ready()
    try: return await hub.strip.revisit(str(body.get("id") or ""), str(body.get("what") or ""), int(body.get("run") or 1))
    except StripError as e: raise HTTPException(409, str(e))


# A CONTROLLER WITH TWO SOCKETS (design/controller-panel/, "runs": C). After the first strip is measured,
# one question with the strips as the picture: part of this light, or a light of its own. A strip plugged
# in months later is a line in the band, and the tap asks the same question. And afterwards, the second
# strip's line behind the strip's row joins or splits them (ChangeLaterC.dc.html).
@app.post("/strip/second")
async def strip_second(body: dict):
    hub.ready()
    try: return await hub.strip.second(str(body.get("as") or ""))
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/second/later")
async def strip_second_later(body: dict):
    hub.ready()
    try: return await hub.strip.second_later(str(body.get("id") or ""))
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/split")
async def strip_split(body: dict):
    hub.ready()
    try: return await hub.strip.split(str(body.get("id") or ""), str(body.get("room") or ""))
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/join")
async def strip_join(body: dict):
    hub.ready()
    try: return await hub.strip.join(str(body.get("id") or ""))
    except StripError as e: raise HTTPException(409, str(e))


# The last beats for a light that is outside (design/roofline/): more of the Roofline, or a light of its
# own; and, for the roofline itself, its evenings, asked once.
@app.post("/strip/roofline")
async def strip_roofline(body: dict):
    hub.ready()
    try: return await hub.strip.more_of_the_roofline(bool(body.get("more")), str(body.get("place") or ""))
    except StripError as e: raise HTTPException(409, str(e))


@app.post("/strip/evenings")
async def strip_evenings(body: dict):
    hub.ready()
    try: return await hub.strip.evenings(str(body.get("mode") or ""))
    except StripError as e: raise HTTPException(409, str(e))


# ---------- the roofline: one light outside, its evenings, its holidays and the way round ----------
# hub/roofline.py. Reading is open like every other read; everything that lights the roof is a change.
@app.get("/roofline")
def roofline_status(): return hub.roofline.status()


def _roofline(fn):
    """Run one of the roofline's verbs, turning its plain-words refusals into a 409 the panel can show."""
    hub.ready()
    try: out = fn()
    except ValueError as e: raise HTTPException(409, str(e))
    hub._broadcast(json.dumps({"type": "roofline", "roofline": hub.roofline.status()}))
    return out


@app.post("/roofline/evenings")
async def roofline_evenings(body: dict):
    return _roofline(lambda: hub.roofline.set_evenings(str(body.get("mode") or ""), body.get("until")))


@app.post("/roofline/still")
async def roofline_still(body: dict):
    out = _roofline(lambda: hub.roofline.hold_still(bool(body.get("still"))))
    await hub.roofline.send_looks()
    return out


@app.post("/roofline/place")
async def roofline_place(body: dict):
    return _roofline(lambda: hub.roofline.rename(str(body.get("chip") or ""), str(body.get("place") or "")))


async def _yard(coro):
    """The yard flow's verbs light the roof as they go, so they are awaited, and refused in words."""
    hub.ready()
    try: out = await coro
    except ValueError as e: raise HTTPException(409, str(e))
    hub._broadcast(json.dumps({"type": "roofline", "roofline": hub.roofline.status()}))
    return out


@app.post("/roofline/yard")
async def roofline_yard(): return await _yard(hub.roofline.yard_begin())


@app.post("/roofline/yard/tap")
async def roofline_yard_tap(body: dict):
    return await _yard(hub.roofline.yard_tap(str(body.get("chip") or ""), int(body.get("run") or 1)))


@app.post("/roofline/yard/again")
async def roofline_yard_again(): return await _yard(hub.roofline.yard_again())


@app.post("/roofline/yard/done")
async def roofline_yard_done(): return await _yard(hub.roofline.yard_done())


@app.post("/roofline/yard/keep")
async def roofline_yard_keep():
    out = _roofline(hub.roofline.yard_keep)
    await hub.roofline.send_looks(force=True)
    return out


@app.post("/roofline/yard/leave")
async def roofline_yard_leave():
    out = _roofline(hub.roofline.yard_leave)
    await hub.roofline.send_looks(force=True)
    return out


@app.post("/roofline/look/keep")
async def roofline_look_keep():
    out = _roofline(hub.roofline.keep_draft)
    await hub.roofline.send_looks()
    return out


@app.post("/roofline/look/drop")
async def roofline_look_drop():
    out = _roofline(hub.roofline.drop_draft)
    await hub.roofline.send_looks()
    return out


@app.post("/roofline/early")
async def roofline_early(body: dict):
    """Start the coming occasion now (design/roofline-early/, A)."""
    out = _roofline(lambda: hub.roofline.start_early(body.get("occasion") or None))
    await hub.roofline.send_looks()
    return out


@app.post("/roofline/dates")
async def roofline_dates():
    """Back to the dates: an early start, or an occasion ended early, undone."""
    out = _roofline(hub.roofline.back_to_dates)
    await hub.roofline.send_looks()
    return out


@app.post("/roofline/colors")
async def roofline_colors(body: dict):
    """The roof's colors, tapped on its pane (design/roofline-early/, B's row)."""
    out = _roofline(lambda: hub.roofline.set_colors(list(body.get("colors") or [])))
    await hub.roofline.send_looks()
    return out


@app.post("/roofline/look/forget")
async def roofline_look_forget(body: dict):
    out = _roofline(lambda: hub.roofline.forget_look(str(body.get("occasion") or "")))
    await hub.roofline.send_looks()
    return out


# ---------- a door sensor of our own ----------
# design/door-sensor/, B: found nearby, one press on its button, which door, then the door seen open and
# shut. Adding one is not behind the code, as a strip is not: until its button is pressed nothing of the
# house's has gone anywhere, and the press is the proof. Taking one off the house is (hub/lock.py).
@app.get("/door-sensor")
def door_sensor_status():
    hub.door_sensor.forget_stale()
    return hub.door_sensor.status()


def _door_sensor(do):
    try: return do()
    except ValueError as e: raise HTTPException(409, str(e))


@app.post("/door-sensor/begin")
def door_sensor_begin():
    """Set up was tapped. The page now asks for the press on the sensor."""
    return _door_sensor(hub.door_sensor.begin)


@app.post("/door-sensor/which")
async def door_sensor_which(body: dict):
    """Which door it is for, and the room that door is in."""
    try: return await hub.door_sensor.which(str(body.get("door") or ""), str(body.get("room") or ""))
    except ValueError as e: raise HTTPException(409, str(e))


@app.post("/door-sensor/later")
def door_sensor_later():
    """Finish later: it keeps its place in the room and says it is not on a door yet."""
    return _door_sensor(hub.door_sensor.later)


@app.post("/door-sensor/dismiss")
def door_sensor_dismiss(): return hub.door_sensor.dismiss()


@app.post("/door-sensor/{sensor_id}/revisit")
def door_sensor_revisit(sensor_id: str):
    """A sensor that is not on a door yet was tapped: back to the step it stopped at."""
    return _door_sensor(lambda: hub.door_sensor.revisit(sensor_id))


@app.delete("/door-sensor/{sensor_id}")
async def door_sensor_forget(sensor_id: str):
    try: return await hub.door_sensor.forget(sensor_id)
    except ValueError as e: raise HTTPException(404, str(e))


@app.delete("/strip/{strip_id}")
async def strip_forget(strip_id: str):
    """Done with a light strip: it goes from the house, and is told to forget the house with it.

    The one way out a strip has had is a ten second hold on a button that is very often taped behind
    a television -- and a household that cannot reach it to set the strip up cannot reach it to let
    the strip go either. This is that hold, asked over the broker by a hub the strip is already
    holding the credentials of.

    `heard` says whether the strip was there to be told. False is not a failure: the house lets go
    of a thing that is already in a box either way, and what the panel owes somebody then is the one
    fact that is left -- the strip itself still believes it is ours, and its button is the only
    thing that can settle that now.
    """
    hub.ready()
    try: return await hub.strip.forget(strip_id)
    except StripError as e: raise HTTPException(409, str(e))


# ---------------------------------------------------------------- the network the house runs on
#
# docs/network.md. Three verbs and one of them is a read. Reading is open: a household should be able
# to see what its own hub is connected to without typing a code, and a scan finds only what any phone
# in the room already sees. Changing anything is gated in lock.py, like every other change.


@app.get("/network")
def network_state(request: Request):
    """What the hub is on, and what the bridges are on. Two different questions on most hubs."""
    wifi = hub.bridge.wifi_for_pucks()
    return {**hub.net.state(own_screen=request.state.screen),
            "bridges": {"ssid": wifi["ssid"], "checked": wifi["checked"], "known": wifi["known"],
                        "count": sum(1 for p in hub.bridge.pucks.values() if p.get("online"))},
            # Two different journeys, and they must not share a key: `moving` is this hub changing
            # network (the host is watching it), `bridges_moving` is the pucks doing the same.
            "bridges_moving": hub.bridge.move_status()}


@app.get("/network/setup.svg")
def network_setup_qr(request: Request):
    """The hub's own Wi-Fi as a code for a phone's camera, on the screen plugged into the hub (design/screen-wifi/, C).

    Built here from what the host wrote, like the bridge's pairing code, and only for that screen: anywhere else
    it would be the label's password handed to whoever asked."""
    code = hub.net.setup_code() if request.state.screen else None
    if not code: raise HTTPException(404, "the hub's own Wi-Fi is not up")
    return Response(content=qr_svg_bytes(code), media_type="image/svg+xml", headers={"Cache-Control": "no-store"})


@app.post("/network/scan")
async def network_scan():
    """What is in the air around the hub. Finds nothing a phone in the same room could not."""
    return await hub.net.scan()


@app.post("/network/bridges")
async def network_bridges(body: dict):
    """Move every bridge onto another Wi‑Fi. The hub stays where it is."""
    hub.ready()
    try: return await hub.bridge.move(str(body.get("ssid") or ""), str(body.get("password") or ""))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/network/hub")
async def network_hub(body: dict, request: Request):
    """Move the hub itself, and take the bridges with it.

    THE BRIDGES ARE TOLD FIRST, and the order is the whole design. Each one keeps the network it is
    on as a spare, so whichever of them arrives second finds the other already there -- and if this
    hub never arrives at all, the host puts it back and nothing has moved anywhere it cannot be
    reached. Doing it the other way round would mean the hub changing networks and only then
    discovering it can no longer tell anybody.
    """
    # From the setup Wi-Fi, or the screen on a hub with no network, the house may not have started yet -- it
    # may have nothing to start with -- and the one thing being asked is which Wi-Fi to use, which needs nothing from it.
    if not (request.state.setup or request.state.screen): hub.ready()
    if request.state.away:
        # The one refusal this design makes that restarting does not. A restart away from home is
        # caught by a watchdog on the machine; a wrong network away from home can be right and still
        # leave nobody in the building able to confirm it.
        raise HTTPException(403, wording("api.networkInHouse"))
    ssid, password = str(body.get("ssid") or ""), str(body.get("password") or "")
    try:
        if hub.driver == "ready" and sum(1 for p in hub.bridge.pucks.values() if p.get("online")):
            await hub.bridge.move(ssid, password)
        return hub.net.join(ssid, password)
    except ValueError as e: raise HTTPException(400, str(e))


# ---------------------------------------------------------------- the drive beside a hub on a USB stick
#
# design/move-to-drive/. Looking is open; moving erases a drive, so it is a change to the house (lock.py), and
# it is never done from away, where nobody can see which computer it is.


@app.get("/drive")
def drive_state():
    return hub.drive.state()


@app.post("/drive/move")
def drive_move(body: dict, request: Request):
    if request.state.away:
        raise HTTPException(403, wording("api.driveInHouse"))
    try: return hub.drive.move(str(body.get("name") or ""), str(body.get("serial") or ""))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/drive/keep")
def drive_keep():
    return hub.drive.keep()


@app.post("/drive/seen")
def drive_seen():
    return hub.drive.seen()


@app.post("/network/done")
async def network_done():
    """The person has read how it went. Nothing vanishes under a tap until it has been."""
    return await hub.bridge.clear_move()


@app.get("/bridge/list")
def bridge_list():
    """Every bridge the hub set up, so This hub has somewhere to look at one that is FINE.

    Separate from GET /bridge, which is the setting-up machine the sheet draws and is polled hard
    while a job runs. This is a standing list, read when somebody opens the page."""
    return {"bridges": hub.bridge.each()}


@app.get("/bridge/reach")
async def bridge_reach():
    """Which wall switches are reaching the hub, and how far each one's messages travel (design/switch-reach/, B)."""
    return await hub.switch_reach.status()


@app.post("/bridge/reach/check")
async def bridge_reach_check(body: dict | None = None):
    """Ask every switch, or one, whether it is there. A question that changes no light, so it is open
    like any other route that drives the house."""
    hub.ready()
    try: return await hub.switch_reach.check(str((body or {}).get("switch") or "") or None)
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/bridge/reach/links")
async def bridge_reach_links():
    """Ask the switches which of the others each one hears (design/switch-links/, B). It writes a timed
    setting to every switch and takes minutes; GET /bridge/reach says how far it has got under `linking`."""
    hub.ready()
    try: return await hub.switch_reach.links()
    except ValueError as e: raise HTTPException(400, str(e))


def _switches(body: dict) -> list[str]:
    got = [str(a).lower() for a in (body or {}).get("switches") or []]
    if not got or any(len(a) != 4 or any(c not in "0123456789abcdef" for c in a) for a in got):
        raise HTTPException(400, wording("api.unknownSwitch"))
    return got


@app.post("/bridge/reach/remove")
async def bridge_reach_remove(body: dict):
    """Take switches that are not reaching the hub out of the house (design/switch-remove/, B). Behind the
    passcode, like removing any device."""
    hub.ready()
    try: return await hub.switch_reach.remove(_switches(body))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/bridge/reach/restore")
async def bridge_reach_restore(body: dict):
    """Put back switches that were just taken out."""
    hub.ready()
    try: return await hub.switch_reach.restore(_switches(body))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/bridge/light")
async def bridge_light(body: dict):
    """A bridge's own light: on or off, how bright, and whether it lifts when somebody passes.

    Open, like every other route that drives the house rather than changing it -- turning a
    nightlight down is a tap, not a setting, and the lock's own line is that driving never asks for
    the code (hub/lock.py)."""
    hub.ready()
    level = body.get("level")
    if level is not None:
        try: level = int(level)
        except (TypeError, ValueError): raise HTTPException(400, wording("api.brightnessRange"))
    try:
        return {"bridges": await hub.bridge.light(
            str(body.get("chip") or ""),
            night=None if body.get("night") is None else bool(body["night"]),
            level=level,
            lift=None if body.get("lift") is None else bool(body["lift"]))}
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/bridge/forget")
async def bridge_forget(body: dict):
    """Take a bridge off the house: the last thing offered about one that is never coming back.

    Offered from the *Needs a look* line rather than from anywhere somebody browses, because this is
    not a thing to go and find -- it is the answer to a question the house asked first."""
    hub.ready()
    try: return await hub.bridge.forget(str(body.get("chip") or ""))
    except ValueError as e: raise HTTPException(404, str(e))


@app.post("/bridge/placed")
async def bridge_placed(body: dict | None = None):
    """"Leave it here", and with it the answer to "leave its light on?" if the sheet asked.

    The body is optional on purpose: a panel that does not ask the question still places a bridge,
    and a bridge placed without an answer is simply a bridge with no nightlight."""
    body = body or {}
    night, level = body.get("night"), body.get("level")
    if level is not None:
        try: level = int(level)
        except (TypeError, ValueError): raise HTTPException(400, wording("api.brightnessRange"))
        if not 0 <= level <= 255: raise HTTPException(400, wording("api.brightnessRange"))
    try: return await hub.bridge.placed(night=None if night is None else bool(night), level=level)
    except ValueError as e: raise HTTPException(409, str(e))


@app.post("/bridge/switches")
async def bridge_switch(body: dict):
    """Let a switch in, with the code from its back or without it.

    `code` is the whole 32-hex QR: sixteen bytes of Device UUID then sixteen of the secret it must
    prove it holds. `uuid` alone is the codeless route, for a switch already screwed to a wall with
    its code facing the plasterboard -- the mesh never required the secret, and every switch on this
    house's network was claimed without one. What the code buys is knowing WHICH switch, which is
    why a codeless add should follow a blink somebody watched."""
    hub.ready()
    code = str(body.get("code") or "").strip().lower()
    uuid = str(body.get("uuid") or "").strip().lower()
    oob = None
    if code:
        if len(code) != 64 or any(c not in "0123456789abcdef" for c in code):
            raise HTTPException(400, wording("api.notASwitchCode"))
        uuid, oob = code[:32], code[32:]
    if len(uuid) != 32 or any(c not in "0123456789abcdef" for c in uuid):
        raise HTTPException(400, wording("api.noSwitchNamed"))
    try:
        return await hub.wallswitch.let_in(uuid, oob)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/bridge/adding")
async def bridge_adding():
    """Which part of adding a wall switch the house is on, for the screen that is waiting on it."""
    hub.ready()
    a = hub.wallswitch.adding
    return {"at": a["at"], "switch": a["switch"]} if a else {"at": None, "switch": None}


def _switch_addr(addr: str) -> str:
    a = addr.strip().lower()
    if len(a) != 4 or any(c not in "0123456789abcdef" for c in a): raise HTTPException(400, wording("api.noSwitchNamed"))
    return a


@app.get("/bridge/switches/{addr}")
async def bridge_switch_setup(addr: str):
    """What the house knows about one wall switch: has a light, dims, its partner, walking in."""
    hub.ready()
    a = _switch_addr(addr)
    dev = await hub.wallswitch.device_of(a)
    return {**hub.wallswitch.summary(a), "device_id": dev.id if dev else None, "name": dev.name if dev else None}


@app.get("/devices/{device_id}/switch")
async def device_wall_switch(device_id: str):
    """The wall switch behind a light, if there is one: how it is set up, for the light's own screen."""
    hub.ready()
    a = await hub.wallswitch.of_device(device_id)
    if not a: raise HTTPException(404, wording("api.noWallSwitch"))
    dev = await hub.wallswitch.device_of(a)
    return {**hub.wallswitch.summary(a), "device_id": device_id, "name": dev.name if dev else None,
            "switches": await hub.wallswitch.switches(a)}


@app.post("/bridge/switches/{addr}/{step}")
async def bridge_switch_step(addr: str, step: str, body: dict | None = None):
    """One step of setting a switch up on the light itself (design/switch-setup/, C)."""
    hub.ready()
    a, body = _switch_addr(addr), body or {}
    ws = hub.wallswitch
    try:
        if step == "finish": return await ws.finish(a)
        if step == "show": return await ws.show(a, str(body.get("what") or ""))
        if step == "light": return await ws.has_light(a, bool(body.get("light")))
        if step == "dims": return await ws.dims(a, bool(body.get("dims")), None if body.get("found") is None else bool(body["found"]),
                                                  alone=bool(body.get("alone")))
        if step == "listen": return await ws.listen(a)
        if step == "pair": return await ws.pair(a, _switch_addr(str(body.get("with") or "")))
        if step == "unpair": return await ws.unpair(a)
        if step == "walkin": return await ws.walkin(a, str(body.get("mode") or ""), room=body.get("room") or None, name=body.get("name") or None)
        if step == "name": return await ws.name(a, str(body.get("name") or ""))
    except ValueError as e:
        raise HTTPException(409, str(e))
    raise HTTPException(404, wording("api.unknownStep"))


@app.get("/bridge/nearby")
async def bridge_nearby():
    """What the bridge can hear that is not on the house yet, and what is nearby but spoken for."""
    hub.ready()
    try: return await hub.bridge.nearby()
    except ValueError as e: raise HTTPException(409, str(e))


@app.post("/bridge/blink")
async def bridge_blink(body: dict):
    """Make one waiting switch announce itself. Without a code this is the only thing that can tell
    the switch somebody touched from any other unclaimed one in radio range."""
    hub.ready()
    uuid = str(body.get("uuid") or "").strip().lower()
    if len(uuid) != 32:
        raise HTTPException(400, wording("api.noSwitchNamed"))
    try: return await hub.bridge.blink(uuid, int(body.get("seconds") or 5))
    except ValueError as e: raise HTTPException(409, str(e))


@app.get("/bridge/links")
def bridge_links():
    """Two switches wired to one light. The hub carries the press from the companion to the load."""
    hub.ready()
    return hub.relay.as_data()


@app.post("/bridge/links")
def bridge_link_add(body: dict):
    hub.ready()
    try:
        return hub.relay.add(body.get("from") or {}, body.get("to") or {},
                             str(body.get("name") or ""), bool(body.get("enabled", True)),
                             str(body.get("on") or "press"))
    except (KeyError, TypeError, ValueError) as e:
        raise HTTPException(400, str(e))


@app.delete("/bridge/links/{link_id}")
def bridge_link_remove(link_id: str):
    hub.ready()
    if not hub.relay.remove(link_id):
        raise HTTPException(404, wording("api.noSuchLink"))
    return {"ok": True}


# ---------- pairing radio devices ----------
# ---------- sharing the house outward (docs/matter.md) ----------
@app.get("/share")
def get_share():
    """What this house shares with Apple Home, Google Home and Alexa, and what it could."""
    return hub.share.state()


@app.post("/share")
def set_share(body: dict):
    """{"on": true, "kinds": ["light", "switch"], "locks": false}. Turning sharing on is a change to
    the house, so it needs the code, like letting a phone in."""
    if not hub.share.ready(): raise HTTPException(409, wording("api.noSharingKey"))
    return hub.share.set(on=body.get("on"), kinds=body.get("kinds"), locks=body.get("locks"))


@app.post("/share/window")
def open_share_window():
    """Let one more app in, for five minutes. Letting an ecosystem into the house is the same kind of
    change as letting a phone in, so it needs the code and it shuts itself."""
    if not hub.share.ready(): raise HTTPException(409, wording("api.noSharingKey"))
    if not hub.share.settings.get("on"): raise HTTPException(409, wording("api.nothingShared"))
    # A door needs something behind it. Without a bridge running there is nothing to open, and the
    # cheerful answer this used to give was the worst kind of wrong on the one page about where a
    # household's devices go: it said the door was open for five minutes and nothing had happened.
    if not hub.share.running(): raise HTTPException(409, wording("api.sharingNotRunning"))
    return hub.share.ask_window()


@app.get("/share/qr.svg")
def share_qr():
    """The bridge's own pairing code as a QR, for a phone's camera to read off the wall.

    Its own route rather than /qr.svg with the payload passed in: that one takes an http address and
    checks it is one, and a Matter payload is `MT:...`. Widening the general route to carry any text
    would make it a way to put an arbitrary QR on somebody's wall panel."""
    qr = (hub.share_status or {}).get("qr")
    if not qr: raise HTTPException(404, "the bridge is not waiting to be scanned")
    return Response(content=qr_svg_bytes(qr), media_type="image/svg+xml", headers={"Cache-Control": "no-store"})


@app.post("/devices/{device_id}/share")
def set_device_share(device_id: str, body: dict):
    """{"shared": false} — keep this one thing out of the other apps, or put it back.

    On the device's own pane rather than in a list on the Share page, the way docs/kinds.md puts
    *Show this as* there: a person decides this standing in front of the lamp, and thirty-two rows of
    lamps is the list that page exists to avoid drawing."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    if not hub.share.shareable(dev): raise HTTPException(409, wording("api.notShareable"))
    return hub.share.set_device(dev, bool(body.get("shared")))


@app.get("/share/bridge/devices")
def share_devices():
    """The list the bridge publishes, and the whole of the decision: the bridge filters nothing.

    The house comes with it. A Matter node needs a unique id of its own that survives restarts, and
    the hub's own id is the right one: it is random, it says nothing about the house, and it rides
    the backup -- so a restored hub is the same bridge to Apple Home rather than a new one."""
    return {"home": {"name": hub.settings.get("home_name") or wording("api.houseNameFallback"), "id": hub.settings.hub_id()},
            "window": hub.share.window(),
            "devices": hub.share.devices()}


@app.post("/share/bridge/status")
def share_status(body: dict):
    """The bridge saying what it is: its pairing codes while it waits, and who holds it once commissioned."""
    said = {k: body.get(k) for k in ("running", "commissioned", "fabrics", "manual", "qr", "error")}
    was = {k: v for k, v in (hub.share_status or {}).items() if k != "at"}
    hub.share_status = {**said, "at": time.time()}   # when it said so, so `Share.bridge()` can tell living from remembered
    # Only news is broadcast. The bridge re-checks the house on every share broadcast and reports after
    # each check, so announcing an unchanged report was a loop: 2 October to 7 October 2026 it ran about
    # a hundred times a second, and every open panel refetched /share with it.
    if said != was:
        hub._broadcast(json.dumps({"type": "share", "share": hub.share.state()}))
    return {"ok": True}


@app.post("/share/bridge/act/{device_id}/{action}")
async def share_act(device_id: str, action: str, data: dict | None = None):
    """A command that arrived through somebody else's assistant. It goes the same way a tap does --
    hub.act(), so the driver's own service is still chosen by `capability` and docs/kinds.md's trap
    stays shut -- and it is logged as `matter`, so *Recent* can say a voice did it and which one."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    # The gate again, at the moment of acting, and through the one predicate that knows every way a
    # thing can be kept home: the kind, the lock switch, and the owner leaving this one lamp out. A
    # household that changes its mind must not be obeyed on the strength of a list Apple Home fetched
    # an hour ago and an endpoint it is still holding.
    if not hub.share.may_act(dev): raise HTTPException(403, "not shared")
    try: await hub.act(dev, action, data, source="matter")
    except ValueError as e: raise HTTPException(400, str(e))
    return {"ok": True}


@app.get("/pair")
def pair_status(): return hub.pair.status()


@app.post("/pair")
async def pair_start(body: dict):
    hub.ready()
    try: return await hub.pair.start(body.get("kind") or "", body.get("code"), bool(body.get("shared")))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/pair/pin")
async def pair_pin(body: dict):
    hub.ready()
    try: return await hub.pair.pin(str(body.get("pin") or "").strip())
    except ValueError as e: raise HTTPException(400, str(e))
    except Exception as e:
        log.warning("the radio refused a code: %s", e)
        raise HTTPException(502, wording("api.radioRefusedCode"))


@app.post("/pair/free")
async def pair_free():
    """Listen for a switch that was set up with another hub, and tell it to let go (design/other-switch/)."""
    hub.ready()
    return await hub.pair.free()


@app.delete("/pair")
async def pair_stop(): return await hub.pair.stop()


# ---------- location ----------
def _get_json(url, headers=None):
    r = urllib.request.Request(url, headers={"User-Agent": "home-hub/0.1", **(headers or {})})
    with urllib.request.urlopen(r, timeout=12) as resp: return json.loads(resp.read())


def _place_name(parts): return ", ".join(p for p in parts if p)


@app.post("/location")
async def set_location(place: dict):
    if not all(k in place for k in ("lat", "lon")): raise HTTPException(400, wording("api.latLonRequired"))
    place = {"name": place.get("name") or wording("api.placeNameFallback"), "lat": float(place["lat"]), "lon": float(place["lon"]), "tz": place.get("tz")}
    if not (-90 <= place["lat"] <= 90 and -180 <= place["lon"] <= 180): raise HTTPException(400, wording("api.notOnEarth"))
    weather = await hub.set_location(place)
    hub.log.add("home", "location", None, place["name"], source="user", detail={"lat": place["lat"], "lon": place["lon"]})
    return {"ok": True, "weather": weather}


@app.post("/language")
def set_language(body: dict):
    """The house's language, changed from This hub. Behind the code, like every other change."""
    try: return {"language": hub.set_language(str(body.get("language") or ""))}
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/look")
def set_look(look: dict):
    """The house's own look. Unknown keys are ignored rather than refused, so a
    screen running an older panel can still save the settings it does know."""
    if not isinstance(look, dict) or not any(k in LOOK for k in look):
        raise HTTPException(400, wording("api.lookNothingToSet", keys=", ".join(LOOK)))
    return hub.set_look(look)


@app.get("/geo/search")
async def geo_search(q: str):
    """Towns matching a name, from Open-Meteo's free geocoder."""
    try: r = await asyncio.to_thread(_get_json, f"https://geocoding-api.open-meteo.com/v1/search?name={urllib.parse.quote(q)}&count=6&language={urllib.parse.quote(hub.language.split('-')[0])}&format=json")
    except Exception as e: raise HTTPException(502, wording("api.placeSearchFailed", why=e))
    return [{"name": _place_name([x.get("name"), x.get("admin1"), None if x.get("country_code") == "US" else x.get("country")]),
             "lat": x["latitude"], "lon": x["longitude"], "tz": x.get("timezone")} for x in r.get("results", [])]


@app.get("/geo/auto")
async def geo_auto():
    """Roughly where the hub is, from its public address. City-level, which is all the sky needs."""
    try:
        d = await asyncio.to_thread(_get_json, "https://ipwho.is/")
        if not d.get("success"): raise RuntimeError(d.get("message", wording("api.locateNoAnswer")))
        return {"name": _place_name([d.get("city"), d.get("region_code") or d.get("region"), None if d.get("country_code") == "US" else d.get("country")]),
                "lat": d["latitude"], "lon": d["longitude"], "tz": (d.get("timezone") or {}).get("id")}
    except Exception as e:
        raise HTTPException(502, wording("api.locateFailed", why=e))


@app.get("/geo/reverse")
async def geo_reverse(lat: float, lon: float):
    """A name for a point, so a device location or typed coordinates read as a town."""
    try:
        d = await asyncio.to_thread(_get_json, f"https://nominatim.openstreetmap.org/reverse?lat={lat}&lon={lon}&format=jsonv2&zoom=10")
        a = d.get("address", {})
        town = a.get("city") or a.get("town") or a.get("village") or a.get("municipality") or a.get("county")
        name = _place_name([town, a.get("state"), None if a.get("country_code") == "us" else a.get("country")]) or f"{lat:.3f}, {lon:.3f}"
    except Exception:
        name = f"{lat:.3f}, {lon:.3f}"
    return {"name": name, "lat": lat, "lon": lon}


# ---------- events, images, actions ----------
@app.get("/events")
def get_events(limit: int = 100, subject: str | None = None): return hub.log.recent(limit, subject)


# ---------- what happened ----------
# The catch-up is the household's own house and needs no code, the same way the network page does not:
# a family should be able to read their own situation without typing anything. Who changed what is the
# one exception, and lock.needs_code() is where that is said.
@app.get("/happened")
def get_happened(): return hub.happened.page()


@app.get("/happened/changes")
def get_changes(limit: int = 200): return hub.changes.page(limit)


@app.get("/devices/{device_id}/image")
async def device_image(device_id: str, request: Request):
    """Latest still from a camera. The app polls this; the brain never stores frames.

    HA is asked every time -- there is no cache here -- but the answer is dated: `X-Frame-Age` is how
    many seconds these exact bytes have been what HA hands back, which is the only honest thing anyone
    can say about how old the picture is (see camera.Frames). Seconds rather than a clock reading,
    because a wall panel's clock is not the hub's. A panel that already holds the frame sends its ETag
    back and gets a 304 with a fresh age, so a camera that has not moved all night costs a header.
    """
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    if dev.capability == "camera": path = f"/api/camera_proxy/{dev.id}"
    elif dev.capability == "media" and dev.attrs.get("entity_picture"): path = dev.attrs["entity_picture"]
    else: raise HTTPException(404, "no image for this device")
    url, token = hub.ha.url, hub.ha.token
    def fetch():
        # Artwork can be an absolute URL (Cast apps hand out their own); HA-relative paths need the token.
        full = path if path.startswith("http") else f"{url}{path}"
        headers = {} if path.startswith("http") else {"Authorization": f"Bearer {token}"}
        r = urllib.request.Request(full, headers=headers)
        with urllib.request.urlopen(r, timeout=15) as resp: return resp.read(), resp.headers.get("Content-Type", "image/jpeg")
    try:
        data, ctype = await asyncio.to_thread(fetch)
    except Exception as e:
        raise HTTPException(502, f"image unavailable: {e}")
    tag, age = hub.frames.stamp(device_id, data)
    headers = {"Cache-Control": "no-store", "ETag": f'"{tag}"', "X-Frame-Age": str(age)}
    sent = [t.strip().removeprefix("W/").strip('"') for t in (request.headers.get("if-none-match") or "").split(",")]
    if tag in sent:
        return Response(status_code=304, headers=headers)
    return Response(content=data, media_type=ctype, headers=headers)


# ---------- what the cameras saw (design/camera-recording/, B with C's line) ----------

@app.get("/cameras/moments")
async def camera_moments(day: str = "today"):
    """What the cameras saw on a day (today, yesterday or the week), newest first. `on` is false on a hub that does not
    keep them, and the Cameras tab is then the live pictures alone."""
    hub.ready()
    return await asyncio.to_thread(hub.recording.listing, day)


# ---------- turning recording on (design/recording-on/, A) ----------

@app.get("/cameras/recording")
async def camera_recording():
    """Whether this hub can record, the USB drives plugged in, how long clips are kept and which cameras are recorded."""
    hub.ready()
    return await hub.recording.offer()


@app.post("/cameras/recording")
async def camera_recording_start(body: dict):
    """Start recording on a USB drive, named by its serial. The host checks the drive again before it mounts it."""
    hub.ready()
    if not hub.recording.can(): raise HTTPException(409, wording("recording.refusedHub"))
    try:
        return await hub.recording.start(str(body.get("serial") or ""), int(body.get("days") or 14),
                                         list(body.get("off") or []), body.get("erase") is True)
    except ValueError as e: raise HTTPException(409, str(e))


@app.post("/cameras/recording/settings")
async def camera_recording_settings(body: dict):
    """How long clips are kept, and which cameras are recorded: {"days": 7|14|30, "cameras": {id: bool}}."""
    hub.ready()
    days = body.get("days")
    try: return await hub.recording.change(int(days) if days is not None else None, body.get("cameras") if isinstance(body.get("cameras"), dict) else None)
    except ValueError as e: raise HTTPException(400, str(e))


@app.delete("/cameras/recording")
async def camera_recording_stop():
    hub.ready()
    return await hub.recording.stop()


@app.post("/cameras/recording/clear")
async def camera_recording_clear():
    hub.ready()
    return await hub.recording.clear()


@app.post("/cameras/recording/later")
async def camera_recording_later():
    """Not now: the Cameras tab stops offering; The hub's Cameras row still can."""
    hub.ready()
    return hub.recording.decline()


def _moment(mid: str) -> str:
    if not hub.recording.on(): raise HTTPException(404, "nothing is kept on this hub")
    if not re.fullmatch(r"\d+\.\d+-[a-z0-9]+", mid): raise HTTPException(404, "no such moment")
    return mid


@app.get("/cameras/moments/{mid}/picture")
async def camera_moment_picture(mid: str):
    mid = _moment(mid)
    try: data, ctype = await asyncio.to_thread(hub.recording.picture, mid)
    except Exception: raise HTTPException(404, "no picture for this moment")
    return Response(content=data, media_type=ctype or "image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


@app.get("/cameras/moments/{mid}/clip")
async def camera_moment_clip(mid: str):
    """The clip, from a copy of the brain's own, so a phone's player can ask for it in pieces."""
    mid = _moment(mid)
    try: path = await asyncio.to_thread(hub.recording.clip, mid)
    except Exception as e: raise HTTPException(404, f"no clip for this moment: {e}")
    return FileResponse(path, media_type="video/mp4", headers={"Cache-Control": "private, max-age=86400"})


@app.post("/cameras/moments/{mid}/keep")
async def camera_moment_keep(mid: str, body: dict):
    """Keep it, or let it go back to being deleted with the rest after two weeks. `events` is every sighting in the moment."""
    mid = _moment(mid)
    ids = [i for i in (body.get("events") or [mid]) if isinstance(i, str)][:20]
    on = bool(body.get("keep", True))
    try: await asyncio.to_thread(hub.recording.keep, ids, on)
    except ValueError: raise HTTPException(400, "not a moment")
    except Exception as e:
        log.warning("keeping %s: %s", mid, e)
        raise HTTPException(502, wording("recording.noAnswer"))
    hub.log.add("camera", mid, None, "kept" if on else "let go", source="user")
    return {"kept": on}


@app.post("/cameras/moments/{mid}/seen")
async def camera_moment_seen(mid: str, body: dict | None = None):
    mid = _moment(mid)
    ids = [i for i in ((body or {}).get("events") or [mid]) if isinstance(i, str)][:20]
    await asyncio.to_thread(hub.recording.seen, ids)
    return {"seen": True}


def _camera(device_id: str):
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev or dev.capability != "camera": raise HTTPException(404, "not a camera")
    return dev


@app.get("/devices/{device_id}/stream")
async def device_stream(device_id: str):
    """Motion JPEG from a camera, passed through: the viewer's fallback when WebRTC cannot be had."""
    dev = _camera(device_id)
    try: ctype, chunks = await asyncio.to_thread(camera.mjpeg, hub.ha.url, hub.ha.token, dev.id)
    except Exception as e: raise HTTPException(502, f"stream unavailable: {e}")
    return StreamingResponse(chunks, media_type=ctype, headers={"Cache-Control": "no-store"})


def _ws_refused(ws: WebSocket, bridge_ok: bool = False) -> int | None:
    """The door settings_lock keeps for every http request, kept for the websockets it never sees.

    The http middleware does not run for websockets, so these two had their own check -- /stream asked for
    a phone and never asked whether the request came in through the relay, and the camera's live view
    asked for nothing at all. Once a house was reachable from outside, that was a camera anybody on the
    internet could open by guessing its name (found 2 October 2026, outside turned off until this landed).

    The same three rules as the middleware, in its order: from away, only a phone the house has let out --
    and a house with no code has none, so nobody; then the Matter bridge, which is a container on this
    host and never comes in from away; then, once the house has a code, only its own phones.
    Returns the close code to refuse with, or None to let it in.
    """
    if not _ws_origin_ok(ws): return 4403
    phone = hub.phones.identify(_ws_token(ws)) if hub.lock.locked else None
    if from_away(ws.headers) and not (phone and phone.get("remote")): return 4403
    if bridge_ok and hub.share.is_bridge(ws.headers.get(SERVICE_HEADER)): return None
    if hub.lock.locked and not phone: return 4401
    return None


def _ws_origin_ok(ws: WebSocket) -> bool:
    """A browser says which page opened a websocket, and nothing else checks it: http has CORS, a websocket has
    only this. A page on some other site, open on a phone on the Wi-Fi of a house with no passcode, could otherwise
    open the house's stream and drive it. So: no Origin (the bridge, anything that is not a browser); the page's own
    host, however it was reached (hub.local, an address, the house's names); the origins across_names answers; and
    this machine, which is the panel's dev server."""
    origin = ws.headers.get("origin")
    if not origin: return True
    if origin in across_origins(): return True
    try: host = urllib.parse.urlsplit(origin).hostname or ""
    except ValueError: return False
    if host in ("localhost", "127.0.0.1", "::1"): return True
    return host == (ws.headers.get("host") or "").rsplit(":", 1)[0].strip("[]").lower()


def _ws_token(ws: WebSocket) -> str | None:
    """A websocket's phone: its cookie, or the token as the second of two subprotocols, `hub, <token>`. A browser
    cannot set a header on a websocket, and a token in the query string would be written into every access log."""
    offered = [p.strip() for p in (ws.headers.get("sec-websocket-protocol") or "").split(",")]
    if len(offered) == 2 and offered[0] == "hub": return offered[1] or None
    return ws.cookies.get(COOKIE)


def _ws_accept_kwargs(ws: WebSocket) -> dict:
    """Answer with the subprotocol the token came in, or the browser drops the connection."""
    return {"subprotocol": "hub"} if (ws.headers.get("sec-websocket-protocol") or "").startswith("hub") else {}


@app.websocket("/devices/{device_id}/webrtc")
async def device_webrtc(ws: WebSocket, device_id: str):
    """WebRTC signaling for one viewer: see hub/camera.py for the messages. A camera is the house's to show.
    `?stream=smaller` asks for its smaller stream, when it has one (design/away-video/, B)."""
    refused = _ws_refused(ws)
    if refused: await ws.close(code=refused); return
    await ws.accept(**_ws_accept_kwargs(ws))
    dev = hub.home.devices.get(device_id) if hub.driver == "ready" else None
    if not dev or dev.capability != "camera":
        await ws.send_text(json.dumps({"type": "error", "code": "unknown", "message": "not a camera"}))
        await ws.close(); return
    ice = await asyncio.to_thread(hub.address.video_relay) if from_away(ws.headers) else None
    stream = hub.home.smaller.get(dev.id, dev.id) if ws.query_params.get("stream") == "smaller" else dev.id
    try: await camera.relay(hub.ha, stream, ws, ice)
    except WebSocketDisconnect: return
    except Exception as e: log.warning("live view of %s ended: %s", dev.id, e)
    try: await ws.close()
    except Exception: pass


@app.post("/devices/{device_id}/find")
async def device_find(device_id: str, body: dict | None = None):
    """The light a garage door board is found by in the dark, on or off: {"on": false}
    (design/garage-board-light/). The board keeps it and says it back; nothing else about its light is the house's."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    box = str(dev.attrs.get("box") or "")
    if not re.fullmatch(r"[0-9a-f]{12}", box) or "find" not in dev.attrs: raise HTTPException(400, wording("api.noBoxLight"))
    on = bool((body or {}).get("on"))
    await hub.ha.call("mqtt", "publish", None, topic=f"garage/{box}/find/set", payload="ON" if on else "OFF", retain=True)
    hub.log.add("action", dev.id, None, "light on its box on" if on else "light on its box off", source="user")
    return {"ok": True, "find": on}


@app.post("/devices/{device_id}/fan")
async def device_fan(device_id: str, body: dict | None = None):
    """A thermostat's fan for a while: {"minutes": 30}; 0 stops it."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    if dev.capability != "climate" or "on" not in (dev.attrs.get("fan_modes") or []): raise HTTPException(400, wording("api.noFanControl"))
    try: minutes = max(0, min(720, int((body or {}).get("minutes") or 0)))
    except (TypeError, ValueError): raise HTTPException(400, wording("api.minutesNumber"))
    await hub.fan(dev, minutes)
    if dev.room_id in hub.home.rooms: hub.hold(hub.home.rooms[dev.room_id])
    return {"ok": True, "fan_until": dev.attrs.get("fan_until")}


@app.post("/devices/{device_id}/timer")
async def device_timer(device_id: str, body: dict | None = None):
    """On for a while, then off again: {"minutes": 30}; 0 cancels the timer and leaves it on.
    A coffee maker and a heater are what this is for; a thing with no off has no timer."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    # capability, like act() above: a timer has to know what can really be switched off, not what it is shown as.
    if (dev.capability.split(".")[0], "off") not in SERVICE: raise HTTPException(400, wording("api.noTimer"))
    # ...and the one place the OWNER's word has to be read here as well. "On for thirty minutes" is a
    # coffee maker; the same sentence about a siren is thirty minutes of siren, and the panel offered it
    # in one tap on a card beside the button. A timer switches a thing ON, so this is the same rule as
    # everywhere else: quiet is free, loud is not, and loud is never on a timer.
    if kind_of(dev).split(".")[0] == "alarm": raise HTTPException(400, wording("api.alarmNoTimer"))
    try: minutes = max(0, min(720, int((body or {}).get("minutes") or 0)))
    except (TypeError, ValueError): raise HTTPException(400, wording("api.minutesNumber"))
    await hub.run_for(dev, minutes)
    if dev.room_id in hub.home.rooms: hub.hold(hub.home.rooms[dev.room_id])
    return {"ok": True, "off_at": dev.attrs.get("off_at")}


@app.post("/devices/{device_id}/sense")
async def device_sense(device_id: str, body: dict | None = None):
    """Sense a thermostat's room from another temperature sensor: {"sensor": "<id>"}; null goes back to its own.
    {"own": "<choice>"} is one of the thermostat's own sensors, chosen on the thermostat, which keeps it with the hub off."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev or dev.capability != "climate": raise HTTPException(404, wording("api.unknownThermostat"))
    if "own" in (body or {}):
        choice, select = body["own"], hub.home.pick_for(dev.id)
        if not select or choice not in [c["choice"] for c in dev.attrs.get("own_pick") or []]: raise HTTPException(400, wording("api.notItsSensor"))
        if hub.comfort.sensing(dev.id): await hub.comfort.set_sensor(dev, None)
        await hub.ha.call("select", "select_option", select, option=choice)
        return {"ok": True, "own_picked": choice}
    try: await hub.comfort.set_sensor(dev, (body or {}).get("sensor") or None)
    except ValueError as e: raise HTTPException(400, str(e))
    return {"ok": True, **hub.comfort.describe(dev.id)}


@app.post("/devices/{device_id}/take-over")
async def take_over(device_id: str, body: dict | None = None):
    """A thermostat just added takes the old one's place (design/matter-thermostat/, C). With no body the house
    decides: one thermostat gone quiet is taken over, otherwise the answer asks which. {"from": id} is the answer."""
    hub.ready()
    try:
        if (body or {}).get("from"): return {"took": await hub.replaced.take_over(device_id, body["from"])}
        return await hub.replaced.look(device_id)
    except ReplaceError as e: raise HTTPException(e.status, e.words)


@app.post("/devices/{device_id}/keep-both")
async def keep_both(device_id: str):
    """Keep both: the undo of a takeover, while the hub remembers it."""
    hub.ready()
    try: return await hub.replaced.keep_both(device_id)
    except ReplaceError as e: raise HTTPException(e.status, e.words)


@app.post("/devices/{device_id}/key")
async def device_key(device_id: str, body: dict | None = None):
    """A remote's key for a streaming box: {"key": "up"}. The words are the panel's (hub/boxes.py KEYS)."""
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    try: await hub.press(dev, str((body or {}).get("key") or ""))
    except ValueError as e: raise HTTPException(400, str(e))
    return {"ok": True}


@app.post("/remote/pressed")
async def remote_pressed(body: dict | None = None):
    """A key pressed on a remote plugged into the hub, counted: {"key": "ArrowUp", "on": "box" | "house"}."""
    try: hub.pressed.count(str((body or {}).get("key") or ""), str((body or {}).get("on") or ""))
    except ValueError as e: raise HTTPException(400, str(e))
    return {"ok": True}


@app.get("/remote/pressed")
async def remote_pressed_counts():
    """Which keys of a remote plugged into the hub get pressed: totals, most pressed first, and each day's."""
    return hub.pressed.summary()


@app.post("/devices/{device_id}/{action}")
async def device_action(device_id: str, action: str, data: dict | None = None):
    hub.ready()
    dev = hub.home.devices.get(device_id)
    if not dev: raise HTTPException(404, wording("api.unknownDevice"))
    try: await hub.act(dev, action, data)
    except ValueError as e: raise HTTPException(400, str(e))
    if action in ("sound", "sound_off"): return {"ok": True, "playing": hub.sounds.describe(dev.id)}
    return {"ok": True}


@app.post("/say")
async def say(body: dict):
    """{"text": "kitchen lights off", "room": "<optional room id the panel is showing>", "spoken": false}, and after a
    "Did you mean ...?" either "meant": a thing's id, or "answering": {"said", "options"} for a spoken yes or no. The grammar runs at
    once, the way a tap does; what it cannot place goes to the assistant, which only proposes. Answers: {"kind": "done" |
    "answer" | "explain" | "action" | "rule", ...}. Driving the house never needs the code, and neither does asking.

    `spoken` is how the sentence ARRIVED -- true from a microphone, false from the keyboard -- and it is the only thing that
    decides whether the house answers out loud, because docs/voice.md's rule is that the route decides and not the kind.
    A reply may then carry `speak`: {"url", "text"}, a clip on this hub for the panel to play. Everything else is unchanged,
    so a panel that knows nothing about any of this sends no flag, gets no clip, and behaves exactly as it does today."""
    hub.ready()
    spoken = bool((body or {}).get("spoken"))
    room_id = (body or {}).get("room")
    room = hub.home.rooms.get(room_id) if room_id and room_id != "unassigned" else None
    try:
        answering = (body or {}).get("answering")
        out = await hub.commands.say(str(body.get("text") or ""), room_id, spoken, meant=(body or {}).get("meant") or None,
                                     answering=answering if isinstance(answering, dict) else None)
    except (NotUnderstood, AssistantError) as e:
        # docs/voice.md: a refusal is spoken, ALWAYS. Silence here reads as the house ignoring you, and
        # Say.vue has already learned that lesson once on the screen. Both exceptions land together
        # because to the person standing there they are one thing -- the house not doing it -- and the
        # status and the words are unchanged either way, so a typed sentence sees exactly what it saw.
        clip = await hub.voice.answer({"spoken": refusal_aloud(str(e))}, room, spoken)
        status = e.status if isinstance(e, AssistantError) else 422
        return JSONResponse({"detail": str(e), **({"speak": clip} if clip else {})}, status_code=status)
    clip = await hub.voice.answer(out, room, spoken)
    return {**out, **({"speak": clip} if clip else {})}


@app.post("/say/audio")
async def say_audio(request: Request):
    """One spoken sentence, as a WAV in the body, answered {"said": "<its words>"} -- empty where nobody spoke. Nothing
    runs here: the panel sends the words on to /say with `spoken`, the way it sends anything typed. Only in the house
    (docs/voice.md, *speaking to the house from away*), and the recording is never kept."""
    hub.ready()
    if not hub.ear.enabled: raise HTTPException(503, wording("api.cannotListen"))
    if request.state.away: raise HTTPException(403, wording("api.talkAtHome"))
    if int(request.headers.get("content-length") or 0) > HEAR_MAX: raise HTTPException(413, wording("api.tooLongToHear"))
    wav = await request.body()
    if len(wav) > HEAR_MAX: raise HTTPException(413, wording("api.tooLongToHear"))
    try: return {"said": await hub.ear.hear(wav)}
    except EarError as e: raise HTTPException(e.status, str(e))


@app.websocket("/say/live")
async def say_live(ws: WebSocket):
    """The words as they are said, for the screen to draw while somebody is still talking (hub/live.py). Binary
    messages are 16 kHz 16-bit mono audio; any text message ends the sentence. Answers {"sofar": "<words>"} each
    time they change. The sentence the house acts on still goes to /say/audio. At home only, like /say/audio."""
    refused = _ws_refused(ws) or (4403 if from_away(ws.headers) else None) or (None if hub.ear.live else 4404)
    if refused: await ws.close(code=refused); return
    await ws.accept(**_ws_accept_kwargs(ws))

    async def receive():
        m = await ws.receive()
        return m.get("bytes") if m.get("type") == "websocket.receive" and m.get("bytes") else None

    try: await hub.ear.live_words(receive, lambda said: ws.send_json({"sofar": said}))
    except WebSocketDisconnect: return
    try: await ws.close()
    except Exception: pass


@app.get("/say/complete")
def say_complete(text: str = "", room: str | None = None):
    """{"sentences": [...]}: what the sentence being typed could finish as, in this house's words, for the wall's keyboard
    (design/keyboard/, C). Nothing runs; every sentence is one the grammar understands."""
    hub.ready()
    return {"sentences": hub.commands.complete(text, room)}


@app.get("/say/examples")
def say_examples(room: str | None = None):
    """{"sentences": [...]}: a few sentences to show under the command box and on setup's last page, each one this
    house runs now, the room on screen first."""
    hub.ready()
    return {"sentences": hub.commands.examples(room)}


@app.get("/say/heard")
def say_heard():
    """{"heard": [...]}: what was said to a screen today and yesterday, as the hub heard it, newest first, with what came
    of each (design/listening/, What the house heard). Read from the house's own log; nothing new is kept for it."""
    hub.ready()
    return {"heard": hub.commands.heard()}


@app.get("/say/clip/{token}")
def say_clip(token: str):
    """The house's own answer, as audio, for about a minute after it was minted.

    Beside /say and not under /sounds, and that is the whole point of it: the sounds folder is a person's
    own library, and minted speech there would turn up as something to play in a bedroom. This holds bytes
    in memory behind an unguessable token and forgets them on a timer -- nothing is ever written down."""
    wav = hub.voice.take(token)
    if wav is None: raise HTTPException(404, "that clip has gone")
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})


# ---------- placing new things ----------
@app.get("/suggestions")
async def suggestions():
    """A name and a room for each thing under New devices, from the house's own reasoning and then the assistant's.
    Nothing moves until a person taps Use; that goes through /devices/{id}/move and /rename like any other change."""
    hub.ready()
    return await hub.suggest.all()


# ---------- the phone ----------
@app.get("/qr.svg")
def qr_svg(text: str):
    """A QR code for the panel's address, so a phone opens the house from the wall or the Done screen."""
    text = (text or "").strip()
    if not text.startswith(("http://", "https://")) or len(text) > 200: raise HTTPException(400, "an http address, please")
    return Response(content=qr_svg_bytes(text), media_type="image/svg+xml", headers={"Cache-Control": "max-age=86400"})


@app.get("/phone")
def phone():
    """What a phone needs to reach this hub: its address on the Wi‑Fi, for when hub.local does not answer."""
    return {"ip": Sounds._lan_ip()}


# ---------- the phones that belong to the house ----------
@app.get("/phones/me")
def phones_me(request: Request):
    """Open to anyone on the Wi‑Fi: is this phone in, and what is the house called. The join screen starts here.

    From away it is the one route that answers before the door does, so the app can load and say why it is
    not showing the house. To anyone out there who is not a phone this house has let out it gives no name
    and no way in: from outside, the house presents as locked, which is exactly what it is to them.
    """
    phone = hub.phones.identify(_phone_token(request)) if hub.lock.locked else None
    if request.state.away and not (phone and phone.get("remote")):
        return {"locked": True, "paired": False, "home": wording("api.houseFallbackAway"), "phone": None, "away": True}   # no name, no way in
    paired = (not hub.lock.locked) or bool(phone)
    # The house's name at home, for the app to reach the hub directly on the Wi-Fi -- told to its own phones only.
    me = hub.phones._public(phone) if phone else None
    if me and ((phone.get("push") or {}).get("apns")) and not hub.address.secret(): me["push_note"] = PUSH_NEEDS_ADDRESS
    return {"locked": hub.lock.locked, "paired": paired, "home": hub.settings.get("home_name") or wording("api.houseNameFallback"),
            "phone": me, "away": request.state.away, "plugged_in": request.state.screen,
            "lan": hub.address.lan_name() if paired else None, "address": hub.address.public_origin() if paired else None,
            "door": hub.door.fingerprint or None if paired else None}


def _from_door(request: Request) -> bool:
    """`door` runs on this machine and talks to the brain directly. Caddy and everything off the Wi-Fi come with a
    forwarded address (which uvicorn puts in request.client), so loopback with none is the door and nothing else."""
    host = request.client.host if request.client else ""
    return host in ("127.0.0.1", "::1") and "x-forwarded-for" not in request.headers


@app.post("/door/hello")
def door_hello(body: dict, request: Request):
    """{"fingerprint": "sha-256 AB:CD:..."}: the door's certificate, told once it starts, for phones to pin."""
    if not _from_door(request): raise HTTPException(404)
    hub.door.hello(str((body or {}).get("fingerprint") or ""))
    return {"ok": True}


@app.post("/door/knock")
def door_knock(body: dict, request: Request):
    """{"ts", "proof"}: is this one of the house's phones? `turn` says whether it may use the video relay, which only
    a phone the house has let out needs, and a house with no code has no phones to say yes to."""
    if not _from_door(request): raise HTTPException(404)
    if not hub.lock.locked: return {"ok": True, "turn": False}   # open on the Wi-Fi, and nothing from away gets past the lock
    phone = hub.door.knock((body or {}).get("ts"), (body or {}).get("proof"))
    return {"ok": bool(phone), "turn": bool(phone and phone.get("remote"))}


@app.post("/phones/me/room")
def phones_me_room(body: dict, request: Request):
    """{"room": id}: the room this screen hangs in. It opens on that room and wakes to it (design/companion/, C).

    A house with no passcode has no phones to write it on, so there the screen keeps it to itself."""
    hub.ready()
    room = hub.home.rooms.get(str(body.get("room") or ""))
    if not room: raise HTTPException(404, wording("api.noSuchRoom"))
    phone = request.state.phone
    if not phone: return {"room": room.id, "phone": None}
    return {"room": room.id, "phone": hub.phones.place(phone["id"], room.id, room.name)}


def _told(request: Request) -> dict:
    """A phone of the house's own, and not a screen on its wall: a wall is in the room and is never pushed to.

    `kind` "wall" alone is only a guess from the browser (an iPad says it is a Mac), so what counts as the wall is
    a screen that said so (?screen=1) or the one that set the house up from a desktop browser."""
    phone = request.state.phone
    if not phone: raise HTTPException(409, wording("api.notAPhoneTold"))
    if phone.get("kind") == "screen" or (phone.get("how") == "setup" and phone.get("kind") == "wall"):
        raise HTTPException(403, wording("api.wallNotTold"))
    return phone


@app.post("/phones/me/push")
def phones_me_push(body: dict, request: Request):
    """{subscription, vapid: {publicKey, privateKey}, tz}: this phone's way of being told things, signed with its own
    key, the one it hands every house it joins (docs/apps.md, Decided). A new one replaces the old.

    Or {apns: {token, env, p256dh, auth}, tz} from the store app: its APNs token and the key the house seals to,
    handed to the sender Elyir runs (pusher.py). Either may carry `tells`, as the route below takes it."""
    phone = _told(request)
    try:
        push = push_checked(body, time.time())
        tells = urgent.checked(body["tells"]) if "tells" in body else None
    except ValueError as e: raise HTTPException(400, str(e))
    if tells: hub.phones.set_tells(phone["id"], tells)
    return {"phone": hub.phones.set_push(phone["id"], push)}


@app.delete("/phones/me/push")
def phones_me_push_off(request: Request):
    return {"phone": hub.phones.set_push(_told(request)["id"], None)}


@app.get("/phones/me/tells")
def phones_me_tells(request: Request):
    """What this phone is told, and which of it anything in the house reports (design/urgent/, A with B's list)."""
    return {"tells": urgent.checked(_told(request).get("tells") or {}), "has": hub.urgent.has()}


@app.post("/phones/me/tells")
def phones_me_tells_set(body: dict, request: Request):
    """{urgent, look, kinds: {door_open, ...}}, each on or off. What is left out is as every phone starts."""
    phone = _told(request)
    try: tells = urgent.checked(body)
    except ValueError as e: raise HTTPException(400, str(e))
    hub.phones.set_tells(phone["id"], tells)
    return {"tells": tells, "has": hub.urgent.has()}


@app.post("/phones/move")
def phones_move(request: Request):
    """A one-time code that carries this phone to the house's own name (design/away/, C). From inside the house,
    by a phone that is already in, once the house has an address; the phone then opens <address>/?move=<code>."""
    phone = request.state.phone
    if request.state.away: raise HTTPException(403, wording("api.moveFromInside"))
    if not phone: raise HTTPException(409, wording("api.notAPhoneMove"))
    app = hub.address.app_origin()
    if not app: raise HTTPException(409, wording("api.noAddressYet"))
    code = hub.phones.start_move(phone["id"])
    # Into the one app every house lives in (design/houses/, MoveToApp, decided 3 October): the house's label and
    # the code ride in the fragment, which never leaves the phone -- not in a log, not in a Referer.
    return {"code": code, "url": f"{app}/add#h={hub.address.house()}&c={code}", "ttl": hub.phones.MOVE_TTL}


@app.post("/phones/move/claim")
def phones_move_claim(body: dict, request: Request):
    """{"code": "..."}: the phone, on the house's own name now, picks up its token there. Open, because it has
    nothing else yet; the code is the proof -- good once, for ten minutes, minted inside the house for a phone
    that was already in. The token comes back in the body as well as the cookie, because the app on the
    house's own name has to send it to the hub's name at home, where its cookie is not sent."""
    wait = hub.phones.move_wait()
    if wait > 0: raise HTTPException(429, wording("api.tooManyCodes", n=int(wait / 60) + 1))
    got = hub.phones.claim_move(str(body.get("code") or ""), into_app=request.headers.get("origin") in hub.address.app_origins())
    if not got: raise HTTPException(410, wording("api.codeExpired"))
    phone, token = got
    return _with_cookie({"token": token, "phone": hub.phones._public(phone, phone), "lan": hub.address.lan_name(),
                         "address": hub.address.public_origin()}, request, phone, token)


@app.post("/phones/me/carry")
def phones_me_carry(request: Request):
    """A one-time code for this phone, asked by Elyir Home in a browser tab at houses.elyir.app so the tab can take its
    houses to home.elyir.com (design/home-move/, A). The code rides in the new address instead of the pass, so no pass is
    ever written into a browser's history; home.elyir.com trades it at /phones/move/claim for a pass of the same phone,
    and the old pass keeps working. Allowed wherever this phone may already use the house."""
    phone = request.state.phone
    if not phone: raise HTTPException(409, wording("api.notAPhoneMove"))
    if not _from_app(request): raise HTTPException(403, wording("api.carryFromApp"))
    return {"code": hub.phones.start_move(phone["id"]), "ttl": hub.phones.MOVE_TTL}


@app.get("/phones")
def phones_list(request: Request): return hub.phones.list(request.state.phone)


def _from_app(request: Request) -> bool:
    origin = request.headers.get("origin")
    return bool(origin) and origin in hub.address.app_origins()


@app.get("/phones/here")
def phones_here():
    """Where the Houses app finds this house at home before it holds a pass (design/houses-code/, B): asking to join
    is refused through the relay, so the app asks at the house's name at home. Open, because the app has nothing
    yet; it says no more than the house's own certificate already says in public."""
    return {"lan": hub.address.lan_name()}


@app.post("/phones/ask")
def phones_ask(body: dict, request: Request):
    """A phone asks to join. Someone at a paired screen answers; the phone polls /phones/claim meanwhile. The Houses
    app asking a house with no passcode is let in at once, as every phone on that Wi‑Fi already is."""
    app_asks = _from_app(request)
    if not hub.lock.locked:
        if not app_asks: raise HTTPException(409, wording("api.noPasscodeEveryPhone"))
        phone, token = hub.phones.open_to_app(str(body.get("name") or ""), _device_kind(request, body))
        return _with_cookie({"state": "allowed", "phone": hub.phones._public(phone), "token": token, "lan": hub.address.lan_name()},
                            request, phone, token)
    return hub.phones.ask(str(body.get("name") or ""), _device_kind(request, body), via="app" if app_asks else None)


@app.get("/phones/claim/{ask_id}")
def phones_claim(ask_id: str, request: Request):
    """The token comes back in the body as well as the cookie for the Houses app, which keeps it itself."""
    state, phone, token = hub.phones.claim(ask_id)
    if state != "allowed": return {"state": state}
    return _with_cookie({"state": state, "phone": hub.phones._public(phone), "token": token, "lan": hub.address.lan_name()},
                        request, phone, token)


@app.delete("/phones/claim/{ask_id}")
def phones_withdraw(ask_id: str):
    """The asking phone gives up. The id is known only to the phone that asked, and to the walls it is asking."""
    hub.phones.withdraw(ask_id)
    return {"ok": True}


# ---------- the house on an Elyir account (design/account-signin/, B) ----------
def _account_error(e: AccountError) -> HTTPException:
    return HTTPException(e.status if e.status in (400, 403, 404, 409, 429) else 503, str(e))


@app.post("/phones/account")
async def phones_account(body: dict, request: Request):
    """{"pass", "name"}: a phone its person signed in on, with the pass their Elyir account gave it for this house.
    Open, because the phone has nothing else yet; the pass is the proof, checked once with the account. From away
    only for somebody the house was opened to anywhere."""
    try: phone, token = await hub.elyir.admit(str(body.get("pass") or ""), str(body.get("name") or ""),
                                              _device_kind(request, body), request.state.away)
    except AccountError as e: raise _account_error(e)
    return _with_cookie({"token": token, "phone": hub.phones._public(phone, phone), "lan": hub.address.lan_name(),
                         "address": hub.address.public_origin()}, request, phone, token)


@app.get("/elyir")
def elyir_get(request: Request):
    """Whether the house is on an Elyir account, and, for a phone that can let others in, who it belongs to."""
    return hub.elyir.public(not hub.lock.locked or holds_keys(request.state.phone))


@app.post("/elyir/link")
async def elyir_link(body: dict, request: Request):
    """{"code"}: put the house on the account of the signed-in phone that made the code. Only a phone that can already
    let others in, because from now on that account can."""
    _keys(request)
    try: return await hub.elyir.link(str(body.get("code") or ""))
    except AccountError as e: raise _account_error(e)


@app.delete("/elyir/link")
async def elyir_unlink(request: Request):
    _keys(request)
    await hub.elyir.unlink()
    return hub.elyir.public(True)


def _inviter(phone: dict | None) -> str:
    acct = (phone or {}).get("account") or {}
    home = hub.settings.get("home_name")
    return acct.get("email") or (wording("elyir.someoneAt", home=home) if home else "")


@app.post("/elyir/invites")
async def elyir_invite(body: dict, request: Request):
    """{"email", "role": "use" | "change", "place": "home" | "anywhere"}: the person signs in with that email and the
    house is in their list. Only a phone that can let others in."""
    _keys(request)
    try: await hub.elyir.invite(str(body.get("email") or ""), str(body.get("role") or "use"),
                                str(body.get("place") or "home"), _inviter(request.state.phone))
    except AccountError as e: raise _account_error(e)
    return hub.elyir.public(True)


@app.patch("/elyir/members")
async def elyir_member_change(body: dict, request: Request):
    _keys(request)
    try: await hub.elyir.change(str(body.get("email") or ""), body.get("role"), body.get("place"))
    except AccountError as e: raise _account_error(e)
    return hub.elyir.public(True)


@app.delete("/elyir/members/{email}")
async def elyir_member_remove(email: str, request: Request):
    """Off the house: the person, their invite, and every phone they signed in on, at once."""
    _keys(request)
    try: await hub.elyir.remove(email)
    except AccountError as e: raise _account_error(e)
    return hub.elyir.public(True)


@app.post("/phones/code")
def phones_code(body: dict, request: Request):
    """The code, typed on the phone itself: the owner's way in. Wrong codes count against the address like anywhere else.
    The token is in the body too: a page inside Elyir Home sends its pass itself, and must replace the one it holds."""
    if not hub.lock.locked: raise HTTPException(409, wording("api.noPasscode"))
    who = request.client.host if request.client else ""
    wait = hub.lock.waiting(who)
    if wait > 0: raise HTTPException(429, wording("api.tooManyTries", n=int(wait) + 1))
    if not hub.lock.check(str(body.get("code") or ""), who): raise HTTPException(401, wording("api.wrongCode"))
    phone, token = hub.phones.with_code(str(body.get("name") or ""), _device_kind(request, body))
    return _with_cookie({"ok": True, "phone": hub.phones._public(phone), "token": token, "lan": hub.address.lan_name()},
                        request, phone, token)


@app.get("/glow")
def glow_get(room: str | None = None):
    """The light behind the TV: which strip follows the picture, the strips in `room` that could, and where the host
    sends its frames. The target carries the strip's key: only the house's own screens get this far."""
    return {"glow": {k: v for k, v in hub.glow.state().items() if k != "key"}, "choices": hub.glow.choices(room),
            "target": hub.glow.target()}


@app.get("/glow/still")
def glow_still():
    """What the hub's camera sees, for marking where the TV is on a phone (design/tv-glow/, B). Only the house's own
    phones get this far, and nothing is kept: it is taken when asked and handed straight over."""
    try: data, ctype = glow_mod.helper("/still")
    except Exception: raise HTTPException(503, wording("api.hubCameraNotAnswering"))
    return Response(content=data, media_type=ctype or "image/png", headers={"Cache-Control": "no-store"})


@app.post("/glow/corners")
def glow_corners(body: dict):
    """{"corners": [[x, y] x4], "start"?, "first"?, "bottom"?}: where the TV is in the camera's view, and the way the
    strip runs when it is said. From the TV finding itself (A) or a phone marking it (B)."""
    try: return hub.glow.save(body.get("corners") or [], body.get("start"), body.get("first"), bool(body.get("bottom")))
    except GlowError as e: raise HTTPException(409, str(e))
    except ValueError as e: raise HTTPException(400, str(e))
    except Exception: raise HTTPException(503, wording("api.cameraNotAnswering"))


@app.post("/glow/chase")
def glow_chase(body: dict):
    """The strip runs a light from its start, so a phone can say which way it goes; {"stop": true} ends it."""
    try: hub.glow.chase(bool(body.get("stop")))
    except GlowError as e: raise HTTPException(409, str(e))
    except Exception: raise HTTPException(503, wording("api.stripNotAnswering"))
    return {"ok": True}


@app.post("/glow")
async def glow_set(body: dict):
    """{"strip": id, "run": 0 | 1} to follow the picture, or {"on": false} to stop (design/tv-glow/, A)."""
    hub.ready()
    if body.get("on") is False: return await hub.glow.stop()
    try: return await hub.glow.follow(str(body.get("strip") or ""), int(body.get("run") or 0))
    except GlowError as e: raise HTTPException(404, str(e))


@app.post("/speakers/pair")
def speakers_pair(body: dict):
    """{"speakers": [a, b], "pair": true | false}: the household's answer, once, to whether two speakers playing the same
    song in a room are one pair (design/speaker-pair/, B). A pair is one card that plays, pauses and turns up together."""
    hub.ready()
    ids = [str(x) for x in (body.get("speakers") or [])]
    if len(ids) != 2: raise HTTPException(400, wording("api.twoSpeakers"))
    try: changed = hub.home.set_pair(ids[0], ids[1], bool(body.get("pair")))
    except KeyError as e: raise HTTPException(404, str(e.args[0]))
    except ValueError as e: raise HTTPException(400, str(e))
    hub.settings.set(speaker_pairs=hub.home.speaker_pairs)
    for d in changed: hub._broadcast(json.dumps({"type": "device", "device": d.__dict__}))
    return {"pairs": hub.home.speaker_pairs}


@app.post("/phones/plugged-in")
def phones_plugged_in(request: Request):
    """The screen plugged into the hub joins without the passcode, and is asked only its room (design/tv-join/, C)."""
    if not hub.lock.locked: raise HTTPException(409, wording("api.noPasscode"))
    if not request.state.screen: raise HTTPException(403, wording("api.onlyPluggedScreen"))
    phone, token = hub.phones.plugged_in()
    return _with_cookie({"ok": True, "phone": hub.phones._public(phone)}, request, phone, token)


def _keys(request: Request):
    """Refuse a phone that may hold its own key but not hand out others.

    The code was the only thing standing here, and the code is one secret the whole house shares -- so a
    phone let in at the wall for the afternoon, once it heard the code read out in a kitchen, could admit
    anyone, evict anyone, and let a phone out of the house. The docstrings have always said this decision
    belongs to a paired screen (phones.py says so too); this is that sentence, enforced.

    A house with no code has no phones and no door, and every phone on the Wi-Fi runs it. That is the
    hub's oldest promise and it is not this function's to take back, so an unlocked house passes.
    """
    if hub.lock.locked and not holds_keys(request.state.phone):
        raise HTTPException(403, wording("api.phonesNeedPasscode"))


@app.post("/phones/asks/{ask_id}/allow")
def phones_allow(request: Request, ask_id: str, body: dict | None = None):
    """Behind the code, from a paired screen: {"span": "day" | "weekend" | "keep"}."""
    _keys(request)
    try: return hub.phones.allow(ask_id, (body or {}).get("span") or "keep")
    except KeyError as e: raise HTTPException(404, str(e.args[0]))
    except ValueError as e: raise HTTPException(400, str(e))


@app.delete("/phones/asks/{ask_id}")
def phones_deny(request: Request, ask_id: str):
    _keys(request); hub.phones.deny(ask_id); return {"ok": True}


@app.delete("/phones/{phone_id}")
def phones_remove(request: Request, phone_id: str):
    # Leaving is not evicting: any phone may take itself out of the house, which is the button on its own
    # row under People and phones. Taking somebody else out is a key.
    me = request.state.phone
    if not (me and me["id"] == phone_id): _keys(request)
    if not hub.phones.remove(phone_id): raise HTTPException(404, wording("api.noSuchPhone"))
    return {"ok": True}


@app.post("/phones/{phone_id}/remote")
def phones_remote(request: Request, phone_id: str, body: dict):
    # Not even for itself: a phone talking its own way out of the house is the one promotion that must
    # come from somebody standing at the wall.
    _keys(request)
    try: return hub.phones.set_remote(phone_id, bool(body.get("remote")))
    except KeyError as e: raise HTTPException(404, str(e.args[0]))


@app.post("/rooms/{room_id}/colors")
async def room_keep_color(room_id: str, body: dict):
    """{"hue": 152, "amount": 62} -- keep a color somebody matched against this room's own lamps."""
    hub.ready()
    try: return {"colors": hub.keep_color(room_id, body.get("hue"), body.get("amount"))}
    except (ValueError, TypeError) as e: raise HTTPException(400, str(e))


@app.post("/rooms/{room_id}/intent/{state}")
async def room_intent(room_id: str, state: RoomState):
    hub.ready()
    room = hub.home.rooms.get(room_id)
    if not room: raise HTTPException(404, wording("api.unknownRoom"))
    done, failed = await hub.set_intent(room, state, source="user")
    return {"ok": True, "calls": done, "failed": failed}


@app.post("/home/entry")
def home_entry(body: dict):
    """{"rooms": ["living_room", "garage"]}: where the family comes in. Routines written for "entry" run in these."""
    hub.ready()
    return {"entry": hub.set_entry(body.get("rooms"))}


@app.post("/home/intent/{state}")
async def home_intent(state: RoomState):
    hub.ready()
    done, failed = await hub.set_home_intent(state, source="user")
    return {"ok": True, "calls": done, "failed": failed}


@app.get("/rooms/{room_id}/why")
def room_why(room_id: str, limit: int = 5):
    """The last few times this room was set, held or shadowed, with each rule's reasons. The assistant explains from this.
    House-wide taps (Bedtime, Everything off) are logged once under `home`, so a room's story includes them. A routine
    kept off one of the room's things is logged under that thing, and it is this room's story too: it is what the
    line under the room's name tells (design/room-head/, C)."""
    if room_id != "home" and room_id not in hub.home.rooms: raise HTTPException(404, wording("api.unknownRoom"))
    things = tuple(d.id for d in hub.home.devices.values() if d.room_id == room_id)
    subjects = "home" if room_id == "home" else (room_id, "home", *things)
    return hub.log.recent(limit, subject=subjects, kinds=("intent", "held", "shadowed", "failed"))


# ---------- sounds ----------
@app.get("/sounds")
async def sounds():
    """What a speaker can play: the generated noises and every file in the sounds folder, plus what is playing now.
    Asking also starts preparing any new file, so a fresh rain.mp3 is looped and ready by the time someone taps it."""
    hub.sounds.prepare_soon()
    return {"sounds": hub.sounds.catalog(), "playing": {k: hub.sounds.describe(k) for k in hub.sounds.sessions}, "folder": str(SOUNDS_DIR)}


# ---------- music ----------
def _music_rooms(room: str | None) -> list[dict]:
    playing = {}
    for d in hub.home.devices.values():
        if d.id in hub.home.players and d.state in ("playing", "paused") and d.attrs.get("media_title"): playing.setdefault(d.room_id, d.attrs["media_title"])
    rooms = [hub.home.rooms[r] for r in hub.music.rooms() if r in hub.home.rooms]
    rooms.sort(key=lambda r: (r.id != room, r.name))
    return [{"id": r.id, "name": r.name, "here": r.id == room, "playing": playing.get(r.id)} for r in rooms]


# ---------- the household's photos, for a TV at rest (design/rest-tv/, A) ----------
def _for_screens(answer):
    hub.rest_changed()
    return answer


@app.get("/photos")
def photos_list():
    return {"photos": hub.photos.list(), "screens": [_named(s) for s in hub.screens.listed()]}


def _named(screen: dict) -> dict:
    room = hub.home.rooms.get(screen["room"] or "")
    return {**screen, "room_name": room.name if room else None}


@app.post("/screens/me")
def screens_me(body: dict):
    """{"id", "room", "tv", "by"}: what a screen says about itself when it starts and when it rests, or, with by
    "person", what somebody answered on This screen (design/which-tv/). Says back whether it shows photos at rest."""
    try:
        return _named(hub.screens.said(body.get("id"), room=body.get("room"), tv=body.get("tv"), by="person" if body.get("by") == "person" else "screen"))
    except ValueError as e:
        raise HTTPException(400, str(e))


# ---------- the family board: notes and countdowns (design/tv-moments/, step 2) ----------
@app.get("/board")
def board_now():
    return hub.board.current()


@app.post("/board/notes")
def board_note(body: dict, request: Request):
    """{"text", "until"}: a note for the screens. `until` is when it comes down, in seconds, worked out by the phone in
    its own day (tonight, tomorrow), or null to stay until somebody takes it down. Signed with the phone's name."""
    phone = hub.phones.identify(_phone_token(request))
    try: return _for_screens(hub.board.leave(body.get("text"), by=(phone or {}).get("name"), until=body.get("until")))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/board/countdowns")
def board_countdown(body: dict, request: Request):
    """{"what", "date"}: a countdown to a day, "YYYY-MM-DD". A birthday or an anniversary comes round every year."""
    phone = hub.phones.identify(_phone_token(request))
    try: return _for_screens(hub.board.count_to(body.get("what"), body.get("date"), by=(phone or {}).get("name")))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/board/mornings")
def board_morning(body: dict, request: Request):
    """{"text", "day"}: a line left for the morning of `day`, the phone's tomorrow. It greets the first screen to wake."""
    phone = hub.phones.identify(_phone_token(request))
    try: return _for_screens(hub.board.for_morning(body.get("text"), body.get("day"), by=(phone or {}).get("name")))
    except ValueError as e: raise HTTPException(400, str(e))


@app.get("/words/today")
def words_today(day: str):
    """The morning's line and the evening's for a screen's own day, "YYYY-MM-DD" (hub/words.py)."""
    try: d = date.fromisoformat(day)
    except ValueError: raise HTTPException(400, wording("api.notADay")) from None
    return {"day": d.isoformat(), "morning": words.of_the_day("morning", d), "evening": words.of_the_day("evening", d), **words.cards_of_the_day(d)}


@app.delete("/board/{item_id}")
def board_remove(item_id: str):
    if not hub.board.remove(item_id): raise HTTPException(404, wording("api.nothingUp"))
    return _for_screens({"ok": True})


@app.post("/photos/screens/{screen_id}")
def photos_screen(screen_id: str, body: dict):
    """{"on": bool, "play": "each" | "days"}: whether this screen shows the photos at rest (design/which-tv/, C), and
    how they play, one after another or a day at a time (design/tv-moments/). Either may be left out."""
    on = body.get("on") if isinstance(body.get("on"), bool) else None
    notes = body.get("notes") if isinstance(body.get("notes"), bool) else None
    said = body.get("lines") if isinstance(body.get("lines"), bool) else None
    cards = {k: body[k] for k in ("today", "facts", "jokes", "quotes", "art") if isinstance(body.get(k), bool)}
    screen = hub.screens.show(screen_id, on=on, play=body.get("play"), notes=notes, shows=body.get("shows"), lines=said, cards=cards)
    if not screen: raise HTTPException(404, wording("api.noSuchScreen"))
    if "art" in cards or body.get("shows"): hub.art.poke()
    return _for_screens(_named(screen))


# ---------- paintings (design/tv-art/, C and a channel too) ----------
@app.get("/art")
def art_list():
    """The paintings on this hub, and how getting them is going, for the screens and for the phone's switch."""
    return {"paintings": hub.art.list(), **hub.art.state()}


@app.get("/art/{painting_id}")
def art_file(painting_id: str):
    path = hub.art.file(painting_id)
    if not path: raise HTTPException(404, "no such painting")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=31536000, immutable"})


# Backgrounds are taste, like /look, and use the same household access gate as photos.
@app.get("/backgrounds/photos/{photo_id}")
def background_file(photo_id: str):
    found = hub.backgrounds.file(photo_id)
    if not found: raise HTTPException(404, "no such photo")
    path, ctype = found
    return FileResponse(path, media_type=ctype, headers={"Cache-Control": "private, max-age=31536000, immutable"})


def _background_target(target):
    if target != "home" and not (target.startswith("room:") and target[5:] in hub.home.rooms and target[5:] != "unassigned"):
        raise HTTPException(404, wording("api.roomGone"))


def _background_changed():
    hub._broadcast(json.dumps({"type": "ambient", "ambient": hub.ambient()}))
    return hub.backgrounds.choices()


@app.post("/backgrounds/{target}")
async def background_keep(target: str, request: Request):
    _background_target(target)
    # Stop at the limit while receiving, rather than allocating an unbounded request first.
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > PHOTO_MAX: raise HTTPException(413, wording("api.photoTooLarge"))
        data.extend(chunk)
    try: hub.backgrounds.keep(target, bytes(data))
    except ValueError as e: raise HTTPException(400, str(e))
    return _background_changed()


@app.delete("/backgrounds/{target}")
def background_forget(target: str):
    _background_target(target)
    hub.backgrounds.forget(target)
    return _background_changed()


@app.put("/backgrounds/{target}/picture")
def background_picture(target: str, body: dict):
    """A built-in picture the household chose: a kind, "plain", or null to follow the room's name again."""
    _background_target(target)
    try: hub.room_pictures.choose(target, body.get("picture"))
    except ValueError as e: raise HTTPException(400, str(e))
    _background_changed()
    return hub.room_pictures.chosen


@app.get("/photos/{photo_id}")
def photos_file(photo_id: str):
    found = hub.photos.file(photo_id)
    if not found: raise HTTPException(404, "no such photo")
    path, ctype = found
    return FileResponse(path, media_type=ctype, headers={"Cache-Control": "private, max-age=31536000, immutable"})


@app.post("/photos")
async def photos_add(request: Request):
    """The photo's bytes as the body, already redrawn by the phone. `X-Taken` is when it was taken, in seconds,
    if the phone knew, and `X-Width` and `X-Height` its size. The phone's own name is who it came from."""
    phone = hub.phones.identify(_phone_token(request))
    try: taken = float(request.headers.get("x-taken") or "") or None
    except ValueError: taken = None
    try: size = (int(request.headers["x-width"]), int(request.headers["x-height"]))
    except (KeyError, ValueError): size = None
    try:
        photo = hub.photos.add(await request.body(), by=(phone or {}).get("name"), taken=taken, size=size)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return _for_screens(photo)


@app.delete("/photos/{photo_id}")
def photos_remove(photo_id: str):
    if not hub.photos.remove(photo_id): raise HTTPException(404, wording("api.noSuchPhoto"))
    return _for_screens({"ok": True})


@app.get("/music")
async def music(room: str | None = None):
    """The pane's two sides (design/music/RoomA): what to play -- again, radio, the household's own -- and where, this room
    first. `again` is every room's last two, for the speakers' cards."""
    hub.ready()
    out = await hub.music.catalog(room)
    return {**out, "rooms": _music_rooms(room), "again_by_room": {r: hub.music.again(r) for r in hub.music.rooms()}}


@app.get("/music/find")
async def music_find(q: str = ""):
    hub.ready()
    try: return {"items": await hub.music.find(q)}
    except MusicError as e: raise HTTPException(409, str(e))
    except Exception as e:
        log.warning("music search failed: %s", e)
        raise HTTPException(502, wording("api.musicSearchFailed"))


def _music_item(body: dict) -> dict:
    it = (body or {}).get("item") or {}
    if not isinstance(it, dict) or not it.get("uri") or not it.get("name") or it.get("kind") not in ("radio", "playlist", "album", "track", "artist"):
        raise HTTPException(400, wording("api.sayWhatToPlay"))
    return {k: it.get(k) for k in ("uri", "name", "kind", "by", "art")}


@app.post("/music/play")
async def music_play(body: dict):
    """{"item": {...}, "rooms": [room ids]} or "everywhere": true. The first room leads; the rest play in step with it."""
    hub.ready()
    item = _music_item(body)
    rooms = hub.music.rooms() if body.get("everywhere") else [r for r in body.get("rooms") or [] if isinstance(r, str)]
    if not rooms: raise HTTPException(400, wording("api.sayWhichRoom"))
    try: return {"ok": True, **await hub.music.play(item, rooms)}
    except MusicError as e: raise HTTPException(409, str(e))
    except Exception as e:
        log.warning("the speaker refused: %s", e)
        raise HTTPException(502, wording("api.speakerRefused"))


@app.post("/music/join")
async def music_join(body: dict):
    """{"room": the room to add, "into": the room whose music it joins}."""
    hub.ready()
    try: await hub.music.join(str(body.get("room") or ""), str(body.get("into") or ""))
    except MusicError as e: raise HTTPException(409, str(e))
    except Exception as e:
        log.warning("the speaker refused: %s", e)
        raise HTTPException(502, wording("api.speakerRefused"))
    return {"ok": True}


@app.post("/music/leave")
async def music_leave(body: dict):
    hub.ready()
    try: await hub.music.leave(str(body.get("room") or ""))
    except MusicError as e: raise HTTPException(409, str(e))
    except Exception as e:
        log.warning("the speaker refused: %s", e)
        raise HTTPException(502, wording("api.speakerRefused"))
    return {"ok": True}


@app.post("/music/stop")
async def music_stop(body: dict):
    hub.ready()
    rooms = hub.music.rooms() if body.get("everywhere") else [r for r in body.get("rooms") or [] if isinstance(r, str)]
    try: return {"ok": True, "devices": [d.id for d in await hub.music.stop(rooms)]}
    except MusicError as e: raise HTTPException(409, str(e))


# ---------- health ----------
@app.post("/drivers/{part_id}/retry")
async def retry_part(part_id: str):
    """Try a part of the driver layer again -- the Z-Wave radio, Matter, Messages -- after a person has put
    right whatever it complained about. Without this the only answer to "Z-Wave radio is not running" was to
    wait out a five-minute backoff with nothing on the screen saying so."""
    hub.ready()
    try: await hub.provision.retry_part(part_id)
    except KeyError: raise HTTPException(404, wording("api.unknownPart"))
    except Exception as e: raise HTTPException(502, wording("api.couldNotRetry", why=e))
    return {"ok": True, "drivers": hub.provision.summary()}


@app.get("/health")
def health():
    """What needs a look, in plain words: [{"kind", "text", "since", "subject"}]. Empty is good news."""
    return {"notes": hub.health.notes() if hub.driver == "ready" else []}


@app.get("/glance")
def glance():
    """How the house is, in a few words, for a phone's home screen: docs/apps.md, What the page gives the shell."""
    hub.ready()
    return glance_of(hub)


# ---------- backup and restore ----------
@app.get("/backup")
def backup():
    """The house as one .tar.gz. Behind the settings code: it holds the engine's key and the code's hash.

    And on a hub that has NO code, behind having one. Every other gated route is a change to the
    house, which a household can undo; this one is a copy of it walking out of the door -- the
    radios' network keys, the accounts' sign-ins and the hub's own certificate authority, in one
    file, to anybody who can reach the hub. Setup requires a code now, so this is the hub that was
    set up before it did, and the answer is a sentence naming the fix rather than a file.
    """
    if not hub.lock.locked:
        raise HTTPException(403, wording("api.backupNeedsPasscode"))
    path = hub.backup.make()
    return FileResponse(path, media_type="application/gzip", filename=path.name, background=BackgroundTask(shutil.rmtree, path.parent, True))


@app.post("/restore")
async def restore(request: Request):
    """The archive as the request body. Parked for the host, which stops the house, unpacks and starts it again."""
    try: return hub.backup.receive(await request.body())
    except ValueError as e: raise HTTPException(400, str(e))



@app.get("/handover")
async def handover_ask():
    """What Moving out would take and leave, in this house (design/leaving/, B). Open, like /restart's ask."""
    return await hub.handover.ask()


@app.post("/handover")
async def handover(request: Request):
    """Moving out: the people go, the house stays, for the next people. Behind the code, and only in the house."""
    if request.state.away:
        raise HTTPException(403, wording("api.handoverInHouse"))
    try: done = await hub.handover.run(who=_who(request))
    except PermissionError as e: raise HTTPException(403, str(e))
    except ValueError as e: raise HTTPException(409, str(e))
    await hub.elyir.unlink()   # the account was the people's, and they are the ones leaving
    return done


@app.post("/reset")
async def reset(request: Request):
    """Start over: erase the house and open on Welcome (design/leaving/, B). Behind the code, and only in the house:
    a phone outside could not see what it was erasing, and nobody would be there to set the hub up again."""
    if request.state.away:
        raise HTTPException(403, wording("api.startOverInHouse"))
    try: done = await asyncio.to_thread(hub.backup.start_over, who=_who(request))
    except PermissionError as e: raise HTTPException(403, str(e))
    except ValueError as e: raise HTTPException(409, str(e))
    await hub.elyir.unlink()
    return done

# ---------- updates ----------
@app.get("/alive")
def alive():
    """The host asking whether the house came back after an update. See docs/updates.md, piece 1.

    Open to strangers, because the host running host/update.sh is one: it has no phone cookie and no
    settings code, and an undo that depended on a pairing decision would be an undo that stopped
    working the day somebody removed a phone. It carries the build and nothing about the house.
    """
    return {"ok": True, "version": hub.updates.version, "commit": hub.updates.commit[:12]}


@app.get("/update")
def update_status(): return hub.updates.summary()


@app.post("/update/check")
async def update_check():
    """The panel opened This hub: look for a newer build now. Throttled; changes nothing in the house, so no code."""
    return await hub.updates.check_now()


@app.get("/update/ask")
def update_ask(request: Request):
    """What installing this update would cost, in this house, right now.

    Open, exactly like /restart's sheet and for the same reason: one that demanded the code before it
    would say what the button does is a sheet nobody reads. Every word of it is written in the brain,
    because what keeps working, what stops and how long it takes are facts about THIS house.
    """
    return hub.updates.ask(away=request.state.away)


@app.post("/update")
def update_request(request: Request):
    """Install the update: the host does it, the panel watches. Behind the settings code."""
    try: return hub.updates.request(who=_who(request))
    except ValueError as e: raise HTTPException(409, str(e))


@app.get("/update/notes")
def update_notes():
    """What changed: this build's own notes, and every release before it the image carries."""
    return {"notes": hub.updates.notes(), "history": notes_mod.history()}


@app.post("/update/notes/seen")
def update_notes_seen():
    """Somebody read what was new. Dismissing a card is not a change to the house, so no code."""
    return hub.updates.read_notes()


@app.post("/update/auto")
def update_auto(body: dict):
    """{"auto": true|false}: whether this hub installs updates in the night without being asked."""
    return hub.updates.set_auto(bool(body.get("auto")))


# ---------- turning it off and on again ----------
@app.get("/restart")
def restart_ask(request: Request, rung: str | None = None):
    """What a restart at this rung would cost, in this house, right now.

    Every word of the sheet is written here rather than in the panel, the way Needs a look's buttons
    are: the panel does not know what it is looking at. `may` is whether THIS phone may go through
    with it, so a guest's sheet can say so instead of offering a button that answers 401.
    """
    return {**hub.restart.ask(rung, away=request.state.away), "may": _may_restart(request)}


@app.post("/restart")
def restart_go(body: dict, request: Request):
    """Restart, at the rung the body names. Behind the settings code, and behind more than the code."""
    if not _may_restart(request):
        raise HTTPException(403, wording("api.restartNeedsPasscode"))
    try:
        return hub.restart.go(str(body.get("rung") or "hub"), _who(request),
                              away=request.state.away, understood=bool(body.get("understood")))
    except ValueError as e: raise HTTPException(409, str(e))


def _may_restart(request: Request) -> bool:
    """Who may take the house down.

    The code is not enough. It is one secret the whole house shares and it gets read out in kitchens,
    which is the argument phones.holds_keys() already makes about handing out keys -- and a restart is
    the same size of thing: a phone let in at a wall for the weekend runs the house and may not take
    it down. The wall itself may, and refusing it would be theater: whoever is standing at it can
    reach the plug. A house with no code has no phones and locks nothing, which is how a hub starts.
    """
    if not hub.lock.locked: return True
    return holds_keys(request.state.phone)


def _who(request: Request) -> str:
    """Whose tap it was, for the line in the log. A household should be able to see that the hub went
    down at three in the morning and that nobody in the house asked it to."""
    p = request.state.phone or {}
    return p.get("name") or (wording("api.whoPhone") if p else wording("api.whoWall"))


# ---------- the house's own address, for reaching it from outside ----------
@app.get("/address")
def address(): return hub.address.summary()


@app.post("/address")
def address_claim(body: dict, request: Request):
    """Set the house up to work away from home, under a name made up here ({"name"} only for a hub's own tools). For
    the screens that keep the house, like a restart."""
    if not _may_restart(request): raise HTTPException(403, wording("api.addressChosenWhere"))
    try: return hub.address.claim(str(body.get("name") or ""), _who(request))
    except LookupError as e: raise HTTPException(409, e.args[0])
    except ValueError as e: raise HTTPException(422, str(e))
    except Unreachable as e: raise HTTPException(503, str(e))


@app.post("/address/pay")
def address_pay(request: Request):
    """A fresh link for the wall's code to the payment page, for a house being set up to work away from home."""
    if not _may_restart(request): raise HTTPException(403, wording("api.addressPaidWhere"))
    try: pay = hub.address.pay_link()
    except Unreachable as e: raise HTTPException(503, str(e))
    if not pay: raise HTTPException(409, wording("api.nothingToPay"))
    return {"pay": pay}


@app.post("/address/{want}")
def address_turn(want: str, request: Request):
    """on or off: whether the house can be reached from outside. The address is kept either way."""
    if want not in ("on", "off"): raise HTTPException(404)
    if not _may_restart(request): raise HTTPException(403, wording("api.addressTurnPasscode"))
    try: return hub.address.turn(want == "on", _who(request))
    except ValueError as e: raise HTTPException(409, str(e))


@app.delete("/address")
def address_forget(request: Request):
    """Give the address back. Anyone may have it after this."""
    if not _may_restart(request): raise HTTPException(403, wording("api.addressGiveBackPasscode"))
    return hub.address.forget(_who(request))


# ---------- for working on the hub (design/developer/, B) ----------
@app.get("/developer")
def developer(): return hub.developer.summary()


@app.post("/developer/show")
def developer_show(request: Request):
    """Whether This house lists the page. Unset, it is listed exactly when the hub is not on releases."""
    if not _may_restart(request): raise HTTPException(403, wording("api.developerPagePasscode"))
    return hub.developer.show(True)


@app.post("/developer/hide")
def developer_hide(request: Request):
    if not _may_restart(request): raise HTTPException(403, wording("api.developerPagePasscode"))
    return hub.developer.show(False)


@app.post("/developer/channel")
def developer_channel(body: dict, request: Request):
    """{"channel": "release" | "main" | "development" | <branch>}: what this hub follows. The host moves it, as an update."""
    if not _may_restart(request): raise HTTPException(403, wording("api.followPasscode"))
    try: return hub.developer.choose_channel(str(body.get("channel") or ""))
    except ValueError as e: raise HTTPException(400, str(e))


@app.get("/developer/github-keys")
def developer_github_keys(request: Request, user: str = ""):
    if not _may_restart(request): raise HTTPException(403, wording("api.addKeyPasscode"))
    try: return {"keys": hub.developer.github_keys(user.strip())}
    except ValueError as e: raise HTTPException(400, str(e))


def _may_ssh(request: Request) -> None:
    if not _may_restart(request): raise HTTPException(403, wording("api.signInPasscode"))
    if request.state.away: raise HTTPException(403, wording("api.signInAtHome"))


@app.post("/developer/ssh/keys")
def developer_ssh_add(body: dict, request: Request):
    """{"keys": [authorized_keys lines], "source": "pasted" | "github:<user>"}"""
    _may_ssh(request)
    keys = body.get("keys")
    if not isinstance(keys, list): raise HTTPException(400, wording("api.noKeyInThat"))
    try: return hub.developer.add_keys([str(k) for k in keys], str(body.get("source") or "pasted"))
    except ValueError as e: raise HTTPException(400, str(e))


@app.delete("/developer/ssh/keys/{fingerprint:path}")
def developer_ssh_remove(fingerprint: str, request: Request):
    _may_ssh(request)
    try: return hub.developer.remove_key(fingerprint)
    except KeyError: raise HTTPException(404, wording("api.unknownKey"))


@app.post("/developer/ssh")
def developer_ssh(body: dict, request: Request):
    """{"on": true | false}. On needs a key: with none, nothing could sign in anyway."""
    _may_ssh(request)
    try: return hub.developer.set_ssh(bool(body.get("on")))
    except ValueError as e: raise HTTPException(400, str(e))


@app.post("/developer/screens/update")
def developer_screens_update(request: Request):
    if not _may_restart(request): raise HTTPException(403, wording("api.updateScreensPasscode"))
    return hub.developer.update_screen(None)


@app.post("/developer/screens/{unit}/update")
def developer_screen_update(unit: str, request: Request):
    if not _may_restart(request): raise HTTPException(403, wording("api.updateScreenPasscode"))
    try: return hub.developer.update_screen(unit)
    except KeyError: raise HTTPException(404, wording("api.screenNotHeard"))


@app.post("/thermostats/ask")
async def thermostats_ask(body: dict, request: Request):
    """A Nest on our software, on this Wi-Fi, asking to join (hub/thermostat_door.py). Open, because it has no login yet;
    it is answered only while somebody is on Add, never from away, and never before a Yes on its own screen."""
    if request.state.away or request.state.setup: raise HTTPException(403)
    try: return await hub.thermostat_door.ask(body.get("unit"), body.get("key"), str(body.get("model") or ""))
    except DoorError as e: raise HTTPException(e.status, e.words)


@app.post("/thermostats/answer")
async def thermostats_answer(body: dict, request: Request):
    """Yes or Not now, pressed on the thermostat's own screen. Yes is the press, and is answered with the login, sealed."""
    if request.state.away or request.state.setup: raise HTTPException(403)
    try: return await hub.thermostat_door.answer(body.get("unit"), body.get("key"), body.get("yes") is True)
    except DoorError as e: raise HTTPException(e.status, e.words)


@app.post("/thermostats/instead")
async def thermostats_instead(body: dict):
    """It is instead of this one: the takeover, from the knock's own sheet."""
    hub.ready()
    try: return await hub.thermostat_door.instead(str(body.get("from") or ""))
    except (DoorError, ReplaceError) as e: raise HTTPException(e.status, e.words)


@app.post("/thermostats/as-well")
async def thermostats_as_well():
    """It is a thermostat as well as the others: on to its room."""
    hub.ready()
    try: return await hub.thermostat_door.as_well()
    except DoorError as e: raise HTTPException(e.status, e.words)


@app.post("/screens/report")
def screens_report(body: dict, request: Request):
    """A screen's own unit, once a minute (startup/screen-report.sh): what it runs. The answer says whether to update now."""
    if request.state.away: raise HTTPException(403)
    try: return hub.developer.report(body or {}, request.client.host if request.client else "")
    except PermissionError: raise HTTPException(403, wording("api.screenKeyChanged"))
    except ValueError: raise HTTPException(400)


# ---------- the assistant: writes and explains, never runs ----------
@app.get("/assistant")
def assistant_status(): return hub.assistant.status()


@app.post("/assistant/key")
async def assistant_key(body: dict):
    """{"key": "..."}: remember the key after one call proves it; an empty key forgets it."""
    try: return await hub.assistant.set_key(body.get("key", ""))
    except ValueError as e: raise HTTPException(400, str(e))


@app.get("/drafts")
def drafts(): return hub.assistant.drafts()


@app.post("/drafts")
async def make_draft(body: dict):
    """{"text": "when I leave, everything off"} -> a draft rule, waiting for approval. Nothing runs."""
    hub.ready()
    try: return await hub.assistant.draft(body.get("text", ""))
    except AssistantError as e: raise HTTPException(e.status, str(e))


@app.post("/drafts/suggest")
def suggest_drafts():
    """Look for habits now instead of waiting for the daily pass. Adds drafts at most; runs nothing."""
    hub.ready()
    return {"added": hub.assistant.suggest()}


@app.post("/drafts/{rule_id}/approve")
def approve_draft(rule_id: str):
    try: return hub.assistant.approve(rule_id)
    except AssistantError as e: raise HTTPException(e.status, str(e))
    except ValueError as e: raise HTTPException(422, str(e))


@app.delete("/drafts/{rule_id}")
def discard_draft(rule_id: str):
    try: hub.assistant.discard(rule_id)
    except AssistantError as e: raise HTTPException(e.status, str(e))
    return {"ok": True}


@app.post("/rooms/{room_id}/explain")
async def explain_room(room_id: str, body: dict | None = None):
    """{"question": "why did the light come on?"} -> prose from the log. The facts are the log's; the words are the model's."""
    hub.ready()
    try: return await hub.assistant.explain(room_id, (body or {}).get("question"))
    except AssistantError as e: raise HTTPException(e.status, str(e))


@app.get("/presence")
def presence():
    """Who is home: {"somebody": true | false | null, "since", "source": "people" | "alarm" | null, "people": [...], "alarm"}."""
    return hub.presence.as_dict()


# ---------- rules ----------
@app.get("/rules")
def get_rules(): return hub.engine.as_data()


# ---------- what the lights tell you (hub/signals.py, design/signal/) ----------
# Reading the page and trying a row are open, like any tap on a light: a try shows something and puts
# it back. Switching one of the house's four on or off, and saying which end of a strip is the house,
# change what the house does on its own -- gated like a routine's switch.
@app.get("/signals")
async def signals_page(): return await hub.signals.page()


@app.post("/signals/try")
async def signals_try(body: dict):
    hub.ready()
    try: return await hub.signals.try_(str(body.get("of") or ""), str(body.get("how") or "now"))
    except ValueError as e: raise HTTPException(409, str(e))


@app.post("/signals/try/stop")
def signals_stop(): return hub.signals.stop()


@app.post("/signals/ends/show")
async def signals_show_end(body: dict):
    hub.ready()
    try: return await hub.signals.show_end(str(body.get("strip") or ""))
    except ValueError as e: raise HTTPException(404, str(e))


@app.post("/signals/ends")
async def signals_set_end(body: dict):
    try: await hub.signals.set_house_end(str(body.get("strip") or ""), str(body.get("house") or ""))
    except ValueError as e: raise HTTPException(422, str(e))
    return await hub.signals.page()


@app.post("/signals/{mid}/on")
async def signals_on(mid: str, body: dict):
    try: hub.signals.set_on(mid, bool(body.get("on", True)))
    except ValueError as e: raise HTTPException(404, str(e))
    return await hub.signals.page()


@app.put("/rules")
def put_rules(raw: dict):
    """Replace rules.json. Refused, with reasons, unless every rule can run; the old file keeps running meanwhile."""
    try: hub.engine.save(raw)
    except ValueError as e: raise HTTPException(422, str(e))
    return hub.engine.as_data()


@app.post("/rules/{rule_id}/enable")
def enable_rule(rule_id: str, body: dict):
    raw = hub.engine._file()
    row = next((r for r in raw.get("rules", []) if isinstance(r, dict) and r.get("id") == rule_id), None)
    if not row: raise HTTPException(404, wording("api.unknownRule"))
    row["enabled"] = bool(body.get("enabled", True))
    hub.engine.save(raw)
    return {"ok": True, "enabled": row["enabled"]}


@app.post("/rules/new")
def new_rule(body: dict):
    """{"routine": {...}, "bedtime": "22:30"?}: keep one routine, as the card read it back (design/routines/). The
    bedtime comes with it when the card was the first to ask for one, so a routine is never kept for a bedtime
    the house does not have yet."""
    rule = body.get("routine")
    if not isinstance(rule, dict): raise HTTPException(422, wording("api.unknownRule"))
    try:
        if body.get("bedtime"): hub.engine.set_bedtime(str(body["bedtime"]))
        from .commands import _slug
        return hub.engine.add({**rule, "id": _slug(str(rule.get("name") or ""))})
    except ValueError as e: raise HTTPException(422, str(e))


@app.post("/rules/bedtime")
def set_bedtime(body: dict):
    """{"at": "22:30"}: the house's bedtime, which every routine "at bedtime" and the TV's night face follow."""
    try: hub.engine.set_bedtime(str(body.get("at") or ""))
    except ValueError as e: raise HTTPException(422, str(e))
    return hub.engine.bedtime_info()


@app.put("/rules/{rule_id}")
def change_rule(rule_id: str, body: dict):
    """{"routine": {...}}: the routine as the card now has it, in place of what it was."""
    rule = body.get("routine")
    if not isinstance(rule, dict): raise HTTPException(422, wording("api.unknownRule"))
    try:
        if body.get("bedtime"): hub.engine.set_bedtime(str(body["bedtime"]))
        return hub.engine.replace(rule_id, rule)
    except KeyError: raise HTTPException(404, wording("api.unknownRule"))
    except ValueError as e: raise HTTPException(422, str(e))


@app.delete("/rules/{rule_id}")
def remove_rule(rule_id: str):
    """Take one routine away. The panel keeps its row, drained, as the way to put it back until the screen rests."""
    try: return {"removed": hub.engine.remove(rule_id)}
    except KeyError: raise HTTPException(404, wording("api.unknownRule"))


@app.get("/rules/{rule_id}/dry-run")
def dry_run(rule_id: str):
    out = hub.engine.dry_run(rule_id)
    if not out: raise HTTPException(404, wording("api.unknownRule"))
    return out


@app.websocket("/stream")
async def stream(ws: WebSocket):
    # The Matter bridge watches the same broadcasts the panels do, and identifies itself the same way
    # it does on its own routes: it has no cookie because it is not a phone. docs/matter.md.
    refused = _ws_refused(ws, bridge_ok=True)
    if refused: await ws.close(code=refused); return    # 4401: the join screen is the way in; 4403: not from out there
    await ws.accept(**_ws_accept_kwargs(ws)); hub.streams.add(ws)
    try:
        await ws.send_text(json.dumps({"type": "status", "status": hub.status()}))
        while True: await ws.receive_text()
    except WebSocketDisconnect:
        hub.streams.discard(ws)


# Speakers fetch sounds from here (byte ranges served). Mounted before the panel's catch-all below, which would
# otherwise answer every /sounds/... path with its own 404 and the speaker would sit at idle with the title showing.
SOUNDS_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/sounds", StaticFiles(directory=SOUNDS_DIR), name="sounds")

# The wall panel / phone app, built with `npm run build` in ../app. Mounted last so API routes win.
DIST = Path(__file__).resolve().parent.parent.parent / "app" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="app")
