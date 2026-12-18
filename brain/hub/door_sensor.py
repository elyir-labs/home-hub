# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A door sensor of our own: hearing it ask, letting it in, and what the house is told about its door.

The screens are design/door-sensor/, B: it shows as found nearby, one press on its button lets it in,
the house asks which door, and it is not done until the door has been seen open and shut. The sensor
is sensor/ in this repository and door/door-sensor.md in the hardware one.

WHAT THIS FILE IS, AND IS NOT YET. It holds the conversation and the house's record of each sensor,
and it is whole and tested with no radio. Three things reach it from outside, and none of them is
wired to a radio yet:

    heard()    an ear heard the plain advertisement a sensor makes before it has a house
    pressed()  an ear heard it open for joining, which only a press on its button does
    moved()    a sensor the house has let in said where its door is

and one thing goes out: `join`, which lets a pressed sensor onto the house's mesh. It is None until
the hub can do that, and the conversation then says so plainly rather than pretending.

THE HOUSE'S HALF NEEDS NOTHING NEW. A sensor that is let in is announced to the driver layer as an
ordinary door sensor over the broker, exactly as a wall switch is by its bridge. From there it is a
`contact` like any other (hub/model.py): its room, a door left open, somebody arriving or leaving.

THE BYTES are the sensor's own (sensor/src/wire.h), and both ends are held to the same file,
sensor/tests/advert-vectors.json, because two decoders that disagree is how a thing gets called
somebody else's.
"""
import asyncio, contextlib, json, logging, time

from .words import wording

log = logging.getLogger("hub.door_sensor")

BASE = "doorsensor"
COMPANY = 0xFFFF          # the standard's identifier for development; wire.h says what replaces it
MARK, PRODUCT = 0xE1, 0x01
OPEN, JOINING, JOINED = 0x01, 0x02, 0x04
UUID_HEAD = b"elyir" + bytes([PRODUCT, 1])

FAINT = -75               # quieter than this from where it is mounted, and the page says so
FRESH = 30.0              # a sensor not heard for this long has stopped asking
DOORS = (wording("door_sensor.frontDoor"), wording("door_sensor.backDoor"), wording("door_sensor.garageDoor"),
         wording("door_sensor.aWindow"))

NOT_YET = wording("door_sensor.cantAddYet")
GONE = wording("door_sensor.stoppedAnswering")


def said(data: bytes) -> dict | None:
    """What a sensor's advertisement says, or None when it is not one of ours."""
    if len(data) != 13 or int.from_bytes(data[:2], "little") != COMPANY or data[2] != MARK or data[3] != PRODUCT:
        return None
    flags = data[4]
    return {"id": data[7:13].hex(), "open": bool(flags & OPEN), "joining": bool(flags & JOINING),
            "joined": bool(flags & JOINED), "millivolts": 1600 + data[5] * 8, "seq": data[6]}


def uuid_of(id_: str) -> bytes:
    """The sixteen bytes a sensor joins the mesh under."""
    return UUID_HEAD + bytes.fromhex(id_) + bytes(3)


def id_from_uuid(uuid: bytes) -> str | None:
    if len(uuid) != 16 or not uuid.startswith(UUID_HEAD) or uuid[13:] != bytes(3): return None
    return uuid[7:13].hex()


class DoorSensors:
    def __init__(self, hub, now=time.time):
        self.hub, self.now = hub, now
        self.kept: dict[str, dict] = dict(hub.settings.get("door_sensors") or {})   # id -> door, room, tested
        self.live: dict[str, dict] = {}       # id -> open, millivolts, rssi, ear, at: what was last heard
        self.job: dict | None = None          # the one conversation: {"id", "state", ...}
        self.join = None                      # async (id, ear) -> None, once the hub can let a sensor in
        self._tasks: set = set()

    def _spawn(self, coro):
        t = asyncio.ensure_future(coro)
        self._tasks.add(t); t.add_done_callback(self._tasks.discard)
        return t

    # ---- what the panel draws ----

    def hears(self, id_: str) -> str | None:
        rssi = (self.live.get(id_) or {}).get("rssi")
        return None if rssi is None else ("faintly" if rssi < FAINT else "well")

    def status(self) -> dict:
        j = self.job or {}
        out = {"state": j.get("state", "none"), "doors": list(DOORS),
               "sensors": [{"id": i, "door": k.get("door"), "room": k.get("room"), "on_a_door": bool(k.get("tested")),
                            "open": (self.live.get(i) or {}).get("open")} for i, k in sorted(self.kept.items())]}
        if j:
            out.update(id=j["id"], hears=self.hears(j["id"]), open=(self.live.get(j["id"]) or {}).get("open"))
            for k in ("door", "room", "seen", "text"):
                if k in j: out[k] = j[k]
        return out

    def _set(self, state: str, **more):
        if self.job is None: return
        self.job.update(state=state, **more)
        self._tell()

    def _tell(self):
        self.hub._broadcast(json.dumps({"type": "door_sensor", "door_sensor": self.status()}))

    def _keep(self):
        self.hub.settings.set(door_sensors=self.kept)

    # ---- what the ears bring ----

    def heard(self, ear: str, data: bytes, rssi: int | None) -> bool:
        """A sensor's plain advertisement, from the hub's own radio or a bridge. True when it was one of ours."""
        what = said(data)
        if not what: return False
        id_ = what["id"]
        self.live[id_] = {**(self.live.get(id_) or {}), "open": what["open"], "millivolts": what["millivolts"],
                          "rssi": rssi, "ear": ear, "at": self.now()}
        if what["joined"] or id_ in self.kept: return True
        if self.job is None:
            self.job = {"id": id_, "state": "here"}
            self._tell()
        return True

    def pressed(self, ear: str, uuid: bytes, rssi: int | None) -> bool:
        """It is open for joining, which only a press on its button does. True when it was one of ours."""
        id_ = id_from_uuid(uuid)
        if not id_: return False
        self.live[id_] = {**(self.live.get(id_) or {}), "rssi": rssi, "ear": ear, "at": self.now()}
        j = self.job
        if j and j["id"] == id_ and j["state"] == "press":
            self._set("joining")
            self._spawn(self._let_in(id_, ear))
        return True

    def moved(self, id_: str, open_: bool, millivolts: int | None = None):
        """A sensor the house has let in said where its door is."""
        if id_ not in self.kept: return
        was = self.live.get(id_) or {}
        self.live[id_] = {**was, "open": open_, "at": self.now(), **({"millivolts": millivolts} if millivolts else {})}
        self._spawn(self._publish(id_, open_))
        j = self.job
        if j and j["id"] == id_ and j["state"] == "testing":
            seen = {**j["seen"], ("open" if open_ else "shut"): True}
            if seen["open"] and seen["shut"]:
                self.kept[id_]["tested"] = True
                self._keep()
                self._set("done", seen=seen)
            else:
                self._set("testing", seen=seen)
        elif was.get("open") != open_:
            self._tell()

    def forget_stale(self):
        """A sensor that has stopped asking leaves the page by itself, unless somebody is in the middle of it."""
        j = self.job
        if j and j["state"] == "here" and self.now() - (self.live.get(j["id"]) or {}).get("at", 0) > FRESH:
            self.job = None
            self._tell()

    # ---- what a person answers ----

    def begin(self) -> dict:
        """Set up was tapped: the page now asks for the press."""
        if not self.job or self.job["state"] not in ("here", "failed"): raise ValueError(wording("door_sensor.noneWaiting"))
        self._set("press", text=None)
        return self.status()

    async def _let_in(self, id_: str, ear: str):
        try:
            if self.join is None: raise RuntimeError(NOT_YET)
            await self.join(id_, ear)
        except Exception as e:
            log.info("door sensor %s: not let in (%s)", id_, e)
            self._set("failed", text=str(e) if str(e) == NOT_YET else GONE)
            return
        self.kept[id_] = {"tested": False}
        self._keep()
        self.hub.log.add("door_sensor", id_, None, "let in", source="user")
        self._set("which")

    async def which(self, door: str, room: str) -> dict:
        """Which door it is for, and the room that door is in. The door is its name."""
        j = self.job
        if not j or j["state"] != "which": raise ValueError(wording("door_sensor.noneBeingAdded"))
        door = " ".join((door or "").split())
        if not door: raise ValueError(wording("door_sensor.sayWhichDoor"))
        if room not in self.hub.home.rooms: raise ValueError(wording("door_sensor.unknownRoom"))
        self.kept[j["id"]].update(door=door, room=room)
        self._keep()
        await self._announce(j["id"])
        self._set("testing", door=door, room=room, seen={"open": False, "shut": False})
        return self.status()

    def later(self) -> dict:
        """Finish later: it keeps its place in the room, and is not on a door yet."""
        if not self.job or self.job["state"] not in ("which", "testing", "done"): raise ValueError(wording("door_sensor.noneBeingAdded"))
        self.job = None
        self._tell()
        return self.status()

    def dismiss(self) -> dict:
        """Not now. Nothing of the house's has gone anywhere, so there is nothing to undo."""
        if self.job and self.job["state"] in ("here", "press", "failed"):
            self.job = None
            self._tell()
        return self.status()

    def revisit(self, id_: str) -> dict:
        """A sensor that is not on a door yet was tapped: back to the step it stopped at."""
        k = self.kept.get(id_)
        if not k or k.get("tested") or self.job: raise ValueError(wording("door_sensor.notWaitingToFinish"))
        if k.get("door"):
            self.job = {"id": id_, "state": "testing", "door": k["door"], "room": k["room"],
                        "seen": {"open": False, "shut": False}}
        else:
            self.job = {"id": id_, "state": "which"}
        self._tell()
        return self.status()

    async def forget(self, id_: str) -> dict:
        """Take a sensor off the house. The sensor itself leaves when its button is held ten seconds."""
        if id_ not in self.kept: raise ValueError(wording("door_sensor.unknownSensor"))
        door = self.kept.pop(id_).get("door")
        self._keep()
        self.live.pop(id_, None)
        if self.job and self.job["id"] == id_: self.job = None
        for topic in (f"homeassistant/binary_sensor/{self._uid(id_)}/config",
                      f"homeassistant/sensor/{self._uid(id_)}_cell/config", f"{BASE}/{id_}/open", f"{BASE}/{id_}/cell"):
            with contextlib.suppress(Exception):
                await self.hub.ha.call("mqtt", "publish", None, topic=topic, payload="", retain=True)
        self.hub.log.add("door_sensor", id_, None, "forgotten", source="user")
        self._tell()
        return {"forgotten": door or wording("door_sensor.theDoorSensor")}

    # ---- the driver layer: an ordinary door sensor, over the broker ----

    @staticmethod
    def _uid(id_: str) -> str: return f"elyir_door_{id_}"

    async def _announce(self, id_: str):
        k = self.kept[id_]
        room = self.hub.home.rooms.get(k.get("room"))
        device = {"identifiers": [self._uid(id_)], "name": k["door"], "manufacturer": "Elyir", "model": "Door sensor",
                  **({"suggested_area": room.name} if room else {})}
        door = {"name": None, "unique_id": self._uid(id_), "device": device,
                "device_class": "window" if "window" in k["door"].lower() else "door",
                "state_topic": f"{BASE}/{id_}/open", "payload_on": "1", "payload_off": "0"}
        cell = {"name": "Battery", "unique_id": f"{self._uid(id_)}_cell", "device": device, "device_class": "voltage",
                "unit_of_measurement": "V", "entity_category": "diagnostic", "state_topic": f"{BASE}/{id_}/cell"}
        await self.hub.ha.call("mqtt", "publish", None, topic=f"homeassistant/binary_sensor/{self._uid(id_)}/config",
                               payload=json.dumps(door), retain=True)
        await self.hub.ha.call("mqtt", "publish", None, topic=f"homeassistant/sensor/{self._uid(id_)}_cell/config",
                               payload=json.dumps(cell), retain=True)
        live = self.live.get(id_) or {}
        if live.get("open") is not None: await self._publish(id_, live["open"])

    async def _publish(self, id_: str, open_: bool):
        with contextlib.suppress(Exception):
            await self.hub.ha.call("mqtt", "publish", None, topic=f"{BASE}/{id_}/open",
                                   payload="1" if open_ else "0", retain=True)
            mv = (self.live.get(id_) or {}).get("millivolts")
            if mv: await self.hub.ha.call("mqtt", "publish", None, topic=f"{BASE}/{id_}/cell",
                                          payload=f"{mv / 1000:.2f}", retain=True)
