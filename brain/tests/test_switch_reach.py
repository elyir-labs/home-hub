# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Which wall switches are reaching the hub, without a switch or a bridge (design/switch-reach/, B).

What these hold: a switch is only ever called reaching on the bridge's own word about it, silence is
said with since when, and a hub that cannot know says so instead of drawing either answer."""
import asyncio, json, unittest

from hub import switch_links, wallswitch as ws_mod
from hub.switch_reach import HOLD, SILENT, SwitchReach
from tests.test_wallswitch import NET, Setting


class Reaching(Setting):
    def setUp(self):
        super().setUp()
        self.t = 1_000_000.0
        self.b.pucks["c8ebba"]["caps"] = "mesh setup reach"
        self.reach = SwitchReach(self.hub, self.b, self.ws, now=lambda: self.t)
        self.hub.switch_reach = self.reach
        self.hub.tz = None
        self.reach.can()
        for addr, room in (("0020", "hall"), ("0021", "hall"), ("0022", "unassigned")):
            self.a_light(addr, room)
            self.ws.remember(addr, finished=True)

    def says(self, addr, body, retain=False):
        self.b._on_mqtt({"topic": f"mesh/{NET}/{addr}/reach", "payload": json.dumps(body), "retain": retain})

    def status(self): return asyncio.run(self.reach.status())

    def of(self, addr): return next(s for s in self.status()["switches"] if s["switch"] == addr)

    def test_a_switch_is_reaching_only_on_the_bridges_word_about_it(self):
        self.b._on_mqtt({"topic": f"mesh/{NET}/0020/state", "payload": "ON"})
        self.assertEqual(self.of("0020")["state"], "unknown")
        self.says("0020", {"hops": 1})
        self.assertEqual((self.of("0020")["state"], self.of("0020")["step"]), ("ok", 1))

    def test_what_the_broker_kept_from_before_is_not_hearing_it(self):
        self.says("0020", {"hops": 1}, retain=True)
        self.assertEqual(self.of("0020")["state"], "unknown")

    def test_silence_is_said_with_since_when(self):
        self.says("0020", {"hops": 2})
        self.t += SILENT + 1
        s = self.of("0020")
        self.assertEqual((s["state"], s["step"]), ("none", None))
        self.assertIn("isn’t reaching the hub", s["card"]["title"])
        self.assertTrue(s["card"]["text"][0].startswith("No answer since "))

    def test_a_hub_that_cannot_know_yet_says_neither(self):
        self.assertEqual(self.of("0021")["state"], "unknown")
        self.t += SILENT + 1
        self.assertEqual(self.of("0021")["state"], "none")

    def test_a_bridge_on_older_software_is_said_once_and_no_switch_is_judged(self):
        self.b.pucks["c8ebba"]["caps"] = "mesh setup"
        out = self.status()
        self.assertFalse(out["can"])
        self.assertIn("newer software", out["say"])
        self.assertEqual({s["state"] for s in out["switches"]}, {"unknown"})
        with self.assertRaises(ValueError): asyncio.run(self.reach.check())

    def test_the_sentence_counts_the_ones_getting_through(self):
        for a in ("0020", "0021", "0022"): self.says(a, {"hops": 1})
        self.assertEqual(self.status()["say"], "All 3 switches are reaching the hub.")
        self.t += SILENT + 1
        self.says("0020", {"hops": 0}); self.says("0021", {"hops": 1})
        out = self.status()
        self.assertEqual((out["say"], out["tone"]), ("2 of 3 switches are reaching the hub.", "look"))

    def test_nearest_first_and_a_switch_is_named_by_its_room_and_light(self):
        self.says("0020", {"hops": 2}); self.says("0021", {"hops": 0}); self.says("0022", {"hops": 1})
        out = self.status()["switches"]
        self.assertEqual([s["switch"] for s in out], ["0021", "0022", "0020"])
        self.assertEqual(out[2]["card"]["title"], "Hallway · Switch 0020")
        self.assertEqual(out[2]["card"]["rows"][1], ["Reaches the hub", "through two other switches"])

    def test_a_check_asks_the_bridge_and_fills_in_as_each_answers(self):
        async def go():
            def puck(payload):
                self.says("0020", {"hops": 0, "tries": 1})
                self.says("0021", {"hops": 2, "tries": 3})
                return ("configured", {"op": "check", "addr": "0000", "ok": True})
            self.hub.ha.answers["check"] = puck
            first = await self.reach.check()
            self.assertTrue(first["checking"])
            self.assertEqual({s["state"] for s in first["switches"]}, {"waiting"})
            await self.reach._task
            return await self.reach.status()
        out = asyncio.run(go())
        self.assertEqual(self.hub.ha.published[-1], ("mesh/bridge/c8ebba/config", "check 0000"))
        self.assertFalse(out["checking"])
        by = {s["switch"]: s for s in out["switches"]}
        self.assertEqual([by[a]["state"] for a in ("0020", "0021", "0022")], ["ok", "slow", "none"])
        self.assertEqual(by["0021"]["card"]["rows"][0], ["Last answered", "just now, on the third try"])
        self.assertEqual(out["checked"], "just now")

    def test_one_switch_can_be_asked_on_its_own(self):
        async def go():
            self.hub.ha.answers["check"] = lambda p: (self.says("0021", {"tries": 0}),
                                                      ("configured", {"op": "check", "addr": "0021", "ok": True}))[1]
            await self.reach.check("0021")
            await self.reach._task
        self.says("0021", {"hops": 1})
        asyncio.run(go())
        self.assertEqual(self.hub.ha.published[-1][1], "check 0021")
        self.assertEqual(self.of("0021")["state"], "none")
        with self.assertRaises(ValueError): asyncio.run(self.reach.check("0999"))

    def test_a_check_the_bridge_never_finished_says_so_and_judges_nothing(self):
        async def go():
            await self.reach.check()
            await self.reach._task
        ws_mod.CONFIG_WAIT = 0.1
        self.says("0020", {"hops": 1})
        asyncio.run(go())
        out = self.status()
        self.assertIn("stopped answering", out["say"])
        self.assertEqual(self.of("0020")["state"], "ok")

    def test_a_switch_is_held_at_the_nearest_it_has_been_lately(self):
        self.says("0020", {"hops": 1}); self.t += 60
        self.says("0020", {"hops": 2}); self.t += 60
        self.assertEqual(self.of("0020")["step"], 1)
        self.t += HOLD
        self.says("0020", {"hops": 2})
        self.assertEqual(self.of("0020")["step"], 2)

    def test_an_address_a_switch_had_before_it_was_added_again_is_left_out(self):
        self.ws.remember("0020", uuid="aa", since=100.0)
        self.ws.remember("0030", uuid="aa", since=200.0, finished=True)
        self.ws.remember("0031", uuid="bb", since=300.0, finished=True)
        got = [s["switch"] for s in self.status()["switches"]]
        self.assertNotIn("0020", got)
        self.assertTrue({"0030", "0031"} <= set(got))

    def test_a_switch_that_joined_and_was_never_finished_is_not_called_unreachable(self):
        self.ws.remember("0040", uuid="cc", since=400.0)
        for a in ("0020", "0021", "0022"): self.says(a, {"hops": 1})
        self.t += SILENT + 1
        for a in ("0020", "0021", "0022"): self.says(a, {"hops": 1})
        out = self.status()
        s = next(x for x in out["switches"] if x["switch"] == "0040")
        self.assertEqual((s["state"], s["step"]), ("unset", None))
        self.assertIn("isn’t set up yet", s["card"]["title"])
        self.assertEqual(out["say"], "All 3 switches are reaching the hub. 1 more isn’t set up yet.")

        async def go():
            self.hub.ha.answers["check"] = ("configured", {"op": "check", "addr": "0000", "ok": True})
            first = await self.reach.check()
            await self.reach._task
            return first
        first = asyncio.run(go())
        self.assertEqual(next(x for x in first["switches"] if x["switch"] == "0040")["state"], "unset")

    def hears(self, addr, who):
        self.b._on_mqtt({"topic": f"mesh/{NET}/{addr}/hears", "payload": json.dumps(who)})

    def test_a_way_to_the_hub_is_the_shortest_through_the_switches_that_hear_each_other(self):
        self.says("0020", {"hops": 0}); self.says("0021", {"hops": 1}); self.says("0022", {"hops": 2})
        self.hears("0021", ["0020"]); self.hears("0022", ["0021"])
        far = self.of("0022")
        self.assertEqual((far["hears"], far["way"]), (["0021"], ["0021", "0020"]))
        self.assertEqual(far["card"]["rows"][-2:], [["Hears directly", "Hallway · Switch 0021, and no other switch"],
                                                    ["A way to the hub", "Hallway · Switch 0021, then Hallway · Switch 0020, then the bridge"]])
        self.assertIn("Everything from this switch goes through Hallway · Switch 0021.", far["card"]["after"])
        # hearing goes both ways: the middle one never said it hears 0022, and is drawn hearing it
        mid = self.of("0021")
        self.assertEqual((mid["hears"], mid["way"]), (["0020", "0022"], ["0020"]))
        self.assertNotIn("after", mid["card"])
        self.assertEqual(self.of("0020")["way"], [])

    def test_a_ring_is_counted_along_the_lines_once_they_are_known(self):
        # the bridge's own count put 0022 two rings out; it sits beside the switch the bridge talks to
        self.says("0020", {"hops": 0}); self.says("0021", {"hops": 1}); self.says("0022", {"hops": 2})
        self.assertEqual(self.of("0022")["step"], 2)
        self.hears("0022", ["0020"])
        s = self.of("0022")
        self.assertEqual((s["step"], s["way"]), (1, ["0020"]))
        self.assertIn(["Reaches the hub", "through one other switch"], s["card"]["rows"])
        self.assertEqual((self.of("0020")["step"], self.of("0021")["step"]), (0, 1))

    def test_the_rings_follow_the_bridge_when_it_moves_to_another_switch(self):
        self.says("0020", {"hops": 0}); self.says("0021", {"hops": 1}); self.says("0022", {"hops": 2})
        self.hears("0021", ["0020"]); self.hears("0022", ["0021"])
        self.assertEqual([self.of(a)["step"] for a in ("0020", "0021", "0022")], [0, 1, 2])
        self.t += 60
        self.says("0022", {"hops": 0}); self.says("0021", {"hops": 1}); self.says("0020", {"hops": 2})
        self.assertEqual([self.of(a)["step"] for a in ("0020", "0021", "0022")], [2, 1, 0])

    def test_with_no_word_on_who_hears_whom_the_card_says_nothing_about_it(self):
        self.says("0020", {"hops": 0}); self.says("0021", {"hops": 1})
        s = self.of("0021")
        self.assertEqual((s["hears"], s["way"]), ([], []))
        self.assertEqual([k for k, _ in s["card"]["rows"]], ["Last answered", "Reaches the hub"])

    def a_house(self, near, silent=()):
        """Three switches that answer the survey as a real bridge would. `near` is who hears whom."""
        self.b.pucks["c8ebba"]["caps"] = "mesh setup reach links"
        for a in ("0020", "0021", "0022"):
            self.ws.remember(a, devkey=a * 8, finished=True)
            self.says(a, {"hops": 1})
        said = {"caller": None, "listening": {}}

        def puck(verb):
            def answer(cmd):
                _, a, _key, *rest = cmd.split()
                if a in silent: return ("configured", {"op": verb, "addr": a, "ok": False, "step": verb, "why": "the switch stopped answering"})
                body = {"op": verb, "addr": a, "ok": True}
                if verb == "call": said["caller"] = a if rest[0] != "0" else None
                if verb == "listen": said["listening"][a] = rest[0]
                if verb == "heard":
                    src = said["listening"].get(a, "0000")
                    body.update({"from": src, "count": 2 if src in near.get(a, ()) and said["caller"] == src else 0, "min": 1, "max": 1, "left": 5})
                return ("configured", body)
            return answer
        for verb in ("call", "listen", "heard"): self.hub.ha.answers[verb] = puck(verb)

    def survey(self):
        async def go():
            await self.reach.links()
            await self.reach._task
        switch_links.CALLS_TAKE = 0
        asyncio.run(go())
        return [p for _, p in self.hub.ha.published]

    def test_asking_who_hears_whom_draws_the_lines_and_tells_every_switch_to_stop(self):
        self.a_house({"0021": ["0020", "0022"], "0022": ["0021"], "0020": ["0021"]})
        sent = self.survey()
        self.assertEqual((self.of("0020")["hears"], self.of("0021")["hears"], self.of("0022")["hears"]),
                         (["0021"], ["0020", "0022"], ["0021"]))
        for a in ("0020", "0021", "0022"):
            self.assertIn(f"call {a} {a * 8} 3", sent)
            self.assertIn(f"call {a} {a * 8} 0", sent)
            self.assertEqual(sent[-3:].count(f"listen {a} {a * 8} 0000"), 1)
        self.assertIsNone(self.status()["linking"])
        self.assertEqual(self.status()["links"], {"found": "Which switches hear each other was found just now."})
        self.assertEqual(self.reach.linked["measured"], ["0020", "0021", "0022"])

    def test_a_switch_that_stops_answering_is_left_out_and_nothing_is_said_about_it(self):
        self.a_house({"0020": ["0021"], "0021": ["0020"]}, silent=("0022",))
        self.reach.seen["0022"]["hears"] = ["0021"]
        sent = self.survey()
        self.assertEqual(self.reach.linked["left_out"], ["0022"])
        self.assertEqual(self.reach.seen["0022"]["hears"], ["0021"])
        self.assertEqual(sum(p.startswith("listen 0022") for p in sent), 2)
        self.assertEqual(self.of("0020")["hears"], ["0021"])

    def test_the_sheet_offers_it_once_and_says_what_it_takes(self):
        self.assertIsNone(self.status()["links"])            # a bridge that cannot is offered nothing
        self.a_house({})
        offer = self.status()["links"]["offer"]
        self.assertEqual((offer["title"], offer["button"]), ("See what each switch talks through", "Find out"))
        self.assertIn("It takes about two minutes for 3 switches. No light changes", offer["text"][1])
        self.reach.linking = {"round": 1, "of": 3}
        out = self.status()
        self.assertEqual(out["say"], "Asking each switch in turn. 1 of 3 done.")
        self.assertEqual(out["links"]["running"]["part"], 0.33)
        self.assertTrue(out["links"]["running"]["text"].startswith("About a minute left."))
        before = len(self.hub.ha.published)
        asyncio.run(self.reach.check())                      # a check waits; it would spoil the round
        self.assertEqual(len(self.hub.ha.published), before)

    def test_it_takes_a_bridge_that_can_and_two_switches_that_answer(self):
        with self.assertRaises(ValueError): asyncio.run(self.reach.links())
        self.b.pucks["c8ebba"]["caps"] = "mesh setup reach links"
        self.ws.remember("0020", devkey="00" * 16, finished=True)
        self.says("0020", {"hops": 0})
        with self.assertRaises(ValueError): asyncio.run(self.reach.links())

    # ---- taking out a switch that is gone (design/switch-remove/, B with A's button) ----
    def gone(self):
        """0020 reaches; 0021 answered once and stopped; 0022 has never answered a check."""
        self.says("0021", {"hops": 1}); self.t += SILENT + 1
        self.says("0020", {"hops": 0})
        self.says("0022", {"tries": 0})

    def test_the_ones_not_answering_are_listed_with_since_when(self):
        self.gone()
        g = self.status()["gone"]
        self.assertEqual(g["title"], "2 switches aren’t reaching the hub")
        self.assertEqual([(r["switch"], r["since"][:15]) for r in g["rows"]], [("0021", "No answer since"), ("0022", "Has never answe")])
        self.assertIsNone(g["all"])       # one never answered: it is removed by name, not by a button for several
        self.assertEqual(self.of("0022")["card"]["remove"]["button"], "Remove it from the house")
        self.assertNotIn("remove", self.of("0020")["card"])

    def test_one_button_takes_out_only_the_ones_that_never_answered_a_check(self):
        self.a_light("0023"); self.ws.remember("0023", finished=True)
        self.gone(); self.says("0023", {"tries": 0})
        g = self.status()["gone"]
        self.assertEqual(g["all"], {"button": "Remove the 2 that never answered", "switches": ["0022", "0023"]})
        out = asyncio.run(self.reach.remove(g["all"]["switches"]))
        self.assertEqual([s["switch"] for s in out["switches"]], ["0020", "0021"])
        self.assertEqual(out["say"], "1 of 2 switches are reaching the hub.")
        self.assertEqual(out["gone"]["title"], "1 switch isn’t reaching the hub")
        self.assertIn((f"mesh/{NET}/0022/forget", "1"), self.hub.ha.published)
        self.assertTrue(self.ws.get("0022")["removed"])

    def test_a_switch_that_is_reaching_the_hub_is_not_removed_here(self):
        self.gone()
        with self.assertRaises(ValueError): asyncio.run(self.reach.remove(["0020"]))
        with self.assertRaises(ValueError): asyncio.run(self.reach.remove(["0099"]))

    def test_putting_one_back_brings_it_onto_the_sheet_again(self):
        self.gone()
        asyncio.run(self.reach.remove(["0022"]))
        out = asyncio.run(self.reach.restore(["0022"]))
        self.assertIn("0022", [s["switch"] for s in out["switches"]])
        self.assertEqual(self.hub.ha.published[-1], (f"mesh/{NET}/0022/forget", ""))
        self.assertIsNone(self.ws.get("0022")["removed"])

    def test_what_was_heard_is_kept_across_a_restart(self):
        self.says("0020", {"hops": 1, "tries": 1})
        again = SwitchReach(self.hub, self.b, self.ws, now=lambda: self.t)
        self.assertEqual(again.seen["0020"]["hops"], 1)


if __name__ == "__main__":
    unittest.main()
