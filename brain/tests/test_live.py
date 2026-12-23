# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The words as they are said (hub/live.py): the model's fetch and its checks, the service's wire, the brain's
side of it and the route a screen opens. The model gets a stand-in that hears one word per chunk of audio.

Run from brain/: .venv/bin/python -m unittest -v tests.test_live
"""
import asyncio, hashlib, io, json, tarfile, tempfile, unittest
from pathlib import Path
from unittest import mock

from fastapi import WebSocketDisconnect

from hub import ear, live, voice
from tests.apptest import ApiTest

SAID = ["kitchen", "lights", "off"]


class Stream:
    def __init__(self): self.chunks, self.done = 0, False
    def accept_waveform(self, rate, samples):
        if any(samples): self.chunks += 1
    def input_finished(self): self.done = True


LISTENED_FOR = []


class Rec:
    """Hears one more word of SAID for every chunk with sound in it, in the model's capitals."""
    def create_stream(self, hotwords=None):
        LISTENED_FOR.append(hotwords)
        return Stream()
    def is_ready(self, s): return False
    def decode_stream(self, s): pass
    def get_result(self, s): return " ".join(SAID[: s.chunks]).upper()


async def serve(test):
    server = await asyncio.start_server(lambda r, w: live.serve_one(Rec(), r, w), "127.0.0.1", 0)
    async def shut():
        server.close(); await server.wait_closed()
    test.addAsyncCleanup(shut)
    return server.sockets[0].getsockname()[1]


def archive(files: dict) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:bz2") as t:
        for name, data in files.items():
            info = tarfile.TarInfo(f"{live.NAME}/{name}"); info.size = len(data)
            t.addfile(info, io.BytesIO(data))
    return buf.getvalue()


class FetchTests(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.files = {"tokens.txt": b"a 0\n", "encoder.onnx": b"enc", "extra.wav": b"not kept"}
        self.want = {k: hashlib.sha256(v).hexdigest() for k, v in self.files.items() if k != "extra.wav"}

    def fetch(self, blob, archive_sha=None, want=None):
        src = self.dir / "src.tar.bz2"; src.write_bytes(blob)
        return live.fetch(self.dir / "data", src.as_uri(), archive_sha or hashlib.sha256(blob).hexdigest(), want or self.want)

    def test_the_model_is_kept_only_once_every_file_checks_out(self):
        d = self.fetch(archive(self.files))
        self.assertEqual(sorted(p.name for p in d.iterdir()), ["encoder.onnx", "tokens.txt"])
        self.assertEqual(list((self.dir / "data").glob("*.part")), [])

    def test_a_download_that_is_not_the_archive_named_is_refused_and_nothing_is_kept(self):
        with self.assertRaises(ValueError): self.fetch(archive(self.files), archive_sha="0" * 64)
        self.assertFalse(live.model_dir(self.dir / "data").exists())
        self.assertEqual(list((self.dir / "data").iterdir()), [])

    def test_a_file_inside_that_is_not_the_one_named_is_refused(self):
        with self.assertRaises(ValueError): self.fetch(archive(self.files), want={**self.want, "encoder.onnx": "0" * 64})
        self.assertFalse(live.model_dir(self.dir / "data").exists())


class HotwordTests(unittest.TestCase):
    def test_names_become_the_models_capitals_one_phrase_each(self):
        self.assertEqual(live.hotwords(["Kids’ Room", "DenTV4469", "Christmas Tree", "christmas tree", "4469", ""]),
                         "KIDS' ROOM/DENTV/CHRISTMAS TREE")
        self.assertEqual(live.hotwords(None), "")

    def test_the_models_word_pieces_ship_with_the_brain(self):
        rows = [line.split("\t") for line in live.VOCAB.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(len(rows), 500)
        self.assertEqual(rows[3][0], "S")      # tokens.txt's own order, which the recognizer reads ids from
        for _piece, score in rows: float(score)


class SampleTests(unittest.TestCase):
    def test_sixteen_bit_sound_becomes_the_floats_the_model_takes(self):
        self.assertEqual(live.samples(b"\x00\x40\x00\xc0\x01"), [0.5, -0.5])


class ServiceTests(unittest.IsolatedAsyncioTestCase):
    async def talk(self, port, chunks, audio=None, names=None):
        reader, writer = await asyncio.open_connection("127.0.0.1", port)
        audio = audio or {"rate": 16000, "width": 2, "channels": 1}
        if names: await voice._write_event(writer, "transcribe", {"language": "en", "transcript_names": names})
        await voice._write_event(writer, "audio-start", audio)
        for c in chunks: await voice._write_event(writer, "audio-chunk", audio, c)
        await voice._write_event(writer, "audio-stop", {})
        got = []
        while (ev := await voice._read_event(reader)) is not None: got.append((ev[0], ev[1].get("text")))
        writer.close()
        return got

    async def test_words_come_back_each_time_they_change_then_once_at_the_end(self):
        port = await serve(self)
        got = await self.talk(port, [b"\x10\x00" * 800, b"\x00\x00" * 800, b"\x10\x00" * 800])
        self.assertEqual(got, [("transcript-chunk", "kitchen"), ("transcript-chunk", "kitchen lights"),
                               ("transcript", "kitchen lights")])

    async def test_the_house_names_are_listened_for(self):
        port = await serve(self)
        LISTENED_FOR.clear()
        await self.talk(port, [b"\x10\x00" * 800], names=["Kitchen", "Christmas Tree"])
        await self.talk(port, [b"\x10\x00" * 800])
        self.assertEqual(LISTENED_FOR, ["KITCHEN/CHRISTMAS TREE", None])

    async def test_sound_it_cannot_read_is_refused(self):
        port = await serve(self)
        got = await self.talk(port, [b"\x10\x00" * 800], {"rate": 48000, "width": 2, "channels": 1})
        self.assertEqual(got[0][0], "error")


class BrainSideTests(unittest.IsolatedAsyncioTestCase):
    async def test_a_screens_audio_goes_through_and_its_words_come_back_as_they_change(self):
        port = await serve(self)
        chunks = iter([b"\x10\x00" * 800] * 3)
        shown = []

        async def receive(): return next(chunks, None)
        async def send(words): shown.append(words)

        self.assertTrue(await ear.Ear(None).live_words(receive, send, "127.0.0.1", port))
        self.assertEqual(shown, ["kitchen", "kitchen lights", "kitchen lights off"])

    async def test_the_house_names_go_with_the_audio(self):
        from tests.test_commands import Hub
        port = await serve(self)
        LISTENED_FOR.clear()
        chunks = iter([b"\x10\x00" * 800])

        async def receive(): return next(chunks, None)
        async def send(words): pass

        await ear.Ear(Hub()).live_words(receive, send, "127.0.0.1", port)
        self.assertIn("KITCHEN CEILING", LISTENED_FOR[0].split("/"))

    async def test_with_no_live_model_running_the_screen_is_told_quietly(self):
        server = await asyncio.start_server(lambda r, w: None, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        server.close(); await server.wait_closed()

        async def receive(): return None
        async def send(words): raise AssertionError("nothing should be shown")

        self.assertFalse(await ear.Ear(None).live_words(receive, send, "127.0.0.1", port))


class RouteTests(ApiTest):
    def hearing(self, live_on=True):
        return mock.patch.multiple(ear, ENGINE="whisper", MODEL="base.en", LIVE=live_on)

    def test_a_hub_that_hears_says_whether_it_can_show_words_as_they_are_said(self):
        with self.hearing():
            self.assertTrue(self.client.get("/home").json()["hears_live"])
        with self.hearing(live_on=False):
            self.assertNotIn("hears_live", self.client.get("/home").json())
        self.assertNotIn("hears_live", self.client.get("/home").json())

    def test_the_words_come_to_the_screen_as_they_are_said(self):
        async def fake(self_, receive, send, host=None, port=None):
            while (chunk := await receive()) is not None: await send(f"{len(chunk)} bytes")
            return True

        with self.hearing(), mock.patch.object(ear.Ear, "live_words", fake):
            with self.client.websocket_connect("/say/live") as ws:
                ws.send_bytes(b"\x00" * 3200)
                self.assertEqual(json.loads(ws.receive_text()), {"sofar": "3200 bytes"})
                ws.send_text("end")

    def test_a_hub_that_cannot_show_them_turns_the_screen_away(self):
        with self.hearing(live_on=False), self.assertRaises(WebSocketDisconnect) as caught:
            with self.client.websocket_connect("/say/live") as ws: ws.receive_text()
        self.assertEqual(caught.exception.code, 4404)

    def test_away_from_home_nobody_is_listened_to(self):
        self.lock_the_house("4821")
        p, token = self.hub.phones.with_code("Jordan's phone")
        self.hub.phones.set_remote(p["id"], True)
        self.client.cookies.set("hub_phone", token)
        with self.hearing(), self.assertRaises(WebSocketDisconnect) as caught:
            with self.client.websocket_connect("/say/live", headers={"X-Hub-Via": "relay"}) as ws: ws.receive_text()
        self.assertEqual(caught.exception.code, 4403)


if __name__ == "__main__":
    unittest.main()
