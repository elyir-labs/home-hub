# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The service over HTTP: what a hub can ask, and the door only frps may use."""
import tempfile, unittest
from pathlib import Path

from fastapi.testclient import TestClient

import base64, hashlib, hmac

from app import TURN_FOR, CLAIMS_PER_DAY, WRONG_INVITES_PER_DAY, WRONG_VOUCHES_PER_DAY, make, nearby_origins, seed_own_names, watch_key
from registry import DAY, TICKET_REACH, VOUCH_CAP, Payers, Registry, sign_ticket


class Service(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.t = 1_790_000_000.0
        self.r = Registry(Path(self.dir.name) / "houses.db", now=lambda: self.t)
        # TestClient's own address is "testclient"; frps is loopback, so the plugin tests use one of each.
        self.c = TestClient(make(self.r, now=lambda: self.t))
        self.local = TestClient(make(self.r, now=lambda: self.t), client=("127.0.0.1", 50000))

    def tearDown(self):
        self.r.db.close(); self.dir.cleanup()

    def test_a_hub_looks_claims_and_checks_on_its_name(self):
        self.assertTrue(self.c.get("/names/jordan").json()["free"])
        made = self.c.post("/houses", json={"name": "jordan"})
        self.assertEqual(made.status_code, 201)
        secret = made.json()["secret"]
        self.assertFalse(made.json()["carried"])
        self.assertEqual(self.c.get("/names/jordan", params={"also": ["Cedar"]}).json()["suggestions"][:2], ["jordans-house", "jordan-house"])
        seen = self.c.get("/houses/jordan", headers={"Authorization": f"Bearer {secret}"})
        self.assertEqual(seen.status_code, 200); self.assertEqual(seen.json()["address"], "jordan.elyir.app")
        self.assertNotIn("secret", seen.json())

    def test_a_claim_says_how_to_reach_the_relay_so_nobody_types_it(self):
        c = TestClient(make(self.r, now=lambda: self.t, relay={"addr": "relay.elyir.app", "token": "shared"}))
        made = c.post("/houses", json={"name": "jordan"}).json()
        self.assertEqual(made["relay"], {"addr": "relay.elyir.app", "token": "shared"})
        seen = c.get("/houses/jordan", headers={"Authorization": f"Bearer {made['secret']}"}).json()
        self.assertEqual(seen["relay"]["addr"], "relay.elyir.app")

    def test_a_carried_house_gets_a_video_relay_login_that_coturn_would_accept(self):
        c = TestClient(make(self.r, now=lambda: self.t, relay={"addr": "relay.elyir.app", "token": "shared"}, turn_secret="s3"))
        secret = c.post("/houses", json={"name": "jordan"}).json()["secret"]
        auth = {"Authorization": f"Bearer {secret}"}
        self.assertEqual(c.post("/houses/jordan/turn", headers=auth).status_code, 403)
        self.r.carry("jordan", self.t + 30 * DAY)
        got = c.post("/houses/jordan/turn", headers=auth).json()
        login = got["iceServers"][0]
        self.assertEqual(login["username"], f"{int(self.t + TURN_FOR)}:jordan")
        self.assertEqual(login["credential"], base64.b64encode(hmac.new(b"s3", login["username"].encode(), hashlib.sha1).digest()).decode())
        self.assertIn("turn:relay.elyir.app:3478?transport=udp", login["urls"])
        self.assertIn("turn:relay.elyir.app:3478?transport=tcp", login["urls"])
        self.assertEqual(c.post("/houses/jordan/turn", headers={"Authorization": "Bearer nope"}).status_code, 404)

    def test_no_video_relay_login_without_a_video_relay(self):
        secret = self.c.post("/houses", json={"name": "jordan"}).json()["secret"]
        self.r.carry("jordan", self.t + 30 * DAY)
        self.assertEqual(self.c.post("/houses/jordan/turn", headers={"Authorization": f"Bearer {secret}"}).status_code, 503)

    def test_the_offer_is_closed_until_somebody_opens_it(self):
        self.assertEqual(self.c.get("/offer").json(), {"open": False, "price": None, "pay": None})
        opened = TestClient(make(self.r, offer={"open": True, "price": "$3 a month", "pay": "https://pay.example/x"}))
        self.assertTrue(opened.get("/offer").json()["open"])

    def test_a_taken_name_answers_with_somewhere_else_to_go(self):
        self.c.post("/houses", json={"name": "jordan"})
        again = self.c.post("/houses", json={"name": "jordan"})
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()["detail"]["why"], "taken")
        self.assertEqual(len(again.json()["detail"]["suggestions"]), 3)

    def test_a_name_that_cannot_be_is_said_in_words(self):
        bad = self.c.post("/houses", json={"name": "-nope"})
        self.assertEqual(bad.status_code, 422); self.assertIn("dash", bad.json()["detail"])

    def test_only_the_house_that_claimed_a_name_can_see_or_release_it(self):
        secret = self.c.post("/houses", json={"name": "jordan"}).json()["secret"]
        for wrong in ({}, {"Authorization": "Bearer guess"}, {"Authorization": "Bearer "}):
            self.assertEqual(self.c.get("/houses/jordan", headers=wrong).status_code, 404, wrong)
        self.assertEqual(self.c.get("/houses/jordan", headers={"Authorization": f"Bearer {secret}"}).status_code, 200)
        self.assertEqual(self.c.delete("/houses/jordan", headers={"Authorization": "Bearer guess"}).status_code, 404)
        self.assertEqual(self.c.delete("/houses/jordan", headers={"Authorization": f"Bearer {secret}"}).status_code, 204)
        self.assertTrue(self.c.get("/names/jordan").json()["free"])

    def test_one_address_cannot_claim_names_all_day(self):
        for i in range(CLAIMS_PER_DAY): self.assertEqual(self.c.post("/houses", json={"name": f"house{i}"}).status_code, 201)
        self.assertEqual(self.c.post("/houses", json={"name": "one-more"}).status_code, 429)
        self.t += DAY + 1
        self.assertEqual(self.c.post("/houses", json={"name": "one-more"}).status_code, 201)

    def test_frps_is_told_yes_or_no(self):
        secret = self.c.post("/houses", json={"name": "jordan"}).json()["secret"]
        ask = {"version": "0.1.0", "op": "Login", "content": {"user": "jordan", "metas": {"house": "jordan", "secret": secret}}}
        self.assertEqual(self.local.post("/frps", json=ask).json(), {"reject": True, "reject_reason": "this house is not carried by this relay"})
        self.r.grant("jordan", self.t + 30 * DAY)
        self.assertEqual(self.local.post("/frps", json=ask).json(), {"reject": False, "unchange": True})

    def test_the_watcher_reads_how_it_is_doing_and_nobody_else_does(self):
        app = make(self.r, now=lambda: self.t, relay={"addr": "relay.elyir.app", "token": "shared"}, data=Path(self.dir.name))
        c, local = TestClient(app), TestClient(app, client=("127.0.0.1", 50000))
        secret = c.post("/houses", json={"name": "jordan"}).json()["secret"]
        c.post("/houses", json={"name": "riley"})
        self.r.grant("jordan", self.t + 30 * DAY)
        self.r.seed("api", "own")                               # the box's own names are not houses
        local.post("/frps", json={"op": "Login", "content": {"user": "jordan", "metas": {"house": "jordan", "secret": secret}, "client_address": "203.0.113.9:4000"}})
        local.post("/frps", json={"op": "Login", "content": {"user": "riley", "metas": {"house": "riley", "secret": "wrong"}}})
        self.assertEqual(c.get("/alive").json(), {"ok": True})
        self.assertEqual(c.get("/alive", headers={"Authorization": "Bearer nope"}).json(), {"ok": True})
        self.assertEqual(c.get("/alive", headers={"Authorization": f"Bearer {watch_key('')}"}).json(), {"ok": True})
        seen = c.get("/alive", headers={"Authorization": f"Bearer {watch_key('shared')}"}).json()
        self.assertEqual(seen["houses"], {"names": 2, "carried": 1, "dialed_in_day": 1, "dialed_in_week": 1, "invites_open": 0})
        self.assertEqual(seen["since_start"], {"tunnels_refused": 1})
        self.assertTrue(0 <= seen["box"]["disk_used"] <= 1 and len(seen["box"]["load"]) == 3)
        for name in ("jordan", "riley", "203.0.113"): self.assertNotIn(name, str(seen))

    def test_the_watchers_key_is_the_one_terraform_derives(self):
        # relay/terraform: sha256("watch:${var.relay_auth_token}"), lowercase hex
        self.assertEqual(watch_key("shared"), "1f49db9b320222078d981b6e1ecc61c380f33c8d472c8d70f26f43b37ffc60ba")
        self.assertEqual(watch_key(""), "")

    def test_the_relays_door_is_not_open_to_anyone_else(self):
        ask = {"op": "Login", "content": {}}
        self.assertEqual(self.c.post("/frps", json=ask).status_code, 404)                       # not from this box
        self.assertEqual(self.local.post("/frps", json=ask, headers={"X-Forwarded-For": "203.0.113.9"}).status_code, 404)   # came through Caddy

    def test_an_invite_at_the_claim_or_after_it(self):
        made = self.c.post("/houses", json={"name": "desk", "invite": self.r.invite(self.t + 365 * DAY)})
        self.assertEqual(made.status_code, 201); self.assertTrue(made.json()["carried"])
        later = self.c.post("/houses", json={"name": "shop"}).json()
        self.assertFalse(later["carried"])
        key = {"Authorization": f"Bearer {later['secret']}"}
        got = self.c.post("/houses/shop/invite", json={"code": self.r.invite(self.t + 365 * DAY)}, headers=key)
        self.assertEqual(got.status_code, 200); self.assertTrue(got.json()["carried"])
        self.assertTrue(self.c.get("/houses/shop", headers=key).json()["carried"])

    def test_a_bad_code_says_why_and_takes_no_name(self):
        bad = self.c.post("/houses", json={"name": "desk", "invite": "AAAA-BBBB-CCCC"})
        self.assertEqual(bad.status_code, 403)
        self.assertEqual(bad.json()["detail"]["why"], "invite"); self.assertIn("typo", bad.json()["detail"]["message"])
        self.assertTrue(self.c.get("/names/desk").json()["free"])

    def test_only_the_holder_brings_an_invite_and_guessing_stops(self):
        secret = self.c.post("/houses", json={"name": "desk"}).json()["secret"]
        code = self.r.invite(self.t + 365 * DAY)
        self.assertEqual(self.c.post("/houses/desk/invite", json={"code": code}, headers={"Authorization": "Bearer nope"}).status_code, 404)
        self.assertIsNone(self.r.invite_problem(code))
        key = {"Authorization": f"Bearer {secret}"}
        for _ in range(WRONG_INVITES_PER_DAY):
            self.assertEqual(self.c.post("/houses/desk/invite", json={"code": "AAAA-BBBB-CCCC"}, headers=key).status_code, 403)
        self.assertEqual(self.c.post("/houses/desk/invite", json={"code": code}, headers=key).status_code, 429)
        self.t += DAY + 1
        self.assertEqual(self.c.post("/houses/desk/invite", json={"code": code}, headers=key).status_code, 404)   # its day was up: let go
        self.assertIsNone(self.r.invite_problem(code))

    def test_a_paid_plan_elsewhere_carries_a_house_that_brings_its_ticket(self):
        """Bench Cloud signs "carry atlas until then"; the printer brings it with its own secret."""
        keyfile = Path(self.dir.name) / "payers"
        keyfile.write_text("# payer key\nbench s3cret\n")
        c = TestClient(make(self.r, now=lambda: self.t, payers=Payers(keyfile)))
        secret = c.post("/houses", json={"name": "atlas"}).json()["secret"]
        me = {"Authorization": f"Bearer {secret}"}
        good = lambda **k: sign_ticket(**{"key": "s3cret", "payer": "bench", "name": "atlas", "until": self.t + 30 * DAY,
                                          "expires": self.t + 3600, "house": "h_1", **k})
        carried = c.post("/houses/atlas/carry", json={"ticket": good()}, headers=me)
        self.assertEqual(carried.status_code, 200)
        self.assertTrue(carried.json()["carried"]); self.assertEqual(carried.json()["entitled_until"], self.t + 30 * DAY)
        self.assertIsNone(self.c.get("/houses/atlas", headers=me).json()["held_until"])
        # a ticket only works with the name's own secret, for that name, signed by a known payer, in time
        self.assertEqual(c.post("/houses/atlas/carry", json={"ticket": good()}).status_code, 404)
        for bad, why in ((good(name="juno"), "another name"), (good(key="guess"), "signed"), (good(expires=self.t - 1), "ran out"),
                         (good(payer="someone"), "signed"), ("nonsense", "isn't a ticket")):
            r = c.post("/houses/atlas/carry", json={"ticket": bad}, headers=me)
            self.assertEqual(r.status_code, 403); self.assertIn(why, r.json()["detail"]["message"])
        # never further than TICKET_REACH, and never shortening a longer grant
        c.post("/houses/atlas/carry", json={"ticket": good(until=self.t + 400 * DAY)}, headers=me)
        self.assertEqual(self.r.status("atlas")["entitled_until"], self.t + TICKET_REACH)
        self.r.grant("atlas", self.t + 365 * DAY, "by hand")
        c.post("/houses/atlas/carry", json={"ticket": good()}, headers=me)
        self.assertEqual(self.r.status("atlas")["entitled_until"], self.t + 365 * DAY)
        # a plan that stops simply runs out: carried no longer, but the name stays the house's
        self.t += 366 * DAY
        self.assertFalse(self.r.status("atlas")["carried"]); self.assertTrue(self.r.taken("atlas"))

    def test_a_payer_is_added_on_the_volume_without_a_restart(self):
        keyfile = Path(self.dir.name) / "payers"
        payers = Payers(keyfile, env="other=k")
        self.assertEqual(payers.keys(), {"other": "k"})
        keyfile.write_text("bench s3cret\n")
        self.assertEqual(payers.keys(), {"other": "k", "bench": "s3cret"})

    def test_a_bench_box_vouches_for_its_new_printer_with_a_siblings_key(self):
        atlas = self.c.post("/houses", json={"name": "atlas", "invite": self.r.invite(self.t + 365 * DAY)}).json()["secret"]
        juno = self.c.post("/houses", json={"name": "juno"}).json()["secret"]
        me = {"Authorization": f"Bearer {juno}"}
        got = self.c.post("/houses/juno/vouch", json={"by": "atlas", "secret": atlas}, headers=me)
        self.assertEqual(got.status_code, 200)
        self.assertEqual(got.json(), {"name": "juno", "address": "juno.elyir.app", "carried": True, "held_until": None,
                                      "entitled_until": self.t + 365 * DAY, "relay": {"addr": "relay.elyir.app", "token": ""}})
        self.assertTrue(self.c.get("/houses/juno", headers=me).json()["carried"])

    def test_only_the_holder_asks_to_be_vouched_for(self):
        atlas = self.c.post("/houses", json={"name": "atlas", "invite": self.r.invite(self.t + 365 * DAY)}).json()["secret"]
        self.c.post("/houses", json={"name": "juno"})
        for key in ({}, {"Authorization": "Bearer nope"}, {"Authorization": f"Bearer {atlas}"}):
            self.assertEqual(self.c.post("/houses/juno/vouch", json={"by": "atlas", "secret": atlas}, headers=key).status_code, 404)
        self.assertFalse(self.r.status("juno")["carried"])

    def test_a_vouch_that_cant_carry_says_why(self):
        atlas = self.c.post("/houses", json={"name": "atlas", "invite": self.r.invite(self.t + 365 * DAY)}).json()["secret"]
        held = self.c.post("/houses", json={"name": "vega"}).json()["secret"]
        juno = self.c.post("/houses", json={"name": "juno"}).json()["secret"]
        me = {"Authorization": f"Bearer {juno}"}
        for body, why in (({"by": "juno", "secret": juno}, "itself"), ({"by": "atlas", "secret": "a guess"}, "doesn't hold that key"),
                          ({"by": "vega", "secret": held}, "isn't carried")):
            r = self.c.post("/houses/juno/vouch", json=body, headers=me)
            self.assertEqual(r.status_code, 403); self.assertEqual(r.json()["detail"]["why"], "vouch")
            self.assertIn(why, r.json()["detail"]["message"])
        self.c.post("/houses/juno/vouch", json={"by": "atlas", "secret": atlas}, headers=me)
        orion = {"Authorization": f"Bearer {self.c.post('/houses', json={'name': 'orion'}).json()['secret']}"}
        chained = self.c.post("/houses/orion/vouch", json={"by": "juno", "secret": juno}, headers=orion)
        self.assertEqual(chained.status_code, 403); self.assertIn("vouched for itself", chained.json()["detail"]["message"])

    def test_one_name_vouches_for_ten_at_most(self):
        atlas = self.r.claim("atlas", invite=self.r.invite(self.t + 365 * DAY))["secret"]
        for i in range(VOUCH_CAP + 1):
            key = {"Authorization": f"Bearer {self.r.claim(f'juno-{i}')['secret']}"}
            r = self.c.post(f"/houses/juno-{i}/vouch", json={"by": "atlas", "secret": atlas}, headers=key)
            self.assertEqual(r.status_code, 200 if i < VOUCH_CAP else 403, i)
        self.assertIn(f"vouched for {VOUCH_CAP} already", r.json()["detail"]["message"])

    def test_wrong_keys_stop_for_the_day_and_other_refusals_dont_count(self):
        atlas = self.c.post("/houses", json={"name": "atlas", "invite": self.r.invite(self.t + 365 * DAY)}).json()["secret"]
        juno = self.c.post("/houses", json={"name": "juno"}).json()["secret"]
        me = {"Authorization": f"Bearer {juno}"}
        for _ in range(WRONG_VOUCHES_PER_DAY + 3):
            self.assertEqual(self.c.post("/houses/juno/vouch", json={"by": "juno", "secret": juno}, headers=me).status_code, 403)
        for _ in range(WRONG_VOUCHES_PER_DAY):
            self.assertEqual(self.c.post("/houses/juno/vouch", json={"by": "atlas", "secret": "a guess"}, headers=me).status_code, 403)
        self.assertEqual(self.c.post("/houses/juno/vouch", json={"by": "atlas", "secret": atlas}, headers=me).status_code, 429)
        self.assertFalse(self.r.status("juno")["carried"])
        self.r.redeem("juno", self.r.invite(self.t + 2 * DAY))     # keep the name past its held day
        self.t += DAY + 1
        self.assertEqual(self.c.post("/houses/juno/vouch", json={"by": "atlas", "secret": atlas}, headers=me).status_code, 200)

    def test_cloud_is_kept_for_the_service(self):
        for name in ("cloud", "cloud-staging", "printers-staging"):
            self.assertEqual(self.c.post("/houses", json={"name": name}).status_code, 422, name)


if __name__ == "__main__":
    unittest.main()


class Nearby(unittest.TestCase):
    """Which printers are on this Wi-Fi: names whose tunnel comes from the asker's public address."""
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.t = 1_790_000_000.0
        self.r = Registry(Path(self.dir.name) / "houses.db", now=lambda: self.t)
        for name in ("atlas", "juno", "janes-voron"):
            secret = self.r.claim(name)["secret"]
            self.r.grant(name, self.t + 365 * DAY)
            ip = "203.0.113.9" if name != "janes-voron" else "198.51.100.7"
            self.assertIsNone(self.r.judge("Login", {"user": name, "metas": {"house": name, "secret": secret},
                                                     "client_address": f"{ip}:51094"}))
        self.r.seed("api", "operator"); self.r.judge("Login", {"user": "api", "metas": {"house": "api", "secret": "operator"},
                                                               "client_address": "203.0.113.9:1"})
        self.app = make(self.r, now=lambda: self.t, nearby_origins=("https://printers.elyir.app",))

    def tearDown(self):
        self.r.db.close(); self.dir.cleanup()

    def test_a_page_sees_the_printers_behind_its_own_address_and_no_others(self):
        home = TestClient(self.app, client=("203.0.113.9", 4000))
        r = home.get("/nearby", headers={"Origin": "https://printers.elyir.app"})
        self.assertEqual(r.json(), {"names": ["atlas", "juno"]}, "the service's own names never show")
        self.assertEqual(r.headers["access-control-allow-origin"], "https://printers.elyir.app")
        self.assertEqual(r.headers["cache-control"], "no-store")
        elsewhere = TestClient(self.app, client=("192.0.2.1", 4000))
        self.assertEqual(elsewhere.get("/nearby").json(), {"names": []})
        self.assertNotIn("access-control-allow-origin", home.get("/nearby", headers={"Origin": "https://evil.example"}).headers)

    def test_a_house_that_stops_being_carried_drops_off_and_a_move_follows_it(self):
        self.r.grant("juno", self.t - 1)
        self.assertEqual(self.r.nearby("203.0.113.9"), ["atlas"])
        self.r.seen("atlas", "[2001:db8::5]:443")
        self.assertEqual(self.r.nearby("203.0.113.9"), [])
        self.assertEqual(self.r.nearby("2001:db8::5"), ["atlas"])

class OwnNames(unittest.TestCase):
    """The names the box carries for itself: each app is carried from the secret cloud-init hands it, and may
    read /nearby from a page, while staying out of the list /nearby gives."""
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.t = 1_790_000_000.0
        self.r = Registry(Path(self.dir.name) / "houses.db", now=lambda: self.t)

    def tearDown(self):
        self.r.db.close(); self.dir.cleanup()

    def test_every_app_on_this_box_is_always_carried(self):
        env = {"RELAY_SELF_SECRET": "a", "RELAY_PRINTERS_SECRET": "p", "RELAY_HOUSES_SECRET": "h", "RELAY_NEARBY_SECRET": "n"}
        seed_own_names(self.r, env)
        for name, secret in (("api", "a"), ("printers", "p"), ("houses", "h"), ("nearby", "n")):
            self.assertIsNone(self.r.judge("Login", {"user": name, "metas": {"house": name, "secret": secret},
                                                     "client_address": "203.0.113.9:1"}), name)
        self.t += 50 * 365 * DAY
        self.assertIsNone(self.r.judge("Login", {"user": "houses", "metas": {"house": "houses", "secret": "h"}}))
        self.assertEqual(self.r.nearby("203.0.113.9"), [], "the service's own names never show on /nearby")

    def test_a_name_without_its_secret_is_not_seeded(self):
        seed_own_names(self.r, {"RELAY_PRINTERS_SECRET": "p"})
        self.assertIsNotNone(self.r.judge("Login", {"user": "houses", "metas": {"house": "houses", "secret": ""}}))

    def test_both_apps_may_read_nearby_and_their_dev_servers_too(self):
        self.assertEqual(nearby_origins("elyir.app", {}), ("https://printers.elyir.app", "https://houses.elyir.app", "https://home.elyir.com",
                                                           "http://localhost:5173", "http://localhost:5174"))
        self.assertEqual(nearby_origins("elyir.app", {"RELAY_NEARBY_ORIGINS": " https://houses.elyir.app , "}), ("https://houses.elyir.app",))
        app = make(self.r, nearby_origins=nearby_origins("elyir.app", {}))
        r = TestClient(app, client=("203.0.113.9", 4000)).get("/nearby", headers={"Origin": "https://houses.elyir.app"})
        self.assertEqual(r.headers["access-control-allow-origin"], "https://houses.elyir.app")
