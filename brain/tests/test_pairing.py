# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
import asyncio, json, unittest
from unittest import mock
from hub import pairing
from hub.pairing import Pairing, TOPIC_JOIN


class FakeHA:
    """Records commands; hands back the callback of each stream so a test can feed it events."""
    def __init__(self):
        self.sent, self.calls, self.subs, self.unsubs = [], [], {}, []
        self.results = {"config_entries/get": [{"domain": "zwave_js", "state": "loaded", "entry_id": "zw1"}]}
        self._ids = iter(range(100, 200))
        self.fail = set()

    async def send(self, type_, **kw):
        self.sent.append((type_, kw))
        if type_ in self.fail: raise RuntimeError("no")
        return self.results.get(type_)

    async def call(self, domain, service, entity_id, **data):
        self.calls.append((domain, service, entity_id, data))

    async def subscribe(self, type_, cb, **kw):
        if type_ in self.fail: raise RuntimeError("no")
        i = next(self._ids); self.subs[i] = (type_, cb, kw); return i

    async def unsubscribe(self, i): self.unsubs.append(i); self.subs.pop(i, None)


class FakeLog:
    def __init__(self): self.rows = []
    def add(self, *a, **k): self.rows.append((a, k))


class FakeHub:
    def __init__(self):
        self.ha, self.log, self.pushed = FakeHA(), FakeLog(), []
    def _broadcast(self, msg): self.pushed.append(json.loads(msg))


def run(coro): return asyncio.run(coro)


async def settle(): await asyncio.sleep(0.01)


class ZigbeeTests(unittest.TestCase):
    def setUp(self):
        p = mock.patch.object(pairing, "SETTLE", 0.05); p.start(); self.addCleanup(p.stop)

    def interviewed(self, cb, kw, ieee="0xabc"):
        cb({"topic": kw["topic"], "payload": json.dumps({"type": "device_interview", "data": {"friendly_name": ieee, "ieee_address": ieee, "status": "successful", "supported": True,
                                                          "definition": {"vendor": "SONOFF", "model": "S61SZBTPB", "description": "Zigbee smart plug"}}})})

    def test_opens_window_then_hears_a_bulb_join(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            s = await p.start("zigbee")
            self.assertEqual(s["state"], "listening"); self.assertGreater(s["seconds_left"], 200)
            self.assertEqual(hub.ha.calls[0][:2], ("mqtt", "publish"))
            self.assertEqual(hub.ha.calls[0][3]["topic"], TOPIC_JOIN)
            self.assertEqual(json.loads(hub.ha.calls[0][3]["payload"])["time"], 240)
            (_, cb, kw), = hub.ha.subs.values()
            self.assertEqual(kw["topic"], "zigbee2mqtt/bridge/event")
            cb({"topic": kw["topic"], "payload": json.dumps({"type": "device_joined", "data": {"friendly_name": "0xabc", "ieee_address": "0xabc"}})})
            self.assertEqual(p.status()["state"], "found")
            cb({"topic": kw["topic"], "payload": json.dumps({"type": "device_interview", "data": {"friendly_name": "0xabc", "ieee_address": "0xabc", "status": "successful", "supported": True,
                                                              "definition": {"vendor": "IKEA", "model": "LED1624G9", "description": "TRADFRI LED bulb"}}})})
            await settle()
            self.assertEqual(p.status()["state"], "found")
            self.assertEqual(json.loads(hub.ha.calls[-1][3]["payload"])["time"], 240)    # still open while it finishes joining
            await asyncio.sleep(0.1)
            s = p.status()
            self.assertEqual(s["state"], "done"); self.assertIn("IKEA TRADFRI LED bulb", s["text"]); self.assertEqual(s["device"]["name"], "IKEA TRADFRI LED bulb")
            self.assertEqual(json.loads(hub.ha.calls[-1][3]["payload"])["time"], 0)     # window closed after the join
            self.assertEqual(len(hub.ha.subs), 0)
            self.assertTrue(any(a[3] == "IKEA TRADFRI LED bulb" for a, k in hub.log.rows))
        run(go())

    def test_one_that_leaves_while_settling_has_not_joined(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            await p.start("zigbee")
            (_, cb, kw), = hub.ha.subs.values()
            self.interviewed(cb, kw); await settle()
            cb({"topic": kw["topic"], "payload": json.dumps({"type": "device_leave", "data": {"ieee_address": "0xabc", "friendly_name": "0xabc"}})})
            await asyncio.sleep(0.1)
            s = p.status()
            self.assertEqual(s["state"], "listening"); self.assertIn("dropped off", s["text"])
            self.assertFalse(any(json.loads(c[3]["payload"])["time"] == 0 for c in hub.ha.calls))
            self.assertEqual(hub.log.rows, [])
            self.interviewed(cb, kw); await asyncio.sleep(0.1)
            self.assertEqual(p.status()["state"], "done")
        run(go())

    def test_a_join_near_the_end_keeps_the_window_open_long_enough(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            await p.start("zigbee")
            p.session["until"] -= pairing.WINDOW - 5
            (_, cb, kw), = hub.ha.subs.values()
            self.interviewed(cb, kw); await settle()
            self.assertEqual(json.loads(hub.ha.calls[-1][3]["payload"])["time"], pairing.SETTLE + 10)
            await asyncio.sleep(0.1)
            self.assertEqual(p.status()["state"], "done")
        run(go())

    def test_one_the_house_switched_off_comes_back_under_new_devices(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            hub.ha.results["config/device_registry/list"] = [
                {"id": "other", "identifiers": [["mqtt", "zigbee2mqtt_0x00000000000000aa"]], "disabled_by": "user"},
                {"id": "hw1", "identifiers": [["mqtt", "zigbee2mqtt_0xa4c1382c6dd0ffff"]], "disabled_by": "user",
                 "area_id": "main_garage", "name_by_user": "Roofline Switch"}]
            await p.start("zigbee")
            (_, cb, kw), = hub.ha.subs.values()
            self.interviewed(cb, kw, "0xa4c1382c6dd0ffff"); await asyncio.sleep(0.1)
            self.assertEqual(p.status()["state"], "done")
            self.assertEqual([kw for ty, kw in hub.ha.sent if ty == "config/device_registry/update"],
                             [{"device_id": "hw1", "disabled_by": None, "area_id": None, "name_by_user": None}])
            self.assertEqual(p.status()["device"]["hw"], "hw1")     # so the panel asks its room though nothing new arrived
        run(go())

    def test_one_that_was_never_switched_off_is_left_where_it_is(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            hub.ha.results["config/device_registry/list"] = [
                {"id": "hw1", "identifiers": [["mqtt", "zigbee2mqtt_0xa4c1382c6dd0ffff"]], "disabled_by": None, "area_id": "kitchen"}]
            await p.start("zigbee")
            (_, cb, kw), = hub.ha.subs.values()
            self.interviewed(cb, kw, "0xa4c1382c6dd0ffff"); await asyncio.sleep(0.1)
            self.assertEqual(p.status()["state"], "done")
            self.assertFalse([ty for ty, kw in hub.ha.sent if ty == "config/device_registry/update"])
        run(go())

    def test_stop_closes_the_window(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            await p.start("zigbee"); s = await p.stop()
            self.assertEqual(s["state"], "closed")
            self.assertEqual(json.loads(hub.ha.calls[-1][3]["payload"])["time"], 0)
        run(go())

    def test_cannot_start_without_the_radio(self):
        async def go():
            hub = FakeHub(); hub.ha.fail.add("mqtt/subscribe"); p = Pairing(hub)
            s = await p.start("zigbee")
            self.assertEqual(s, s | {"state": "failed", "text": "The house couldn't start looking for it. Try again in a moment."})
        run(go())


class ZWaveTests(unittest.TestCase):
    def test_s2_lock_asks_for_a_pin_and_grants_classes(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            s = await p.start("zwave")
            self.assertEqual(s["state"], "listening")
            (t, cb, kw), = hub.ha.subs.values()
            self.assertEqual((t, kw["entry_id"], kw["inclusion_strategy"]), ("zwave_js/add_node", "zw1", 0))
            cb({"event": "node found", "node": {"node_id": 7}})
            cb({"event": "grant security classes", "requested_grant": {"securityClasses": [0, 1, 2], "clientSideAuth": False}})
            await settle()
            self.assertIn(("zwave_js/grant_security_classes", {"entry_id": "zw1", "securityClasses": [0, 1, 2], "clientSideAuth": False}), hub.ha.sent)
            cb({"event": "validate dsk and enter pin", "dsk": "12345-11111-22222"})
            self.assertEqual(p.status()["needs"], "pin")
            with self.assertRaises(ValueError): await p.pin("12")
            s = await p.pin("12345")
            self.assertIn(("zwave_js/validate_dsk_and_enter_pin", {"entry_id": "zw1", "pin": "12345"}), hub.ha.sent)
            self.assertIsNone(s["needs"])
            cb({"event": "node added", "node": {"node_id": 7}, "low_security": False})
            cb({"event": "device registered", "device": {"id": "d1", "manufacturer": "Zooz", "model": "ZEN76", "name": "Zooz ZEN76"}})
            cb({"event": "interview completed"})
            await settle()
            s = p.status()
            self.assertEqual(s["state"], "done"); self.assertIn("Zooz ZEN76 joined", s["text"])
            self.assertIn(("zwave_js/stop_inclusion", {"entry_id": "zw1"}), hub.ha.sent)
        run(go())

    def test_no_zwave_radio(self):
        async def go():
            hub = FakeHub(); hub.ha.results["config_entries/get"] = []; p = Pairing(hub)
            s = await p.start("zwave")
            self.assertEqual(s["state"], "failed"); self.assertIn("The stick that adds these", s["text"])
        run(go())


OURS = [{"id": "hw-hall", "name": "Hall light", "name_by_user": None, "area_id": "hall", "config_entries": ["zw1"], "identifiers": [["zwave_js", "3999-7"], ["zwave_js", "3999-7-634:4:6"]]},
        {"id": "hw-porch", "name": "Zooz ZEN72", "name_by_user": "Porch light", "area_id": "outside", "config_entries": ["zw1"], "identifiers": [["zwave_js", "3999-9"]]},
        {"id": "hw-hue", "name": "Hue", "area_id": None, "config_entries": ["hue1"], "identifiers": [["hue", "1-7"]]}]


SMART = {"version": 1, "securityClasses": [0, 1], "dsk": "11111-22222-33333-44444-55555-66666-77777-88888", "genericDeviceClass": 17, "specificDeviceClass": 1,
         "installerIconType": 1536, "manufacturerId": 634, "productType": 4, "productId": 6, "applicationVersion": "1.0", "supportedProtocols": [0, 1]}
QR = "90" + "0" * 60


class ByItsCodeTests(unittest.TestCase):
    """design/other-switch/CodeOnA: a switch joins by the code on it, by itself, at long reach when both ends can."""

    def hub(self, info=SMART, long_range=True):
        hub = FakeHub()
        hub.ha.results.update({"config/device_registry/list": list(OURS), "zwave_js/parse_qr_code_string": info,
                               "zwave_js/supports_feature": {"supported": True}, "zwave_js/network_status": {"controller": {"supports_long_range": long_range}}})
        return hub, Pairing(hub)

    def test_the_radio_is_told_to_expect_it_and_the_screen_hears_when_it_joins(self):
        async def go():
            hub, p = self.hub()
            s = await p.start("zwave", QR)
            self.assertEqual(s["state"], "expecting"); self.assertIn("joins by itself", s["text"])
            self.assertIn(("zwave_js/provision_smart_start_node", {"entry_id": "zw1", "qr_provisioning_information": SMART, "protocol": 1}), hub.ha.sent)
            self.assertFalse(hub.ha.subs)                 # nothing is listening for taps
            p._timer.cancel(); watch = asyncio.create_task(p._expect(5, every=0.01))
            await settle()
            self.assertEqual(p.status()["state"], "expecting")
            hub.ha.results["config/device_registry/list"] = OURS + [{"id": "hw-new", "name": "Node 12", "config_entries": ["zw1"], "identifiers": [["zwave_js", "3999-12"]]}]
            await asyncio.sleep(0.03)
            self.assertEqual(p.status()["state"], "found")          # in, and not yet saying what it is
            hub.ha.results["config/device_registry/list"] = OURS + [{"id": "hw-new", "name": "Zooz ZEN72", "config_entries": ["zw1"], "identifiers": [["zwave_js", "3999-12"]]}]
            await asyncio.sleep(0.03); await watch
            s = p.status()
            self.assertEqual(s["state"], "done"); self.assertIn("Zooz ZEN72 joined", s["text"])
        run(go())

    def test_long_reach_only_when_the_switch_and_the_radio_both_can(self):
        async def go():
            for info, radio, want in ((SMART, False, False), ({**SMART, "supportedProtocols": [0]}, True, False), (SMART, True, True)):
                hub, p = self.hub(info, radio)
                await p.start("zwave", QR); p._timer.cancel()
                kw = next(kw for ty, kw in hub.ha.sent if ty == "zwave_js/provision_smart_start_node")
                self.assertEqual("protocol" in kw, want)
        run(go())

    def test_one_that_has_not_joined_in_time_is_still_expected(self):
        async def go():
            hub, p = self.hub()
            await p.start("zwave", QR); p._timer.cancel()
            await p._expect(0.03, every=0.01)
            s = p.status()
            self.assertEqual(s["state"], "later"); self.assertIn("when it next has power", s["text"])
            self.assertFalse([ty for ty, kw in hub.ha.sent if "unprovision" in ty or ty == "zwave_js/stop_inclusion"])
        run(go())

    def test_walking_away_does_not_take_the_code_back(self):
        async def go():
            hub, p = self.hub()
            await p.start("zwave", QR)
            await p.stop()
            self.assertFalse([ty for ty, kw in hub.ha.sent if ty in ("zwave_js/stop_inclusion", "zwave_js/stop_exclusion") or "unprovision" in ty])
        run(go())

    def test_an_older_code_goes_back_to_the_taps_and_answers_the_five_digits_itself(self):
        async def go():
            hub, p = self.hub({**SMART, "version": 0})
            s = await p.start("zwave", QR)
            self.assertEqual(s["state"], "tap")
            self.assertFalse([ty for ty, kw in hub.ha.sent if ty == "zwave_js/provision_smart_start_node"])
            await p.start("zwave")
            (_, cb, _), = hub.ha.subs.values()
            cb({"event": "validate dsk and enter pin", "dsk": "-22222-33333-44444-55555-66666-77777-88888"})
            await settle()
            self.assertIn(("zwave_js/validate_dsk_and_enter_pin", {"entry_id": "zw1", "pin": "11111"}), hub.ha.sent)
            self.assertNotEqual(p.status().get("needs"), "pin")
            # ...and only for the switch whose code it was
            cb({"event": "validate dsk and enter pin", "dsk": "-99999-33333-44444-55555-66666-77777-88888"})
            self.assertEqual(p.status()["needs"], "pin")
        run(go())

    def test_a_code_that_is_not_a_switchs_says_so(self):
        async def go():
            hub, p = self.hub(); hub.ha.fail.add("zwave_js/parse_qr_code_string")
            s = await p.start("zwave", QR)
            self.assertEqual(s["state"], "failed"); self.assertIn("not one this house can use", s["text"])
        run(go())


class LettingGoTests(unittest.TestCase):
    """design/other-switch/, second page, A: a switch that was set up with another hub is freed, one of the
    house's own is told it is leaving, and one of the house's that answers by mistake goes back where it was."""

    def hub(self):
        hub = FakeHub(); hub.ha.results["config/device_registry/list"] = OURS
        return hub, Pairing(hub)

    def test_a_switch_from_another_hub_is_freed(self):
        async def go():
            hub, p = self.hub()
            s = await p.free()
            self.assertEqual(s["state"], "freeing"); self.assertLessEqual(s["seconds_left"], 60)
            (t, cb, kw), = hub.ha.subs.values()
            self.assertEqual((t, kw), ("zwave_js/remove_node", {"entry_id": "zw1"}))
            cb({"event": "exclusion started"})
            self.assertEqual(p.status()["state"], "freeing")
            cb({"event": "exclusion stopped"})        # it answered, and it was nobody the house knew
            await settle()
            s = p.status()
            self.assertEqual(s["state"], "freed"); self.assertIn("let go", s["text"]); self.assertFalse(s.get("ours"))
            self.assertEqual(len(hub.ha.subs), 0)
        run(go())

    def test_stopping_it_ourselves_is_not_a_switch_letting_go(self):
        async def go():
            hub, p = self.hub()
            await p.free()
            (_, cb, _), = hub.ha.subs.values()
            await p.stop()
            cb({"event": "exclusion stopped"})
            await settle()
            self.assertEqual(p.status()["state"], "closed")
            self.assertIn(("zwave_js/stop_exclusion", {"entry_id": "zw1"}), hub.ha.sent)
            self.assertNotIn(("zwave_js/stop_inclusion", {"entry_id": "zw1"}), hub.ha.sent)
        run(go())

    def test_one_of_ours_freed_by_mistake_goes_back_where_it_was(self):
        async def go():
            hub, p = self.hub()
            await p.free()
            (_, cb, _), = hub.ha.subs.values()
            cb({"event": "node removed", "node": {"node_id": 9, "reason": 0}})
            cb({"event": "exclusion stopped"})
            await settle()
            s = p.status()
            self.assertEqual(s["state"], "freed"); self.assertTrue(s["ours"]); self.assertIn("Porch light", s["text"])
            await p.start("zwave")
            (_, cb, _), = hub.ha.subs.values()
            cb({"event": "node added", "node": {"node_id": 12}})
            cb({"event": "device registered", "device": {"id": "hw-new", "name": "Zooz ZEN72"}})
            cb({"event": "interview completed"})
            await settle()
            self.assertIn(("config/device_registry/update", {"device_id": "hw-new", "name_by_user": "Porch light", "area_id": "outside"}), hub.ha.sent)
            self.assertIn("Porch light joined", p.status()["text"])
            # ...once: the next thing to join is itself
            await p.start("zwave")
            (_, cb, _), = hub.ha.subs.values()
            cb({"event": "device registered", "device": {"id": "hw-other", "name": "A plug"}})
            await settle()
            self.assertEqual([kw["device_id"] for ty, kw in hub.ha.sent if ty == "config/device_registry/update"], ["hw-new"])
        run(go())

    def test_a_switch_being_removed_is_told_and_says_when_it_has_gone(self):
        async def go():
            hub, p = self.hub()
            s = await p.leave("hw-hall", "Hall light")
            self.assertEqual(s["state"], "leaving"); self.assertEqual(s["device"]["name"], "Hall light")
            (_, cb, _), = hub.ha.subs.values()
            cb({"event": "node removed", "node": {"node_id": 7, "reason": 0}})
            cb({"event": "exclusion stopped"})
            await settle()
            s = p.status()
            self.assertEqual(s["state"], "left"); self.assertIn("free to be set up again", s["text"])
            self.assertTrue(any(a[3] == "forgotten" for a, k in hub.log.rows))
            self.assertIsNone(p._kept)
        run(go())

    def test_the_wrong_switch_answering_a_removal_is_kept_to_put_back(self):
        async def go():
            hub, p = self.hub()
            await p.leave("hw-hall", "Hall light")
            (_, cb, _), = hub.ha.subs.values()
            cb({"event": "node removed", "node": {"node_id": 9, "reason": 0}})
            await settle()
            s = p.status()
            self.assertEqual(s["state"], "failed"); self.assertIn("That was Porch light, not Hall light", s["text"])
            self.assertEqual(p._kept["room"], "outside")
        run(go())

    def test_one_that_cannot_be_told_goes_only_if_it_is_not_answering(self):
        async def go():
            hub, p = self.hub()
            await p.gone("hw-hall", "Hall light")
            self.assertIn(("zwave_js/remove_failed_node", {"device_id": "hw-hall"}), hub.ha.sent)
            hub.ha.fail.add("zwave_js/remove_failed_node")
            with self.assertRaises(ValueError) as e: await p.gone("hw-hall", "Hall light")
            self.assertIn("still answering", str(e.exception))
        run(go())

    def test_no_radio_says_so(self):
        async def go():
            hub, p = self.hub(); hub.ha.results["config_entries/get"] = []
            self.assertEqual((await p.free())["state"], "failed")
        run(go())


class MatterTests(unittest.TestCase):
    def test_commissions_with_the_code(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            await p.start("matter", "MT:Y.K9042C00KA0648G00")
            await settle()
            self.assertEqual(p.status()["state"], "done")
            self.assertIn(("matter/commission", {"code": "MT:Y.K9042C00KA0648G00", "network_only": False}), hub.ha.sent)
        run(go())

    def test_needs_a_code_and_reports_failure(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            self.assertEqual((await p.start("matter", ""))["state"], "failed")
            hub.ha.fail.add("matter/commission")
            await p.start("matter", "1234-567-8901"); await settle()
            self.assertEqual(p.status()["state"], "failed"); self.assertIn("pairing mode", p.status()["text"])
        run(go())

    def test_a_code_from_google_home_is_looked_for_on_the_network(self):
        async def go():
            hub = FakeHub(); p = Pairing(hub)
            await p.start("matter", "3497-011-2332", shared=True); await settle()
            self.assertIn(("matter/commission", {"code": "3497-011-2332", "network_only": True}), hub.ha.sent)
            hub.ha.fail.add("matter/commission")
            await p.start("matter", "3497-011-2332", shared=True); await settle()
            self.assertIn("Google Home", p.status()["text"], "a shared code that failed sends them back to the app that made it")
            self.assertNotIn("pairing mode", p.status()["text"])
        run(go())

    def test_unknown_kind(self):
        with self.assertRaises(ValueError): run(Pairing(FakeHub()).start("bluetooth"))


if __name__ == "__main__":
    unittest.main()
