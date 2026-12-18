# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The house on an Elyir account (design/account-signin/, B): a signed-in phone opens the house with a pass the account
gave it, the house checks the pass and keeps the final word, and a person taken off the house, or signed out, loses
their phones at once. The account service is a stand-in here; it answers what cloud/hubs.py in the service answers."""
import asyncio, json, os, tempfile
from pathlib import Path
from unittest import mock

from hub.elyir import AccountError
from tests.apptest import ApiTest

AWAY = {"X-Hub-Via": "relay"}
LAN = "192-168-1-53.maple-court.home.elyir.app"


class FakeAccount:
    """The account's side, as the hub sees it: hubs, members, one-time passes."""

    def __init__(self):
        self.members = {"alex@example.com": {"email": "alex@example.com", "role": "owner", "place": "anywhere", "state": "member"}}
        self.passes, self.live, self.calls, self.linked = {}, None, [], False

    def give_pass(self, email, session="s-1"):
        p = f"pass-{len(self.passes)}"
        self.passes[p] = {"email": email, "session": session}
        return p

    def __call__(self, method, path, body=None, token=None):
        self.calls.append((method, path, body, token))
        body = body or {}
        if path == "/v1/hubs" and method == "POST":
            if body.get("code") != "link-code": raise AccountError(403, "That code has run out. Make a new one.")
            self.linked = True
            return {"hub": "h_1", "token": "hb_secret"}
        if not self.linked or token != "hb_secret": raise AccountError(401, "This hub isn't on an Elyir account.")
        if path == "/v1/hubs/door":
            return {"members": list(self.members.values()), "live": self.live}
        if path == "/v1/hubs/passes/check":
            got = self.passes.pop(body.get("pass"), None)
            if not got or got["email"] not in self.members: raise AccountError(403, "That pass isn't for this house, or has run out.")
            m = self.members[got["email"]]
            return {"email": got["email"], "role": m["role"], "place": m["place"], "session": got["session"]}
        if path == "/v1/hubs/invites":
            if body["email"] in self.members and self.members[body["email"]]["state"] == "member": raise AccountError(409, "That person is on the house already.")
            self.members[body["email"]] = {"email": body["email"], "role": body["role"], "place": body["place"], "state": "invited", "by": body["by"]}
            return self.members[body["email"]]
        if path == "/v1/hubs/members" and method == "PATCH":
            self.members[body["email"]].update({k: v for k, v in body.items() if k in ("role", "place")})
            return {}
        if path == "/v1/hubs/members" and method == "DELETE":
            self.members.pop(body["email"], None); return {}
        if path == "/v1/hubs/self":
            self.linked = False; return {}
        raise AssertionError(path)


class Base(ApiTest):
    def setUp(self):
        super().setUp()
        (self.data / "address.json").write_text(json.dumps({"house": "maple-court", "secret": "s" * 43, "zone": "elyir.app", "want": "on"}))
        driver = Path(tempfile.mkdtemp())
        (driver / ".env").write_text(f"HUB_LAN_NAME={LAN}\n")
        env = mock.patch.dict(os.environ, {"HUB_DRIVER": str(driver)})
        env.start(); self.addCleanup(env.stop)
        self.account = FakeAccount()
        p = mock.patch.object(self.hub.elyir, "_call", self.account)
        p.start(); self.addCleanup(p.stop)
        self.code = self.lock_the_house("4821")

    def owner_phone(self):
        """The phone that set the house up: it holds keys, as every house's first phone does."""
        _, token = self.hub.phones.with_code("Alex's iPhone")
        return {"Authorization": f"Bearer {token}"}

    def link(self):
        r = self.client.post("/elyir/link", json={"code": "link-code"}, headers={**self.owner_phone(), "X-Hub-Code": self.code})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def signed_in(self, email="alex@example.com", headers=None, session="s-1"):
        return self.client.post("/phones/account", json={"pass": self.account.give_pass(email, session), "name": "Sam's iPhone"},
                                headers=headers or {})


class Joining(Base):
    def test_a_phone_that_can_let_others_in_puts_the_house_on_its_persons_account(self):
        got = self.link()
        self.assertTrue(got["linked"])
        self.assertEqual([m["email"] for m in got["members"]], ["alex@example.com"])
        door = next(c for c in self.account.calls if c[1] == "/v1/hubs/door")[2]
        self.assertEqual(door, {"name": "Home", "label": "maple-court", "lan": LAN})
        self.assertEqual(oct(os.stat(self.data / "elyir-account.json").st_mode & 0o777), "0o600")

    def test_joining_takes_the_passcode_and_a_phone_with_keys(self):
        self.assertEqual(self.client.post("/elyir/link", json={"code": "link-code"}, headers=self.owner_phone()).status_code, 401)
        ask = self.hub.phones.ask("Guest"); self.hub.phones.allow(ask["id"]); _, _, token = self.hub.phones.claim(ask["id"])
        r = self.client.post("/elyir/link", json={"code": "link-code"}, headers={"Authorization": f"Bearer {token}", "X-Hub-Code": self.code})
        self.assertEqual(r.status_code, 403)
        self.assertFalse(self.hub.elyir.linked)

    def test_a_code_that_ran_out_says_so(self):
        r = self.client.post("/elyir/link", json={"code": "old"}, headers={**self.owner_phone(), "X-Hub-Code": self.code})
        self.assertEqual((r.status_code, r.json()["detail"]), (403, "That code has run out. Make a new one."))

    def test_a_phone_that_cant_let_others_in_hears_only_whether_the_house_is_on_an_account(self):
        self.link()
        ask = self.hub.phones.ask("Guest"); self.hub.phones.allow(ask["id"]); _, _, token = self.hub.phones.claim(ask["id"])
        self.assertEqual(self.client.get("/elyir", headers={"Authorization": f"Bearer {token}"}).json(), {"linked": True})


class Opening(Base):
    def setUp(self):
        super().setUp()
        self.link()
        self.client.cookies.clear()

    def test_a_pass_opens_the_house_once_with_no_code(self):
        pass_ = self.account.give_pass("alex@example.com")
        r = self.client.post("/phones/account", json={"pass": pass_, "name": "Alex's iPhone"})
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        self.assertEqual((body["lan"], body["phone"]["how"], body["phone"]["account"]), (LAN, "account", {"email": "alex@example.com", "role": "owner"}))
        self.assertTrue(body["phone"]["remote"])
        self.client.cookies.clear()
        me = self.client.get("/phones/me", headers={"Authorization": f"Bearer {body['token']}"}).json()
        self.assertTrue(me["paired"])
        again = self.client.post("/phones/account", json={"pass": pass_, "name": "Alex's iPhone"})
        self.assertEqual(again.status_code, 403)

    def test_the_same_sign_in_coming_back_is_the_same_phone(self):
        first = self.signed_in().json()
        second = self.signed_in().json()
        self.assertEqual(first["phone"]["id"], second["phone"]["id"])
        self.assertEqual(sum(1 for p in self.hub.phones.data if p.get("how") == "account"), 1)

    def test_somebody_trusted_to_change_things_changes_them_without_the_passcode(self):
        owner = self.signed_in().json()["token"]
        self.account.members["sam@example.com"] = {"email": "sam@example.com", "role": "use", "place": "home", "state": "member"}
        sam = self.signed_in("sam@example.com", session="s-2").json()["token"]
        self.client.cookies.clear()
        self.assertEqual(self.client.post("/location", json={"name": "X", "lat": 1, "lon": 2}, headers={"Authorization": f"Bearer {sam}"}).status_code, 401)
        r = self.client.post("/elyir/invites", json={"email": "kim@example.com", "role": "use", "place": "home"}, headers={"Authorization": f"Bearer {owner}"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(self.account.members["kim@example.com"]["by"], "alex@example.com")

    def test_somebody_invited_for_home_only_is_let_in_at_home_and_not_from_away(self):
        self.account.members["sam@example.com"] = {"email": "sam@example.com", "role": "use", "place": "home", "state": "member"}
        away = self.signed_in("sam@example.com", headers=AWAY)
        self.assertEqual(away.status_code, 403)
        self.assertIn("at home", away.json()["detail"])
        home = self.signed_in("sam@example.com").json()
        self.assertFalse(home["phone"]["remote"])

    def test_somebody_opened_anywhere_can_bring_their_pass_from_away(self):
        r = self.signed_in(headers=AWAY)
        self.assertEqual(r.status_code, 200, r.text)

    def test_a_house_on_no_account_refuses_a_pass(self):
        asyncio.run(self.hub.elyir.unlink())
        r = self.signed_in()
        self.assertEqual(r.status_code, 409)


class KeepingInStep(Base):
    def setUp(self):
        super().setUp()
        self.link()
        self.client.cookies.clear()
        self.account.members["sam@example.com"] = {"email": "sam@example.com", "role": "use", "place": "home", "state": "member"}
        self.sam = self.signed_in("sam@example.com", session="s-2").json()["phone"]["id"]

    def test_taking_somebody_off_the_house_takes_their_phones_at_once(self):
        owner = self.signed_in(session="s-1").json()["token"]
        self.client.cookies.clear()
        r = self.client.delete("/elyir/members/sam@example.com", headers={"Authorization": f"Bearer {owner}"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIsNone(self.hub.phones.get(self.sam))

    def test_a_list_from_the_account_without_them_takes_their_phones(self):
        del self.account.members["sam@example.com"]
        asyncio.run(self.hub.elyir.check())
        self.assertIsNone(self.hub.phones.get(self.sam))

    def test_a_sign_in_that_ended_takes_its_phone_but_only_when_the_account_can_say_so(self):
        self.account.live = None
        asyncio.run(self.hub.elyir.check())
        self.assertIsNotNone(self.hub.phones.get(self.sam))
        self.account.live = ["s-1"]
        asyncio.run(self.hub.elyir.check())
        self.assertIsNone(self.hub.phones.get(self.sam))

    def test_the_account_being_unreachable_takes_nothing(self):
        with mock.patch.object(self.hub.elyir, "_call", side_effect=AccountError(503, "down")):
            asyncio.run(self.hub.elyir.check())
        self.assertIsNotNone(self.hub.phones.get(self.sam))

    def test_what_a_person_may_do_and_where_follows_the_owners(self):
        self.account.members["sam@example.com"].update(role="change", place="anywhere")
        asyncio.run(self.hub.elyir.check())
        p = self.hub.phones.get(self.sam)
        self.assertEqual((p["account"]["role"], p["remote"]), ("change", True))

    def test_a_house_the_account_no_longer_knows_leaves_it_and_its_phones_go(self):
        self.account.linked = False
        asyncio.run(self.hub.elyir.check())
        self.assertFalse(self.hub.elyir.linked)
        self.assertIsNone(self.hub.phones.get(self.sam))

    def test_moving_out_takes_the_house_off_the_account(self):
        with mock.patch.object(self.hub.handover, "run", mock.AsyncMock(return_value={"ok": True})):
            r = self.client.post("/handover", headers={**self.owner_phone(), "X-Hub-Code": self.code})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertFalse(self.hub.elyir.linked)
        self.assertFalse(self.account.linked)
