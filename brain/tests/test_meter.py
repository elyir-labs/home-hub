# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Run from brain/: .venv/bin/python -m unittest tests.test_meter -v

design/plug-power/: what a plug draws is on its card only while it is working (C), and its overload limit is
one line under its name (A)."""
import unittest
from datetime import datetime
from hub import meter
from tests.apptest import ApiTest
from hub.model import Home

IEEE = "0xa4c1382c8075ffff"


def plug_house(on="on", watts="1240", protect="on", limit_on="on", limit="1800", today="4.6", month="61"):
    areas = [{"area_id": "office", "name": "Office"}]
    devices = [{"id": "plug", "area_id": "office"}, {"id": "strip", "area_id": "office"}]
    def e(eid, uid, cat=None, dev="plug", name=None):
        return {"entity_id": eid, "device_id": dev, "platform": "mqtt", "unique_id": f"{IEEE}_{uid}_zigbee2mqtt",
                "entity_category": cat, "original_name": name}
    entities = [e("switch.plug", "switch"),
                e("sensor.plug_power", "power"),
                e("sensor.plug_energy_today", "energy_today"),
                e("sensor.plug_energy_month", "energy_month"),
                e("sensor.plug_energy", "total_energy_consumption"),
                e("switch.plug_protect", "switch_outlet_control_protect", name="Outlet control protect"),
                e("switch.plug_limit_on", "switch_ac_power_max_overload_enable", "config", name="Ac power max overload enable"),
                e("number.plug_limit", "ac_power_max_overload", "config"),
                {"entity_id": "switch.strip_l1", "device_id": "strip"}, {"entity_id": "switch.strip_l2", "device_id": "strip"},
                {"entity_id": "sensor.strip_power", "device_id": "strip"}]
    v = {"switch.plug": on, "sensor.plug_power": watts, "sensor.plug_energy_today": today, "sensor.plug_energy_month": month,
         "sensor.plug_energy": "120", "switch.plug_protect": protect, "switch.plug_limit_on": limit_on, "number.plug_limit": limit,
         "switch.strip_l1": "on", "switch.strip_l2": "on", "sensor.strip_power": "300"}
    cls = {"sensor.plug_power": "power", "sensor.strip_power": "power"}
    states = [{"entity_id": eid, "state": s, "attributes": {"friendly_name": eid, **({"device_class": cls[eid]} if eid in cls else {})},
               "last_changed": "2026-12-18T12:52:00+00:00"} for eid, s in v.items()]
    return areas, devices, entities, states


class APlugSaysWhatItDraws(unittest.TestCase):
    def test_working_it_says_how_much_and_its_totals(self):
        d = Home().build(*plug_house()).devices["switch.plug"]
        self.assertEqual((d.attrs["watts"], d.attrs["working"], d.attrs["today_kwh"], d.attrs["month_kwh"]), (1240, True, 4.6, 61.0))
        self.assertIsNotNone(d.attrs["working_since"])

    def test_on_and_doing_nothing_is_not_working(self):
        d = Home().build(*plug_house(watts="0.4")).devices["switch.plug"]
        self.assertFalse(d.attrs["working"])
        self.assertIsNone(d.attrs["working_since"])

    def test_off_is_never_working(self):
        self.assertFalse(Home().build(*plug_house(on="off", watts="1240")).devices["switch.plug"].attrs["working"])

    def test_its_readings_are_not_things_in_the_room(self):
        home = Home().build(*plug_house())
        self.assertEqual(sorted(d for d in home.devices if "plug" in d), ["switch.plug"])

    def test_a_strip_measures_its_outlets_together_and_gets_nothing(self):
        home = Home().build(*plug_house())
        self.assertNotIn("watts", home.devices["switch.strip_l1"].attrs)

    def test_a_reading_changes_the_plug(self):
        home = Home().build(*plug_house(watts="0.4"))
        d = home.apply_state("sensor.plug_power", {"entity_id": "sensor.plug_power", "state": "900", "attributes": {"device_class": "power"}})
        self.assertIs(d, home.devices["switch.plug"])
        self.assertEqual((d.attrs["watts"], d.attrs["working"]), (900, True))

    def test_the_plug_changing_keeps_its_readings(self):
        home = Home().build(*plug_house())
        d = home.apply_state("switch.plug", {"entity_id": "switch.plug", "state": "off", "attributes": {"friendly_name": "Plug"}})
        self.assertEqual((d.attrs["watts"], d.attrs["working"], d.attrs["cuts_out"]), (1240, False, 1800))


class ItsLimit(unittest.TestCase):
    def test_on_with_the_lock_is_the_limit(self):
        self.assertEqual(Home().build(*plug_house()).devices["switch.plug"].attrs["cuts_out"], 1800)

    def test_either_off_is_never(self):
        self.assertEqual(Home().build(*plug_house(protect="off")).devices["switch.plug"].attrs["cuts_out"], 0)
        self.assertEqual(Home().build(*plug_house(limit_on="off")).devices["switch.plug"].attrs["cuts_out"], 0)

    def test_a_plug_without_one_has_no_line(self):
        areas, devices, entities, states = plug_house()
        entities = [e for e in entities if "limit" not in e["entity_id"]]
        self.assertNotIn("cuts_out", Home().build(areas, devices, entities, states).devices["switch.plug"].attrs)


class WorkingIsLearned(unittest.TestCase):
    def test_above_the_floor_until_a_day_of_readings(self):
        idle = meter.Idle()
        idle.see("p", True, 12.0, 0)
        self.assertTrue(idle.working("p", True, 12.0, 100))
        self.assertFalse(idle.working("p", True, 12.0, meter.LEARN + 1))
        self.assertTrue(idle.working("p", True, 18.0, meter.LEARN + 1))

    def test_only_lowered_and_only_while_on(self):
        idle = meter.Idle({"p": {"w": 3.0, "from": 0}})
        idle.see("p", True, 50.0, 10); idle.see("p", False, 0.0, 10)
        self.assertEqual((idle.seen["p"]["w"], idle.changed), (3.0, False))
        idle.see("p", True, 1.0, 10)
        self.assertEqual((idle.seen["p"]["w"], idle.changed), (1.0, True))

    def test_kilowatts_are_watts(self):
        self.assertEqual(meter.watts({"state": "1.2", "attributes": {"unit_of_measurement": "kW"}}), 1200.0)



def switched(home, state, user=None, parent=None):
    return home.apply_state("switch.plug", {"entity_id": "switch.plug", "state": state, "attributes": {"friendly_name": "Plug"},
                                           "last_changed": "2026-12-18T12:52:00+00:00",
                                           "context": {"id": "c", "user_id": user, "parent_id": parent}})


def reads(home, w):
    return home.apply_state("sensor.plug_power", {"entity_id": "sensor.plug_power", "state": w, "attributes": {"device_class": "power"}})


class ItCutOut(unittest.TestCase):
    """design/plug-cutout/, A in amber: off by itself near its limit is a cut-out, until it is on again."""
    def test_off_by_itself_near_its_limit(self):
        home = Home().build(*plug_house(watts="1950"))
        d = switched(home, "off")
        self.assertEqual((d.attrs["cut_watts"], d.attrs["cut_at"]), (1950, datetime.fromisoformat("2026-12-18T12:52:00+00:00").timestamp()))
        self.assertTrue(home.cuts.changed)

    def test_its_zero_reading_first_still_counts_what_it_drew(self):
        home = Home().build(*plug_house(watts="1700"))
        reads(home, "0")
        self.assertEqual(switched(home, "off").attrs["cut_watts"], 1700)

    def test_switched_off_by_a_person_or_the_house_is_not(self):
        for who in ({"user": "someone"}, {"parent": "an-automation"}):
            home = Home().build(*plug_house(watts="1950"))
            self.assertNotIn("cut_at", switched(home, "off", **who).attrs)

    def test_off_by_itself_far_under_its_limit_is_a_button(self):
        home = Home().build(*plug_house(watts="400"))
        self.assertNotIn("cut_at", switched(home, "off").attrs)

    def test_a_plug_that_never_cuts_out_never_did(self):
        home = Home().build(*plug_house(watts="1950", limit_on="off"))
        self.assertNotIn("cut_at", switched(home, "off").attrs)

    def test_going_away_is_not_cutting_out(self):
        home = Home().build(*plug_house(watts="1950"))
        self.assertNotIn("cut_at", switched(home, "unavailable").attrs)

    def test_on_again_ends_it(self):
        home = Home().build(*plug_house(watts="1950"))
        switched(home, "off"); home.cuts.changed = False
        self.assertNotIn("cut_at", switched(home, "on").attrs)
        self.assertEqual((home.cuts.seen, home.cuts.changed), ({}, True))

    def test_a_restarted_hub_still_says_it(self):
        home = Home(); home.cuts = meter.Cuts({"switch.plug": {"at": 1.0, "watts": 1950}})
        self.assertEqual(home.build(*plug_house(on="off", watts="0")).devices["switch.plug"].attrs["cut_watts"], 1950)
        home = Home(); home.cuts = meter.Cuts({"switch.plug": {"at": 1.0, "watts": 1950}})
        self.assertNotIn("cut_at", home.build(*plug_house()).devices["switch.plug"].attrs)

class ItsDay(ApiTest):
    """Today hour by hour, from whichever of its energy readings Home Assistant has hours for."""
    def asked(self, have: dict):
        self.hub.home.meters["switch.kettle"] = {"power": "sensor.p", "total": "sensor.total", "today": "sensor.today", "month": "sensor.month"}
        midnight = datetime.now(self.hub.tz).replace(hour=0, minute=0, second=0, microsecond=0).timestamp() * 1000
        self.ha.answers["recorder/statistics_during_period"] = lambda **kw: {
            eid: [{"start": midnight + h * 3600000, "change": v} for h, v in have.get(eid, {}).items()] for eid in kw["statistic_ids"]}
        return self.client.get("/devices/switch.kettle/day").json()["hours"]

    def test_the_lifetime_total_when_it_has_hours(self):
        hours = self.asked({"sensor.total": {1: 0.5}, "sensor.today": {2: 0.25}})
        self.assertEqual((hours[1], hours[2]), (0.5, None))

    def test_today_when_the_lifetime_total_was_never_answered(self):
        hours = self.asked({"sensor.today": {2: 0.25}})
        self.assertEqual((hours[1], hours[2], len(hours)), (None, 0.25, 24))

    def test_nothing_anywhere_is_an_empty_day(self):
        self.assertEqual(self.asked({}), [None] * 24)


if __name__ == "__main__":
    unittest.main()
