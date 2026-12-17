# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Run from brain/: .venv/bin/python -m unittest -v tests.test_recording"""
import json, tempfile, unittest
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
        self.assertEqual(said(["person"], "Front door"), "Somebody at the front door")
        self.assertEqual(said(["car", "person"], "Driveway"), "Somebody and a car in the driveway")
        self.assertEqual(said(["person", "car", "dog"], ""), "Somebody, a car and a dog")


class Moments(unittest.TestCase):
    def test_overlapping_sightings_on_one_camera_are_one_moment(self):
        evs = [ev("a", "front_door", "person", at(12, 42), at(12, 42) + 20),
               ev("b", "front_door", "car", at(12, 42) + 25, at(12, 43)),
               ev("c", "drive", "dog", at(9), at(9) + 8)]
        m = moments(evs, CAMS, ROOMS, {}, set(), NOW, TZ)
        self.assertEqual([x["what"] for x in m], ["Somebody and a car at the front door", "A dog in the driveway"])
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
        self.assertEqual(line["text"], "The cameras saw something 8 times, last at 12:42 pm.")
        self.assertEqual(line["acts"], [{"do": "See them", "act": "cameras", "to": "today"}])
        self.assertEqual(seen_line([{"at": at(20, d=16)}], 1, NOW, TZ)["text"], "The camera saw something once, yesterday.")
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
            self.assertEqual(r.listing("today"), {"on": False, "day": "today", "moments": [], "cameras": []})
            self.assertIsNone(r.line(0))

    def test_seen_is_remembered(self):
        with tempfile.TemporaryDirectory() as d:
            r = Recording(SimpleNamespace(), Path(d) / "frigate")
            r.seen(["1.5-a"])
            self.assertIn("1.5-a", r._seen())


if __name__ == "__main__":
    unittest.main()
