# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Watching back what the cameras saw (design/camera-recording/, B with C's line, decided 17 December 2026).

The recorder is rented the way the music engine is: Frigate runs beside the hub as an extra (the `cameras` profile in
driver-layer/docker-compose.yml, on a hub big enough to spot people in every frame and with a drive to keep them on),
and none of it reaches the screen. The brain does three things with it.

It SETS IT UP, with nobody watching: one config file, written into Frigate's folder, naming the cameras the house can
hand over. Frigate's own copy of go2rtc reads each one out of the engine's saved connections (a Generic Camera's
address, an ONVIF or HomeKit camera's login), so no camera's address or password passes through here. A camera the
engine reaches only through a maker's cloud (Ring, Nest) has nothing local to record and is left out.

It TELLS what was seen, as moments: a camera's sightings that overlap are one moment, said as what was seen and where
("Somebody and a car at the front door"), never who. A doorbell pressed during one is said too.

It HANDS OVER the pictures and clips. A clip is copied once into the brain's own folder and served from there, because
Frigate's own clip answers every request with the whole file, and a phone's video player asks for pieces.

What is kept: only a sighting of somebody, a car or an animal, from a few seconds before to a few after, for one week,
two or a month as the household chose; Keep it holds one until somebody lets it go. Nothing leaves the house.

Turning it on (design/recording-on/, A, decided 18 December 2026) is asked on the Cameras tab: the brain offers the USB
drives the host found (driver-layer/host/recordings.sh writes recordings.json), and writes recordings.request naming a
want and a drive's serial. The host checks both again, mounts the drive and starts the recorder.
"""
import asyncio, json, logging, os, re, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta
from pathlib import Path

from .health import when
from .words import wording

log = logging.getLogger("hub.recording")

FRIGATE = "http://127.0.0.1:5000"         # the recorder answers on loopback only (driver-layer/docker-compose.yml)
# The config's own version. Without it Frigate "migrates" the file on start and writes it back in a form its
# copy of go2rtc cannot read when a stream has a ? in it (seen with 0.18.4, 17 December 2026).
VERSION = "0.18-0"
KEEP_DAYS = 14
DAYS_OFFERED = (7, 14, 30)
# Who a camera's video goes to, when it is a maker's cloud and not the hub, by the engine's name for the connection.
MAKERS = {"ring": "Ring", "nest": "Nest", "blink": "Blink", "simplisafe": "SimpliSafe", "arlo": "Arlo",
          "eufy_security": "eufy", "tuya": "Tuya", "yi": "YI", "canary": "Canary", "logi_circle": "Logitech"}
REFUSALS = {"hub": "recording.refusedHub", "gone": "recording.refusedGone", "unwritable": "recording.refusedUnwritable",
            "erase": "recording.refusedErase", "open": "recording.refusedOpen", "unplugged": "recording.refusedUnplugged"}
TRACK = ("person", "car", "dog", "cat")
WHO = {"person": "recording.person", "car": "recording.car", "dog": "recording.dog", "cat": "recording.cat"}
# The engine's connections Frigate's go2rtc can read a camera out of (go2rtc's internal/hass importConfig).
IMPORTED = ("generic", "onvif", "homekit_controller")
JOIN = 10                 # seconds between two sightings on one camera that still makes them one moment
RANG = 30                 # how near a doorbell press has to be to a moment to be part of it
CLIPS_KEPT = 40           # clips copied into the brain's folder before the oldest are let go
DAYS = ("today", "yesterday", "week")


def stream_name(device_id: str) -> str:
    """Frigate's name for a camera: letters, digits and underscores, from the engine's id for it."""
    return re.sub(r"[^a-z0-9_]", "_", device_id.lower().removeprefix("camera."))


def safe_title(title: str) -> bool:
    """Frigate writes the go2rtc config back out unquoted, so a title with any of these breaks every stream."""
    return bool(title) and not re.search(r"[?#,\[\]{}&*!|>'\"%@`]", title) and not title.startswith(("-", ":"))


def detector(accel: str, encoder: str) -> tuple[dict, dict | None]:
    """What spots people in the frames, and the model it uses, by what the host measured (driver-layer/host-tier.sh).
    An Intel graphics chip runs the OpenVINO model Frigate's x86 image carries; a Coral runs its own; anything else
    gets the processor, which host-tier only allows on a box big enough to afford it."""
    if accel == "coral":
        return {"coral": {"type": "edgetpu", "device": "pci" if os.path.exists("/dev/apex_0") else "usb"}}, None
    if encoder == "intel":
        return ({"ov": {"type": "openvino", "device": "GPU"}},
                {"width": 300, "height": 300, "input_tensor": "nhwc", "input_pixel_format": "bgr",
                 "path": "/openvino-model/ssdlite_mobilenet_v2.xml", "labelmap_path": "/openvino-model/coco_91cl_bkgr.txt"})
    return {"cpu": {"type": "cpu"}}, None


def config(cameras: list[tuple[str, str]], accel: str = "none", encoder: str = "none", days: int = KEEP_DAYS) -> dict:
    """Frigate's whole config for these cameras: [(device id, the engine's title for its connection)]. Pure, so the
    file only changes when the house does, and Frigate only restarts then."""
    streams, cams = {}, {}
    for device_id, title in sorted(cameras):
        name = stream_name(device_id)
        streams[name] = [f"hass:{title}"]
        cams[name] = {
            "ffmpeg": {"inputs": [{"path": f"rtsp://127.0.0.1:8554/{name}", "input_args": "preset-rtsp-restream",
                                   "roles": ["detect", "record"]}]},
            "detect": {"enabled": True, "fps": 5},
        }
    detectors, model = detector(accel, encoder)
    out = {
        "version": VERSION,
        "mqtt": {"enabled": False},
        "go2rtc": {"hass": {"config": "/homeassistant"}, "streams": streams},
        "cameras": cams,
        "detectors": detectors,
        "record": {"enabled": True, "continuous": {"days": 0}, "motion": {"days": 0},
                   "alerts": {"retain": {"days": days, "mode": "motion"}},
                   "detections": {"retain": {"days": days, "mode": "motion"}}},
        "snapshots": {"enabled": True, "retain": {"default": days}},
        "objects": {"track": list(TRACK)},
    }
    if encoder == "intel": out["ffmpeg"] = {"hwaccel_args": "preset-vaapi"}
    if model: out["model"] = model
    return out


def window(day: str, now: float, tz) -> tuple[float, float]:
    """The span a day word covers, in the house's own time."""
    n = datetime.fromtimestamp(now, tz)
    midnight = n.replace(hour=0, minute=0, second=0, microsecond=0)
    if day == "yesterday": return (midnight - timedelta(days=1)).timestamp(), midnight.timestamp()
    if day == "week": return (midnight - timedelta(days=6)).timestamp(), now
    return midnight.timestamp(), now


def place(room: str) -> str:
    """Where, as words after what was seen: "at the front door", "in the backyard", "in Jordan's room"."""
    name = (room or "").strip()
    if not name: return ""
    low = name.lower()
    whose = "'" in low or low.startswith("the ")
    spot = name if whose else wording("recording.the", room=low)
    at = any(w in low.split() for w in ("door", "porch", "gate", "entry", "entrance", "garage", "doorway", "stoop"))
    return wording("recording.at" if at else "recording.in", place=spot)


def said(labels: list[str], room: str) -> str:
    """What a moment says it saw: "Someone at the front door", "Someone and a car in the driveway"."""
    seen = [wording(WHO[l]) for l in TRACK if l in labels] or [wording("recording.unknown")]
    what = seen[0] if len(seen) == 1 else wording("recording.both", first=", ".join(seen[:-1]), last=seen[-1])
    where = place(room)
    return (what[0].upper() + what[1:]) + (f" {where}" if where else "")


def moments(events: list[dict], cameras: dict[str, str], rooms: dict[str, str], rings: dict[str, list[float]],
            seen: set, now: float, tz) -> list[dict]:
    """Frigate's sightings as the house's moments, newest first. `cameras` is Frigate's name -> device id, `rooms`
    device id -> room name, `rings` device id -> when its bell was pressed."""
    by_cam: dict[str, list[dict]] = {}
    for e in events:
        if e.get("camera") in cameras and e.get("label") in TRACK and e.get("has_clip"):
            by_cam.setdefault(e["camera"], []).append(e)
    out = []
    for cam, evs in by_cam.items():
        dev = cameras[cam]
        group: list[dict] = []
        for e in sorted(evs, key=lambda e: e["start_time"]) + [None]:
            end = max((g.get("end_time") or now) for g in group) if group else 0
            if e is not None and group and e["start_time"] <= end + JOIN:
                group.append(e); continue
            if group:
                start = group[0]["start_time"]
                labels = list(dict.fromkeys(g["label"] for g in group))
                lead = next((g for l in TRACK for g in group if g["label"] == l), group[0])
                ids = [g["id"] for g in group]
                out.append({
                    "id": lead["id"], "events": ids, "camera": dev, "labels": labels,
                    "what": said(labels, rooms.get(dev, "")),
                    "at": start, "seconds": round(end - start), "when": when(start, tz, now),
                    "kept": any(g.get("retain_indefinitely") for g in group),
                    "new": not (set(ids) & seen),
                    "rang": any(start - RANG <= r <= end + RANG for r in rings.get(dev, [])),
                    "going": any(g.get("end_time") is None for g in group),
                })
            group = [e] if e is not None else []
    out.sort(key=lambda m: -m["at"])
    return out


class Recording:
    def __init__(self, hub, folder: Path, base: str = FRIGATE):
        self.hub, self.base = hub, base.rstrip("/")
        self.folder = folder                               # brain-data/frigate: Frigate's /config
        self.clips = folder.parent / "clips"               # copies of clips, for the phone's video player
        self.seen_file = folder.parent / "recording.json"
        self.host_file = folder.parent / "recordings.json"    # what the host found: drives, and where recordings go
        self.request = folder.parent / "recordings.request"
        self._on: tuple[float, bool] = (0.0, False)
        self.names: dict[str, str] = {}                    # Frigate's camera name -> device id, as last written

    # ---- talking to Frigate ----
    def _get(self, path: str, timeout=8):
        with urllib.request.urlopen(f"{self.base}{path}", timeout=timeout) as r: return r.read(), r.headers.get("Content-Type", "")

    def _post(self, path: str, method="POST"):
        req = urllib.request.Request(f"{self.base}{path}", method=method, data=b"" if method == "POST" else None)
        with urllib.request.urlopen(req, timeout=8) as r: return json.loads(r.read() or b"{}")

    def on(self) -> bool:
        """Whether the recorder is running here. Asked at most twice a minute; a hub without one answers no."""
        at, was = self._on
        if time.time() - at < 30: return was
        try: ok = self._get("/api/version", timeout=2)[0].strip() != b""
        except Exception: ok = False
        self._on = (time.time(), ok)
        return ok

    # ---- setting it up ----
    async def sync(self):
        """Write the config for the cameras the house can hand over, and restart the recorder when it changed."""
        off = set(self.hub.settings.get("recording_off") or [])
        cams = [c for c in await self.recordable() if c[0] not in off]
        self.names = {stream_name(d): d for d, _ in cams}
        want = json.dumps(config(cams, os.environ.get("HOST_ACCEL", "none"), os.environ.get("HOST_ENCODER", "none"),
                                 self.days()), indent=1) + "\n"
        path = self.folder / "config.yml"
        if path.exists() and path.read_text() == want: return False
        self.folder.mkdir(parents=True, exist_ok=True)
        path.write_text(want)
        log.info("recorder: config written for %d cameras", len(cams))
        if self.on():
            try: await asyncio.to_thread(self._post, "/api/restart")
            except Exception as e: log.warning("recorder did not take the restart: %s", e)
        return True

    async def recordable(self) -> list[tuple[str, str]]:
        """[(device id, connection title)] for every camera whose connection Frigate's go2rtc can read."""
        try: rows = list(await self.hub.ha.send("config_entries/get") or [])
        except Exception: return []
        entries = {r["entry_id"]: r for r in rows if r.get("domain") in IMPORTED}
        out, titles = [], set()
        for d in self.hub.home.devices.values():
            e = entries.get(d.entry or "")
            if d.capability != "camera" or not e: continue
            title = e.get("title") or ""
            if not safe_title(title) or title in titles: continue    # one stream per connection
            titles.add(title); out.append((d.id, title))
        return out

    async def why_not(self) -> dict[str, str | None]:
        """Each camera the house has, and who its video goes to when the hub can't record it: a maker's name, or ""
        when the hub can't say. None for a camera it can record."""
        try: rows = list(await self.hub.ha.send("config_entries/get") or [])
        except Exception: rows = []
        domains = {r["entry_id"]: r.get("domain") for r in rows}
        ok = {d for d, _ in await self.recordable()}
        out = {}
        for d in self.hub.home.devices.values():
            if d.capability != "camera": continue
            out[d.id] = None if d.id in ok else MAKERS.get(domains.get(d.entry or "") or "", "")
        return out

    async def keep_up(self):
        """Look for the recorder until it answers, then keep its config in step with the house every ten minutes."""
        while self.hub.driver == "ready":
            try: await self.sync()
            except Exception as e: log.warning("recorder setup: %s", e)
            await asyncio.sleep(600 if self.on() else 120)

    # ---- turning it on and off (design/recording-on/, A) ----
    def days(self) -> int:
        d = self.hub.settings.get("recording_days")
        return d if d in DAYS_OFFERED else KEEP_DAYS

    def _host(self) -> dict:
        try: return json.loads(self.host_file.read_text())
        except Exception: return {}

    def can(self) -> bool:
        """What host-tier.sh measured: a box that can spot people in every frame (docs/host-tiers.md)."""
        return "cameras" in os.environ.get("HOST_CAN", "").split(",")

    async def offer(self) -> dict:
        """Everything the Cameras tab and The hub need to offer recording, change it, or say why it stopped."""
        host = self._host()
        why = await self.why_not()
        off = set(self.hub.settings.get("recording_off") or [])
        devices, rooms = self.hub.home.devices, self.hub.home.rooms
        cams = []
        for dev_id, maker in why.items():
            d = devices[dev_id]
            room = rooms.get(d.room_id)
            cams.append({"id": dev_id, "name": d.name, "room": room.name if room and d.room_id != "unassigned" else "",
                         "can": maker is None, "maker": maker or None, "on": maker is None and dev_id not in off})
        drives = [{"serial": x.get("serial") or "", "model": (x.get("model") or "").strip(), "bytes": int(x.get("bytes") or 0),
                   "free": int(x.get("free") or 0), "writable": bool(x.get("writable")), "recording": bool(x.get("recording"))}
                  for x in host.get("drives") or [] if isinstance(x, dict) and x.get("serial")]
        kept = host.get("drive") if isinstance(host.get("drive"), dict) else None
        asked = host.get("asked") if isinstance(host.get("asked"), dict) else {}
        refused = REFUSALS.get(asked.get("refused") or "")
        return {
            "can": self.can() or bool(host.get("can")),
            "on": bool(host.get("on")),
            "plugged": bool(host.get("mounted")),
            "drive": next((x for x in drives if x["recording"]), None) or ({**kept, "free": 0, "bytes": 0} if kept else None),
            "drives": [x for x in drives if not x["recording"]],
            "days": self.days(), "offered": list(DAYS_OFFERED),
            "cameras": cams,
            "declined": bool(self.hub.settings.get("recording_declined")),
            "busy": self.request.exists(),
            "refused": wording(refused) if refused else None,
        }

    def _ask(self, want: str, **more):
        self.request.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.request.with_suffix(".tmp")
        tmp.write_text(json.dumps({"want": want, "at": time.time(), **more}))
        os.replace(tmp, self.request)

    async def start(self, serial: str, days: int, off: list[str], erase: bool = False) -> dict:
        drive = next((x for x in (await self.offer())["drives"] if x["serial"] == serial), None)
        if not drive: raise ValueError(wording("recording.refusedGone"))
        if not drive["writable"] and not erase: raise ValueError(wording("recording.refusedUnwritable"))
        self.hub.settings.set(recording_days=days if days in DAYS_OFFERED else KEEP_DAYS,
                              recording_off=[i for i in off if isinstance(i, str)][:200], recording_declined=False)
        self._ask("on", serial=serial, erase=bool(erase and not drive["writable"]))
        self.hub.log.add("camera", "recording", None, f"recording to {drive['model'] or 'a USB drive'}", source="user")
        await self.sync()
        return {**await self.offer(), "busy": True}

    async def change(self, days: int | None = None, cameras: dict | None = None) -> dict:
        upd = {}
        if days is not None:
            if days not in DAYS_OFFERED: raise ValueError("not a choice")
            upd["recording_days"] = days
        if cameras:
            off = set(self.hub.settings.get("recording_off") or [])
            for dev_id, on in cameras.items():
                if not isinstance(dev_id, str): continue
                (off.discard if on else off.add)(dev_id)
            upd["recording_off"] = sorted(off)[:200]
        if upd: self.hub.settings.set(**upd)
        await self.sync()
        return await self.offer()

    async def stop(self) -> dict:
        self._ask("off")
        self.hub.log.add("camera", "recording", None, "recording stopped", source="user")
        return {**await self.offer(), "busy": True}

    async def clear(self) -> dict:
        """Delete all clips: the host empties the recordings folder; the brain forgets its copies and what was seen."""
        self._ask("clear")
        for f in self.clips.glob("*.mp4"): f.unlink(missing_ok=True)
        self.seen_file.unlink(missing_ok=True)
        self.hub.log.add("camera", "recording", None, "all clips deleted", source="user")
        return {**await self.offer(), "busy": True}

    def decline(self) -> dict:
        self.hub.settings.set(recording_declined=True)
        return {"declined": True}

    # ---- what it saw ----
    def _seen(self) -> dict:
        try: return json.loads(self.seen_file.read_text())
        except Exception: return {}

    def seen(self, ids: list[str]):
        """Opening a moment takes its New away, on every screen. Kept as long as the moments themselves."""
        now, kept = time.time(), self._seen()
        for i in ids: kept[i] = now
        cut = now - (max(DAYS_OFFERED) + 1) * 86400
        self.seen_file.write_text(json.dumps({k: v for k, v in kept.items() if v > cut}))

    def listing(self, day: str = "today", now: float | None = None) -> dict:
        now = now or time.time()
        if day not in DAYS: day = "today"
        if not self.on():
            host = self._host()
            return {"on": False, "day": day, "moments": [], "cameras": [],
                    "unplugged": bool(host.get("on")) and not host.get("mounted")}
        a, b = window(day, now, self.hub.tz)
        found = self.between(a, b, now)
        out = {"on": True, "day": day, "moments": found or [], "cameras": self.cameras()}
        if found is None: out["trouble"] = True
        return out

    def cameras(self) -> list[str]:
        if not self.names: self.names = {stream_name(d.id): d.id for d in self.hub.home.devices.values() if d.capability == "camera"}
        return [d for d in self.names.values() if d in self.hub.home.devices]

    def between(self, a: float, b: float, now: float | None = None) -> list[dict] | None:
        """The moments that started between a and b, newest first; None when the recorder didn't answer."""
        now = now or time.time()
        self.cameras()
        q = urllib.parse.urlencode({"after": int(a), "before": int(b) + 1, "has_clip": 1, "limit": 500,
                                    "labels": ",".join(TRACK)})
        try: events = json.loads(self._get(f"/api/events?{q}")[0])
        except Exception as e:
            log.warning("recorder list: %s", e)
            return None
        devices = self.hub.home.devices
        rooms = {}
        for dev_id in self.names.values():
            d = devices.get(dev_id)
            room = self.hub.home.rooms.get(d.room_id) if d else None
            rooms[dev_id] = room.name if room and d.room_id != "unassigned" else ""
        rings: dict[str, list[float]] = {}
        for r in self.hub.log.recent(500, kinds=("camera",), since=a - RANG, until=b + RANG):
            if r.get("new") == "rang": rings.setdefault(r["subject"], []).append(r["ts"])
        return moments(events, self.names, rooms, rings, set(self._seen()), now, self.hub.tz)

    def line(self, since: float, now: float | None = None) -> dict | None:
        """What happened's first row: how many times the cameras saw something since the page's window opened, and
        which day of the Cameras tab to open on (design/camera-recording/LineB)."""
        now = now or time.time()
        if not self.on(): return None
        found = self.between(since, now, now)
        if not found: return None
        return seen_line(found, len(self.cameras()), now, self.hub.tz)

    def picture(self, mid: str) -> tuple[bytes, str]:
        return self._get(f"/api/events/{_id(mid)}/thumbnail.jpg")

    def clip(self, mid: str) -> Path:
        """The clip as a file of the brain's own, copied once."""
        mid = _id(mid)
        self.clips.mkdir(parents=True, exist_ok=True)
        path = self.clips / f"{mid}.mp4"
        if path.exists() and path.stat().st_size: return path
        part = path.with_suffix(".part")
        with urllib.request.urlopen(f"{self.base}/api/events/{mid}/clip.mp4", timeout=60) as r, open(part, "wb") as f:
            while chunk := r.read(256 * 1024): f.write(chunk)
        part.replace(path)
        for old in sorted(self.clips.glob("*.mp4"), key=lambda p: p.stat().st_mtime)[:-CLIPS_KEPT]: old.unlink(missing_ok=True)
        return path

    def keep(self, ids: list[str], on: bool):
        """Keep it: Frigate holds the sightings, and their recording, until somebody lets them go."""
        for i in ids: self._post(f"/api/events/{_id(i)}/retain", "POST" if on else "DELETE")


def seen_line(found: list[dict], cameras: int, now: float, tz) -> dict:
    """The row's words and the day it opens: "8 clips from the cameras, the last at 12:42 pm"."""
    last = found[0]["at"]
    w = when(last, tz, now)
    at = wording("recording.atTime", when=w) if ":" in w else w if w == wording("health.yesterday") else wording("recording.onDay", when=w)
    text = wording("recording.lineOne" if cameras == 1 else "recording.line", n=len(found), at=at)
    today = datetime.fromtimestamp(now, tz).date()
    ago = {(today - datetime.fromtimestamp(m["at"], tz).date()).days for m in found}
    day = "today" if ago == {0} else "yesterday" if ago == {1} else "week"
    return {"kind": "cameras", "subject": "cameras", "seconds": 0, "ts": last, "text": text, "when": w,
            "acts": [{"do": wording("recording.seeThem"), "act": "cameras", "to": day}]}


def _id(mid: str) -> str:
    """Frigate's ids are a time and six letters; anything else never reaches a URL."""
    if not re.fullmatch(r"\d+\.\d+-[a-z0-9]+", mid or ""): raise ValueError("not a moment")
    return mid
