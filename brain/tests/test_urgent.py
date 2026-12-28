# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""What may wake somebody: urgent.py, and how pusher.py tells it (design/urgent/, A with B's list).

Run from brain/: .venv/bin/python -m unittest -v
"""
import asyncio, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace as NS
from unittest import mock

from hub import pusher, urgent
from hub.hazards import hazard
from tests.apptest import ApiTest, signing_key, subscription
from tests.test_pusher import CHICAGO, FakeHub, Sender, at, line

DAY = 86400


def thing(id, name, capability, state, since, **attrs):
    return NS(id=id, name=name, capability=capability, state=state, since=since, attrs=attrs)


class Case(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.hub = FakeHub(Path(self.dir.name))
        self.hub.home = NS(devices={}, hazards={}, bells={})
        self.hub.presence = NS(somebody=True)
        self.clock = [at(12)]
        self.sender = Sender()
        self.sam = self.phone("Sam's iPhone")
        self.fresh()

    def fresh(self):
        self.hub.urgent = urgent.Urgent(self.hub)
        self.pusher = pusher.Pusher(self.hub, sender=self.sender, now=lambda: self.clock[0])

    def phone(self, name, **tells):
        p, _ = self.hub.phones._admit(name, "phone", "code")
        self.hub.phones.set_push(p["id"], {"subscription": subscription(f"https://push.example/{name[:3].lower()}"), "vapid": signing_key(), "tz": "America/Chicago", "since": 0})
        if tells: self.hub.phones.set_tells(p["id"], urgent.checked(tells))
        return p

    def put(self, id="binary_sensor.back", name="Back door", capability="contact", state="on", **attrs):
        self.hub.home.devices[id] = thing(id, name, capability, state, self.clock[0], **attrs)
        return self.hub.home.devices[id]

    async def later(self, seconds=30, *lines):
        self.clock[0] += seconds
        self.hub.health.lines = list(lines)
        return await self.pusher.look()

    def said(self): return [c["payload"]["text"] for c in self.sender.calls]


class DoorTests(Case):
    async def test_a_door_left_open_at_night_is_told_ten_minutes_on_and_once(self):
        await self.pusher.look()
        self.clock[0] = at(2, 4)
        self.put()
        await self.pusher.look()
        await self.later(9 * 60)
        self.assertEqual(self.sender.calls, [])
        self.assertEqual(await self.later(60), 1)
        self.assertEqual(self.said(), ["Back door: open since 2:04 AM."])
        [c] = self.sender.calls
        self.assertEqual((c["headers"]["Urgency"], c["payload"]["class"], c["payload"]["id"]), ("high", "alert", "door.left_open"))
        for _ in range(5): await self.later(600)
        self.assertEqual(len(self.sender.calls), 1)

    async def test_put_right_it_says_so_in_the_same_notification_at_once_and_without_a_sound(self):
        self.clock[0] = at(2, 4)
        d = self.put()
        await self.pusher.look(); await self.later(600)
        d.state = "off"
        self.assertEqual(await self.later(7 * 60), 1)                       # 2:21 AM: it does not wait for morning
        told, right = self.sender.calls
        self.assertEqual(right["payload"]["text"], "Back door: closed at 2:21 AM. It was open for 17 minutes.")
        self.assertEqual((right["payload"]["tag"], right["headers"]["Topic"]), (told["payload"]["tag"], told["headers"]["Topic"]))
        self.assertEqual((right["payload"]["right"], right["headers"]["Urgency"]), (True, "normal"))
        self.assertNotIn("right", told["payload"])
        await self.later()
        self.assertEqual(len(self.sender.calls), 2)

    async def test_by_day_with_somebody_home_nothing_is_told_until_night_falls_or_the_last_one_leaves(self):
        self.clock[0] = at(16)
        self.put()
        await self.pusher.look(); await self.later(3600)
        self.assertEqual(self.sender.calls, [])
        self.hub.presence.somebody = False
        await self.later()
        self.assertEqual(self.said(), ["Back door: open since 4:00 PM."])
        self.sender.calls.clear()
        self.hub.presence.somebody = True
        self.put("lock.front", "Front door", "lock", "unlocked")
        await self.later()
        self.clock[0] = at(22, 29); await self.later(0)
        self.assertEqual(self.sender.calls, [])
        self.clock[0] = at(22, 30); await self.later(0)
        self.assertEqual(self.said(), ["Front door: unlocked since 5:00 PM."])

    async def test_shut_before_ten_minutes_are_up_nobody_hears_of_it(self):
        self.clock[0] = at(2)
        d = self.put()
        await self.pusher.look(); await self.later(540)
        d.state = "off"; await self.later()
        d.state, d.since = "on", self.clock[0]; await self.later()
        await self.later(540)
        self.assertEqual(self.sender.calls, [])

    async def test_a_door_that_stops_answering_has_not_been_closed(self):
        self.clock[0] = at(2)
        d = self.put()
        await self.pusher.look(); await self.later(600)
        d.state = "unavailable"; await self.later(600)
        d.state, d.since = "on", self.clock[0]; await self.later(900)
        self.assertEqual(len(self.sender.calls), 1)
        d.state = "off"; await self.later()
        self.assertTrue(self.said()[-1].endswith("It was open for 36 minutes."), self.said()[-1])

    async def test_still_open_the_next_night_is_told_again_and_somebody_coming_and_going_is_not(self):
        self.clock[0] = at(2)
        self.put()
        await self.pusher.look(); await self.later(600)
        self.clock[0] = at(8); await self.later(0)
        for home in (False, True, False): self.hub.presence.somebody = home; await self.later(60)
        self.assertEqual(len(self.sender.calls), 1)
        self.hub.presence.somebody = True
        self.clock[0] = at(22, 30); await self.later(0)
        self.assertEqual(len(self.sender.calls), 2)

    async def test_a_restart_neither_tells_it_again_nor_forgets_who_to_tell_it_was_shut(self):
        self.clock[0] = at(2)
        d = self.put()
        await self.pusher.look(); await self.later(600)
        self.fresh()
        await self.later()
        self.assertEqual(len(self.sender.calls), 1)
        d.state = "off"; await self.later()
        self.assertEqual(len(self.sender.calls), 2)

    async def test_the_garage_and_what_is_not_a_door(self):
        self.clock[0] = at(2)
        self.put("cover.garage", "Garage door", "cover", "open", device_class="garage")
        self.put("cover.blind", "Bedroom blind", "cover", "open", device_class="shade")
        self.put("binary_sensor.w", "Bedroom", device_class="window")
        self.put("binary_sensor.f", "Fridge door", device_class="door")
        self.put("cover.unheard", "Side garage", "cover", "unknown", device_class="garage")
        await self.pusher.look(); await self.later(600)
        self.assertEqual(self.said(), ["Garage door: open since 2:00 AM."])

    async def test_one_that_does_not_get_through_is_tried_again_and_shut_by_then_is_dropped(self):
        self.clock[0] = at(2)
        d = self.put()
        self.sender.answers["https://push.example/sam"] = 503
        await self.pusher.look()
        with self.assertLogs("hub.pusher", "WARNING"):
            await self.later(600); await self.later()
        self.assertEqual(len(self.sender.calls), 2)
        self.sender.answers.clear()
        d.state = "off"
        self.assertEqual(await self.later(), 0)


class NightTests(unittest.TestCase):
    def test_night_is_from_bedtime_until_seven(self):
        n = lambda h, m=0, bed=None: urgent.is_night(at(h, m), CHICAGO, bed)
        self.assertEqual([n(22, 29), n(22, 30), n(3), n(6, 59), n(7)], [False, True, True, True, False])
        self.assertEqual([n(22, 30, "23:15"), n(23, 15, "23:15"), n(2, 0, "23:15")], [False, True, True])
        self.assertEqual([n(23, 0, "00:30"), n(0, 30, "00:30"), n(6, 0, "00:30"), n(7, 0, "00:30")], [False, True, True, False])
        self.assertEqual([n(12, 0, "09:00"), n(22, 30, "09:00")], [False, True])            # a night worker's bedtime

    def test_night_starts_at_the_bedtime_routines_show(self):
        """Routines show 10:30 PM as the home's bedtime before anybody sets one, so night starts there too, not at 10."""
        from hub.rules import BEDTIME, bedtime_of
        hub = NS(settings={}, tz=CHICAGO, presence=NS(somebody=True))
        u = urgent.Urgent(hub)
        self.assertEqual(bedtime_of(hub.settings), BEDTIME)
        self.assertEqual([u.matters(at(22)), u.matters(at(22, 29)), u.matters(at(22, 30))], [False, False, True])
        hub.settings["bedtime"] = "21:45"
        self.assertEqual([u.matters(at(21, 44)), u.matters(at(21, 45))], [False, True])

    def test_since_is_a_clock_until_it_would_mislead(self):
        self.assertEqual(urgent.clock(at(23, 50), CHICAGO, at(2, 0, day=20)), "11:50 PM")
        self.assertEqual(urgent.clock(at(12, 0, day=17), CHICAGO, at(2, 0, day=20)), "Saturday")


class ChoiceTests(Case):
    async def test_every_phone_starts_with_the_same_and_changes_only_itself(self):
        self.assertEqual(urgent.checked({}), {"urgent": True, "look": True, "kinds": {"door_open": True, "door_unlocked": True, "garage_open": True,
                                                                                      "doorbell": False, "smoke": True, "water": True}})
        self.phone("Robin", kinds={"door_open": False}); self.phone("Jordan", urgent=False); self.phone("Kit", look=False)
        self.clock[0] = at(2)
        d = self.put()
        await self.pusher.look(); await self.later(600)
        self.assertEqual(self.sender.to(), ["https://push.example/kit", "https://push.example/sam"])
        d.state = "off"; await self.later()
        self.assertEqual(len(self.sender.calls), 4)                                         # and only they hear it was shut
        self.sender.calls.clear()
        self.clock[0] = at(12); await self.later(0, line()); await self.later(30, line())
        self.assertEqual(self.sender.to(), ["https://push.example/jor", "https://push.example/rob", "https://push.example/sam"])

    def test_what_is_not_a_switch_is_refused(self):
        for bad in ([], "on", {"urgent": "yes"}, {"kinds": []}, {"kinds": {"smoke": 1}}):
            with self.assertRaises(ValueError): urgent.checked(bad)
        self.assertNotIn("dragons", urgent.checked({"kinds": {"dragons": True}})["kinds"])

    async def test_off_and_on_again_keeps_what_was_chosen(self):
        self.hub.phones.set_tells(self.sam["id"], urgent.checked({"urgent": False}))
        push = self.hub.phones.get(self.sam["id"])["push"]
        self.hub.phones.set_push(self.sam["id"], None); self.hub.phones.set_push(self.sam["id"], push)
        self.assertFalse(urgent.wants(self.hub.phones.get(self.sam["id"]), "door_open"))


class AtOnceTests(Case):
    async def test_the_doorbell_is_told_at_once_to_those_who_asked_and_five_presses_are_one(self):
        self.phone("Robin", kinds={"doorbell": True})
        self.put("camera.front", "Front door", "camera", "idle")
        self.assertEqual(await self.pusher.rang("camera.front"), 1)
        self.assertEqual((self.sender.to(), self.said()), (["https://push.example/rob"], ["Front door: somebody is at the door."]))
        self.assertEqual(self.sender.calls[0]["ttl"], 600)
        self.clock[0] += 20
        self.assertEqual(await self.pusher.rang("camera.front"), 0)
        self.clock[0] += 60
        self.assertEqual(await self.pusher.rang("camera.front"), 1)

    async def test_smoke_does_not_wait_for_ten_minutes_or_for_night(self):
        await self.pusher.look()
        self.hub.home.hazards["binary_sensor.hall"] = h = {"what": "smoke", "name": "Hall alarm", "state": "on", "since": self.clock[0]}
        await self.pusher.look()
        h["state"] = "off"; await self.later(180)
        self.assertEqual(self.said(), ["Hall alarm: smoke since 12:00 PM.", "Hall alarm: clear at 12:03 PM. It reported smoke for 3 minutes."])

    async def test_a_press_during_a_look_loses_neither(self):
        self.phone("Robin", kinds={"doorbell": True})
        self.clock[0] = at(2)
        self.put(); self.put("camera.front", "Front door", "camera", "idle")
        await self.pusher.look()
        self.clock[0] += 600
        await asyncio.gather(self.pusher.look(), self.pusher.rang("camera.front"))
        self.assertEqual(len(self.sender.calls), 3)

    def test_which_sensors_report_what(self):
        self.assertEqual([hazard("binary_sensor.a", c) for c in ("smoke", "carbon_monoxide", "moisture", "door", None)], ["smoke", "co", "water", None, None])
        self.assertIsNone(hazard("sensor.a", "moisture")); self.assertIsNone(hazard("binary_sensor.a", "moisture", "Rain sensor"))


class RouteTests(ApiTest):
    def setUp(self):
        super().setUp()
        self.lock_the_house("4821")
        phone, token = self.hub.phones.with_code("Jordan's phone", "phone")
        self.id = phone["id"]
        from hub.phones import COOKIE
        self.client.cookies.set(COOKIE, token)

    def test_a_phone_reads_and_changes_its_own_without_the_code(self):
        r = self.client.get("/phones/me/tells").json()
        self.assertEqual(r["tells"], urgent.checked({}))
        self.assertEqual(set(r["has"]), set(urgent.KINDS)); self.assertFalse(r["has"]["smoke"])
        r = self.client.post("/phones/me/tells", json={"urgent": True, "look": False, "kinds": {"doorbell": True}})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.client.get("/phones/me/tells").json()["tells"]["kinds"]["doorbell"], True)
        self.assertFalse(self.hub.phones.get(self.id)["tells"]["look"])
        self.assertEqual(self.client.post("/phones/me/tells", json={"look": "no"}).status_code, 400)

    def test_turning_notifications_on_may_carry_them(self):
        r = self.client.post("/phones/me/push", json={"subscription": subscription(), "vapid": signing_key(), "tz": "America/Chicago", "tells": {"urgent": False}})
        self.assertEqual(r.status_code, 200)
        self.assertFalse(self.hub.phones.get(self.id)["tells"]["urgent"])

    def test_a_stranger_is_told_nothing(self):
        self.client.cookies.clear()
        self.assertEqual(self.client.get("/phones/me/tells").status_code, 401)

    def test_smoke_in_the_house_is_seen_and_looked_at_at_once(self):
        areas, devices, entities, states = self.snapshot()
        smoke = {"entity_id": "binary_sensor.hall_smoke", "state": "off", "attributes": {"device_class": "smoke", "friendly_name": "Hall alarm"}}
        self.hub.home.build(areas, devices, entities, [*states, smoke])
        self.assertTrue(self.client.get("/phones/me/tells").json()["has"]["smoke"])
        self.assertNotIn("binary_sensor.hall_smoke", self.hub.home.devices)
        with mock.patch.object(self.hub, "_soon") as soon:
            self.hub._on_state({"data": {"entity_id": "binary_sensor.hall_smoke", "old_state": smoke, "new_state": {**smoke, "state": "on"}}})
        self.assertEqual(self.hub.home.hazards["binary_sensor.hall_smoke"]["state"], "on")
        soon.call_args[0][0].close()

    def snapshot(self):
        from tests.apptest import house
        return house()


if __name__ == "__main__": unittest.main()
