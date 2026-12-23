# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The Houses app asking to join, with no code (design/houses-code/, B): it finds the house's name at home, asks there,
the wall says where the ask came from, and a yes hands the app its pass in the body. Never from outside the house."""
import json, os, tempfile
from pathlib import Path
from unittest import mock

from tests.apptest import ApiTest

AWAY = {"X-Hub-Via": "relay"}
APP = {"Origin": "https://houses.elyir.app"}
LAN = "192-168-1-53.maple-court.home.elyir.app"


class Base(ApiTest):
    def setUp(self):
        super().setUp()
        (self.data / "address.json").write_text(json.dumps({"house": "maple-court", "secret": "s" * 43, "zone": "elyir.app", "want": "on"}))
        driver = Path(tempfile.mkdtemp())
        (driver / ".env").write_text(f"HUB_LAN_NAME={LAN}\n")
        env = mock.patch.dict(os.environ, {"HUB_DRIVER": str(driver)})
        env.start(); self.addCleanup(env.stop)

    def ask(self, **headers):
        return self.client.post("/phones/ask", json={"name": "Jordan's iPhone"}, headers={**APP, **headers})


class Finding(Base):
    def test_the_app_learns_the_houses_name_at_home_from_anywhere(self):
        for headers in ({}, AWAY):
            r = self.client.get("/phones/here", headers=headers)
            self.assertEqual((r.status_code, r.json()), (200, {"lan": LAN}))


class Asking(Base):
    def setUp(self):
        super().setUp()
        self.lock_the_house("4821")

    def test_the_wall_is_told_the_ask_came_from_the_app_and_a_yes_hands_the_pass_over_in_the_body(self):
        ask = self.ask().json()
        self.assertEqual(ask["via"], "app")
        self.assertEqual(self.client.get(f"/phones/claim/{ask['id']}", headers=APP).json()["state"], "waiting")
        self.hub.phones.allow(ask["id"], "keep")
        r = self.client.get(f"/phones/claim/{ask['id']}", headers=APP).json()
        self.assertEqual((r["state"], r["lan"], r["phone"]["in_app"]), ("allowed", LAN, True))
        self.client.cookies.clear()
        me = self.client.get("/phones/me", headers={"Authorization": f"Bearer {r['token']}"}).json()
        self.assertEqual((me["paired"], me["phone"]["name"]), (True, "Jordan's iPhone"))

    def test_the_app_at_its_new_address_asks_the_same_way(self):
        ask = self.ask(Origin="https://home.elyir.com").json()
        self.assertEqual(ask["via"], "app")

    def test_a_phone_asking_from_its_own_page_is_not_marked_as_the_app(self):
        ask = self.client.post("/phones/ask", json={"name": "Guest"}).json()
        self.assertIsNone(ask["via"])
        self.hub.phones.allow(ask["id"], "keep")
        self.assertFalse(self.client.get(f"/phones/claim/{ask['id']}").json()["phone"]["in_app"])

    def test_stopping_takes_the_ask_off_every_wall_at_once(self):
        ask = self.ask().json()
        self.assertEqual(self.client.delete(f"/phones/claim/{ask['id']}", headers=APP).status_code, 200)
        self.assertEqual(self.hub.phones.asks, {})
        self.assertEqual(self.client.get(f"/phones/claim/{ask['id']}", headers=APP).json()["state"], "gone")

    def test_stopping_an_ask_already_answered_changes_nothing(self):
        ask = self.ask().json()
        self.hub.phones.allow(ask["id"], "keep")
        self.client.delete(f"/phones/claim/{ask['id']}", headers=APP)
        self.assertEqual(self.client.get(f"/phones/claim/{ask['id']}", headers=APP).json()["state"], "allowed")

    def test_never_from_outside_the_house(self):
        self.assertEqual(self.ask(**AWAY).status_code, 403)
        self.assertEqual(self.hub.phones.asks, {})

    def test_the_app_is_answered_across_names_at_home(self):
        r = self.client.options("/phones/ask", headers={**APP, "Access-Control-Request-Method": "POST",
                                                        "Access-Control-Request-Private-Network": "true"})
        self.assertEqual(r.status_code, 204)
        self.assertEqual(r.headers["access-control-allow-origin"], APP["Origin"])
        self.assertEqual(r.headers["access-control-allow-private-network"], "true")


class OpenHouse(Base):
    def test_a_house_with_no_passcode_lets_the_app_in_at_once_with_no_keys(self):
        r = self.ask()
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual((body["state"], body["lan"], body["phone"]["in_app"], body["phone"]["how"]), ("allowed", LAN, True, "open"))
        self.assertTrue(body["token"])

    def test_a_house_with_no_passcode_still_has_nothing_to_ask_from_its_own_page(self):
        self.assertEqual(self.client.post("/phones/ask", json={"name": "Guest"}).status_code, 409)

    def test_not_from_outside_either(self):
        self.assertEqual(self.ask(**AWAY).status_code, 403)
        self.assertEqual(self.hub.phones.data, [])
