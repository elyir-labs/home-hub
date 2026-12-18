# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A door sensor of our own, without a sensor or a radio.

design/door-sensor/, B: found nearby, one press, which door, then the door seen open and shut before
the page says Done. These hold that order, the bytes the two ends share, and what the driver layer is
told, so the day a real sensor is on the bench the only new thing is the radio.
"""
import asyncio, json, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace

from hub.door_sensor import DOORS, FRESH, NOT_YET, DoorSensors, id_from_uuid, said, uuid_of
from hub.settings import Settings

VECTORS = json.loads((Path(__file__).parents[2] / "sensor" / "tests" / "advert-vectors.json").read_text())
ID = VECTORS["id"]
NEW = bytes.fromhex(VECTORS["new_shut"]["hex"])
UUID = bytes.fromhex(VECTORS["uuid"]["hex"])


class FakeHA:
    def __init__(self): self.published = []
    async def call(self, domain, service, target=None, **kw): self.published.append((kw["topic"], kw["payload"]))
    def last(self, topic): return next((p for t, p in reversed(self.published) if t == topic), None)


class FakeHub:
    def __init__(self, tmp):
        self.settings = Settings(Path(tmp) / "settings.json")
        self.ha = FakeHA()
        self.home = SimpleNamespace(rooms={"hall": SimpleNamespace(name="Hall"), "kitchen": SimpleNamespace(name="Kitchen")})
        self.log = SimpleNamespace(add=lambda *a, **k: None)
        self.pushed = []
    def _broadcast(self, msg): self.pushed.append(json.loads(msg)["door_sensor"]["state"])


async def turn(times=20):
    for _ in range(times): await asyncio.sleep(0)


def house(tmp, join=True):
    hub = FakeHub(tmp)
    d = DoorSensors(hub)
    d.joined_with = []
    if join:
        async def let_in(id_, ear): d.joined_with.append((id_, ear))
        d.join = let_in
    return hub, d


async def let_in_and_named(d, door="Front door", room="hall"):
    d.heard("hub", NEW, -50)
    d.begin()
    d.pressed("hub", UUID, -50)
    await turn()
    await d.which(door, room)


class TheBytesTheTwoEndsShare(unittest.TestCase):

    def test_every_case_the_firmware_is_held_to_reads_the_same_here(self):
        for name, v in VECTORS.items():
            if name in ("id", "uuid"): continue
            got = said(bytes.fromhex(v["hex"]))
            self.assertEqual(got["id"], ID, name)
            for k in ("open", "joining", "joined", "millivolts", "seq"):
                self.assertEqual(got[k], v[k], f"{name}: {k}")

    def test_the_name_it_joins_under_is_the_firmwares(self):
        self.assertEqual(uuid_of(ID), UUID)
        self.assertEqual(id_from_uuid(UUID), ID)

    def test_somebody_elses_advertisement_is_not_ours(self):
        for other in (b"", NEW[:-1], bytes([0x4c, 0x00]) + NEW[2:], NEW[:2] + b"\x00" + NEW[3:], NEW[:3] + b"\x02" + NEW[4:]):
            self.assertIsNone(said(other))
        self.assertIsNone(id_from_uuid(bytes(16)))
        self.assertIsNone(id_from_uuid(UUID[:-1] + b"\x01"))


class AddingOne(unittest.TestCase):

    def test_the_whole_conversation_in_the_order_the_board_draws_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                self.assertEqual(d.status()["state"], "none")
                self.assertTrue(d.heard("hub", NEW, -50))
                self.assertEqual(d.status()["state"], "here")
                self.assertEqual(d.begin()["state"], "press")
                d.pressed("08388e", UUID, -48)
                await turn()
                self.assertEqual(d.joined_with, [(ID, "08388e")])
                st = d.status()
                self.assertEqual((st["state"], st["doors"]), ("which", list(DOORS)))
                st = await d.which("Front door", "hall")
                self.assertEqual((st["state"], st["seen"]), ("testing", {"open": False, "shut": False}))
                d.moved(ID, True)
                self.assertEqual(d.status()["seen"], {"open": True, "shut": False})
                d.moved(ID, False)
                await turn()
                self.assertEqual(d.status()["state"], "done")
            asyncio.run(go())
            self.assertEqual(hub.pushed, ["here", "press", "joining", "which", "testing", "testing", "done"])
            self.assertTrue(Settings(Path(tmp) / "settings.json").get("door_sensors")[ID]["tested"])

    def test_a_press_nobody_asked_for_lets_nothing_in(self):
        """The row is on the page and nobody has tapped Set up: a press on the sensor is not consent to anything."""
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                d.heard("hub", NEW, -50)
                d.pressed("hub", UUID, -50)
                await turn()
            asyncio.run(go())
            self.assertEqual((d.status()["state"], d.joined_with), ("here", []))

    def test_a_hub_that_cannot_let_one_in_says_so(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp, join=False)
            async def go():
                d.heard("hub", NEW, -50); d.begin(); d.pressed("hub", UUID, -50)
                await turn()
            asyncio.run(go())
            st = d.status()
            self.assertEqual((st["state"], st["text"]), ("failed", NOT_YET))
            self.assertEqual(d.kept, {})

    def test_shut_then_open_counts_as_much_as_open_then_shut(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                await let_in_and_named(d)
                d.moved(ID, False); d.moved(ID, True)
                await turn()
            asyncio.run(go())
            self.assertEqual(d.status()["state"], "done")

    def test_it_needs_a_door_and_a_room_the_house_has(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                d.heard("hub", NEW, -50); d.begin(); d.pressed("hub", UUID, -50)
                await turn()
                with self.assertRaises(ValueError): await d.which("  ", "hall")
                with self.assertRaises(ValueError): await d.which("Front door", "attic")
                st = await d.which("  Side   gate ", "kitchen")
                self.assertEqual(st["door"], "Side gate")
            asyncio.run(go())

    def test_a_sensor_that_stops_asking_leaves_the_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub = FakeHub(tmp)
            clock = [1000.0]
            d = DoorSensors(hub, now=lambda: clock[0])
            d.heard("hub", NEW, -50)
            clock[0] += FRESH - 1; d.forget_stale()
            self.assertEqual(d.status()["state"], "here")
            clock[0] += 2; d.forget_stale()
            self.assertEqual(d.status()["state"], "none")

    def test_it_is_not_taken_from_somebody_in_the_middle_of_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub = FakeHub(tmp)
            clock = [1000.0]
            d = DoorSensors(hub, now=lambda: clock[0])
            d.heard("hub", NEW, -50); d.begin()
            clock[0] += FRESH * 10; d.forget_stale()
            self.assertEqual(d.status()["state"], "press")

    def test_how_well_it_is_heard_is_said_in_two_words(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            d.heard("hub", NEW, -60)
            self.assertEqual(d.status()["hears"], "well")
            d.heard("hub", NEW, -82)
            self.assertEqual(d.status()["hears"], "faintly")


class FinishLater(unittest.TestCase):

    def test_it_keeps_its_place_and_is_not_on_a_door_yet(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                await let_in_and_named(d)
                d.moved(ID, True)
                d.later()
            asyncio.run(go())
            st = d.status()
            self.assertEqual(st["state"], "none")
            self.assertEqual(st["sensors"], [{"id": ID, "door": "Front door", "room": "hall", "on_a_door": False, "open": True}])

    def test_tapping_it_comes_back_to_the_step_it_stopped_at(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                await let_in_and_named(d)
                d.later()
                self.assertEqual(d.revisit(ID)["state"], "testing")
                d.moved(ID, True); d.moved(ID, False)
                await turn()
                self.assertEqual(d.status()["state"], "done")
                d.later()
                with self.assertRaises(ValueError): d.revisit(ID)
            asyncio.run(go())

    def test_a_brain_that_restarts_still_knows_the_sensor(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                await let_in_and_named(d)
                d.later()
            asyncio.run(go())
            again = DoorSensors(FakeHub(tmp))
            self.assertEqual(again.status()["sensors"][0]["door"], "Front door")
            self.assertTrue(again.heard("hub", NEW, -50))
            self.assertEqual(again.status()["state"], "none", "a sensor the house has is not asked about again")


class WhatTheDriverLayerIsTold(unittest.TestCase):

    def test_it_is_announced_as_an_ordinary_door_sensor_in_its_room(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            asyncio.run(let_in_and_named(d))
            cfg = json.loads(hub.ha.last(f"homeassistant/binary_sensor/elyir_door_{ID}/config"))
            self.assertEqual(cfg["device_class"], "door")
            self.assertEqual(cfg["device"]["name"], "Front door")
            self.assertEqual(cfg["device"]["suggested_area"], "Hall")
            self.assertEqual(cfg["state_topic"], f"doorsensor/{ID}/open")

    def test_a_window_is_a_window(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            asyncio.run(let_in_and_named(d, door="A window"))
            self.assertEqual(json.loads(hub.ha.last(f"homeassistant/binary_sensor/elyir_door_{ID}/config"))["device_class"], "window")

    def test_every_movement_reaches_the_broker_and_stays_there(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                await let_in_and_named(d)
                d.moved(ID, True, millivolts=2960)
                await turn()
                self.assertEqual(hub.ha.last(f"doorsensor/{ID}/open"), "1")
                self.assertEqual(hub.ha.last(f"doorsensor/{ID}/cell"), "2.96")
                d.moved(ID, False)
                await turn()
                self.assertEqual(hub.ha.last(f"doorsensor/{ID}/open"), "0")
            asyncio.run(go())

    def test_a_sensor_the_house_does_not_have_changes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                d.moved("0011223344ff", True)
                await turn()
            asyncio.run(go())
            self.assertEqual(hub.ha.published, [])

    def test_forgetting_one_empties_everything_it_left_on_the_broker(self):
        with tempfile.TemporaryDirectory() as tmp:
            hub, d = house(tmp)
            async def go():
                await let_in_and_named(d)
                self.assertEqual(await d.forget(ID), {"forgotten": "Front door"})
            asyncio.run(go())
            self.assertEqual(hub.ha.last(f"homeassistant/binary_sensor/elyir_door_{ID}/config"), "")
            self.assertEqual(hub.ha.last(f"doorsensor/{ID}/open"), "")
            self.assertEqual(d.status()["sensors"], [])
            self.assertEqual(Settings(Path(tmp) / "settings.json").get("door_sensors"), {})


if __name__ == "__main__":
    unittest.main()
