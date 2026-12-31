# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A Nest on our software asking over the home network to join (design/thermostat-joins/, B).

Answered only while somebody is on Add; Add it on the wall makes it ask on its own screen; its Yes is
the press, and only then does the hub's login leave, sealed to the thermostat's key. Then the takeover from
design/matter-thermostat/ runs, or its question, or the room.

Run from brain/: .venv/bin/python -m unittest -v tests.test_thermostat_door
"""
import asyncio
import base64
import json
from unittest import mock

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from hub import thermostat_door
from tests.apptest import ApiTest, entity, hardware, house, state
from tests.test_replaced import with_new_thermostat

UNIT = "09TEST0000000001"
BROKER = {"host": "192.168.1.9", "name": "hub", "port": 1883, "user": "hub", "pass": "never in base64"}   # spaces: sealed bytes are random base64, and could spell a short word


def keypair():
    k = X25519PrivateKey.generate()
    return k, base64.b64encode(k.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)).decode()


def opened(private: X25519PrivateKey, answer: dict) -> dict:
    """What crates/nestlocal/src/hub/seal.rs does with the answer."""
    mine = private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    eph = base64.b64decode(answer["eph"])
    shared = private.exchange(X25519PublicKey.from_public_bytes(eph))
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=mine + eph, info=thermostat_door.SEAL_INFO).derive(shared)
    return json.loads(ChaCha20Poly1305(key).decrypt(bytes(12), base64.b64decode(answer["box"]), None))


class DoorTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.hub.bridge.broker = lambda: dict(BROKER)
        self.private, self.key = keypair()
        # The waits run as tasks in the hub's own loop; here they are driven by hand, one at a time.
        self.tasks = []
        p = mock.patch.object(thermostat_door.asyncio, "create_task", lambda c: self.tasks.append(c) or mock.Mock(done=lambda: True))
        p.start(); self.addCleanup(p.stop)
        self.addCleanup(lambda: [c.close() for c in self.tasks])

    def ask(self, key=None, **headers):
        return self.client.post("/thermostats/ask", json={"unit": UNIT, "key": key or self.key, "model": "Display-3.6"}, headers=headers)

    def answer(self, yes=True, key=None):
        return self.client.post("/thermostats/answer", json={"unit": UNIT, "key": key or self.key, "yes": yes})

    def on_add(self):
        self.client.post("/strip/looking")

    def strip(self):
        return self.client.get("/strip").json()

    def to_the_question(self):
        self.on_add(); self.ask()
        self.client.post("/strip/adopt", json={})

    def said_yes(self):
        self.to_the_question()
        return self.answer(True)

    def arrive(self, hw="hw-new-stat"):
        self.hub.thermostat_door._on_mqtt({"topic": f"nestlocal/{UNIT}/availability", "payload": "online"})
        self.ha.answers["config/device_registry/list"] = [{"id": hw, "identifiers": [["mqtt", f"nestlocal_{UNIT.lower()}"]]}]
        wait = next(c for c in self.tasks if c.__name__ == "_wait_to_arrive")
        self.tasks.remove(wait)
        asyncio.run(wait)


class Asking(DoorTest):
    def test_nobody_on_add_means_no_knock_and_it_asks_again_later(self):
        got = self.ask().json()
        self.assertEqual(got, {"state": "wait", "again": thermostat_door.ASK_LATER})
        self.assertEqual(self.strip()["state"], "none")

    def test_on_add_it_knocks_as_a_thermostat_the_way_a_strip_does(self):
        self.on_add()
        self.assertEqual(self.ask().json()["state"], "wait")
        s = self.strip()
        self.assertEqual((s["state"], s["kind"], s["name"]), ("knocking", "thermostat", "A thermostat"))
        self.assertIn("since", s)

    def test_thats_the_one_makes_it_ask_on_its_own_screen_and_needs_no_wifi(self):
        self.hub.settings.set(wifi={})
        self.to_the_question()
        self.assertEqual(self.strip()["state"], "press")
        self.assertEqual(self.ask().json()["state"], "ask")

    def test_nothing_is_handed_over_before_the_yes(self):
        self.to_the_question()
        for got in (self.ask().json(), self.strip()):
            self.assertNotIn("box", got)
            self.assertNotIn(BROKER["pass"], json.dumps(got))

    def test_from_away_or_the_setup_wifi_it_is_refused(self):
        self.on_add()
        self.assertEqual(self.ask(**{"X-Hub-Via": "relay"}).status_code, 403)
        self.assertEqual(self.strip()["state"], "none")

    def test_a_bad_unit_or_key_is_refused(self):
        self.on_add()
        self.assertEqual(self.client.post("/thermostats/ask", json={"unit": "x", "key": self.key}).status_code, 400)
        self.assertEqual(self.ask(key="c2hvcnQ=").status_code, 400)

    def test_not_mine_keeps_it_from_knocking_again(self):
        self.on_add(); self.ask()
        self.client.post("/strip/dismiss")
        self.ask()
        self.assertEqual(self.strip()["state"], "none")


class Answering(DoorTest):
    def test_yes_is_answered_with_the_login_sealed_to_the_thermostat(self):
        got = self.said_yes().json()
        self.assertEqual(got["state"], "go")
        self.assertEqual(opened(self.private, got), BROKER)
        self.assertNotIn(BROKER["pass"], json.dumps(got))
        s = self.strip()
        self.assertEqual((s["state"], s["step"]), ("working", "joining"))

    def test_asking_again_after_the_yes_gets_the_same_sealed_login(self):
        first = self.said_yes().json()
        self.assertEqual(self.ask().json(), first)

    def test_another_device_claiming_to_be_it_cannot_answer_or_ask(self):
        self.to_the_question()
        _, other = keypair()
        self.assertEqual(self.answer(True, key=other).status_code, 403)
        self.assertEqual(self.ask(key=other).status_code, 403)
        self.assertEqual(self.strip()["state"], "press")

    def test_an_answer_with_nothing_asked_is_refused(self):
        self.on_add(); self.ask()
        self.assertEqual(self.answer(True).status_code, 409)

    def test_not_now_ends_it_until_add_is_opened_again(self):
        self.to_the_question()
        self.assertEqual(self.answer(False).json(), {"state": "no"})
        s = self.strip()
        self.assertEqual(s["state"], "failed")
        self.assertIn("Not now", s["text"])
        self.client.post("/strip/done")
        self.on_add(); self.ask()
        self.assertEqual(self.strip()["state"], "none", "Add is still open: it doesn't ask again")
        self.hub.strip._looking_until = 0
        self.on_add(); self.ask()
        self.assertEqual(self.strip()["state"], "knocking", "Add was opened again")

    def test_nobody_pressing_yes_in_time_says_so(self):
        self.to_the_question()
        wait = next(c for c in self.tasks if c.__name__ == "_wait_for_yes")
        self.tasks.remove(wait)
        with mock.patch.object(thermostat_door, "ANSWER_WAIT", 0): asyncio.run(wait)
        s = self.strip()
        self.assertEqual(s["state"], "failed")
        self.assertIn("Nobody pressed Yes", s["text"])


class Arriving(DoorTest):
    def test_the_one_quiet_thermostat_is_taken_over_and_the_sheet_says_what_moved(self):
        self.hub.home.build(*with_new_thermostat())
        self.said_yes()
        self.arrive()
        s = self.strip()
        self.assertEqual(s["state"], "ready")
        self.assertEqual(s["took"]["from"], "climate.nest")
        self.assertEqual(s["device"], "climate.new_stat")

    def test_with_no_other_thermostat_it_asks_the_room(self):
        areas, devices, entities, states = house()
        devices += [hardware("hw-new-stat", None, "Smart Thermostat")]
        entities = [e for e in entities if e["entity_id"] != "climate.nest"] + [entity("climate.new_stat", "hw-new-stat")]
        states = [s for s in states if s["entity_id"] != "climate.nest"] + [state("climate.new_stat", "heat", friendly_name="Smart Thermostat")]
        self.hub.home.build(areas, devices, entities, states)
        self.said_yes()
        self.arrive()
        s = self.strip()
        self.assertEqual(s["state"], "room")
        self.assertTrue(s["rooms"])
        got = self.client.post("/strip/room", json={"room": "kitchen"}).json()
        self.assertEqual(got["state"], "ready")
        self.assertIn(("config/device_registry/update", {"device_id": "hw-new-stat", "area_id": "kitchen"}), self.ha.sent)

    def test_two_quiet_asks_which_and_the_answer_takes_over(self):
        self.hub.home.build(*with_new_thermostat(second_quiet=True))
        self.said_yes()
        self.arrive()
        s = self.strip()
        self.assertEqual(s["state"], "replace")
        self.assertEqual({a["id"] for a in s["asks"]}, {"climate.nest", "climate.upstairs"})
        got = self.client.post("/thermostats/instead", json={"from": "climate.upstairs"}).json()
        self.assertEqual((got["state"], got["took"]["from"]), ("ready", "climate.upstairs"))

    def test_as_well_goes_on_to_the_room(self):
        self.hub.home.build(*with_new_thermostat(second_quiet=True))
        self.said_yes()
        self.arrive()
        self.assertEqual(self.client.post("/thermostats/as-well").json()["state"], "room")

    def test_one_that_never_comes_online_is_said(self):
        self.said_yes()
        wait = next(c for c in self.tasks if c.__name__ == "_wait_to_arrive")
        self.tasks.remove(wait)
        with mock.patch.object(thermostat_door, "JOIN_WAIT", 0): asyncio.run(wait)
        s = self.strip()
        self.assertEqual(s["state"], "failed")
        self.assertIn("never reached the hub", s["text"])
