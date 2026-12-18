# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The hub lets itself back into its own engine (design/reconnecting/, A): the kept password first, then a
new one from the host, and nothing asked of a person until both have failed.

Run from brain/: .venv/bin/python -m unittest -v
"""
import asyncio, json, tempfile, unittest
from pathlib import Path
from unittest import mock

from hub import rekey as rekey_mod
from hub.rekey import Rekey


class FakeSettings:
    def __init__(self, ha): self.ha = ha
    def get(self, key): return self.ha if key == "ha" else None


class FakeHub:
    """Takes a sign-in only with the password in `takes`."""
    def __init__(self, ha, takes):
        self.settings, self.takes, self.tried, self.ha_url = FakeSettings(ha), takes, [], "http://engine"

    async def sign_in(self, user, pw):
        self.tried.append(pw)
        if pw != self.takes: raise RuntimeError("That name and password did not work.")


def run(coro): return asyncio.run(coro)


class LettingItselfBackIn(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        for name, value in (("REQUEST", self.dir / "rekey.request"), ("ANSWER", self.dir / "rekey.json"), ("WAIT", 3)):
            p = mock.patch.object(rekey_mod, name, value); p.start(); self.addCleanup(p.stop)
        p = mock.patch.object(rekey_mod.ha_setup, "driver_state", lambda url: "done"); p.start(); self.addCleanup(p.stop)

    async def host(self, answer):
        """The host's half: sees the request, answers as rekey.sh would."""
        for _ in range(100):
            if rekey_mod.REQUEST.exists():
                rekey_mod.REQUEST.unlink(); rekey_mod.ANSWER.write_text(json.dumps(answer)); return True
            await asyncio.sleep(0.02)
        return False

    def test_the_kept_password_is_tried_first_and_the_host_is_not_asked(self):
        hub = FakeHub({"username": "jordan", "password": "kept"}, takes="kept")
        self.assertEqual(run(Rekey(hub).let_in()), "signed in")
        self.assertFalse(rekey_mod.REQUEST.exists())

    def test_a_refused_password_asks_the_host_for_a_new_one_and_signs_in_with_it(self):
        hub = FakeHub({"username": "jordan", "password": "kept"}, takes="new")
        async def go():
            return await asyncio.gather(Rekey(hub).let_in(), self.host({"ok": True, "password": "new"}))
        how, asked = run(go())
        self.assertEqual((how, asked, hub.tried), ("new password", True, ["kept", "new"]))
        self.assertFalse(rekey_mod.ANSWER.exists(), "the password is not left lying in the data folder")

    def test_when_the_host_cannot_the_hub_says_it_could_not(self):
        hub = FakeHub({"username": "jordan", "password": "kept"}, takes="never")
        async def go():
            return await asyncio.gather(Rekey(hub).let_in(), self.host({"ok": False, "why": "the engine would not set a new password"}))
        self.assertEqual(run(go())[0], None)

    def test_a_host_that_never_answers_is_not_waited_on_forever(self):
        hub = FakeHub({"username": "jordan", "password": "kept"}, takes="never")
        self.assertIsNone(run(Rekey(hub).let_in()))

    def test_the_engine_is_restarted_for_a_new_password_at_most_once_an_hour(self):
        hub = FakeHub({"username": "jordan", "password": "kept"}, takes="never")
        r = Rekey(hub)
        async def go():
            await asyncio.gather(r.let_in(), self.host({"ok": False, "why": "no"}))
            return await r.let_in()
        self.assertIsNone(run(go()))
        self.assertFalse(rekey_mod.REQUEST.exists(), "the second try in the hour only signs in again")

    def test_a_hub_set_up_by_hand_keeps_no_password_and_asks_nothing(self):
        hub = FakeHub({"token": "t"}, takes="kept")
        self.assertIsNone(run(Rekey(hub).let_in()))
        self.assertEqual((hub.tried, rekey_mod.REQUEST.exists()), ([], False))


if __name__ == "__main__":
    unittest.main()
