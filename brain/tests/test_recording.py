# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Run from brain/: .venv/bin/python -m unittest -v tests.test_recording"""
import asyncio, json, os, tempfile, unittest
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from hub import recording
from hub.recording import Recording, config, moments, place, safe_title, said, seen_line, stream_name, window, _id

TZ = ZoneInfo("America/Chicago")


def at(h, mi=0, d=17) -> float:
    return datetime(2026, 12, d, h, mi, tzinfo=TZ).timestamp()


NOW = at(13)
CAMS = {"front_door": "camera.front_door", "drive": "camera.drive"}
ROOMS = {"camera.front_door": "Front door", "camera.drive": "Driveway"}


def ev(i, cam, label, start, end, **kw):
    return {"id": f"{start:.6f}-{i}", "camera": cam, "label": label, "start_time": start, "end_time": end,
            "has_clip": True, **kw}


class Config(unittest.TestCase):
    def test_every_camera_is_read_out_of_the_engine_by_its_connection(self):
        c = config([("camera.porch_cam", "Porch Cam")])
        self.assertEqual(c["go2rtc"]["streams"], {"porch_cam": ["hass:Porch Cam"]})
        self.assertEqual(c["cameras"]["porch_cam"]["ffmpeg"]["inputs"][0]["path"], "rtsp://127.0.0.1:8554/porch_cam")

    def test_the_version_is_written_so_frigate_never_rewrites_the_file(self):
        self.assertEqual(config([])["version"], recording.VERSION)

    def test_only_sightings_are_kept_and_only_for_two_weeks(self):
        r = config([])["record"]
        self.assertEqual((r["continuous"]["days"], r["motion"]["days"]), (0, 0))
        self.assertEqual(r["alerts"]["retain"]["days"], 14)
        self.assertEqual(config([])["objects"]["track"], ["person", "car", "dog", "cat"])

    def test_the_detector_follows_what_the_host_measured(self):
        self.assertEqual(config([], "none", "none")["detectors"], {"cpu": {"type": "cpu"}})
        intel = config([], "none", "intel")
        self.assertEqual(intel["detectors"]["ov"]["type"], "openvino")
        self.assertIn("ssdlite", intel["model"]["path"])
        self.assertEqual(intel["ffmpeg"]["hwaccel_args"], "preset-vaapi")
        self.assertEqual(config([], "coral", "none")["detectors"]["coral"]["type"], "edgetpu")

    def test_json_is_what_is_written_so_it_is_valid_yaml(self):
        json.dumps(config([("camera.a", "A")], "none", "intel"))

    def test_names_and_titles(self):
        self.assertEqual(stream_name("camera.Front-Door 2"), "front_door_2")
        self.assertTrue(safe_title("Porch Cam"))
        for bad in ("Porch?", "a,b", "", "-x", "it's"):
            self.assertFalse(safe_title(bad), bad)


class Words(unittest.TestCase):
    def test_where(self):
        self.assertEqual(place("Front door"), "at the front door")
        self.assertEqual(place("Garage"), "at the garage")
        self.assertEqual(place("Backyard"), "in the backyard")
        self.assertEqual(place("Jordan's room"), "in Jordan's room")
        self.assertEqual(place(""), "")

    def test_what_never_who(self):
        self.assertEqual(said(["person"], "Front door"), "Someone at the front door")
        self.assertEqual(said(["car", "person"], "Driveway"), "Someone and a car in the driveway")
        self.assertEqual(said(["person", "car", "dog"], ""), "Someone, a car and a dog")


class Moments(unittest.TestCase):
    def test_overlapping_sightings_on_one_camera_are_one_moment(self):
        evs = [ev("a", "front_door", "person", at(12, 42), at(12, 42) + 20),
               ev("b", "front_door", "car", at(12, 42) + 25, at(12, 43)),
               ev("c", "drive", "dog", at(9), at(9) + 8)]
        m = moments(evs, CAMS, ROOMS, {}, set(), NOW, TZ)
        self.assertEqual([x["what"] for x in m], ["Someone and a car at the front door", "A dog in the driveway"])
        self.assertEqual(m[0]["id"], evs[0]["id"])
        self.assertEqual(m[0]["events"], [evs[0]["id"], evs[1]["id"]])
        self.assertEqual(m[0]["seconds"], 60)
        self.assertEqual(m[0]["when"], "12:42 pm")

    def test_sightings_far_apart_are_two(self):
        evs = [ev("a", "front_door", "person", at(12), at(12) + 5), ev("b", "front_door", "person", at(12, 5), at(12, 5) + 5)]
        self.assertEqual(len(moments(evs, CAMS, ROOMS, {}, set(), NOW, TZ)), 2)

    def test_new_kept_rang_and_going(self):
        evs = [ev("a", "front_door", "person", at(12, 42), None, retain_indefinitely=True)]
        m = moments(evs, CAMS, ROOMS, {"camera.front_door": [at(12, 42) + 3]}, set(), NOW, TZ)[0]
        self.assertTrue(m["new"] and m["kept"] and m["rang"] and m["going"])
        self.assertFalse(moments(evs, CAMS, ROOMS, {}, {evs[0]["id"]}, NOW, TZ)[0]["new"])

    def test_a_camera_the_house_did_not_hand_over_and_a_sighting_without_a_clip_are_left_out(self):
        evs = [ev("a", "elsewhere", "person", at(12), at(12) + 5),
               {**ev("b", "front_door", "person", at(12), at(12) + 5), "has_clip": False},
               ev("c", "front_door", "bird", at(12), at(12) + 5)]
        self.assertEqual(moments(evs, CAMS, ROOMS, {}, set(), NOW, TZ), [])


class Days(unittest.TestCase):
    def test_windows(self):
        self.assertEqual(window("today", NOW, TZ), (at(0), NOW))
        self.assertEqual(window("yesterday", NOW, TZ), (at(0, d=16), at(0)))
        self.assertEqual(window("week", NOW, TZ)[0], at(0, d=11))

    def test_the_line_on_what_happened(self):
        m = [{"at": at(12, 42)}] + [{"at": at(8)}] * 7
        line = seen_line(m, 3, NOW, TZ)
        self.assertEqual(line["text"], "8 clips from the cameras, the last at 12:42 pm.")
        self.assertEqual(line["acts"], [{"do": "See them", "act": "cameras", "to": "today"}])
        self.assertEqual(seen_line([{"at": at(20, d=16)}], 1, NOW, TZ)["text"], "1 clip from the camera, yesterday.")
        self.assertEqual(seen_line([{"at": at(20, d=16)}], 1, NOW, TZ)["acts"][0]["to"], "yesterday")
        self.assertEqual(seen_line([{"at": at(12)}, {"at": at(20, d=16)}], 2, NOW, TZ)["acts"][0]["to"], "week")

    def test_ids_never_reach_a_url_unless_they_are_frigates(self):
        self.assertEqual(_id("1797539537.532272-wyrf5k"), "1797539537.532272-wyrf5k")
        for bad in ("../x", "1.2-a/b", "", "1797539537.532272-wyrf5k?x"):
            with self.assertRaises(ValueError): _id(bad)


class Off(unittest.TestCase):
    """A hub without the recorder says so, and the Cameras tab is then the live pictures alone."""
    def test_no_recorder_answers_off(self):
        with tempfile.TemporaryDirectory() as d:
            r = Recording(SimpleNamespace(), Path(d) / "frigate", base="http://127.0.0.1:9")
            self.assertEqual(r.listing("today"), {"on": False, "day": "today", "moments": [], "cameras": [], "unplugged": False})
            self.assertIsNone(r.line(0))

    def test_seen_is_remembered(self):
        with tempfile.TemporaryDirectory() as d:
            r = Recording(SimpleNamespace(), Path(d) / "frigate")
            r.seen(["1.5-a"])
            self.assertIn("1.5-a", r._seen())


class Settings(dict):
    def set(self, **kw): self.update(kw)


class FakeHA:
    async def send(self, kind):
        return [{"entry_id": "e1", "domain": "generic", "title": "Front door"},
                {"entry_id": "e2", "domain": "onvif", "title": "Driveway"},
                {"entry_id": "e3", "domain": "ring", "title": "Ring"}]


def house(d: str) -> Recording:
    dev = lambda i, name, room, entry: SimpleNamespace(id=i, name=name, room_id=room, capability="camera", entry=entry)
    hub = SimpleNamespace(
        settings=Settings(), ha=FakeHA(), log=SimpleNamespace(add=lambda *a, **k: None),
        home=SimpleNamespace(
            devices={"camera.front_door": dev("camera.front_door", "Front door", "porch", "e1"),
                     "camera.drive": dev("camera.drive", "Driveway", "unassigned", "e2"),
                     "camera.side_gate": dev("camera.side_gate", "Side gate", "yard", "e3")},
            rooms={"porch": SimpleNamespace(name="Front porch"), "yard": SimpleNamespace(name="Backyard")}))
    r = Recording(hub, Path(d) / "frigate", base="http://127.0.0.1:9")
    r.host_file.write_text(json.dumps({"can": True, "on": False, "mounted": False, "drives": [
        {"name": "sdb", "serial": "SN1", "model": "SanDisk Extreme", "bytes": 10**12, "free": 931 * 10**9, "fs": "exfat", "writable": True},
        {"name": "sdc", "serial": "SN2", "model": "Old drive", "bytes": 5 * 10**11, "free": 0, "fs": None, "writable": False}]}))
    return r


def run(c): return asyncio.run(c)


class TurningOn(unittest.TestCase):
    """design/recording-on/, A: the drive, how long clips are kept, and which cameras, asked on the Cameras tab."""
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); (Path(self.dir.name) / "frigate").mkdir()
        self.r = house(self.dir.name)
        os.environ["HOST_CAN"] = "music,cameras"

    def tearDown(self):
        self.dir.cleanup(); os.environ.pop("HOST_CAN", None)

    def request(self): return json.loads(self.r.request.read_text())

    def written(self): return json.loads((self.r.folder / "config.yml").read_text())

    def test_the_offer_names_the_drives_the_cameras_and_who_a_camera_that_cant_be_recorded_sends_its_video_to(self):
        o = run(self.r.offer())
        self.assertTrue(o["can"]); self.assertFalse(o["on"])
        self.assertEqual([d["model"] for d in o["drives"]], ["SanDisk Extreme", "Old drive"])
        self.assertEqual(o["days"], 14); self.assertEqual(o["offered"], [7, 14, 30])
        cams = {c["id"]: c for c in o["cameras"]}
        self.assertEqual((cams["camera.front_door"]["can"], cams["camera.front_door"]["on"], cams["camera.front_door"]["room"]), (True, True, "Front porch"))
        self.assertEqual(cams["camera.drive"]["room"], "")
        self.assertEqual((cams["camera.side_gate"]["can"], cams["camera.side_gate"]["maker"], cams["camera.side_gate"]["on"]), (False, "Ring", False))

    def test_start_names_the_drive_by_its_serial_and_records_only_the_cameras_left_on(self):
        o = run(self.r.start("SN1", 7, ["camera.drive"]))
        self.assertTrue(o["busy"])
        self.assertEqual({k: v for k, v in self.request().items() if k != "at"}, {"want": "on", "serial": "SN1", "erase": False})
        cfg = self.written()
        self.assertEqual(list(cfg["cameras"]), ["front_door"])
        self.assertEqual(cfg["record"]["detections"]["retain"]["days"], 7)
        self.assertEqual(cfg["snapshots"]["retain"]["default"], 7)

    def test_a_drive_that_isnt_there_or_cant_be_written_is_refused_unless_erase_was_typed(self):
        with self.assertRaises(ValueError): run(self.r.start("NOPE", 14, []))
        with self.assertRaises(ValueError): run(self.r.start("SN2", 14, []))
        self.assertFalse(self.r.request.exists())
        run(self.r.start("SN2", 14, [], erase=True))
        self.assertTrue(self.request()["erase"])
        run(self.r.start("SN1", 14, [], erase=True))
        self.assertFalse(self.request()["erase"], "a drive the hub can write to is never erased")

    def test_changing_how_long_and_which_cameras_rewrites_the_config(self):
        run(self.r.start("SN1", 14, []))
        run(self.r.change(30, {"camera.front_door": False}))
        cfg = self.written()
        self.assertEqual(list(cfg["cameras"]), ["drive"])
        self.assertEqual(cfg["record"]["alerts"]["retain"]["days"], 30)
        run(self.r.change(None, {"camera.front_door": True}))
        self.assertEqual(sorted(self.written()["cameras"]), ["drive", "front_door"])
        with self.assertRaises(ValueError): run(self.r.change(9, None))

    def test_stop_and_delete_all_clips_are_asked_of_the_host(self):
        run(self.r.stop()); self.assertEqual(self.request()["want"], "off")
        self.r.clips.mkdir(parents=True); (self.r.clips / "1.5-a.mp4").write_bytes(b"x"); self.r.seen(["1.5-a"])
        run(self.r.clear()); self.assertEqual(self.request()["want"], "clear")
        self.assertEqual(list(self.r.clips.glob("*.mp4")), []); self.assertFalse(self.r.seen_file.exists())

    def test_not_now_is_remembered_and_starting_takes_it_back(self):
        self.r.decline(); self.assertTrue(run(self.r.offer())["declined"])
        run(self.r.start("SN1", 14, [])); self.assertFalse(run(self.r.offer())["declined"])

    def test_what_the_host_refused_is_said_in_the_hubs_words(self):
        h = json.loads(self.r.host_file.read_text()); h["asked"] = {"refused": "unwritable"}
        self.r.host_file.write_text(json.dumps(h))
        self.assertEqual(run(self.r.offer())["refused"], "The hub can’t write to that drive as it is.")

    def test_the_drive_unplugged_is_said_on_the_tab(self):
        self.r.host_file.write_text(json.dumps({"on": True, "mounted": False, "drive": {"serial": "SN1", "model": "SanDisk Extreme"}, "drives": []}))
        self.assertTrue(self.r.listing("today")["unplugged"])
        self.assertEqual(run(self.r.offer())["drive"]["model"], "SanDisk Extreme")

    def test_every_change_needs_the_passcode_but_not_now(self):
        from hub.lock import needs_code
        for m, p in (("POST", "/cameras/recording"), ("POST", "/cameras/recording/settings"), ("DELETE", "/cameras/recording"),
                     ("POST", "/cameras/recording/clear")):
            self.assertTrue(needs_code(m, p), p)
        self.assertFalse(needs_code("POST", "/cameras/recording/later"))
        self.assertFalse(needs_code("GET", "/cameras/recording"))


if __name__ == "__main__":
    unittest.main()
