# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The door: what a code changes about who may do what, and how a phone gets in.

The rule the whole product rests on is that driving the house never needs the code and changing it
always does. These tests state that as a contract so a new route cannot quietly land on the wrong side.

Run from brain/: .venv/bin/python -m unittest -v
"""
import tempfile, unittest
from pathlib import Path

from hub.lock import needs_code
from hub.phones import COOKIE, open_to_strangers
from tests.apptest import ApiTest, apns_identity, signing_key, subscription


class OpenHouseTests(ApiTest):
    def test_with_no_code_set_the_house_is_open_on_the_wifi_the_way_it_starts(self):
        self.assertFalse(self.hub.lock.locked)
        self.assertEqual(self.client.post("/devices/light.kitchen/on").status_code, 200)
        self.assertEqual(self.client.post("/rooms", json={"name": "Study"}).status_code, 200)
        self.assertTrue(self.client.get("/phones/me").json()["paired"])   # nothing to be paired to yet


class LockedHouseTests(ApiTest):
    def setUp(self):
        super().setUp()
        self.code = self.lock_the_house("4821")

    def admit(self):
        """A phone that belongs to the house, as its cookie."""
        phone, token = self.hub.phones.with_code("Jordan's phone")
        self.client.cookies.set(COOKIE, token)
        return phone

    # ---- who gets in at all ----
    def test_a_phone_the_house_does_not_know_is_turned_away(self):
        r = self.client.get("/home")
        self.assertEqual((r.status_code, r.json()["detail"]), (401, "phone"))

    def test_the_join_screen_still_loads_for_a_phone_that_is_not_in_yet(self):
        r = self.client.get("/phones/me")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.json()["locked"], r.json()["paired"]), (True, False))

    def test_a_known_phone_may_drive_the_house_without_ever_typing_the_code(self):
        self.admit()
        self.assertEqual(self.client.post("/devices/light.kitchen/on").status_code, 200)
        self.assertEqual(self.client.post("/rooms/living/intent/movie").status_code, 200)
        self.assertEqual(self.client.get("/home").status_code, 200)

    # ---- what still needs the code ----
    def test_changing_the_house_needs_the_code_even_from_a_phone_that_belongs_to_it(self):
        self.admit()
        r = self.client.post("/rooms", json={"name": "Study"})
        self.assertEqual((r.status_code, r.json()["detail"]), (401, "code"))
        ok = self.client.post("/rooms", json={"name": "Study"}, headers={"x-hub-code": self.code})
        self.assertEqual(ok.status_code, 200)

    def test_the_engines_own_sign_in_is_behind_the_code(self):
        self.admit()
        self.assertEqual(self.client.get("/setup/advanced").status_code, 401)
        self.assertEqual(self.client.get("/setup/advanced", headers={"x-hub-code": self.code}).status_code, 200)

    def test_the_archive_carries_the_houses_keys_so_it_is_behind_the_code(self):
        self.admit()
        self.assertEqual(self.client.get("/backup").status_code, 401)

    # ---- guessing ----
    def test_five_wrong_codes_from_one_address_buys_a_wait(self):
        self.admit()
        for _ in range(5):
            self.assertEqual(self.client.post("/rooms", json={"name": "x"}, headers={"x-hub-code": "0000"}).status_code, 401)
        r = self.client.post("/rooms", json={"name": "x"}, headers={"x-hub-code": self.code})
        self.assertEqual(r.status_code, 429)               # even the right code waits the minute out
        self.assertIn("Wait", r.json()["detail"])


    def test_the_undo_can_ask_whether_the_house_came_back_without_a_code_or_a_phone(self):
        """host/update.sh has neither, and an undo that needed one would stop working the day
        somebody removed a phone. It carries the build and nothing about the house."""
        r = self.client.get("/alive")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["ok"])
        self.assertEqual(set(r.json()), {"ok", "version", "commit"})


class JoiningTests(ApiTest):
    def setUp(self):
        super().setUp()
        self.code = self.lock_the_house("4821")

    def test_the_code_typed_on_the_phone_itself_puts_it_in_and_sets_its_cookie(self):
        r = self.client.post("/phones/code", json={"code": self.code, "name": "Jordan's phone"})
        self.assertEqual(r.status_code, 200)
        self.assertIn(COOKIE, r.cookies)
        self.assertEqual(self.client.get("/home").status_code, 200)     # the cookie carries on

    def test_a_phone_still_sending_a_pass_the_house_dropped_is_given_the_one_to_send_instead(self):
        dead = {"Authorization": "Bearer dropped-when-the-sign-in-ended"}
        for join in (self._by_code, self._by_ask):
            got = join(dead)
            self.assertEqual(self.client.get("/home", headers=dead).status_code, 401)   # the page's own pass outranks the cookie
            self.assertEqual(self.client.get("/home", headers={"Authorization": f"Bearer {got['token']}"}).status_code, 200)
            self.assertIn("lan", got)

    def _by_code(self, headers):
        return self.client.post("/phones/code", json={"code": self.code, "name": "Jordan's phone"}, headers=headers).json()

    def _by_ask(self, headers):
        ask = self.client.post("/phones/ask", json={"name": "Jordan's phone"}, headers=headers).json()
        self.hub.phones.allow(ask["id"], "keep")
        return self.client.get(f"/phones/claim/{ask['id']}", headers=headers).json()

    def test_the_cookie_is_not_readable_by_the_page_and_is_not_marked_secure_over_plain_http(self):
        r = self.client.post("/phones/code", json={"code": self.code, "name": "Jordan's phone"})
        set_cookie = r.headers["set-cookie"]
        self.assertIn("HttpOnly", set_cookie)
        self.assertIn("SameSite=lax", set_cookie)
        self.assertNotIn("Secure", set_cookie)

    def test_the_cookie_is_marked_secure_when_the_front_door_was_https(self):
        r = self.client.post("/phones/code", json={"code": self.code}, headers={"x-forwarded-proto": "https"})
        self.assertIn("Secure", r.headers["set-cookie"])

    def test_a_wrong_code_on_the_phone_lets_nobody_in(self):
        r = self.client.post("/phones/code", json={"code": "0000"})
        self.assertEqual(r.status_code, 401)
        self.assertEqual(self.hub.phones.data, [])

    def test_a_phone_asks_and_waits_until_a_paired_screen_answers(self):
        ask = self.client.post("/phones/ask", json={"name": "Guest"}).json()
        self.assertEqual(self.client.get(f"/phones/claim/{ask['id']}").json()["state"], "waiting")

        wall = self.client                                              # the screen that allows it is already in
        phone, token = self.hub.phones.with_code("Wall")
        wall.cookies.set(COOKIE, token)
        allowed = wall.post(f"/phones/asks/{ask['id']}/allow", json={"span": "day"}, headers={"x-hub-code": self.code})
        self.assertEqual(allowed.status_code, 200)

        claim = self.client.get(f"/phones/claim/{ask['id']}")
        self.assertEqual(claim.json()["state"], "allowed")
        self.assertIn(COOKIE, claim.cookies)

    def test_a_token_is_handed_over_once_and_a_second_claim_finds_nothing(self):
        ask = self.client.post("/phones/ask", json={"name": "Guest"}).json()
        self.hub.phones.allow(ask["id"], "keep")
        self.assertEqual(self.client.get(f"/phones/claim/{ask['id']}").json()["state"], "allowed")
        self.assertEqual(self.client.get(f"/phones/claim/{ask['id']}").json()["state"], "gone")

    def test_letting_a_phone_in_is_a_change_so_it_needs_the_code(self):
        ask = self.client.post("/phones/ask", json={"name": "Guest"}).json()
        phone, token = self.hub.phones.with_code("Wall")
        self.client.cookies.set(COOKIE, token)
        self.assertEqual(self.client.post(f"/phones/asks/{ask['id']}/allow", json={}).status_code, 401)

    # ---- a key is not the same thing as a way in ----
    def guest(self):
        """A phone let in at the wall, with the code in hand: the case the code alone never covered."""
        ask = self.client.post("/phones/ask", json={"name": "Guest"}).json()
        wall, wall_token = self.hub.phones.from_setup()
        self.hub.phones.allow(ask["id"], "day")
        _, phone, token = self.hub.phones.claim(ask["id"])
        return phone, token, wall, wall_token

    def test_a_phone_let_in_at_the_wall_cannot_let_anybody_else_in(self):
        """The hole the code could not close, because the code is one secret the whole house shares.

        A phone let in for the afternoon, once somebody reads the code out in a kitchen, could admit
        anyone. It holds the code here and is still refused: what it may do turns on how it got in."""
        phone, token, _, _ = self.guest()
        self.client.cookies.set(COOKIE, token)
        nxt = self.client.post("/phones/ask", json={"name": "Somebody else"}).json()
        r = self.client.post(f"/phones/asks/{nxt['id']}/allow", json={"span": "keep"}, headers={"x-hub-code": self.code})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.hub.phones.claim(nxt["id"])[0], "waiting")     # and nothing was issued
        # nor may it wave the knock away on the wall's behalf
        self.assertEqual(self.client.delete(f"/phones/asks/{nxt['id']}", headers={"x-hub-code": self.code}).status_code, 403)

    def test_a_phone_let_in_at_the_wall_is_shown_itself_and_no_knocks(self):
        phone, token, _, _ = self.guest()
        self.client.cookies.set(COOKIE, token)
        self.client.post("/phones/ask", json={"name": "Somebody else"})
        seen = self.client.get("/phones").json()
        self.assertEqual([p["name"] for p in seen["phones"]], ["Guest"])
        self.assertEqual(seen["asks"], [])

    def test_a_guest_may_leave_but_not_evict(self):
        """Leaving is the button on its own row; taking somebody else out is a key."""
        phone, token, wall, _ = self.guest()
        self.client.cookies.set(COOKIE, token)
        self.assertEqual(self.client.delete(f"/phones/{wall['id']}", headers={"x-hub-code": self.code}).status_code, 403)
        self.assertIsNotNone(self.hub.phones.get(wall["id"]))
        self.assertEqual(self.client.delete(f"/phones/{phone['id']}", headers={"x-hub-code": self.code}).status_code, 200)
        self.assertIsNone(self.hub.phones.get(phone["id"]))

    def test_a_guest_cannot_talk_its_own_way_out_of_the_house(self):
        phone, token, _, _ = self.guest()
        self.client.cookies.set(COOKIE, token)
        r = self.client.post(f"/phones/{phone['id']}/remote", json={"remote": True}, headers={"x-hub-code": self.code})
        self.assertEqual(r.status_code, 403)
        self.assertFalse(self.hub.phones.get(phone["id"])["remote"])

    def test_the_wall_that_set_the_house_up_may_still_do_all_of_it(self):
        """The guard is not a wall that cannot answer its own door."""
        phone, _, wall, wall_token = self.guest()
        self.client.cookies.set(COOKIE, wall_token)
        nxt = self.client.post("/phones/ask", json={"name": "Somebody else"}).json()
        self.assertEqual(self.client.post(f"/phones/asks/{nxt['id']}/allow", json={"span": "keep"}, headers={"x-hub-code": self.code}).status_code, 200)
        self.assertEqual(self.client.delete(f"/phones/{phone['id']}", headers={"x-hub-code": self.code}).status_code, 200)
        self.assertEqual(len(self.client.get("/phones").json()["phones"]), 2)

    def test_removing_a_phone_puts_it_out_at_once(self):
        joined = self.client.post("/phones/code", json={"code": self.code, "name": "Jordan's phone"}).json()
        self.assertEqual(self.client.get("/home").status_code, 200)
        self.hub.phones.remove(joined["phone"]["id"])
        self.assertEqual(self.client.get("/home").status_code, 401)

    def test_a_guest_starts_home_only(self):
        ask = self.client.post("/phones/ask", json={"name": "Guest"}).json()
        p = self.hub.phones.allow(ask["id"], "day")
        self.assertFalse(p["remote"])
        self.assertIsNotNone(p["expires"])

    def test_asking_to_join_a_house_with_no_code_says_there_is_nothing_to_join(self):
        self.hub.lock.set("")
        self.assertEqual(self.client.post("/phones/ask", json={"name": "Guest"}).status_code, 409)


class SettingTheCodeTests(ApiTest):
    def test_the_screen_that_sets_the_first_code_becomes_the_houses_first_phone(self):
        r = self.client.post("/setup/pin", json={"pin": "4821"})
        self.assertEqual(r.status_code, 200)
        self.assertIn(COOKIE, r.cookies)                                # it is inside, not locked out of what it just secured
        self.assertEqual(len(self.hub.phones.data), 1)
        self.assertEqual(self.hub.phones.data[0]["how"], "setup")

    def test_a_code_that_is_not_four_to_eight_digits_is_refused(self):
        for bad in ("12", "abcd", "1234567890"):
            with self.subTest(pin=bad):
                self.assertEqual(self.client.post("/setup/pin", json={"pin": bad}).status_code, 400)
        self.assertFalse(self.hub.lock.locked)

    def test_adopting_a_bridge_needs_the_code(self):
        """What a bridge is handed -- the Wi-Fi, the broker, the keys to the switches -- is the most
        the house gives anything, and the panel offers it to whoever is standing there. 409 is the
        pass: it means the request got past the door and found nothing knocking."""
        self.client.post("/setup/pin", json={"pin": "4821"})
        self.assertEqual(self.client.post("/bridge/adopt").status_code, 401)
        self.assertEqual(self.client.post("/bridge/adopt", headers={"x-hub-code": "9999"}).status_code, 401)
        self.assertNotEqual(self.client.post("/bridge/adopt", headers={"x-hub-code": "4821"}).status_code, 401)
        # and refusing one never does: a code to wave a knock off leaves it stuck on the screen
        self.assertNotEqual(self.client.post("/bridge/dismiss").status_code, 401)

    def test_changing_a_code_needs_the_old_one(self):
        self.client.post("/setup/pin", json={"pin": "4821"})
        self.assertEqual(self.client.post("/setup/pin", json={"pin": "9999"}).status_code, 401)
        self.assertEqual(self.client.post("/setup/pin", json={"pin": "9999"}, headers={"x-hub-code": "4821"}).status_code, 200)
        self.assertTrue(self.hub.lock.check("9999"))


class WhichSideOfTheDoorTests(unittest.TestCase):
    """The two tables the middleware reads. They are pure, so they are checked directly and exhaustively."""

    def test_driving_the_house_never_needs_the_code(self):
        for method, path in [("POST", "/devices/light.kitchen/on"), ("POST", "/devices/climate.nest/set"),
                             ("POST", "/rooms/living/intent/movie"), ("POST", "/home/intent/asleep"),
                             ("POST", "/say"), ("GET", "/home"), ("GET", "/events"), ("POST", "/drafts/suggest"),
                             ("POST", "/bridge/dismiss"), ("POST", "/bridge/placed")]:
            with self.subTest(path=path):
                self.assertFalse(needs_code(method, path))

    def test_changing_the_house_always_does(self):
        for method, path in [("POST", "/rooms"), ("POST", "/rooms/living/rename"), ("DELETE", "/rooms/living"),
                             ("POST", "/devices/light.ceiling/move"), ("POST", "/devices/light.ceiling/rename"),
                             ("POST", "/location"), ("POST", "/home/entry"), ("GET", "/setup/advanced"),
                             ("POST", "/setup/pin"), ("POST", "/flows"), ("POST", "/credentials"),
                             ("POST", "/assistant/key"), ("GET", "/backup"), ("POST", "/restore"), ("POST", "/reset"), ("POST", "/handover"),
                             ("POST", "/bridge/adopt"), ("POST", "/bridge/wifi"),
                             ("POST", "/pair"), ("DELETE", "/phones/abc"), ("POST", "/update"),
                             ("POST", "/update/auto")]:
            with self.subTest(path=path):
                self.assertTrue(needs_code(method, path))

    def test_the_panel_itself_loads_before_a_phone_belongs_to_the_house(self):
        for path in ("/", "/index.html", "/assets/index-abc123.js", "/assets/index-abc123.css",
                     "/manifest.webmanifest", "/sw.js", "/favicon.svg", "/phones/me", "/phones/ask",
                     "/phones/code", "/phones/claim/abc", "/sounds/rain.mp3", "/qr.svg",
                     "/alive"):   # the host asking whether the house came back after an update
            with self.subTest(path=path):
                self.assertTrue(open_to_strangers("GET", path))

    def test_the_panels_own_top_level_files_load_too(self):
        for path in ("/manifest.json", "/apple-touch-icon.png", "/icon.svg", "/favicon.svg", "/robots.txt"):
            with self.subTest(path=path):
                self.assertTrue(open_to_strangers("GET", path))

    def test_the_panels_own_pictures_load_without_a_cookie(self):
        # A phone in the Elyir Home app talks to the hub with a bearer token and sends no cookie, and an <img> can't
        # carry the token, so the styles' previews and the rooms' built-in pictures have to be open like the rest.
        for path in ("/looks/warm.png", "/looks/glass-light.svg", "/rooms/kitchen.webp", "/rooms/small/kitchen.webp"):
            with self.subTest(path=path):
                self.assertTrue(open_to_strangers("GET", path))

    def test_a_room_and_its_photo_are_still_the_house(self):
        for path in ("/rooms/kitchen/why", "/rooms/kitchen/removing", "/rooms/kitchen", "/rooms/kitchen.webp/why",
                     "/rooms/../home.webp", "/backgrounds/kitchen.webp", "/rooms/Kitchen.webp"):
            with self.subTest(path=path):
                self.assertFalse(open_to_strangers("GET", path))

    def test_an_api_path_that_ends_like_a_file_is_still_the_house(self):
        # A device id is domain.name, so a device named `json` or `js` used to pass as one of the app's files.
        for path in ("/devices/camera.json", "/devices/sensor.js", "/rooms/den/state.json", "/devices/camera.png/snapshot.png", "/openapi.json"):
            with self.subTest(path=path):
                self.assertFalse(open_to_strangers("GET", path))

    def test_the_house_itself_is_not_open_to_strangers(self):
        for path in ("/home", "/events", "/devices/light.kitchen/on", "/phones", "/setup/advanced", "/backup", "/suggestions"):
            with self.subTest(path=path):
                self.assertFalse(open_to_strangers("GET", path))


class AwayTagTests(ApiTest):
    """Step 1 of docs/away.md piece 2: the brain knows which door a request came in at, and nothing more.

    The gate that refuses a home-only phone is step 2. Until it lands, an away request is served exactly
    as a home one, and the tests below say so on purpose: they are what step 2 has to change.
    """

    def test_off_the_wifi_a_request_is_at_home(self):
        self.assertFalse(self.client.get("/phones/me").json()["away"])

    def test_in_through_the_relay_the_house_can_tell(self):
        r = self.client.get("/phones/me", headers={"X-Hub-Via": "relay"})
        self.assertTrue(r.json()["away"])

    def test_the_tag_is_set_on_a_locked_house_too(self):
        self.lock_the_house("4821")
        self.assertTrue(self.client.get("/phones/me", headers={"X-Hub-Via": "relay"}).json()["away"])


class AwayGateTests(ApiTest):
    """Step 2 of docs/away.md piece 2: from outside the house, only a phone the house has let out.

    The rule underneath is that being let into the house and being let out of it are two decisions. A phone
    that belongs here still does nothing from away until somebody at the wall promotes it.
    """
    AWAY = {"X-Hub-Via": "relay"}

    def setUp(self):
        super().setUp()
        self.lock_the_house("4821")

    def admit(self, remote=False):
        phone, token = self.hub.phones.with_code("Jordan's phone")
        if remote: self.hub.phones.set_remote(phone["id"], True)
        self.client.cookies.set(COOKIE, token)
        return phone

    # ---- who the door opens for ----
    def test_a_phone_the_house_has_let_out_drives_it_from_away(self):
        self.admit(remote=True)
        self.assertEqual(self.client.post("/devices/light.kitchen/on", headers=self.AWAY).status_code, 200)

    def test_the_same_phone_at_home_only_does_not(self):
        self.admit()
        r = self.client.post("/devices/light.kitchen/on", headers=self.AWAY)
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["detail"], "remote")
        self.assertIn("set it to Anywhere", r.json()["message"])

    def test_and_the_same_phone_at_home_still_does(self):
        """The gate is about the door, not the phone: nothing changes on the Wi-Fi."""
        self.admit()
        self.assertEqual(self.client.post("/devices/light.kitchen/on").status_code, 200)

    def test_a_stranger_out_there_is_told_nothing_it_could_act_on(self):
        r = self.client.post("/devices/light.kitchen/on", headers=self.AWAY)
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["detail"], "away")

    # ---- the way in is not out there ----
    def test_the_join_routes_are_refused_from_away(self):
        for m, path in [("POST", "/phones/ask"), ("POST", "/phones/code"), ("GET", "/phones/claim/abc")]:
            with self.subTest(path=path):
                self.assertEqual(self.client.request(m, path, json={}, headers=self.AWAY).status_code, 403)

    def test_not_even_to_a_phone_the_house_has_let_out(self):
        """A phone joins the house from inside it, where somebody can see who is asking."""
        self.admit(remote=True)
        r = self.client.post("/phones/ask", json={"name": "A phone"}, headers=self.AWAY)
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["detail"], "at-home")

    def test_the_join_routes_still_work_on_the_wifi(self):
        self.assertEqual(self.client.post("/phones/ask", json={"name": "A phone"}).status_code, 200)

    # ---- what a refused phone can still load ----
    def test_the_app_itself_loads_so_it_can_say_why(self):
        for path in ("/index.html", "/assets/index-abc.js", "/phones/me"):
            with self.subTest(path=path):
                self.assertNotEqual(self.client.get(path, headers=self.AWAY).status_code, 403)

    def test_from_away_the_house_gives_no_name_to_anyone_it_has_not_let_out(self):
        self.admit()
        me = self.client.get("/phones/me", headers=self.AWAY).json()
        self.assertTrue(me["away"]); self.assertFalse(me["paired"])
        self.assertEqual(me["home"], "the home")
        self.assertIsNone(me["phone"])

    def test_a_phone_it_has_let_out_sees_the_house_as_itself(self):
        phone = self.admit(remote=True)
        me = self.client.get("/phones/me", headers=self.AWAY).json()
        self.assertTrue(me["away"]); self.assertTrue(me["paired"])
        self.assertEqual(me["phone"]["id"], phone["id"])

    # ---- a house with no code has no door to the outside ----
    def test_a_house_with_no_code_lets_nobody_in_from_away(self):
        self.hub.lock.set("")                                # back to how a hub starts
        self.assertFalse(self.hub.lock.locked)
        self.assertEqual(self.client.post("/devices/light.kitchen/on").status_code, 200)          # the Wi-Fi is open as ever
        self.assertEqual(self.client.post("/devices/light.kitchen/on", headers=self.AWAY).status_code, 403)

    # ---- letting a phone out is a change to the house ----
    def test_the_switch_needs_the_code(self):
        phone = self.admit()
        for m, path in [("POST", f"/phones/{phone['id']}/remote")]:
            self.assertTrue(needs_code(m, path))


if __name__ == "__main__":
    unittest.main()


class TheBackupNeedsACodeToExist(ApiTest):
    """A copy of the house is not a change to the house, and that is why it is different.

    Every other gated route alters something a household can alter back. This one is the radios'
    network keys, the accounts' sign-ins and the hub's own certificate authority leaving in one file,
    to anybody who can reach the hub. `lock.py` only ever bit when a code was SET, so on a hub that
    skipped that step -- which setup allowed until now -- the file was there for the asking.
    docs/updates.md, "One thing to fix regardless of all of the above".
    """
    def test_a_house_with_no_code_is_told_to_set_one_rather_than_handed_the_keys(self):
        self.assertFalse(self.hub.lock.locked)
        r = self.client.get("/backup")
        self.assertEqual(r.status_code, 403)
        self.assertIn("Set a passcode first", r.json()["detail"])

    def test_once_there_is_a_code_it_behaves_exactly_as_it_did(self):
        code = self.lock_the_house()
        _, token = self.hub.phones.from_setup()      # a locked house wants the phone as well as the code
        self.client.cookies.set(COOKIE, token)
        r = self.client.get("/backup", headers={"x-hub-code": code})
        self.assertEqual(r.status_code, 200)

    def test_the_code_is_still_asked_for_on_a_house_that_has_one(self):
        """The new gate is in front of the old one, not instead of it."""
        self.lock_the_house()
        self.assertEqual(self.client.get("/backup").status_code, 401)

    def test_putting_a_backup_BACK_is_not_gated_this_way(self):
        """A fresh hub someone is restoring onto has no code yet, and never will if the restore that
        carries it is the thing being refused. Recovery must not need the thing it recovers."""
        self.assertFalse(self.hub.lock.locked)
        self.assertNotEqual(self.client.post("/restore").status_code, 403)


class PushTests(ApiTest):
    """POST and DELETE /phones/me/push: a phone of the house's own asks to be told things (docs/messages.md, step 5)."""
    def setUp(self):
        super().setUp()
        self.code = self.lock_the_house("4821")
        self.key = signing_key()

    def as_phone(self, kind="phone"):
        phone, token = self.hub.phones.with_code("Jordan's phone", kind)
        self.client.cookies.set(COOKIE, token)
        return phone

    def body(self, **kw):
        return {"subscription": subscription(), "vapid": self.key, "tz": "America/Chicago", **kw}

    def test_a_phone_of_the_house_turns_it_on_without_the_code_and_its_record_keeps_it(self):
        phone = self.as_phone()
        r = self.client.post("/phones/me/push", json=self.body())
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["phone"]["push"])
        push = self.hub.phones.get(phone["id"])["push"]
        self.assertEqual(push["vapid"], self.key)
        self.assertEqual(push["subscription"], subscription())
        self.assertEqual(push["tz"], "America/Chicago")
        self.assertTrue(self.client.get("/phones/me").json()["phone"]["push"])

    def test_the_phones_key_never_comes_back_out(self):
        self.as_phone()
        answers = [self.client.post("/phones/me/push", json=self.body()), self.client.get("/phones/me"), self.client.get("/phones")]
        for r in answers:
            self.assertEqual(r.status_code, 200)
            self.assertNotIn(self.key["privateKey"], r.text)
            self.assertNotIn("vapid", r.text)

    def test_a_key_that_does_not_match_itself_is_refused(self):
        phone = self.as_phone()
        r = self.client.post("/phones/me/push", json=self.body(vapid={**self.key, "publicKey": signing_key()["publicKey"]}))
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/phones/me/push", json=self.body(vapid={"publicKey": self.key["publicKey"], "privateKey": "not-a-key"}))
        self.assertEqual(r.status_code, 400)
        self.assertNotIn("push", self.hub.phones.get(phone["id"]))

    def test_anything_that_is_not_a_subscription_is_refused(self):
        self.as_phone()
        for sub in ({**subscription(), "endpoint": "http://push.example/x"}, {"endpoint": "https://push.example/x", "keys": {"p256dh": "x"}}, {}, "nope"):
            self.assertEqual(self.client.post("/phones/me/push", json=self.body(subscription=sub)).status_code, 400, sub)

    def test_a_time_zone_the_hub_does_not_know_is_left_out(self):
        phone = self.as_phone()
        self.client.post("/phones/me/push", json=self.body(tz="Mars/Olympus"))
        self.assertIsNone(self.hub.phones.get(phone["id"])["push"]["tz"])

    def test_a_stranger_the_wall_and_an_open_house_are_refused(self):
        self.assertEqual(self.client.post("/phones/me/push", json=self.body()).status_code, 401)
        _, wall = self.hub.phones.from_setup("wall")
        self.client.cookies.set(COOKIE, wall)
        self.assertEqual(self.client.post("/phones/me/push", json=self.body()).status_code, 403)
        self.as_phone("screen")
        self.assertEqual(self.client.post("/phones/me/push", json=self.body()).status_code, 403)

    def test_a_tablet_the_browser_took_for_a_desktop_is_still_a_phone(self):
        self.as_phone("wall")                       # what an iPad's Safari is guessed as
        self.assertEqual(self.client.post("/phones/me/push", json=self.body()).status_code, 200)

    def test_turning_it_off_and_leaving_both_take_it(self):
        phone = self.as_phone()
        self.client.post("/phones/me/push", json=self.body())
        self.assertEqual(self.client.delete("/phones/me/push").status_code, 200)
        self.assertNotIn("push", self.hub.phones.get(phone["id"]))
        self.client.post("/phones/me/push", json=self.body())
        self.assertEqual(self.client.delete(f"/phones/{phone['id']}", headers={"x-hub-code": self.code}).status_code, 200)
        self.assertNotIn(self.key["privateKey"], self.hub.phones.path.read_text())


class ApnsPushTests(PushTests):
    """The store app's variant: an APNs token and a key to seal to, under the same rules as web push."""
    def setUp(self):
        super().setUp()
        self.apns, _ = apns_identity()

    def body(self, **kw):
        return {"apns": {**self.apns, **kw.pop("apns", {})}, "tz": "America/Chicago", **kw}

    def give_address(self):
        self.hub.address._save({"house": "maple", "secret": "s" * 43, "zone": "elyir.app", "relay": {}, "claimed": 0, "want": "on"})

    def test_a_phone_of_the_house_turns_it_on_without_the_code_and_its_record_keeps_it(self):
        phone = self.as_phone()
        self.give_address()
        r = self.client.post("/phones/me/push", json=self.body(apns={"token": self.apns["token"].upper()}))
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["phone"]["push"])
        push = self.hub.phones.get(phone["id"])["push"]
        self.assertEqual(push["apns"], self.apns)                                     # the token kept as lowercase hex
        self.assertEqual(push["tz"], "America/Chicago")
        self.assertNotIn("subscription", push); self.assertNotIn("vapid", push)
        me = self.client.get("/phones/me").json()["phone"]
        self.assertTrue(me["push"])
        self.assertNotIn("push_note", me)

    def test_the_phones_key_never_comes_back_out(self):
        self.as_phone()
        answers = [self.client.post("/phones/me/push", json=self.body()), self.client.get("/phones/me"), self.client.get("/phones")]
        for r in answers:
            self.assertEqual(r.status_code, 200)
            for v in self.apns.values():
                if v != "sandbox": self.assertNotIn(v, r.text)

    def test_a_key_that_does_not_match_itself_is_refused(self):
        phone = self.as_phone()
        import base64
        b = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
        off_curve = b(b"\x04" + b"\x01" * 64)
        compressed = b(b"\x02" + base64.urlsafe_b64decode(self.apns["p256dh"] + "==")[1:33])
        for bad in ({"p256dh": off_curve}, {"p256dh": compressed}, {"p256dh": "not base64!"}, {"auth": b(b"short")},
                    {"auth": b(bytes(17))}, {"p256dh": ""}):
            self.assertEqual(self.client.post("/phones/me/push", json=self.body(apns=bad)).status_code, 400, bad)
        self.assertNotIn("push", self.hub.phones.get(phone["id"]))

    def test_anything_that_is_not_a_subscription_is_refused(self):
        self.as_phone()
        for bad in ({"token": "ab" * 31}, {"token": "ab" * 101}, {"token": "zz" * 32}, {"token": ""}, {"env": "staging"}, {"env": None}):
            self.assertEqual(self.client.post("/phones/me/push", json=self.body(apns=bad)).status_code, 400, bad)
        self.assertEqual(self.client.post("/phones/me/push", json={"apns": "nope"}).status_code, 400)
        self.assertEqual(self.client.post("/phones/me/push", json=self.body(apns={"env": "production"})).status_code, 200)

    def test_a_house_with_no_web_address_keeps_it_and_says_why_it_cannot_tell_this_phone(self):
        self.as_phone()
        self.assertEqual(self.client.post("/phones/me/push", json=self.body()).status_code, 200)
        me = self.client.get("/phones/me").json()["phone"]
        self.assertTrue(me["push"])
        self.assertEqual(me["push_note"], "Notifications in the Elyir Home app need away from home, which isn’t on for this home.")
        self.give_address()
        self.assertNotIn("push_note", self.client.get("/phones/me").json()["phone"])

    def test_a_web_push_phone_is_never_given_the_note(self):
        self.as_phone()
        self.client.post("/phones/me/push", json=PushTests.body(self))
        self.assertNotIn("push_note", self.client.get("/phones/me").json()["phone"])

    def test_turning_it_off_and_leaving_both_take_it(self):
        phone = self.as_phone()
        self.client.post("/phones/me/push", json=self.body())
        self.assertEqual(self.client.delete("/phones/me/push").status_code, 200)
        self.assertNotIn("push", self.hub.phones.get(phone["id"]))
        self.client.post("/phones/me/push", json=self.body())
        self.assertEqual(self.client.delete(f"/phones/{phone['id']}", headers={"x-hub-code": self.code}).status_code, 200)
        self.assertNotIn(self.apns["token"], self.hub.phones.path.read_text())


class OpenHousePushTests(ApiTest):
    def test_a_house_with_no_code_has_no_phones_to_tell(self):
        r = self.client.post("/phones/me/push", json={"subscription": subscription(), "vapid": signing_key()})
        self.assertEqual(r.status_code, 409)

    def test_nor_any_phone_from_the_store_app(self):
        self.assertEqual(self.client.post("/phones/me/push", json={"apns": apns_identity()[0]}).status_code, 409)


class StartingOverNeedsTheCodeAndTheHouse(ApiTest):
    """Start over (design/leaving/, B) erases the house. On a hub with no code it is refused outright, as the backup is,
    because nothing would stand between anybody on the Wi-Fi and it; with a code, the code; and never from outside."""
    def setUp(self):
        super().setUp()
        from hub import backup
        self.backup = backup
        self.tmp = tempfile.TemporaryDirectory()
        self.keep = (backup.RESET, backup.REQUEST, backup.ARCHIVE)
        backup.RESET, backup.REQUEST, backup.ARCHIVE = (Path(self.tmp.name) / n for n in ("reset.request", "restore.request", "restore.tar.gz"))
        self.forgot = []
        self.hub.address.forget = lambda who="the wall": self.forgot.append(who)

    def tearDown(self):
        self.backup.RESET, self.backup.REQUEST, self.backup.ARCHIVE = self.keep
        self.tmp.cleanup()
        super().tearDown()

    def test_a_house_with_no_code_is_told_to_set_one(self):
        r = self.client.post("/reset")
        self.assertEqual(r.status_code, 403)
        self.assertIn("Set a passcode first", r.json()["detail"])
        self.assertFalse(self.backup.RESET.exists())

    def test_with_the_code_it_gives_the_address_back_and_asks_the_host(self):
        code = self.lock_the_house()
        _, token = self.hub.phones.from_setup()
        self.client.cookies.set(COOKIE, token)
        self.assertEqual(self.client.post("/reset").status_code, 401)
        self.assertFalse(self.backup.RESET.exists())
        r = self.client.post("/reset", headers={"x-hub-code": code})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertTrue(self.backup.RESET.exists())
        self.assertEqual(len(self.forgot), 1)
        self.assertEqual(self.client.post("/reset", headers={"x-hub-code": code}).status_code, 409, "asked twice is one start over")

    def test_handing_the_house_over_is_behind_the_code_too(self):
        r = self.client.post("/handover")
        self.assertEqual(r.status_code, 403)
        self.assertIn("Set a passcode first", r.json()["detail"])
        self.lock_the_house()
        _, token = self.hub.phones.from_setup()
        self.client.cookies.set(COOKIE, token)
        self.assertEqual(self.client.post("/handover").status_code, 401)

