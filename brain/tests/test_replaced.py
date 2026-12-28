# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A new thermostat in place of the old one (design/matter-thermostat/, C).

The old one came off the wall, so it stopped answering; the new one joins and takes over its name, room,
routines, the sensor it followed and its sharing, and Keep both puts all of it back. With the old one
still answering, or two gone quiet, the house asks instead of guessing.

Run from brain/: .venv/bin/python -m unittest -v tests.test_replaced
"""
import json

from hub import rules as rules_mod
from tests.apptest import ApiTest, entity, hardware, house, state


def with_new_thermostat(old_state="unavailable", second_quiet=False):
    areas, devices, entities, states = house()
    devices += [hardware("hw-new-stat", None, "Smart Thermostat")]
    entities += [entity("climate.new_stat", "hw-new-stat"), entity("sensor.nest_humidity", "hw-nest", original_device_class="humidity")]
    states = [s for s in states if s["entity_id"] != "climate.nest"]
    states += [state("climate.nest", old_state, friendly_name="Thermostat", hvac_modes=["heat", "cool", "off"], preset_modes=["eco", "home"]),
               state("sensor.nest_humidity", "unavailable", friendly_name="Thermostat Humidity", device_class="humidity"),
               state("climate.new_stat", "heat", friendly_name="Smart Thermostat", current_temperature=69, temperature=70,
                     hvac_modes=["heat", "cool", "off"], preset_modes=["home", "away"])]
    if second_quiet:
        devices += [hardware("hw-upstairs", "kitchen", "Upstairs")]
        entities += [entity("climate.upstairs", "hw-upstairs")]
        states += [state("climate.upstairs", "unavailable", friendly_name="Upstairs")]
    return areas, devices, entities, states


def routine(id, **kw):
    return {"id": id, "name": kw.pop("name", id), "room": "living", **kw}


class Replacing(ApiTest):
    def setUp(self):
        super().setUp()
        self.hub.home.build(*with_new_thermostat())
        rules_mod.RULES_PATH.write_text(json.dumps({"rules": [
            routine("bedtime", name="Bedtime", when={"bedtime": True}, then={"device": "climate.nest", "action": "set", "data": {"temperature": 64}}),
            routine("leaving", name="Leaving", when={"presence": "nobody"}, then={"device": "climate.nest", "action": "preset", "data": {"preset_mode": "eco"}}),
            routine("lamp", name="Lamp", when={"time": "07:00"}, then={"device": "light.ceiling", "action": "on"})]}))
        self.hub.engine.load(force=True)
        self.hub.comfort.cfg["climate.nest"] = {"sensor": "sensor.kitchen_temp", "wanted": 70}
        self.hub.settings.set(share={"on": True, "left_out": ["climate.nest"]})

    def take_over(self, body=None):
        return self.client.post("/devices/climate.new_stat/take-over", json=body or {})

    def registry(self, type_):
        return [kw for t, kw in self.ha.sent if t == type_]

    def test_the_one_quiet_thermostat_is_taken_over_and_the_screen_is_told_what_moved(self):
        took = self.take_over().json()["took"]
        self.assertEqual(took["from"], "climate.nest")
        self.assertEqual(took["name"], "Thermostat")
        self.assertEqual(took["room"], "Living room")
        self.assertEqual(took["routines"], ["Bedtime", "Leaving"])
        self.assertEqual(took["follows"], "Kitchen")
        self.assertIsNotNone(took["quiet_since"])

    def test_its_routines_now_work_the_new_one_and_nothing_else_changes(self):
        self.take_over()
        rules = {r["id"]: r for r in json.loads(rules_mod.RULES_PATH.read_text())["rules"]}
        self.assertEqual(rules["bedtime"]["then"]["device"], "climate.new_stat")
        self.assertEqual(rules["leaving"]["then"]["device"], "climate.new_stat")
        self.assertEqual(rules["lamp"]["then"]["device"], "light.ceiling")

    def test_a_step_the_new_one_cannot_do_is_said_not_dropped(self):
        took = self.take_over().json()["took"]
        self.assertEqual(took["missing"], [{"routine": "Leaving", "id": "leaving", "what": "eco"}])
        rules = {r["id"]: r for r in json.loads(rules_mod.RULES_PATH.read_text())["rules"]}
        self.assertEqual(rules["leaving"]["then"]["data"], {"preset_mode": "eco"})

    def test_it_takes_the_old_ones_room_and_name(self):
        self.take_over()
        self.assertIn({"device_id": "hw-new-stat", "area_id": "living"}, self.registry("config/device_registry/update"))
        self.assertIn({"device_id": "hw-new-stat", "name_by_user": "Thermostat"}, self.registry("config/device_registry/update"))
        self.assertIn({"entity_id": "climate.new_stat", "name": "Thermostat"}, self.registry("config/entity_registry/update"))

    def test_the_old_one_and_its_readings_come_off_the_home_without_being_deleted(self):
        self.take_over()
        hidden = {kw["entity_id"] for kw in self.registry("config/entity_registry/update") if kw.get("hidden_by") == "user"}
        self.assertEqual(hidden, {"climate.nest", "sensor.nest_humidity"})
        self.assertFalse(self.registry("config/device_registry/remove"))

    def test_the_sensor_it_followed_and_its_sharing_move_with_it(self):
        self.take_over()
        self.assertEqual(self.hub.comfort.cfg, {"climate.new_stat": {"sensor": "sensor.kitchen_temp", "wanted": 70}})
        share = self.hub.settings.get("share")
        self.assertEqual(share["left_out"], ["climate.new_stat"])
        self.assertEqual(share["stands_for"], {"climate.new_stat": "climate.nest"})

    def test_what_happened_says_it_was_replaced(self):
        self.take_over()
        rows = self.hub.log.recent(5, subject="replaced", kinds=("home",))
        self.assertEqual(self.hub.changes.sentence(rows[0]), "replaced Thermostat with a new one.")

    def test_keep_both_puts_everything_back(self):
        self.take_over()
        r = self.client.post("/devices/climate.new_stat/keep-both").json()
        self.assertEqual(r, {"ok": True, "name": "Thermostat"})
        rules = {r["id"]: r for r in json.loads(rules_mod.RULES_PATH.read_text())["rules"]}
        self.assertEqual(rules["bedtime"]["then"]["device"], "climate.nest")
        shown = {kw["entity_id"] for kw in self.registry("config/entity_registry/update") if "hidden_by" in kw and kw["hidden_by"] is None}
        self.assertEqual(shown, {"climate.nest", "sensor.nest_humidity"})
        self.assertIn({"entity_id": "climate.new_stat", "name": None}, self.registry("config/entity_registry/update"))
        self.assertEqual(self.hub.comfort.cfg, {"climate.nest": {"sensor": "sensor.kitchen_temp", "wanted": 70}})
        share = self.hub.settings.get("share")
        self.assertEqual((share["left_out"], share["stands_for"]), (["climate.nest"], {}))

    def test_keep_both_twice_is_refused_in_words(self):
        self.take_over()
        self.client.post("/devices/climate.new_stat/keep-both")
        r = self.client.post("/devices/climate.new_stat/keep-both")
        self.assertEqual((r.status_code, r.json()["detail"]), (409, "The old one can’t be brought back now."))

    def test_something_that_is_not_a_thermostat_is_refused(self):
        self.assertEqual(self.client.post("/devices/light.ceiling/take-over", json={}).status_code, 404)


class Asking(ApiTest):
    def test_an_old_one_still_answering_is_asked_about_and_nothing_moves(self):
        self.hub.home.build(*with_new_thermostat(old_state="cool"))
        r = self.client.post("/devices/climate.new_stat/take-over", json={}).json()
        self.assertEqual(r, {"ask": [{"id": "climate.nest", "name": "Thermostat", "room": "Living room", "answering": True, "quiet_since": None}]})
        self.assertFalse([kw for t, kw in self.ha.sent if kw.get("hidden_by")])

    def test_two_gone_quiet_are_both_asked_about(self):
        self.hub.home.build(*with_new_thermostat(second_quiet=True))
        r = self.client.post("/devices/climate.new_stat/take-over", json={}).json()
        self.assertEqual({c["id"] for c in r["ask"]}, {"climate.nest", "climate.upstairs"})

    def test_the_answer_takes_over_from_the_one_chosen(self):
        self.hub.home.build(*with_new_thermostat(old_state="cool"))
        r = self.client.post("/devices/climate.new_stat/take-over", json={"from": "climate.nest"}).json()
        self.assertEqual(r["took"]["from"], "climate.nest")
        self.assertIsNone(r["took"]["quiet_since"])

    def test_the_first_thermostat_in_a_home_asks_nothing(self):
        areas, devices, entities, states = with_new_thermostat()
        entities = [e for e in entities if e["entity_id"] != "climate.nest"]
        self.hub.home.build(areas, devices, entities, [s for s in states if s["entity_id"] != "climate.nest"])
        self.assertEqual(self.client.post("/devices/climate.new_stat/take-over", json={}).json(), {})
