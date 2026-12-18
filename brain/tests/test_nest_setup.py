# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Adding Nest on a computer (design/nest/, A with B's button): how far the six steps have got, and who may do them.

The counting is held against the engine's own Nest conversation, played by a fake. The door is held through the API:
a computer gets in for this job alone, with the passcode at home or a helper's link from anywhere, and the link
works once.
"""
import asyncio, time, unittest

from hub.nest_setup import NestSetup
from hub.phones import COOKIE
from tests.apptest import ApiTest

RELAY = {"x-hub-via": "relay"}


class FakeAdd:
    def __init__(self, steps):
        self.steps, self.submitted = list(steps), []

    async def start(self, handler): return self.steps.pop(0) if len(self.steps) > 1 else self.steps[0]
    async def step(self, flow_id): return self.steps[0]
    async def submit(self, flow_id, data):
        self.submitted.append(data); return self.steps.pop(0) if len(self.steps) > 1 else self.steps[0]


class FakeHA:
    def __init__(self, key=False, entry=None, devices=0):
        self.key, self.entry, self.devices = key, entry, devices

    async def send(self, type_, **kw):
        if type_ == "application_credentials/list": return [{"domain": "nest"}] if self.key else []
        if type_ == "config_entries/get": return [self.entry] if self.entry else []
        if type_ == "config/device_registry/list": return [{"config_entries": ["e1"]}] * self.devices
        return None


class FakeSettings:
    def __init__(self): self.data = {}
    def set(self, **kw): self.data.update(kw)


class Hub:
    def __init__(self, ha, add=None):
        self.ha, self.add, self.settings = ha, add or FakeAdd([]), FakeSettings()


def form(step_id, **fields):
    return {"type": "form", "flow_id": "f1", "step_id": step_id, "fields": [{"name": k, "default": v} for k, v in fields.items()], "description": ""}


def at(state): return state["at"], [s["state"] for s in state["steps"]]


class Counting(unittest.TestCase):
    def test_the_two_steps_the_house_cannot_see_are_taken_on_the_persons_word(self):
        n = NestSetup(Hub(FakeHA()))
        self.assertEqual(at(asyncio.run(n.state())), ("project", ["now", "later", "later", "later", "later", "later"]))
        asyncio.run(n.said("project"))
        self.assertEqual(at(asyncio.run(n.state())), ("services", ["said", "now", "later", "later", "later", "later"]))
        asyncio.run(n.said("services"))
        self.assertEqual(asyncio.run(n.state())["at"], "key")
        with self.assertRaises(ValueError): asyncio.run(n.said("key"))

    def test_with_the_key_in_the_engine_the_conversation_says_where_it_is(self):
        n = NestSetup(Hub(FakeHA(key=True), FakeAdd([form("device_project", project_id=None)])))
        st = asyncio.run(n.state())
        self.assertEqual(at(st), ("nest", ["said", "said", "seen", "now", "later", "later"]), "the first two stay the person's word")
        self.assertEqual(st["done"], 3)

    def test_a_helper_never_sees_the_households_sign_in(self):
        sign_in = {"type": "external", "flow_id": "f1", "step_id": "auth", "url": "https://accounts.google.com/o/oauth2?x"}
        n = NestSetup(Hub(FakeHA(key=True), FakeAdd([sign_in])))
        self.assertEqual(asyncio.run(n.state(helper=True))["flow"]["url"], None)
        self.assertEqual(asyncio.run(n.state())["flow"]["url"], sign_in["url"])
        self.assertEqual(asyncio.run(n.waiting())["flow_id"], "f1", "the household's turn is offered on the house's own screens")

    def test_the_house_answers_the_topic_and_the_subscription_itself(self):
        add = FakeAdd([form("pubsub_topic", topic_name="projects/sdm-prod/topics/enterprise-1"),
                       {"type": "form", "flow_id": "f1", "step_id": "pubsub_topic_confirm", "fields": [], "description": "Topic projects/sdm-prod/topics/enterprise-1"},
                       form("pubsub_subscription", subscription_name="create_new_subscription"),
                       {"type": "create_entry", "flow_id": "f1"}])
        st = asyncio.run(NestSetup(Hub(FakeHA(key=True), add)).state())
        self.assertEqual(add.submitted, [{"topic_name": "projects/sdm-prod/topics/enterprise-1"}, {}, {"subscription_name": "create_new_subscription"}])
        self.assertEqual(st["at"], "hear")

    def test_a_topic_the_house_made_waits_for_a_person_to_paste_it(self):
        confirm = {"type": "form", "flow_id": "f1", "step_id": "pubsub_topic_confirm", "fields": [], "description": "Topic projects/my-project/topics/home-assistant-x"}
        st = asyncio.run(NestSetup(Hub(FakeHA(key=True), FakeAdd([confirm]))).state())
        self.assertEqual((st["at"], st["flow"]["step_id"]), ("hear", "pubsub_topic_confirm"))

    def test_done_is_the_first_devices_heard(self):
        entry = {"entry_id": "e1", "domain": "nest"}
        self.assertEqual(asyncio.run(NestSetup(Hub(FakeHA(entry=entry))).state())["at"], "hear")
        done = asyncio.run(NestSetup(Hub(FakeHA(entry=entry, devices=2))).state())
        self.assertEqual((done["at"], done["done"], done["heard"]), (None, 6, 2))


class Links(unittest.TestCase):
    def test_a_link_works_once_and_for_a_day(self):
        n = NestSetup(Hub(FakeHA()))
        token, until = n.make_link()
        self.assertAlmostEqual(until - time.time(), 24 * 3600, delta=5)
        got = n.open(token)
        self.assertTrue(got and got[1]["helper"])
        self.assertIsNone(n.open(token), "spent")
        self.assertTrue(n.grant_for(got[0]))
        old, _ = n.make_link()
        n.hub.settings.data["nest_setup"]["link"]["until"] = time.time() - 1
        self.assertIsNone(n.open(old), "ran out")

    def test_stop_shuts_the_helper_out_and_leaves_the_household_in(self):
        n = NestSetup(Hub(FakeHA()))
        helper = n.open(n.make_link()[0])[0]
        home = n.open()[0]
        self.assertTrue(n.helping())
        n.stop_helping()
        self.assertIsNone(n.grant_for(helper))
        self.assertTrue(n.grant_for(home))
        self.assertIsNone(n.helping())


class Door(ApiTest):
    def setUp(self):
        super().setUp()
        self.code = self.lock_the_house("4821")

    def test_a_computer_gets_in_for_this_job_alone_with_the_passcode(self):
        self.assertEqual(self.client.get("/nest/setup").status_code, 401)
        self.assertEqual(self.client.post("/nest/setup/open", json={"code": "0000"}).status_code, 401)
        r = self.client.post("/nest/setup/open", json={"code": self.code})
        self.assertEqual((r.status_code, r.json()["helper"]), (200, False))
        self.assertEqual(self.client.get("/nest/setup").json()["at"], "project")
        self.assertEqual(self.client.post("/nest/setup/said", json={"step": "project"}).status_code, 200, "the grant stands in for the passcode")
        self.assertEqual(self.client.get("/home").status_code, 401, "and opens nothing else")
        self.assertEqual(self.client.post("/rooms", json={"name": "Study"}).status_code, 401)

    def test_the_passcode_opens_it_only_at_home(self):
        self.assertEqual(self.client.post("/nest/setup/open", json={"code": self.code}, headers=RELAY).status_code, 403)

    def test_a_helpers_link_works_from_anywhere_once(self):
        _, phone_token = self.hub.phones.with_code("Jordan's phone")
        self.client.cookies.set(COOKIE, phone_token)
        self.assertEqual(self.client.post("/nest/setup/helper").status_code, 401, "asking somebody to help needs the code")
        link = self.client.post("/nest/setup/helper", headers={"x-hub-code": self.code}).json()["url"].split("h=")[1]
        self.client.cookies.clear()

        r = self.client.post("/nest/setup/open", json={"link": link}, headers=RELAY)
        self.assertEqual((r.status_code, r.json()["helper"]), (200, True))
        self.assertEqual(self.client.get("/nest/setup", headers=RELAY).json()["helper"], True)
        self.assertEqual(self.client.post("/nest/setup/helper", headers=RELAY).status_code, 403, "a helper can't send the job on")
        self.assertEqual(self.client.get("/home", headers=RELAY).status_code, 403)
        self.client.cookies.clear()
        self.assertEqual(self.client.post("/nest/setup/open", json={"link": link}).status_code, 403, "spent")

    def test_stop_ends_a_helper_at_once(self):
        _, phone_token = self.hub.phones.with_code("Jordan's phone")
        self.client.cookies.set(COOKIE, phone_token)
        link = self.client.post("/nest/setup/helper", headers={"x-hub-code": self.code}).json()["url"].split("h=")[1]
        self.client.cookies.clear()
        self.client.post("/nest/setup/open", json={"link": link})
        self.assertEqual(self.client.get("/nest/setup").status_code, 200)
        nest = self.client.cookies.get("hub-nest")
        self.client.cookies.clear(); self.client.cookies.set(COOKIE, phone_token)
        self.assertEqual(self.client.delete("/nest/setup/helper", headers={"x-hub-code": self.code}).status_code, 200)
        self.client.cookies.clear(); self.client.cookies.set("hub-nest", nest)
        self.assertEqual(self.client.get("/nest/setup").status_code, 401)


if __name__ == "__main__":
    unittest.main()
