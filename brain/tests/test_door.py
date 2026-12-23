# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""What the brain answers `door` (hub/door.py): a phone's knock, and the certificate phones pin.

Run from brain/: .venv/bin/python -m unittest -v tests.test_door
"""
import time

from fastapi.testclient import TestClient

from hub import api
from hub.door import proof
from hub.phones import COOKIE, _hash
from tests.apptest import ApiTest


class DoorTests(ApiTest):
    def setUp(self):
        super().setUp()
        self.door = TestClient(api.app, client=("127.0.0.1", 40000))

    def knock(self, token: str, ts: int | None = None, client=None):
        ts = int(time.time()) if ts is None else ts
        return (client or self.door).post("/door/knock", json={"ts": ts, "proof": proof(_hash(token), ts)})

    def test_only_the_door_on_this_machine_is_answered(self):
        self.assertEqual(self.client.post("/door/knock", json={}).status_code, 404)
        self.assertEqual(self.client.post("/door/hello", json={"fingerprint": "x"}).status_code, 404)
        via_caddy = self.door.post("/door/knock", json={}, headers={"X-Forwarded-For": "192.168.1.20"})
        self.assertEqual(via_caddy.status_code, 404)

    def test_a_house_with_no_code_lets_the_wifi_in_and_never_the_video_relay(self):
        self.assertEqual(self.door.post("/door/knock", json={}).json(), {"ok": True, "turn": False})

    def test_a_knock_is_one_of_the_houses_phones_and_turn_is_for_one_let_out(self):
        self.lock_the_house("4821")
        phone, token = self.hub.phones.with_code("Jordan's phone")
        self.assertEqual(self.knock(token).json(), {"ok": True, "turn": False})
        phone["remote"] = True
        self.assertEqual(self.knock(token).json(), {"ok": True, "turn": True})
        self.assertEqual(self.knock("not-a-pass").json(), {"ok": False, "turn": False})
        self.assertFalse(self.knock(token, ts=int(time.time()) - 600).json()["ok"])
        self.assertFalse(self.door.post("/door/knock", json={"ts": True, "proof": "0" * 64}).json()["ok"])

    def test_the_fingerprint_is_kept_and_told_only_to_the_houses_phones(self):
        self.lock_the_house("4821")
        self.door.post("/door/hello", json={"fingerprint": "sha-256 AB:CD"})
        self.assertIsNone(self.client.get("/phones/me").json()["door"])
        _, token = self.hub.phones.with_code("Jordan's phone")
        self.client.cookies.set(COOKIE, token)
        self.assertEqual(self.client.get("/phones/me").json()["door"], "sha-256 AB:CD")
        self.assertIn("AB:CD", (self.hub.door.path).read_text())
