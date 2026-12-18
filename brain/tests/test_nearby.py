# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A hub with no network, set up by a phone beside it over Bluetooth (design/app-setup/, A).

The handshake is RFC 9382's and is checked against its own test vector; then a pretend phone holding the
label goes from hello to the hub being home, and phones that don't hold it get nowhere.

Run from brain/: .venv/bin/python -m unittest -v tests.test_nearby
"""
import asyncio, hmac, json, os, tempfile, time, unittest
from pathlib import Path

from hub import nearby
from hub.nearby import (G, M, N, ORDER, Joiner, Nearby, Session, first, keys, nonce, password_scalar, pieces,
                        sealing, shared, transcript)

RFC = {   # RFC 9382, Appendix B, the first vector: A='server', B='client'
    "w": 0x2ee57912099d31560b3a44b1184b9b4866e904c49d12ac5042c97dca461b1a5f,
    "x": 0x43dd0fd7215bdcb482879fca3220c6a968e66d70b1356cac18bb26c84a78d729,
    "y": 0xdcb60106f276b02606d8ef0a328c02e4b629f84f89786af5befb0bc75b6e66be,
    "pA": "04a56fa807caaa53a4d28dbb9853b9815c61a411118a6fe516a8798434751470f9010153ac33d0d5f2047ffdb1a3e42c9b4e6be662766e1eeb4116988ede5f912c",
    "pB": "0406557e482bd03097ad0cbaa5df82115460d951e3451962f1eaf4367a420676d09857ccbc522686c83d1852abfa8ed6e4a1155cf8f1543ceca528afb591a1e0b7",
    "K": "0412af7e89717850671913e6b469ace67bd90a4df8ce45c2af19010175e37eed69f75897996d539356e2fa6a406d528501f907e04d97515fbe83db277b715d3325",
    "Ke": "0e0672dc86f8e45565d338b0540abe69",
    "cA": "58ad4aa88e0b60d5061eb6b5dd93e80d9c4f00d127c65b3b35b1b5281fee38f0",
    "cB": "d3e2e547f1ae04f2dbdbf0fc4b79f8ecff2dff314b5d32fe9fcef2fb26dc459b",
}


class TheHandshakeIsTheRfcs(unittest.TestCase):
    def test_both_sides_and_the_keys_match_the_published_vector(self):
        w, x, y = RFC["w"], RFC["x"], RFC["y"]
        pa, pb = first(w, x, M), first(w, y, N)
        self.assertEqual((pa.hex(), pb.hex()), (RFC["pA"], RFC["pB"]))
        self.assertEqual(shared(w, x, pb, N).hex(), RFC["K"])
        self.assertEqual(shared(w, y, pa, M).hex(), RFC["K"])
        k = keys(transcript(b"server", b"client", pa, pb, bytes.fromhex(RFC["K"]), w))
        self.assertEqual((k["ke"].hex(), k["ca"].hex(), k["cb"].hex()), (RFC["Ke"], RFC["cA"], RFC["cB"]))

    def test_the_label_is_read_however_it_was_copied(self):
        self.assertEqual(password_scalar("k7q2 m9xf"), password_scalar("K7Q2-M9XF"))
        self.assertNotEqual(password_scalar("K7Q2M9XF"), password_scalar("K7Q2M9XE"))

    def test_a_point_off_the_curve_is_refused(self):
        bad = bytearray(bytes.fromhex(RFC["pA"])); bad[-1] ^= 1
        with self.assertRaises(Exception): shared(RFC["w"], RFC["y"], bytes(bad), M)


class Frames(unittest.TestCase):
    def test_a_long_message_goes_in_pieces_the_link_can_carry_and_comes_back_whole(self):
        msg = os.urandom(700)
        parts = pieces(msg, 23)
        self.assertTrue(all(len(p) <= 23 for p in parts))
        j = Joiner()
        self.assertEqual([j.add(p) for p in parts][-1], msg)


class Phone:
    """What Elyir Home does, in Python, to talk to the hub."""

    def __init__(self, code):
        self.w = password_scalar(code)
        self.x = int.from_bytes(os.urandom(48), "big") % (ORDER - 1) + 1
        self.pa = first(self.w, self.x, M)
        self.n_out = self.n_in = 0

    def hello(self):
        return json.dumps({"t": "hello", "v": 1, "pA": self.pa.hex()}).encode()

    def answer(self, m):
        pb = bytes.fromhex(m["pB"])
        k = keys(transcript(nearby.PHONE, nearby.HUB, self.pa, pb, shared(self.w, self.x, pb, N), self.w))
        if not hmac.compare_digest(k["cb"], bytes.fromhex(m["cB"])): return None
        self.out, self.inn = sealing(k["ke"])
        return json.dumps({"t": "cA", "cA": k["ca"].hex()}).encode()

    def seal(self, m):
        data = self.out.encrypt(nonce(self.n_out), json.dumps(m).encode(), None); self.n_out += 1
        return data

    def open(self, data):
        m = json.loads(self.inn.decrypt(nonce(self.n_in), data, None)); self.n_in += 1
        return m


class Net:
    def __init__(self):
        self.joined, self.host, self.picture = [], {"at": 0}, {"how": "none", "name": "hub", "ip": "10.42.0.1"}

    async def scan(self):
        return {"networks": [{"ssid": "Bluebell", "signal": "strong", "secure": True}], "can_change": True}

    def join(self, ssid, password):
        self.joined.append((ssid, password))

    def _host(self):
        return self.host

    def state(self):
        return dict(self.picture)


class Hub:
    driver = "setup"

    def __init__(self):
        self.net = Net()


class APhoneBesideTheHub(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.dir = Path(tempfile.mkdtemp())
        (self.dir / "network.nearby").write_text(json.dumps({"name": "Elyir Hub 4F2A", "since": 1}))
        (self.dir / "network.label-key").write_text("K7Q2M9XF")
        self.hub = Hub()
        self.near = Nearby(self.hub, nearby=self.dir / "network.nearby", label=self.dir / "network.label-key")
        self.said = []
        async def send(data): self.said.append(data)
        self.session = Session(self.near, send)

    async def handshake(self, code="K7Q2 M9XF"):
        phone = Phone(code)
        await self.session.take(phone.hello())
        reply = json.loads(self.said.pop())
        self.assertEqual((reply["t"], reply["name"]), ("pB", "Elyir Hub 4F2A"))
        cA = phone.answer(reply)
        if cA is None: return phone, None
        await self.session.take(cA)
        return phone, phone.open(self.said.pop())

    async def test_a_phone_holding_the_label_is_let_in_and_hears_what_the_hub_hears(self):
        phone, ready = await self.handshake()
        self.assertEqual(ready, {"t": "ready", "name": "Elyir Hub 4F2A"})
        await self.session.take(phone.seal({"t": "scan"}))
        self.assertEqual(phone.open(self.said.pop())["list"][0]["ssid"], "Bluebell")

    async def test_the_wifi_password_reaches_the_host_and_the_phone_is_told_the_hub_is_home(self):
        phone, _ = await self.handshake()
        nearby.JOIN_WAIT = 30
        await self.session.take(phone.seal({"t": "join", "ssid": "Bluebell", "password": "hunter22"}))
        self.assertEqual(phone.open(self.said.pop()), {"t": "trying", "ssid": "Bluebell"})
        self.assertEqual(self.hub.net.joined, [("Bluebell", "hunter22")])
        self.hub.net.host = {"at": time.time() + 5}
        self.hub.net.picture = {"how": "wifi", "ssid": "Bluebell", "name": "hub", "ip": "192.168.1.20"}
        await asyncio.wait_for(self.session.watch, 5)
        self.assertEqual(phone.open(self.said.pop()), {"t": "on", "ssid": "Bluebell", "name": "hub", "ip": "192.168.1.20"})

    async def test_a_wrong_wifi_password_is_said_in_the_routers_words(self):
        phone, _ = await self.handshake()
        await self.session.take(phone.seal({"t": "join", "ssid": "Bluebell", "password": "nope"}))
        phone.open(self.said.pop())
        self.hub.net.host = {"at": time.time() + 5}
        self.hub.net.picture = {"how": "none", "reverted": "Bluebell", "reverted_why": "password"}
        await asyncio.wait_for(self.session.watch, 5)
        self.assertEqual(phone.open(self.said.pop()), {"t": "no-join", "ssid": "Bluebell", "why": "password"})

    async def test_an_old_failure_is_not_taken_for_this_join(self):
        phone, _ = await self.handshake()
        self.hub.net.host = {"at": time.time() - 60}
        self.hub.net.picture = {"how": "none", "reverted": "Bluebell", "reverted_why": "password"}
        self.assertIsNone(self.near.outcome("Bluebell", time.time()))

    async def test_a_phone_with_the_wrong_code_learns_nothing_and_is_never_let_in(self):
        phone, cA = await self.handshake(code="K7Q2 M9XE")
        self.assertIsNone(cA)   # the hub's confirmation does not check out on that phone
        forged = json.dumps({"t": "cA", "cA": "00" * 32}).encode()
        await self.session.take(forged)
        self.assertEqual(json.loads(self.said.pop()), {"t": "no", "why": "code"})
        self.assertEqual(self.session.state, "new")

    async def test_nothing_is_asked_of_the_hub_before_the_label_is_proved(self):
        await self.session.take(json.dumps({"t": "join", "ssid": "Bluebell", "password": "x"}).encode())
        self.assertEqual(json.loads(self.said.pop())["t"], "no")
        self.assertEqual(self.hub.net.joined, [])

    async def test_guessing_is_slowed_to_twenty_tries_then_a_rest(self):
        for _ in range(nearby.TRIES): self.assertTrue(self.near.try_allowed(now=100))
        self.assertFalse(self.near.try_allowed(now=101))
        self.assertFalse(self.near.try_allowed(now=100 + nearby.REST - 1))
        self.assertTrue(self.near.try_allowed(now=102 + nearby.REST))

    async def test_a_hub_that_is_home_offers_nothing(self):
        (self.dir / "network.label-key").unlink()
        self.assertFalse(self.near.offered())
        await self.session.take(Phone("K7Q2M9XF").hello())
        self.assertEqual(json.loads(self.said.pop()), {"t": "no", "why": "home"})


class OfferedOnlyWhileOnNothing(unittest.IsolatedAsyncioTestCase):
    async def test_the_radio_starts_while_the_host_says_so_and_stops_when_it_doesnt(self):
        d = Path(tempfile.mkdtemp())
        (d / "network.nearby").write_text(json.dumps({"name": "Elyir Hub 4F2A"}))
        (d / "network.label-key").write_text("K7Q2M9XF")
        events = []
        class Radio:
            def __init__(self, n): pass
            async def start(self): events.append("start")
            async def stop(self): events.append("stop")
        near = Nearby(Hub(), nearby=d / "network.nearby", label=d / "network.label-key", radio=Radio)
        task = asyncio.create_task(near.run(every=0.01))
        await asyncio.sleep(0.05)
        (d / "network.nearby").unlink()
        await asyncio.sleep(0.05)
        task.cancel()
        self.assertEqual(events, ["start", "stop"])


if __name__ == "__main__":
    unittest.main()
