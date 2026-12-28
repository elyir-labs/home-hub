# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Run from brain/: .venv/bin/python -m unittest tests.test_model -v"""
import time, unittest
from hub.model import Home


def snap(state="cool", fan="off"):
    areas = [{"area_id": "living_room", "name": "Living Room"}]
    entities = [{"entity_id": "climate.nest", "device_id": "d1"}]
    devices = [{"id": "d1", "area_id": "living_room"}]
    states = [{"entity_id": "climate.nest", "state": state, "attributes": {"friendly_name": "Living Room", "temperature": 76, "current_temperature": 77, "hvac_modes": ["heat", "cool", "off"], "fan_mode": fan, "fan_modes": ["on", "off"], "hvac_action": "cooling", "supported_features": 411}}]
    return areas, devices, entities, states


class ApplianceTests(unittest.TestCase):
    def test_fridge_and_oven_readings_are_not_room_sensors(self):
        areas = [{"area_id": "kitchen", "name": "Kitchen"}, {"area_id": "bedroom", "name": "Bedroom"}]
        devices = [{"id": "fridge", "area_id": "kitchen", "name": "Refrigerator", "manufacturer": "Samsung", "model": "RF28"},
                   {"id": "range", "area_id": "kitchen", "name": "Range", "manufacturer": "Samsung"},
                   {"id": "aqara", "area_id": "bedroom", "name": "Temperature and humidity sensor", "manufacturer": "Aqara", "model": "WSDCGQ11LM"},
                   {"id": "nest", "area_id": "bedroom", "name": "Living Room", "manufacturer": "Google"}]
        entities = [{"entity_id": "sensor.kitchen_fridge_temperature", "device_id": "fridge"},
                    {"entity_id": "sensor.kitchen_second_cavity_temperature", "device_id": "range"},
                    {"entity_id": "sensor.mystery_temperature", "device_id": "fridge"},          # a bland name on an appliance device
                    {"entity_id": "sensor.bedroom_temperature", "device_id": "aqara"},
                    {"entity_id": "sensor.bedroom_humidity", "device_id": "aqara"},
                    {"entity_id": "sensor.living_room_temperature", "device_id": "nest"}]
        st = lambda eid, name, cls="temperature": {"entity_id": eid, "state": "70", "attributes": {"friendly_name": name, "device_class": cls, "unit_of_measurement": "°F"}}
        states = [st("sensor.kitchen_fridge_temperature", "Fridge temperature"), st("sensor.kitchen_second_cavity_temperature", "Second cavity temperature"),
                  st("sensor.mystery_temperature", "Temperature"), st("sensor.bedroom_temperature", "Temperature"),
                  st("sensor.bedroom_humidity", "Humidity", "humidity"), st("sensor.living_room_temperature", "Temperature")]
        home = Home().build(areas, devices, entities, states)
        self.assertEqual(sorted(home.devices), ["sensor.bedroom_humidity", "sensor.bedroom_temperature", "sensor.living_room_temperature"])
        self.assertEqual(home.devices["sensor.bedroom_temperature"].attrs, {"unit_of_measurement": "°F"})


def charger_house(plug="on", charging="on", power="7.2", unit="kW", area="garage"):
    """A wall connector as HA has one: the plug and charging readings are diagnostics, power is not,
    and its temperatures and currents ride along on the same unit."""
    areas = [{"area_id": "garage", "name": "Garage"}]
    devices = [{"id": "twc", "area_id": area, "name": "Tesla Wall Connector", "manufacturer": "Tesla", "model": "Wall Connector"},
               {"id": "robot", "area_id": "garage", "name": "Robot vacuum"}]
    parts = [("binary_sensor.twc_vehicle_connected", "plug", plug, None, "diagnostic"),
             ("binary_sensor.twc_contactor_closed", "battery_charging", charging, None, "diagnostic"),
             ("sensor.twc_total_power", "power", power, unit, None),
             ("sensor.twc_handle_temperature", "temperature", "83.4", "°F", "diagnostic"),
             ("sensor.twc_session_energy", "energy", "43.2", "kWh", None),
             ("sensor.twc_grid_voltage", "voltage", "235", "V", "diagnostic")]
    entities = [{"entity_id": eid, "device_id": "twc", "entity_category": cat} for eid, _, _, _, cat in parts]
    entities.append({"entity_id": "binary_sensor.robot_charging", "device_id": "robot"})
    states = [{"entity_id": eid, "state": v, "attributes": {"device_class": cls, **({"unit_of_measurement": u} if u else {})}} for eid, cls, v, u, _ in parts]
    states.append({"entity_id": "binary_sensor.robot_charging", "state": "on", "attributes": {"device_class": "battery_charging"}})
    return areas, devices, entities, states


class ACarChargerIsOneThing(unittest.TestCase):
    """design/charger/, A with C's line: a card that says Charging, Plugged in or Ready, from the unit's plug,
    charging and power readings -- which HA marks as diagnostics -- and nothing else of the unit."""

    def test_it_is_one_device_in_its_room_and_its_other_readings_go_nowhere(self):
        home = Home().build(*charger_house())
        self.assertEqual(sorted(home.devices), ["binary_sensor.twc_vehicle_connected"])
        d = home.devices["binary_sensor.twc_vehicle_connected"]
        self.assertEqual((d.capability, d.kind, d.name, d.room_id, d.state, d.attrs), ("charger", "charger", "Car charger", "garage", "charging", {"power": 7.2}))
        self.assertEqual([x.id for x in home.rooms["garage"].devices], [d.id])

    def test_plugged_in_and_ready(self):
        self.assertEqual(Home().build(*charger_house(charging="off", power="0.0")).devices["binary_sensor.twc_vehicle_connected"].state, "plugged")
        d = Home().build(*charger_house(plug="off", charging="off", power="0.0")).devices["binary_sensor.twc_vehicle_connected"]
        self.assertEqual((d.state, d.attrs), ("ready", {"power": None}))
        self.assertEqual(Home().build(*charger_house(plug="unavailable")).devices["binary_sensor.twc_vehicle_connected"].state, "unavailable")

    def test_watts_are_said_in_kilowatts(self):
        self.assertEqual(Home().build(*charger_house(power="7200", unit="W")).devices["binary_sensor.twc_vehicle_connected"].attrs, {"power": 7.2})

    def test_one_reading_changing_changes_the_charger(self):
        home = Home().build(*charger_house(charging="off", power="0.0"))
        d = home.apply_state("binary_sensor.twc_contactor_closed", {"entity_id": "binary_sensor.twc_contactor_closed", "state": "on", "attributes": {"device_class": "battery_charging"}})
        self.assertEqual((d.id, d.state), ("binary_sensor.twc_vehicle_connected", "charging"))
        d = home.apply_state("sensor.twc_total_power", {"entity_id": "sensor.twc_total_power", "state": "11.5", "attributes": {"device_class": "power", "unit_of_measurement": "kW"}})
        self.assertEqual(d.attrs, {"power": 11.5})
        self.assertIsNone(home.apply_state("sensor.twc_handle_temperature", {"entity_id": "sensor.twc_handle_temperature", "state": "90", "attributes": {}}))

    def test_a_unit_missing_any_of_the_three_is_not_a_charger(self):
        areas, devices, entities, states = charger_house()
        entities = [e for e in entities if e["entity_id"] != "sensor.twc_total_power"]
        states = [s for s in states if s["entity_id"] != "sensor.twc_total_power"]
        home = Home().build(areas, devices, entities, states)
        self.assertNotIn("charger", {d.capability for d in home.devices.values()})
        self.assertNotIn("binary_sensor.robot_charging", home.devices)


class ExtrasTests(unittest.TestCase):
    def test_a_fan_timer_rides_along_with_the_attrs(self):
        home = Home().build(*snap())
        d = home.devices["climate.nest"]
        self.assertEqual(d.capability, "climate")
        self.assertEqual((d.attrs["fan_mode"], d.attrs["fan_modes"], d.attrs["hvac_action"]), ("off", ["on", "off"], "cooling"))
        self.assertNotIn("supported_features", d.attrs)
        home.extras["climate.nest"] = {"fan_until": 123.0}
        home.apply_state("climate.nest", snap(fan="on")[3][0])
        self.assertEqual((d.attrs["fan_mode"], d.attrs["fan_until"]), ("on", 123.0))
        home.build(*snap(fan="on"))                                  # a rebuild keeps what the brain knows
        self.assertEqual(home.devices["climate.nest"].attrs["fan_until"], 123.0)
        home.extras["climate.nest"] = {"fan_until": time.time() + 600}
        home.apply_state("climate.nest", snap(fan="off")[3][0])     # the thermostat has not caught up yet
        self.assertEqual(home.devices["climate.nest"].attrs["fan_mode"], "on")
        home.extras.pop("climate.nest")
        d = home.devices["climate.nest"]                             # the rebuild made a new device object
        home.apply_state("climate.nest", snap()[3][0])
        self.assertNotIn("fan_until", d.attrs)


class ThermostatCompanionTests(unittest.TestCase):
    """An Ecobee over HomeKit: a thermostat, a sensor in each room hanging off it, the Home, Away or Sleep it
    switches itself between, and the Premium's air (design/thermostat/, B)."""
    def snap(self, mode="home", air="2"):
        areas = [{"area_id": "living", "name": "Living room"}, {"area_id": "bed", "name": "Bedroom"}]
        devices = [{"id": "eco", "area_id": "living", "name": "Thermostat", "manufacturer": "ecobee Inc."},
                   {"id": "eco-bed", "area_id": "bed", "name": "Bedroom", "via_device_id": "eco"},
                   {"id": "eco-office", "area_id": None, "name": "Office", "via_device_id": "eco"},
                   {"id": "aqara", "area_id": "bed", "name": "Temperature sensor"}]
        entities = [{"entity_id": "climate.thermostat", "device_id": "eco"},
                    {"entity_id": "select.thermostat_current_mode", "device_id": "eco"},
                    {"entity_id": "sensor.thermostat_air_quality", "device_id": "eco", "original_device_class": "aqi"},
                    {"entity_id": "sensor.bedroom_temperature", "device_id": "eco-bed", "original_device_class": "temperature"},
                    {"entity_id": "sensor.office_temperature", "device_id": "eco-office", "original_device_class": "temperature"},
                    {"entity_id": "sensor.aqara_temperature", "device_id": "aqara", "original_device_class": "temperature"}]
        temp = lambda eid: {"entity_id": eid, "state": "70", "attributes": {"device_class": "temperature", "unit_of_measurement": "°F"}}
        states = [{"entity_id": "climate.thermostat", "state": "cool", "attributes": {"friendly_name": "Thermostat", "temperature": 71, "current_temperature": 74}},
                  {"entity_id": "select.thermostat_current_mode", "state": mode, "last_changed": "2026-10-07T18:55:00+00:00",
                   "attributes": {"options": ["home", "sleep", "away"]}},
                  {"entity_id": "sensor.thermostat_air_quality", "state": air, "attributes": {"device_class": "aqi"}},
                  temp("sensor.bedroom_temperature"), temp("sensor.office_temperature"), temp("sensor.aqara_temperature")]
        return areas, devices, entities, states

    def test_it_is_told_its_room_sensors_its_setting_and_its_air(self):
        a = Home().build(*self.snap(mode="away")).devices["climate.thermostat"].attrs
        self.assertEqual(a["own_sensors"], 2, "the two hanging off it, not the Aqara in the bedroom")
        self.assertEqual(a["comfort"], "away")
        self.assertEqual(a["comfort_since"], 1791399300.0)
        self.assertEqual(a["air"], "Good")

    def test_the_select_and_the_air_are_not_things_in_a_room(self):
        home = Home().build(*self.snap())
        self.assertNotIn("select.thermostat_current_mode", home.devices)
        self.assertNotIn("sensor.thermostat_air_quality", home.devices)

    def test_a_change_beside_it_lands_on_the_thermostat(self):
        home = Home().build(*self.snap())
        d = home.apply_state("select.thermostat_current_mode", {"state": "sleep", "last_changed": "2026-10-07T23:30:00+00:00", "attributes": {"options": ["home", "sleep", "away"]}})
        self.assertEqual(d.id, "climate.thermostat")
        self.assertEqual(d.attrs["comfort"], "sleep")
        self.assertEqual(home.apply_state("sensor.thermostat_air_quality", {"state": "5", "attributes": {"device_class": "aqi"}}).attrs["air"], "Poor")
        home.apply_state("climate.thermostat", {"state": "cool", "attributes": {"friendly_name": "Thermostat", "temperature": 72}})
        self.assertEqual(home.devices["climate.thermostat"].attrs["comfort"], "sleep", "the thermostat's own update keeps what was said beside it")

    def test_a_thermostat_with_nothing_beside_it_says_nothing(self):
        a = Home().build(*snap()).devices["climate.nest"].attrs
        for k in ("own_sensors", "comfort", "air"): self.assertNotIn(k, a)


class AThermostatChoosesItsOwnSensor(unittest.TestCase):
    """A Nest on our software keeps right whichever of its own sensors it is told, by itself, with the hub off:
    a select on the thermostat naming each sensor under it by serial, and a bare word for its own."""
    OPTIONS = ["Living Room [18B430C2DFA47288]", "Office [18B430C8BC1FB536]", "Living Room [18B430CB0292653D]", "Backplate"]

    def snap(self, picked="Living Room [18B430C2DFA47288]", options=None):
        areas = [{"area_id": "living", "name": "Living room"}, {"area_id": "office", "name": "Office"}]
        devices = [{"id": "nest", "area_id": "living", "name": "Living Room Thermostat"},
                   {"id": "s1", "area_id": None, "name": "Living Room Temperature Sensor", "via_device_id": "nest", "serial_number": "18B430C2DFA47288"},
                   {"id": "s2", "area_id": "office", "name": "Office Temperature Sensor", "via_device_id": "nest", "serial_number": "18B430C8BC1FB536"},
                   {"id": "s3", "area_id": None, "name": "Living Room Temperature Sensor", "via_device_id": "nest", "serial_number": "18B430CB0292653D"}]
        temp = lambda eid, dev, **more: {"entity_id": eid, "device_id": dev, "original_device_class": "temperature", **more}
        entities = [{"entity_id": "climate.living_room_thermostat", "device_id": "nest"},
                    {"entity_id": "select.living_room_paired_sensor", "device_id": "nest"},
                    {"entity_id": "select.living_room_temperature_scale", "device_id": "nest", "entity_category": "config"},
                    temp("sensor.living_room_backplate_temperature", "nest", entity_category="diagnostic"),
                    temp("sensor.living_room_current_temperature", "nest"),
                    temp("sensor.living_room_sensor_18b430c2dfa47288_temperature", "s1"),
                    temp("sensor.living_room_sensor_18b430c8bc1fb536_temperature", "s2"),
                    temp("sensor.living_room_sensor_18b430cb0292653d_temperature", "s3")]
        reading = lambda eid, v: {"entity_id": eid, "state": v, "attributes": {"device_class": "temperature", "unit_of_measurement": "°F"}}
        states = [{"entity_id": "climate.living_room_thermostat", "state": "heat", "attributes": {"friendly_name": "Living Room Thermostat", "temperature": 70, "current_temperature": 68}},
                  {"entity_id": "select.living_room_paired_sensor", "state": picked, "attributes": {"options": options or self.OPTIONS}},
                  {"entity_id": "select.living_room_temperature_scale", "state": "F", "attributes": {"options": ["C", "F"]}},
                  reading("sensor.living_room_backplate_temperature", "69.008"), reading("sensor.living_room_current_temperature", "68.9"),
                  reading("sensor.living_room_sensor_18b430c2dfa47288_temperature", "68.9"),
                  reading("sensor.living_room_sensor_18b430c8bc1fb536_temperature", "64.04"),
                  reading("sensor.living_room_sensor_18b430cb0292653d_temperature", "63.5")]
        return areas, devices, entities, states

    def test_it_is_told_its_sensors_with_their_readings_and_the_one_it_keeps(self):
        a = Home().build(*self.snap()).devices["climate.living_room_thermostat"].attrs
        self.assertEqual([(c["name"], c["temp"]) for c in a["own_pick"]],
                         [("Living Room", 68.9), ("Office", 64.04), ("Living Room", 63.5), (None, 69.008)], "its own word is the thermostat itself, read at the backplate")
        self.assertEqual(a["own_pick"][1]["unit"], "°F")
        self.assertEqual(a["own_picked"], "Living Room [18B430C2DFA47288]")

    def test_a_reading_or_a_new_choice_lands_on_the_thermostat(self):
        home = Home().build(*self.snap())
        office = "sensor.living_room_sensor_18b430c8bc1fb536_temperature"
        self.assertIn(office, home.devices, "the office's sensor is still a thing in the office")
        d = home.repick(office, {"state": "66", "attributes": {"unit_of_measurement": "°F"}})
        self.assertEqual(d.id, "climate.living_room_thermostat")
        self.assertEqual(d.attrs["own_pick"][1]["temp"], 66.0)
        d = home.apply_state("select.living_room_paired_sensor", {"state": "Backplate", "attributes": {"options": self.OPTIONS}})
        self.assertEqual(d.attrs["own_picked"], "Backplate")
        self.assertNotIn("sensor.living_room_backplate_temperature", home.devices)
        d = home.apply_state("sensor.living_room_backplate_temperature", {"state": "70.1", "attributes": {"unit_of_measurement": "°F"}})
        self.assertEqual(d.attrs["own_pick"][3]["temp"], 70.1, "a reading that is no thing of its own is heard beside the thermostat")

    def test_a_select_that_names_no_sensor_under_it_is_not_a_choice(self):
        a = Home().build(*self.snap(options=["Backplate", "Elsewhere [AAAAAAAAAAAAAAAA]"], picked="Backplate")).devices["climate.living_room_thermostat"].attrs
        self.assertNotIn("own_pick", a)
        self.assertEqual(Home().build(*self.snap()).pick_for("climate.living_room_thermostat"), "select.living_room_paired_sensor")


class ZigbeeSettingsAreNotSwitches(unittest.TestCase):
    """Reported 18 December 2026: every SONOFF plug came in as two switches, and only one worked the
    plug. The other was its overload lock, which Zigbee2MQTT does not mark as a setting."""
    def test_a_plug_is_one_switch_and_a_strip_keeps_its_outlets(self):
        areas = [{"area_id": "living_room", "name": "Living Room"}]
        devices = [{"id": "plug", "area_id": "living_room"}, {"id": "strip", "area_id": "living_room"}]
        def sw(eid, dev, uid, name):
            return {"entity_id": eid, "device_id": dev, "platform": "mqtt", "unique_id": uid, "original_name": name}
        entities = [sw("switch.plug", "plug", "0xa4c1382c8075ffff_switch_zigbee2mqtt", None),
                    sw("switch.plug_protect", "plug", "0xa4c1382c8075ffff_switch_outlet_control_protect_zigbee2mqtt", "Outlet control protect"),
                    sw("switch.strip_l1", "strip", "0x00158d0001234567_switch_l1_zigbee2mqtt", "L1"),
                    sw("switch.strip_l2", "strip", "0x00158d0001234567_switch_l2_zigbee2mqtt", "L2"),
                    sw("switch.strip_lock", "strip", "0x00158d0001234567_switch_child_lock_zigbee2mqtt", "Child lock")]
        states = [{"entity_id": e["entity_id"], "state": "off", "attributes": {"friendly_name": e["entity_id"]}} for e in entities]
        home = Home().build(areas, devices, entities, states)
        self.assertEqual(sorted(d for d in home.devices if d.startswith("switch.")), ["switch.plug", "switch.strip_l1", "switch.strip_l2"])


class CameraLampTests(unittest.TestCase):
    """A Ring floodlight cam is one unit in HA with a camera entity and a light entity."""
    def snap(self, lamp="off"):
        areas = [{"area_id": "yard", "name": "Backyard"}]
        entities = [{"entity_id": "camera.yard", "device_id": "ring1"}, {"entity_id": "light.yard_light", "device_id": "ring1"},
                    {"entity_id": "camera.door", "device_id": "ring2"}, {"entity_id": "light.porch", "device_id": "hue1"}]
        devices = [{"id": "ring1", "area_id": "yard"}, {"id": "ring2", "area_id": "yard"}, {"id": "hue1", "area_id": "yard"}]
        states = [{"entity_id": "camera.yard", "state": "idle", "attributes": {"friendly_name": "Backyard Live view"}},
                  {"entity_id": "light.yard_light", "state": lamp, "attributes": {"friendly_name": "Backyard Light"}},
                  {"entity_id": "camera.door", "state": "idle", "attributes": {"friendly_name": "Doorbell"}},
                  {"entity_id": "light.porch", "state": "on", "attributes": {"friendly_name": "Porch"}}]
        return areas, devices, entities, states

    def test_the_camera_points_at_its_own_lamp_only(self):
        home = Home().build(*self.snap())
        self.assertEqual(home.devices["camera.yard"].attrs.get("light"), "light.yard_light")
        self.assertNotIn("light", home.devices["camera.door"].attrs, "a camera without a lamp gets none, not the nearest light")
        self.assertEqual(home.devices["light.yard_light"].capability, "light", "the lamp is still a light of its own in the room")

    def test_the_link_survives_a_state_change(self):
        home = Home().build(*self.snap())
        home.apply_state("camera.yard", {"state": "recording", "attributes": {"friendly_name": "Backyard Live view"}})
        self.assertEqual(home.devices["camera.yard"].attrs.get("light"), "light.yard_light")


class CameraStreams(unittest.TestCase):
    """design/away-video/, B: a camera's smaller stream is the same camera, offered to a phone away."""
    def build(self, *cams):
        entities = [{"entity_id": eid, "device_id": hw, **e} for eid, hw, e in cams]
        states = [{"entity_id": eid, "state": "idle", "attributes": {"friendly_name": eid}} for eid, _, _ in cams]
        return Home().build([{"area_id": "porch", "name": "Porch"}], [{"id": hw, "area_id": "porch"} for hw in {c[1] for c in cams}],
                            entities, states)

    def test_reolinks_clear_and_fluent_are_one_camera(self):
        home = self.build(("camera.door_clear", "rl1", {"translation_key": "main", "unique_id": "abc_0_main"}),
                          ("camera.door_fluent", "rl1", {"translation_key": "sub", "unique_id": "abc_0_sub"}),
                          ("camera.door_snapshots_fluent", "rl1", {"translation_key": "snapshots_sub", "unique_id": "abc_0_snapshots_sub"}))
        self.assertEqual(home.smaller, {"camera.door_clear": "camera.door_fluent"})
        self.assertTrue(home.devices["camera.door_clear"].attrs["smaller"])
        self.assertNotIn("camera.door_fluent", home.devices)
        self.assertEqual(sorted(d.id for d in home.rooms["porch"].devices), ["camera.door_clear", "camera.door_snapshots_fluent"])

    def test_the_flag_survives_a_state_change(self):
        home = self.build(("camera.yard_main", "o1", {"original_name": "MainStream"}), ("camera.yard_sub", "o1", {"original_name": "SubStream"}))
        home.apply_state("camera.yard_main", {"state": "recording", "attributes": {"friendly_name": "Yard"}})
        self.assertTrue(home.devices["camera.yard_main"].attrs["smaller"])

    def test_one_stream_or_unclear_words_are_left_alone(self):
        home = self.build(("camera.only", "g1", {"original_name": "Live view"}),
                          ("camera.a", "u1", {"original_name": "High resolution channel"}), ("camera.b", "u1", {"original_name": "Medium resolution channel"}),
                          ("camera.fluent_alone", "rl2", {"translation_key": "sub"}))
        self.assertEqual(home.smaller, {})
        self.assertEqual(len(home.rooms["porch"].devices), 4)

    def test_a_two_lens_camera_is_paired_lens_by_lens(self):
        home = self.build(*[(f"camera.duo_{size}_{lens}", "duo", {"translation_key": f"{size}_lens_{lens}"}) for size in ("main", "sub") for lens in (0, 1)])
        self.assertEqual(home.smaller, {"camera.duo_main_0": "camera.duo_sub_0", "camera.duo_main_1": "camera.duo_sub_1"})


class TwoSwitchesOneLight(unittest.TestCase):
    """design/switch-pair/, B: the switch with no light is not a light in any room, and its sensor is its light's."""
    def snap(self, far_room="hall"):
        areas = [{"area_id": "stairs", "name": "Stairway"}, {"area_id": "hall", "name": "Upstairs hall"}]
        devices = [{"id": "hw30", "area_id": "stairs", "name": "Stairway light", "identifiers": [["mqtt", "mesh_7dcd_0030"]]},
                   {"id": "hw2f", "area_id": far_room, "name": "Brilliant switch 002f", "identifiers": [["mqtt", "mesh_7dcd_002f"]]}]
        entities = [{"entity_id": f"{dom}.sw_{a}{tail}", "device_id": f"hw{a}"}
                    for a in ("30", "2f") for dom, tail in (("light", ""), ("binary_sensor", "_occupancy"))]
        states = [{"entity_id": e["entity_id"], "state": "off",
                   "attributes": {"friendly_name": e["entity_id"], **({"device_class": "occupancy"} if "occupancy" in e["entity_id"] else {})}}
                  for e in entities]
        return areas, devices, entities, states

    def test_unpaired_they_are_two_lights(self):
        home = Home().build(*self.snap())
        self.assertEqual([d.id for d in home.rooms["hall"].devices if d.capability == "light"], ["light.sw_2f"])

    def test_paired_the_far_end_is_no_light_and_sees_for_the_one_it_works(self):
        home = Home(); home.far_ends = {"002f": "0030"}
        home.build(*self.snap())
        self.assertEqual(home.rooms["hall"].devices, [])
        self.assertEqual(sorted(d.id for d in home.rooms["stairs"].devices),
                         ["binary_sensor.sw_2f_occupancy", "binary_sensor.sw_30_occupancy", "light.sw_30"])
        self.assertEqual(home.devices["light.sw_30"].attrs["motions"], ["binary_sensor.sw_30_occupancy", "binary_sensor.sw_2f_occupancy"])
        self.assertIn("light.sw_2f", home.devices)          # still a device: the house can find the switch behind it

    def test_a_far_end_whose_light_is_gone_stays_where_it_was(self):
        home = Home(); home.far_ends = {"002f": "0099"}
        home.build(*self.snap())
        self.assertEqual(len(home.rooms["hall"].devices), 2)


class OurGarageDoorBoardIsAGarageDoor(unittest.TestCase):
    """What the board in garage/firmware announces (main/said.h) is a cover with the class `garage`, and it
    says a door stopped half way is open. The panel draws a door from exactly these (app/src/garage.ts)."""

    def house(self, state, **more):
        areas = [{"area_id": "shop", "name": "Shop"}]
        devices = [{"id": "board", "area_id": "shop", "name": "Garage door", "manufacturer": "Elyir", "model": "Garage door board"}]
        entities = [{"entity_id": "cover.garage_door", "device_id": "board"}]
        states = [{"entity_id": "cover.garage_door", "state": state,
                   "attributes": {"friendly_name": "Garage door", "device_class": "garage", **more}}]
        return Home().build(areas, devices, entities, states)

    def test_it_is_a_cover_that_says_it_is_a_garage_door(self):
        d = self.house("closed").devices["cover.garage_door"]
        self.assertEqual((d.capability, d.room_id, d.state, d.attrs.get("device_class")), ("cover", "shop", "closed", "garage"))

    def test_every_word_the_board_sends_arrives_as_sent(self):
        for word in ("closed", "opening", "open", "closing"):
            self.assertEqual(self.house(word).devices["cover.garage_door"].state, word)

    def test_only_what_the_panel_says_is_passed_on(self):
        """design/garage-door-says/, A: the board's own word, whether it may close, the next way and a press
        that moved nothing are shown; the warning and the last answer are the board's business."""
        d = self.house("open", door="lost", warning=False, stuck=False, beam=True, answer="cannot tell").devices["cover.garage_door"]
        self.assertEqual(sorted(k for k, v in d.attrs.items() if v is not None), ["beam", "device_class", "door", "stuck"])


class AGarageDoorTheHouseCanOnlyWatch(unittest.TestCase):
    """design/garage-door-watched/, A: seen, never moved, and not known is not the same as not answering."""

    def door(self, state="open", **attrs):
        areas = [{"area_id": "garage", "name": "Garage"}]
        devices = [{"id": "d", "area_id": "garage", "name": "Left door"}]
        entities = [{"entity_id": "cover.left_door", "device_id": "d"}]
        states = [{"entity_id": "cover.left_door", "state": state, "attributes": {"friendly_name": "Left door", "device_class": "garage", **attrs}}]
        home = Home().build(areas, devices, entities, states)
        return home.devices["cover.left_door"]

    def test_our_board_says_it_only_watches(self):
        self.assertIs(self.door(watches=True).attrs.get("watches"), True)

    def test_a_door_that_offers_neither_open_nor_close_is_watched_too(self):
        self.assertIs(self.door(supported_features=0).attrs.get("watches"), True)
        self.assertIs(self.door(supported_features=8).attrs.get("watches"), True)      # stop alone moves nothing

    def test_an_ordinary_door_is_not(self):
        for attrs in ({}, {"supported_features": 3}, {"supported_features": 11}, {"watches": False}):
            self.assertNotIn("watches", self.door(**attrs).attrs, attrs)

    def test_a_blind_is_never_watched(self):
        areas, devices = [{"area_id": "garage", "name": "Garage"}], [{"id": "d", "area_id": "garage"}]
        states = [{"entity_id": "cover.blind", "state": "open", "attributes": {"friendly_name": "Blind", "device_class": "blind", "supported_features": 0}}]
        home = Home().build(areas, devices, [{"entity_id": "cover.blind", "device_id": "d"}], states)
        self.assertNotIn("watches", home.devices["cover.blind"].attrs)

    def test_a_door_part_way_and_whether_it_closes_reach_the_panel(self):
        d = self.door(state="open", door="stopped", beam=False, next="open", stuck=False, warning=False)
        self.assertEqual({k: d.attrs.get(k) for k in ("door", "beam", "next", "stuck")}, {"door": "stopped", "beam": False, "next": "open", "stuck": False})
        self.assertNotIn("warning", d.attrs)

    def test_not_known_reaches_the_panel_as_it_is(self):
        d = self.door(state="unknown", watches=True)
        self.assertEqual((d.state, d.attrs.get("watches")), ("unknown", True))


class RoomsTheEngineMadeForADevice(unittest.TestCase):
    """An Apple TV or a HomePod arrives with a room of its own name, made the same second; once the device is put
    in a real room, that empty room must not read as a device in the list of rooms."""
    def build(self, atv_area="living_room", area_at=1795380103.360768):
        areas = [{"area_id": "living_room", "name": "Living Room", "created_at": 1795330000.0},
                 {"area_id": "atv", "name": "ATV", "created_at": area_at},
                 {"area_id": "office", "name": "Office", "created_at": 1795330646.8}]
        devices = [{"id": "d1", "name": "ATV", "name_by_user": None, "area_id": atv_area, "created_at": 1795380103.361228}]
        entities = [{"entity_id": "media_player.atv", "device_id": "d1"}]
        states = [{"entity_id": "media_player.atv", "state": "off", "attributes": {"friendly_name": "ATV"}}]
        return Home().build(areas, devices, entities, states)

    def test_the_empty_room_made_with_the_device_is_left_out(self):
        self.assertEqual(set(self.build().rooms), {"living_room", "office", "unassigned"})

    def test_a_room_somebody_made_stays_though_it_is_empty(self):
        self.assertIn("office", self.build().rooms)
        self.assertIn("atv", self.build(area_at=1795390000.0).rooms)

    def test_it_stays_once_something_is_in_it(self):
        self.assertEqual(self.build(atv_area="atv").rooms["atv"].devices[0].id, "media_player.atv")
