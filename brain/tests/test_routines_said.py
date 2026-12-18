# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Routines made by saying them (design/routines/, all three together): the time read out of a sentence, the
routine it becomes, and the engine keeping its promises -- a bedtime of the house's own, an end that undoes only
what its start did, and a routine for one day only.
Run from brain/: .venv/bin/python -m unittest -v tests.test_routines_said"""
import asyncio, json, tempfile, time, unittest
from datetime import datetime, timedelta
from pathlib import Path
from hub import rules, when
from hub.model import Device
from tests.test_commands import Hub
from tests.test_rules import FakeHub, TZ, use

NOW = datetime(2026, 12, 18, 14, 14, tzinfo=TZ)


class ReadingWhen(unittest.TestCase):
    def read(self, s): return when.read(s, NOW)

    def test_a_sentence_without_a_time_is_left_alone(self):
        for s in ("kitchen lights off", "is anything on?", "heat at 21", "set the thermostat to 72", "rain in the bedroom for an hour",
                  "dim the lamp to 30%", "good night"):
            self.assertIsNone(self.read(s), s)

    def test_on_at_a_time_and_off_at_bedtime_is_one_routine(self):
        w = self.read("christmas tree on at 6 and off at bedtime")
        self.assertEqual((w.start, w.end, w.end_word, w.rest), ({"time": "18:00"}, {"bedtime": True}, "off", "christmas tree on"))

    def test_the_ways_of_saying_when_it_ends(self):
        self.assertEqual(self.read("porch light on from sunset to bedtime").end, {"bedtime": True})
        self.assertEqual(self.read("porch light on at sunset until 11").end, {"time": "23:00"})
        self.assertEqual(self.read("coffee maker on at 6:30 am every weekday for an hour").end, {"for": 3600})

    def test_an_hour_with_no_am_or_pm_is_guessed_and_shown(self):
        self.assertEqual(self.read("tree on at 6").start, {"time": "18:00"})
        self.assertEqual(self.read("coffee on at 7").start, {"time": "07:00"})
        self.assertEqual(self.read("movie in the living room at 8").start, {"time": "20:00"})
        self.assertEqual(self.read("christmas tree on at six thirty pm").start, {"time": "18:30"})

    def test_days_once_and_conditions(self):
        self.assertEqual(self.read("porch light on 30 minutes before sunset on weekdays").days, ["mon", "tue", "wed", "thu", "fri"])
        self.assertEqual(self.read("porch light on at sunset and off at sunrise on weekends").days, ["sat", "sun"])
        w = self.read("tree on tonight at 7")
        self.assertEqual((w.start, w.once), ({"time": "19:00"}, "2026-12-18"))
        w = self.read("kitchen lights off in 10 minutes")
        self.assertEqual((w.start, w.once), ({"time": "14:24"}, "2026-12-18"))
        w = self.read("hallway lights on when someone comes home if it is dark")
        self.assertEqual((w.start, w.conditions), ({"presence": "somebody"}, [["sun", "below", 0]]))

    def test_a_time_it_cannot_read_is_refused_not_dropped(self):
        with self.assertRaises(when.NotWhen): self.read("tree off until bedtime")


class SayingARoutine(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.hub = Hub()
        tree = Device("switch.tree", "Christmas tree", "den", "switch", "off")
        self.hub.home.rooms["den"].devices.append(tree); self.hub.home.devices[tree.id] = tree
        use(self.hub)

    async def say(self, s): return await self.hub.commands.say(s)

    async def test_a_time_makes_a_routine_and_nothing_happens_now(self):
        out = await self.say("turn the christmas tree on at 6pm")
        self.assertEqual(out["kind"], "routine")
        self.assertEqual(self.hub.acts, [])
        r = out["routine"]
        self.assertEqual((r["name"], r["room"], r["when"], r["then"]), ("Christmas tree", "den", {"time": "18:00"}, {"device": "switch.tree", "action": "on"}))
        self.assertTrue(self.hub.log.of("said")[-1]["detail"]["understood"])

    async def test_on_then_off_at_bedtime(self):
        r = (await self.say("christmas tree on at 6 and off at bedtime, every day"))["routine"]
        self.assertEqual((r["until"], r["after"]), ({"bedtime": True}, {"device": "switch.tree", "action": "off"}))
        self.assertEqual(rules.validate({"rules": [r]}, set(self.hub.home.rooms))[1], [])

    async def test_scenes_locks_and_the_whole_house(self):
        r = (await self.say("lock the doors at 11pm every night"))["routine"]
        self.assertEqual([t["action"] for t in r["then"]], ["lock", "lock"])
        r = (await self.say("everything off when everyone leaves"))["routine"]
        self.assertEqual((r["when"], r["then"], r["room"]), ({"presence": "nobody"}, {"intent": "away"}, "home"))
        r = (await self.say("movie in the den at 8"))["routine"]
        self.assertEqual((r["when"], r["then"], r["room"], r["name"]), ({"time": "20:00"}, {"intent": "movie"}, "den", "Movie in the Den"))
        self.assertEqual(self.hub.intents, [])

    async def test_a_door_left_open_sends_a_note(self):
        r = (await self.say("tell me when the garage door is left open for 10 minutes"))["routine"]
        self.assertEqual(r["when"], {"device": "cover.garage_door", "state": "open", "for": 600})
        self.assertEqual(r["then"], {"notify": "Garage door has been open for 10 minutes."})

    async def test_a_time_it_cannot_read_never_runs_the_rest(self):
        from hub.commands import NotUnderstood
        with self.assertRaises(NotUnderstood): await self.say("christmas tree off until bedtime")
        self.assertEqual(self.hub.acts, [])

    async def test_a_timed_sentence_with_no_thing_says_so(self):
        from hub.commands import NotUnderstood
        with self.assertRaises(NotUnderstood): await self.say("the moon on at 6pm")
        self.assertEqual(self.hub.acts, [])


class KeepingItsPromises(unittest.IsolatedAsyncioTestCase):
    async def settle(self):
        for _ in range(3): await asyncio.sleep(0)

    def tick_through(self, hub, t, seconds=2):
        for s in range(seconds):
            hub.engine.now = lambda at=t + timedelta(seconds=s): at
            hub.engine.tick(t + timedelta(seconds=s))

    def routine(self, **kw):
        return {"id": "tree", "room": "hall", "when": {"time": "18:00"}, "then": {"device": "light.hall", "action": "on"},
                "until": {"bedtime": True}, "after": {"device": "light.hall", "action": "off"}, **kw}

    async def test_bedtime_is_the_house_s_and_a_routine_follows_it(self):
        hub = FakeHub()
        use(hub, {"id": "bed", "room": "hall", "when": {"bedtime": True}, "then": {"device": "light.hall", "action": "off"}})
        self.assertEqual(hub.engine.bedtime_info(), {"at": "22:30", "set": False})
        hub.engine.set_bedtime("23:15")
        self.tick_through(hub, datetime(2026, 12, 18, 22, 30, tzinfo=TZ)); await self.settle()
        self.assertEqual(hub.ha.calls, [])
        self.tick_through(hub, datetime(2026, 12, 18, 23, 14, 59, tzinfo=TZ)); await self.settle()
        self.assertEqual(hub.ha.calls, [("light", "turn_off", "light.hall", {})])

    async def test_on_at_six_and_off_at_bedtime(self):
        hub = FakeHub(); hub.engine._born = 0
        use(hub, self.routine())
        self.tick_through(hub, datetime(2026, 12, 18, 17, 59, 59, tzinfo=TZ)); await self.settle()
        self.tick_through(hub, datetime(2026, 12, 18, 22, 29, 59, tzinfo=TZ)); await self.settle()
        self.assertEqual([c[1] for c in hub.ha.calls], ["turn_on", "turn_off"])

    async def test_an_end_undoes_only_what_its_start_did(self):
        """A weekday routine whose start did not run on Saturday does not switch off at bedtime what somebody
        switched on by hand."""
        hub = FakeHub(); hub.engine._born = 0
        use(hub, self.routine(**{"if": [["weekday", "in", ["mon", "tue", "wed", "thu", "fri"]]]}))
        self.tick_through(hub, datetime(2026, 12, 19, 17, 59, 59, tzinfo=TZ)); await self.settle()    # a Saturday
        self.tick_through(hub, datetime(2026, 12, 19, 22, 29, 59, tzinfo=TZ)); await self.settle()
        self.assertEqual(hub.ha.calls, [])

    async def test_an_end_the_hub_was_not_up_to_see_begin_is_kept(self):
        hub = FakeHub(); hub.engine._born = datetime(2026, 12, 18, 20, 0, tzinfo=TZ).timestamp()
        use(hub, self.routine())
        self.tick_through(hub, datetime(2026, 12, 18, 22, 29, 59, tzinfo=TZ)); await self.settle()
        self.assertEqual(hub.ha.calls, [("light", "turn_off", "light.hall", {})])

    async def test_for_an_hour_after_something_happens(self):
        hub = FakeHub()
        use(hub, {"id": "walk", "room": "hall", "when": {"motion": "on"}, "then": {"device": "light.hall", "action": "on"},
                  "until": {"for": 60}, "after": {"device": "light.hall", "action": "off"}})
        start = datetime(2026, 12, 18, 21, 0, tzinfo=TZ)
        self.tick_through(hub, start - timedelta(seconds=2))
        hub.motion.state = "on"; hub.engine.on_state(hub.motion, "off"); await self.settle()
        self.tick_through(hub, start + timedelta(seconds=59)); await self.settle()
        self.assertEqual([c[1] for c in hub.ha.calls], ["turn_on", "turn_off"])

    async def test_a_routine_for_one_day_runs_only_that_day(self):
        hub = FakeHub()
        use(hub, {"id": "once", "room": "hall", "when": {"time": "19:00"}, "then": {"device": "light.hall", "action": "on"}, "once": "2026-12-19"})
        self.tick_through(hub, datetime(2026, 12, 18, 18, 59, 59, tzinfo=TZ)); await self.settle()
        self.assertEqual(hub.ha.calls, [])
        self.tick_through(hub, datetime(2026, 12, 19, 18, 59, 59, tzinfo=TZ)); await self.settle()
        self.assertEqual(len(hub.ha.calls), 1)

    def test_until_and_once_are_checked(self):
        ok = self.routine()
        self.assertEqual(rules.validate({"rules": [ok]}, {"hall"})[1], [])
        for bad in ({**ok, "after": None}, {**ok, "until": {"bedtime": True, "time": "22:00"}}, {**ok, "until": {"for": 0}},
                    {k: v for k, v in ok.items() if k != "until"}, {**ok, "once": "tomorrow"}, {**ok, "when": {"bedtime": "yes"}}):
            self.assertEqual(len(rules.validate({"rules": [bad]}, {"hall"})[1]), 1, bad)


class OneRoutineAtATime(unittest.TestCase):
    """What the card keeps, changes and takes away, in the hub's own file."""
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.was = rules.RULES_PATH
        rules.RULES_PATH = Path(self.dir.name) / "rules.json"
        rules.RULES_PATH.write_text(json.dumps({"rules": []}))
        self.hub = FakeHub()

    def tearDown(self):
        rules.RULES_PATH = self.was
        self.dir.cleanup()

    def test_add_change_remove(self):
        e = self.hub.engine
        r = e.add({"id": "christmas-tree", "name": "Christmas tree", "room": "hall", "when": {"time": "18:00"},
                   "then": {"device": "light.hall", "action": "on"}, "by": "said", "said": "tree on at 6"})
        again = e.add({**r, "id": "christmas-tree"})
        self.assertEqual((r["id"], again["id"]), ("christmas-tree", "christmas-tree-2"))
        changed = e.replace("christmas-tree", {"name": "Christmas tree", "room": "hall", "when": {"sun": "set"}, "then": {"device": "light.hall", "action": "on"}})
        self.assertEqual((changed["when"], changed["said"]), ({"sun": "set"}, "tree on at 6"))
        e.remove("christmas-tree-2")
        self.assertEqual([x["id"] for x in json.loads(rules.RULES_PATH.read_text())["rules"]], ["christmas-tree"])
        with self.assertRaises(ValueError): e.add({"id": "x", "room": "nowhere", "when": {"time": "18:00"}, "then": {"intent": "occupied"}})

    def test_a_day_that_is_over_is_cleared_away(self):
        e = self.hub.engine
        e.add({"id": "once", "room": "hall", "when": {"time": "19:00"}, "then": {"device": "light.hall", "action": "on"}, "once": "2026-12-10"})
        e.add({"id": "always", "room": "hall", "when": {"time": "19:00"}, "then": {"device": "light.hall", "action": "on"}})
        e._tidy(NOW)
        self.assertEqual([x["id"] for x in json.loads(rules.RULES_PATH.read_text())["rules"]], ["always"])


if __name__ == "__main__":
    unittest.main()
