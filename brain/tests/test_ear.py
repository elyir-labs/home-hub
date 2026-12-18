# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The house hearing a sentence: the recording a panel sends, the wire to the speech model, and the route.

The model gets a stand-in on a loopback port, the way test_voice.py gives Piper one.

Run from brain/: .venv/bin/python -m unittest -v
"""
import asyncio, io, json, unittest, wave
from unittest import mock

from hub import api, ear, voice
from tests.apptest import ApiTest


def recording(seconds=1.0, rate=16000, width=2, channels=1) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels); w.setsampwidth(width); w.setframerate(rate)
        n = int(rate * seconds) * width * channels
        w.writeframes((bytes(range(256)) * (n // 256 + 1))[:n])
    return buf.getvalue()


def _event(kind, data) -> bytes:
    body = json.dumps(data).encode()
    return json.dumps({"type": kind, "data_length": len(body)}).encode() + b"\n" + body


class RecordingTests(unittest.TestCase):
    def test_a_recording_comes_apart_into_sound_and_its_shape(self):
        pcm, rate, width, channels = ear.unwrap(recording(0.5))
        self.assertEqual((len(pcm), rate, width, channels), (16000, 16000, 2, 1))

    def test_something_that_is_not_a_recording_is_refused(self):
        for junk in (b"", b"hello", recording(width=1)):
            with self.assertRaises(ear.EarError) as e: ear.unwrap(junk)
            self.assertEqual(e.exception.status, 400)

    def test_a_recording_too_long_to_be_a_sentence_is_refused(self):
        with self.assertRaises(ear.EarError) as e: ear.unwrap(recording(ear.MAX_SECONDS + 1))
        self.assertEqual(e.exception.status, 413)

    def test_what_the_model_writes_for_a_quiet_room_is_not_a_sentence(self):
        self.assertEqual(ear.tidy(" [BLANK_AUDIO] "), "")
        self.assertEqual(ear.tidy("(wind blowing) ♪"), "")
        self.assertEqual(ear.tidy("  Kitchen lights   off. "), "Kitchen lights off.")


class WireTests(unittest.IsolatedAsyncioTestCase):
    async def whisper(self, answer=None):
        self.got, self.sound = [], b""

        async def handle(reader, writer):
            while True:
                ev = await voice._read_event(reader)
                if ev is None: break
                kind, data, payload = ev
                self.got.append((kind, data))
                if payload: self.sound += payload
                if kind == "audio-stop": break
            for chunk in (answer if answer is not None else [_event("transcript", {"text": " Kitchen lights off."})]):
                writer.write(chunk)
            await writer.drain()
            writer.close()

        server = await asyncio.start_server(handle, "127.0.0.1", 0)
        self.addAsyncCleanup(self._shut, server)
        return server.sockets[0].getsockname()[1]

    async def _shut(self, server):
        server.close()
        await server.wait_closed()

    async def test_the_whole_recording_goes_out_and_its_words_come_back(self):
        port = await self.whisper()
        pcm = bytes(range(256)) * 100                     # more than one chunk
        said = await ear.recognize(pcm, 16000, 2, 1, "en", "127.0.0.1", port)
        self.assertEqual(said, "Kitchen lights off.")
        self.assertEqual(self.sound, pcm)
        kinds = [k for k, _ in self.got]
        self.assertEqual((kinds[0], kinds[1], kinds[-1]), ("transcribe", "audio-start", "audio-stop"))
        self.assertEqual(self.got[0][1], {"language": "en"})
        self.assertEqual(self.got[1][1], {"rate": 16000, "width": 2, "channels": 1})
        self.assertGreater(kinds.count("audio-chunk"), 1)

    async def test_the_house_names_go_with_the_sentence_in_wyomings_own_field(self):
        port = await self.whisper()
        await ear.recognize(b"\0" * 3200, 16000, 2, 1, "en", "127.0.0.1", port, names=["Kitchen", "Christmas Tree"])
        self.assertEqual(self.got[0], ("transcribe", {"language": "en", "transcript_names": ["Kitchen", "Christmas Tree"]}))

    async def test_a_model_that_hangs_up_is_one_kind_of_failure(self):
        port = await self.whisper(answer=[])
        with self.assertRaises(ear.EarError): await ear.recognize(b"\0" * 3200, 16000, 2, 1, "en", "127.0.0.1", port)

    async def test_a_model_that_refuses_says_why(self):
        port = await self.whisper(answer=[_event("error", {"text": "no model loaded"})])
        with self.assertRaisesRegex(ear.EarError, "no model loaded"): await ear.recognize(b"\0" * 3200, 16000, 2, 1, "en", "127.0.0.1", port)

    async def test_nothing_listening_is_the_same_kind_of_failure(self):
        server = await asyncio.start_server(lambda r, w: None, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        server.close(); await server.wait_closed()
        with self.assertRaises(ear.EarError): await ear.recognize(b"\0" * 3200, 16000, 2, 1, "en", "127.0.0.1", port)


class HouseWordsTests(unittest.TestCase):
    def test_the_rooms_then_the_things_that_can_be_worked_each_once(self):
        from tests.test_commands import Hub
        home = Hub().home
        home.rooms["kitchen"].devices.append(home.devices["light.kitchen_ceiling"])   # said twice, kept once
        words = ear.house_words(home)
        rooms = [r.name for r in home.rooms.values() if r.devices and r.id != "unassigned"]
        self.assertEqual(words[:len(rooms)], rooms)
        for name in ("Kitchen ceiling", "Kitchen speaker", "Den thermostat", "Front door", "Garage door"):
            self.assertIn(name, words)
        self.assertNotIn("Kitchen temperature", words)     # a reading, not a thing anybody tells what to do
        self.assertNotIn("Kasa KL125 Bulb", words)          # not in a room yet
        self.assertNotIn("Kids' room", words)               # nothing in it to say
        self.assertEqual(len(words), len({w.lower() for w in words}))

    def test_no_house_no_names(self):
        self.assertEqual(ear.house_words(None), [])


class RouteTests(ApiTest):
    def hearing(self, said="Kitchen lights off.", model="base.en"):
        async def fake(pcm, rate, width, channels, language, *a, **kw):
            self.asked, self.names = (len(pcm), rate, language), kw.get("names")
            if isinstance(said, Exception): raise said
            return said
        return mock.patch.multiple(ear, ENGINE="whisper", MODEL=model, recognize=fake)

    def send(self, wav=None, **kw):
        return self.client.post("/say/audio", content=recording() if wav is None else wav, headers={"Content-Type": "audio/wav", **kw})

    def test_a_hub_with_no_speech_model_says_so_and_the_panel_is_never_told_it_hears(self):
        self.assertEqual(self.send().status_code, 503)
        self.assertNotIn("hears", self.client.get("/home").json())

    def test_a_spoken_sentence_comes_back_as_its_words(self):
        with self.hearing():
            self.assertTrue(self.client.get("/home").json()["hears"])
            r = self.send()
        self.assertEqual((r.status_code, r.json()), (200, {"said": "Kitchen lights off."}))
        self.assertEqual(self.asked, (32000, 16000, "en"))
        self.assertEqual(self.names, ear.house_words(api.hub.home))

    def test_the_words_are_a_sentence_the_house_runs_as_it_stands(self):
        """What the model writes -- a capital, a full stop -- goes to /say untouched and is understood."""
        with self.hearing():
            said = self.send().json()["said"]
            self.assertEqual(self.client.post("/say", json={"text": said, "spoken": True}).status_code, 200)

    def test_only_the_model_the_names_were_measured_with_is_given_them(self):
        with self.hearing(model="tiny.en"):
            self.send()
        self.assertEqual(self.names, [])

    def test_a_quiet_room_is_nothing_said_rather_than_a_failure(self):
        with self.hearing(said=""):
            self.assertEqual(self.send().json(), {"said": ""})

    def test_a_tap_and_no_sound_at_all_never_reaches_the_model(self):
        with self.hearing():
            self.asked = None
            self.assertEqual(self.send(recording(0.1)).json(), {"said": ""})
            self.assertIsNone(self.asked)

    def test_a_model_that_is_down_is_said_in_words_a_person_can_act_on(self):
        with self.hearing(said=ear.EarError("connection refused")):
            r = self.send()
        self.assertEqual(r.status_code, 502)
        self.assertEqual(r.json()["detail"], "The hub couldn't listen just then. Try again, or type it.")

    def test_talking_to_the_house_is_for_people_in_it(self):
        with self.hearing():
            self.assertEqual(self.send(**{"X-Hub-Via": "relay"}).status_code, 403)

    def test_junk_and_a_speech_are_both_refused(self):
        with self.hearing():
            self.assertEqual(self.send(b"not a recording").status_code, 400)
            self.assertEqual(self.send(recording(ear.MAX_SECONDS + 1)).status_code, 413)

    def test_an_english_only_model_does_not_claim_to_hear_another_language(self):
        with self.hearing():
            api.hub.language = "pt-BR"
            self.assertNotIn("hears", self.client.get("/home").json())
            self.assertEqual(self.send().status_code, 503)
        with self.hearing(model="base"):
            self.assertTrue(self.client.get("/home").json()["hears"])


if __name__ == "__main__":
    unittest.main()
