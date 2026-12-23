# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The command grammar: plain words become the same moves a tap makes, with no model in the way.
Run from brain/: .venv/bin/python -m unittest -v"""
import unittest
from hub.commands import Commands, NotUnderstood, find_room
from hub.model import Device, Room
from tests.test_rules import FakeHub


class Catalog:
    def __init__(self): self.sessions = {}
    def catalog(self): return [{"id": "white", "name": "White noise", "ready": True}, {"id": "rain", "name": "Rain", "ready": True}, {"id": "rain-with-thunder", "name": "Rain with thunder", "ready": True}]
    def path(self, sid): return sid if sid in ("white", "rain", "rain-with-thunder") else None


class Assistant:
    def __init__(self, configured=False): self.configured, self.asked = configured, []
    def status(self): return {"configured": self.configured}
    async def draft(self, said): self.asked.append(("draft", said)); return {"kind": "action", "device": "light.hall", "device_name": "Hall light", "action": "on", "data": {}, "name": "Hall light on"}
    async def explain(self, room_id, q): self.asked.append(("explain", room_id, q)); return {"question": q, "answer": "Because the evening routine ran."}


class Hub(FakeHub):
    def __init__(self):
        super().__init__()
        self.home.rooms["kitchen"] = Room("kitchen", "Kitchen"); self.home.rooms["garage"] = Room("garage", "Garage"); self.home.rooms["kids"] = Room("kids", "Kids' room")
        self.home.rooms["unassigned"] = Room("unassigned", "New devices")
        add = lambda r, d: (self.home.rooms[r].devices.append(d), self.home.devices.__setitem__(d.id, d))
        add("kitchen", Device("light.kitchen_ceiling", "Kitchen ceiling", "kitchen", "light", "on", {"brightness": 200}))
        add("kitchen", Device("light.kitchen_counter", "Kitchen counter", "kitchen", "light", "off"))
        add("kitchen", Device("sensor.kitchen_temp", "Kitchen temperature", "kitchen", "sensor.temperature", "71.6"))
        add("kitchen", Device("media_player.kitchen_speaker", "Kitchen speaker", "kitchen", "media", "idle", {"volume_level": 0.3}))
        add("den", Device("media_player.den_tv", "Den TV", "den", "media", "playing"))
        add("den", Device("media_player.den_speaker", "Den speaker", "den", "media", "idle"))
        add("den", Device("climate.den", "Den thermostat", "den", "climate", "heat", {"temperature": 70, "current_temperature": 68, "hvac_modes": ["heat", "cool", "off"]}))
        add("hall", Device("lock.front_door", "Front door", "hall", "lock", "locked"))
        add("garage", Device("cover.garage_door", "Garage door", "garage", "cover", "closed"))
        add("garage", Device("lock.side_door", "Side door", "garage", "lock", "unlocked"))
        add("unassigned", Device("light.new_bulb", "Kasa KL125 Bulb", "unassigned", "light", "off"))
        self.sounds, self.assistant, self.weather = Catalog(), Assistant(), {"temperature": 61.2, "unit": "°F", "condition": "partlycloudy"}
        self.acts, self.intents = [], []
        self.commands = Commands(self)
    async def act(self, dev, action, data=None, source="user", said=None):
        if dev.id == "lock.side_door" and action == "unlock": raise RuntimeError("jammed")
        self.acts.append((dev.id, action, dict(data or {})))
    async def set_intent(self, room, state, source="user", detail=None, depth=0):
        room.intent = state.value; self.intents.append((room.id, state.value, source, detail))
    async def set_home_intent(self, state, source="user", detail=None, depth=0):
        self.home.intent = state.value; self.intents.append(("home", state.value, source, detail))


class Say(unittest.IsolatedAsyncioTestCase):
    def setUp(self): self.hub = Hub()

    async def say(self, text, room=None): return await self.hub.commands.say(text, room)

    def home_with_outdoor_lights(self):
        """Two rooms whose names collide the way a real house's do: a Bathroom whose light is not
        called "light" at all, and a Backyard whose light is."""
        add = lambda r, d: (self.hub.home.rooms[r].devices.append(d), self.hub.home.devices.__setitem__(d.id, d))
        for rid, name in (("bathroom", "Bathroom"), ("backyard", "Backyard")):
            self.hub.home.rooms[rid] = Room(rid, name)
        add("bathroom", Device("light.bathroom_dimmer", "Dimmer", "bathroom", "light", "on"))
        add("backyard", Device("light.backyard", "Backyard Light", "backyard", "light", "on"))
        self.hub.acts.clear()

    async def test_room_and_kind(self):
        out = await self.say("Please turn the kitchen lights off")
        self.assertEqual(out["kind"], "done"); self.assertEqual(out["text"], "Kitchen lights off.")
        self.assertEqual(sorted(a[0] for a in self.hub.acts), ["light.kitchen_ceiling", "light.kitchen_counter"])
        self.assertTrue(all(a[1] == "off" for a in self.hub.acts))
        self.assertEqual(self.hub.log.of("said")[-1]["new"], "Please turn the kitchen lights off")
        self.assertTrue(self.hub.log.of("said")[-1]["detail"]["understood"])

    async def test_a_device_by_name_and_a_short_name_inside_its_room(self):
        await self.say("kitchen counter on")
        self.assertEqual(self.hub.acts, [("light.kitchen_counter", "on", {})])
        self.hub.acts.clear()
        await self.say("turn on the counter in the kitchen")
        self.assertEqual(self.hub.acts, [("light.kitchen_counter", "on", {})])

    async def test_brightness_and_dimming(self):
        await self.say("kitchen lights to 40%")
        self.assertEqual(self.hub.acts[0][2], {"brightness_pct": 40})
        self.hub.acts.clear(); await self.say("dim the kitchen ceiling")
        self.assertEqual(self.hub.acts, [("light.kitchen_ceiling", "on", {"brightness_pct": 30})])

    async def test_scenes_for_a_room_and_the_house(self):
        self.assertEqual((await self.say("movie in the den"))["text"], "Den · Movie")
        self.assertEqual(self.hub.intents[-1][:3], ("den", "movie", "user"))
        self.assertEqual(self.hub.intents[-1][3], {"said": "movie in the den"})
        await self.say("kitchen off"); self.assertEqual(self.hub.intents[-1][:2], ("kitchen", "empty"))
        await self.say("Good night"); self.assertEqual(self.hub.intents[-1][:2], ("home", "asleep"))
        await self.say("everything off"); self.assertEqual(self.hub.intents[-1][:2], ("home", "away"))
        await self.say("we're leaving"); self.assertEqual(self.hub.intents[-1][:2], ("home", "away"))
        with self.assertRaises(NotUnderstood) as c: await self.say("movie")
        self.assertIn("which room", str(c.exception))

    async def test_home_is_heard_wherever_house_is(self):
        """The place is called home on screen (design/home-word/, A), and people say either word."""
        for said in ("turn the house off", "turn the home off"):
            self.hub.intents.clear(); await self.say(said)
            self.assertEqual(self.hub.intents[-1][:2], ("home", "away"), said)
        for said in ("lights off in the whole house", "lights off in the whole home", "lights off all over the home"):
            self.hub.acts.clear(); await self.say(said, room="kitchen")
            self.assertEqual(len(self.hub.acts), 3, said)
        for said in ("lock the house", "lock the home"):
            self.hub.acts.clear(); await self.say(said)
            self.assertEqual({a[0] for a in self.hub.acts}, {"lock.front_door", "lock.side_door"}, said)

    async def test_the_room_the_panel_shows_is_the_default(self):
        await self.say("lights off", room="kitchen")
        self.assertEqual(len(self.hub.acts), 2)
        self.hub.acts.clear(); await self.say("lights off")           # no room anywhere: every light in the house
        self.assertEqual(len(self.hub.acts), 3)

    async def test_room_aliases_and_apostrophes(self):
        r, rest = find_room("turn on the hall light", self.hub.home.rooms)
        self.assertEqual((r.id, rest), ("hall", "turn on light"))
        r, rest = find_room("kids room lights off", self.hub.home.rooms)
        self.assertEqual((r.id, rest), ("kids", "lights off"))
        r, _ = find_room("the nursery", self.hub.home.rooms)
        self.assertEqual(r.id, "kids")

    async def test_locks_and_covers(self):
        await self.say("lock the front door"); self.assertEqual(self.hub.acts[-1], ("lock.front_door", "lock", {}))
        await self.say("open the garage"); self.assertEqual(self.hub.acts[-1], ("cover.garage_door", "open", {}))
        await self.say("close the garage door"); self.assertEqual(self.hub.acts[-1], ("cover.garage_door", "close", {}))
        out = await self.say("lock up")
        self.assertEqual({a[0] for a in self.hub.acts[-2:]}, {"lock.front_door", "lock.side_door"})
        self.assertEqual(out["text"], "All doors locked.")

    async def test_a_door_the_house_only_watches_is_not_asked(self):
        """design/garage-door-watched/: said plainly, and nothing is sent to a door that cannot be moved."""
        self.hub.home.devices["cover.garage_door"].attrs["watches"] = True
        before = len(self.hub.acts)
        for said in ("open the garage", "close the garage door"):
            with self.assertRaises(NotUnderstood) as c: await self.say(said)
            self.assertEqual(str(c.exception), "Can see the garage door but can't move it. Use its remote, or the button by the door.")
        self.assertEqual(len(self.hub.acts), before)

    async def test_a_device_that_refuses_is_named(self):
        out = await self.say("unlock the doors")
        self.assertIn("Side door didn't answer", out["text"]); self.assertEqual(out["count"], 1)
        with self.assertRaises(NotUnderstood) as c: await self.say("unlock the side door")
        self.assertEqual(str(c.exception), "Side door isn't answering.")

    async def test_media(self):
        await self.say("pause the den tv"); self.assertEqual(self.hub.acts[-1], ("media_player.den_tv", "pause", {}))
        await self.say("turn the tv off in the den"); self.assertEqual(self.hub.acts[-1], ("media_player.den_tv", "off", {}))
        await self.say("kitchen speaker louder"); self.assertEqual(self.hub.acts[-1], ("media_player.kitchen_speaker", "volume", {"volume_level": 0.4}))
        await self.say("volume 50% on the kitchen speaker"); self.assertEqual(self.hub.acts[-1][2], {"volume_level": 0.5})
        await self.say("mute the den speaker"); self.assertEqual(self.hub.acts[-1][2], {"volume_level": 0.0})

    async def test_thermostat(self):
        await self.say("set the den thermostat to 72"); self.assertEqual(self.hub.acts[-1], ("climate.den", "set", {"temperature": 72.0}))
        await self.say("make the den warmer"); self.assertEqual(self.hub.acts[-1][2], {"temperature": 72.0})
        await self.say("den thermostat to cool"); self.assertEqual(self.hub.acts[-1], ("climate.den", "mode", {"hvac_mode": "cool"}))
        await self.say("heating off in the den"); self.assertEqual(self.hub.acts[-1], ("climate.den", "off", {}))

    async def test_a_kind_word_is_not_a_short_name(self):
        """Found in a real house: "Turn off bathroom light" turned off a floodlight in the garden.

        A device is also known by its name with its room's taken off the front -- "Kitchen counter"
        is "counter" in the Kitchen. Where a device is called after its room AND its kind, that
        leaves the bare kind word as a name: "Backyard Light" was also "light", which is in every
        sentence about a light anywhere in the house. It matched first and won, and the Bathroom's
        own light -- called "Dimmer", with no "light" in it -- never got a look in."""
        self.home_with_outdoor_lights()
        await self.say("turn off bathroom light")
        self.assertEqual([a[0] for a in self.hub.acts], ["light.bathroom_dimmer"])
        # the singular and the plural have to agree; only the plural ever worked
        self.hub.acts.clear()
        await self.say("turn off bathroom lights")
        self.assertEqual([a[0] for a in self.hub.acts], ["light.bathroom_dimmer"])
        # and a room whose light IS called after it still answers to its own name
        self.hub.acts.clear()
        await self.say("turn off backyard light")
        self.assertEqual([a[0] for a in self.hub.acts], ["light.backyard"])

    async def test_spoken_numbers(self):
        """The numbers a microphone hands over. Nobody says "seventy two" to a keyboard, so until
        voice arrived the grammar only ever met digits -- and read "seventy two" as 2, which is not a
        failure anybody can see: the house sets a thermostat to 2 and sounds sure of itself."""
        from hub.commands import _number
        self.assertEqual(_number("seventy two degrees"), 72.0)
        self.assertEqual(_number("sixty five"), 65.0)
        self.assertEqual(_number("seventy-two"), 72.0)          # however the recognizer punctuates it
        self.assertEqual(_number("a hundred percent"), 100.0)
        self.assertEqual(_number("72 degrees"), 72.0)           # a typed one still wins outright
        self.assertIsNone(_number("make the den warmer"))
        # a run is adjacent words and nothing else, so an ordinary word between two of them ends it
        self.assertEqual(_number("turn on one lamp and two fans"), 1.0)
        self.assertEqual(_number("for an hour"), 1.0)

        await self.say("set the den thermostat to seventy two degrees")
        self.assertEqual(self.hub.acts[-1], ("climate.den", "set", {"temperature": 72.0}))
        await self.say("play rain in the kitchen for twenty five minutes")
        self.assertEqual(self.hub.acts[-1][2], {"sound": "rain", "minutes": 25})

    async def test_sounds(self):
        out = await self.say("play rain in the kitchen for an hour")
        self.assertEqual(self.hub.acts[-1], ("media_player.kitchen_speaker", "sound", {"sound": "rain", "minutes": 60}))
        self.assertEqual(out["text"], "Rain in the Kitchen for 1 hour.")
        await self.say("white noise on the den speaker for 20 minutes")
        self.assertEqual(self.hub.acts[-1], ("media_player.den_speaker", "sound", {"sound": "white", "minutes": 20}))
        await self.say("rain with thunder in the den")
        self.assertEqual(self.hub.acts[-1], ("media_player.den_speaker", "sound", {"sound": "rain-with-thunder"}))   # the speaker, not the TV
        with self.assertRaises(NotUnderstood) as c: await self.say("play some rain")
        self.assertIn("Which speaker", str(c.exception))
        self.hub.sounds.sessions = {"media_player.den_speaker": object()}
        await self.say("stop the noise"); self.assertEqual(self.hub.acts[-1], ("media_player.den_speaker", "sound_off", {}))

    async def test_questions_from_state(self):
        self.assertEqual((await self.say("is the front door locked?"))["text"], "Front door is locked.")
        self.assertEqual((await self.say("is the garage open"))["text"], "Garage door is closed.")
        self.assertEqual((await self.say("are the kitchen lights on?"))["text"], "Kitchen ceiling is on. Kitchen counter is off.")
        self.assertEqual((await self.say("what's on in the kitchen"))["text"], "Kitchen ceiling.")
        self.assertEqual((await self.say("what's the temperature in the kitchen"))["text"], "72° in the Kitchen.")
        self.assertEqual((await self.say("how cold is it outside?"))["text"], "61° and partlycloudy outside.")
        self.assertEqual((await self.say("what's playing"))["text"], "Den TV.")
        self.assertEqual(self.hub.acts, [])

    async def test_who_is_home(self):
        self.hub.presence.somebody = None
        self.assertIn("Can't tell", (await self.say("is anyone home?"))["text"])

    async def test_without_the_assistant_the_grammar_says_so(self):
        with self.assertRaises(NotUnderstood) as c: await self.say("make it cozy in here")
        self.assertIn("Connect the assistant", str(c.exception))
        self.assertFalse(self.hub.log.of("said")[-1]["detail"]["understood"])

    async def test_with_the_assistant_the_rest_is_a_proposal_or_an_explanation(self):
        self.hub.assistant.configured = True
        out = await self.say("make it cozy in here")
        self.assertEqual((out["kind"], out["said"]), ("action", "make it cozy in here"))
        self.assertEqual(self.hub.assistant.asked[-1], ("draft", "make it cozy in here"))
        self.assertEqual(self.hub.acts, [])                                  # a proposal runs nothing
        out = await self.say("why did the hall light come on?")
        self.assertEqual((out["kind"], out["answer"]), ("explain", "Because the evening routine ran."))
        self.assertEqual(self.hub.assistant.asked[-1][1], "hall")

    async def test_unplaced_things_are_not_reachable(self):
        with self.assertRaises(NotUnderstood): await self.say("turn on the kasa kl125 bulb")

    async def test_nonsense_and_empty(self):
        with self.assertRaises(NotUnderstood): await self.say("")
        with self.assertRaises(NotUnderstood) as c: await self.say("kitchen")
        self.assertIn("What should the Kitchen do", str(c.exception))
        with self.assertRaises(NotUnderstood) as c: await self.say("turn on the fan in the kitchen")
        self.assertEqual(str(c.exception), "There is no fan in the Kitchen.")


if __name__ == "__main__":
    unittest.main()


class Names(unittest.IsolatedAsyncioTestCase):
    """A word of a thing's name says which thing, and a word nobody's name has is asked about, never guessed past."""
    def setUp(self):
        self.hub = Hub()
        self.hub.home.rooms["living"] = Room("living", "Living Room")
        add = lambda r, d: (self.hub.home.rooms[r].devices.append(d), self.hub.home.devices.__setitem__(d.id, d))
        add("living", Device("light.nightlight", "Living Room Nightlight", "living", "light", "off"))
        add("living", Device("switch.tree", "Christmas Tree", "living", "switch", "off"))
        add("living", Device("binary_sensor.patio", "Patio door", "living", "contact", "off"))
        add("living", Device("lock.patio", "Patio door", "living", "lock", "locked"))

    async def say(self, text, room="living"): return await self.hub.commands.say(text, room)

    async def test_a_word_of_a_name_beats_the_kind(self):
        for said in ("turn on Christmas light", "Christmas lights on", "turn on the tree lights", "turn on the tree"):
            self.hub.acts.clear()
            await self.say(said)
            self.assertEqual(self.hub.acts, [("switch.tree", "on", {})], said)
        self.hub.acts.clear()
        await self.say("turn off christmas light", "kitchen")
        self.assertEqual(self.hub.acts, [("switch.tree", "off", {})])

    async def test_a_word_no_name_has_asks_instead_of_acting(self):
        out = await self.say("turn on the disco light")
        self.assertEqual((out["kind"], out["text"]), ("ask", "Did you mean Living Room Nightlight?"))
        self.assertEqual(out["options"], [{"id": "light.nightlight", "name": "Living Room Nightlight", "label": "Living Room Nightlight on"}])
        self.assertEqual(out["spoken"], "Did you mean Living Room Nightlight?")
        out = await self.say("turn on the chrismas light")
        self.assertEqual(out["text"], "Did you mean Christmas Tree?")
        out = await self.say("Done of Christmas light.")
        self.assertEqual((out["text"], out["options"][0]["label"]), ("Did you mean Christmas Tree?", "Christmas Tree"))
        self.assertEqual(self.hub.acts, [])
        self.assertFalse(self.hub.log.of("said")[-1]["detail"]["understood"])

    async def test_a_time_in_the_sentence_never_asks_and_never_acts(self):
        with self.assertRaises(NotUnderstood) as said:
            await self.say("turn on the disco light at 6 pm")
        self.assertEqual(str(said.exception), "Did you mean Living Room Nightlight? Say it again with that name and the time.")
        self.assertEqual(self.hub.acts, [])
        out = await self.say("christmas tree on at 6 pm")
        self.assertEqual(out["kind"], "routine")
        self.assertEqual(self.hub.acts, [])

    async def test_the_kind_alone_still_means_the_room(self):
        await self.say("turn on the lights")
        self.assertEqual(self.hub.acts, [("light.nightlight", "on", {})])
        self.hub.acts.clear()
        await self.say("make the light brighter")
        self.assertEqual(self.hub.acts, [("light.nightlight", "on", {"brightness_pct": 100})])

    async def test_a_word_of_two_names_is_asked(self):
        add = lambda r, d: (self.hub.home.rooms[r].devices.append(d), self.hub.home.devices.__setitem__(d.id, d))
        add("living", Device("switch.garland", "Christmas Garland", "living", "switch", "off"))
        out = await self.say("turn on the christmas lights")
        self.assertEqual(out["text"], "Did you mean Christmas Tree or Christmas Garland?")
        self.assertEqual([o["label"] for o in out["options"]], ["Christmas Tree on", "Christmas Garland on"])
        await self.say("turn on the christmas garland")
        self.assertEqual(self.hub.acts, [("switch.garland", "on", {})])

    async def test_a_lock_and_a_sensor_sharing_a_name(self):
        await self.say("Lock patio door.")
        self.assertEqual(self.hub.acts, [("lock.patio", "lock", {})])
        out = await self.say("is the patio door open?")
        self.assertIn("closed", out["text"].lower())
        out = await self.say("is the patio door locked?")
        self.assertIn("locked", out["text"].lower())

    async def answer(self, reply, said="turn on the disco light", options=("light.nightlight",)):
        return await self.hub.commands.say(reply, "living", True, answering={"said": said, "options": list(options)})

    async def test_a_tap_on_what_it_offered(self):
        out = await self.hub.commands.say("turn on the disco light", "living", meant="light.nightlight")
        self.assertEqual(out["text"], "Living Room Nightlight on.")
        self.assertEqual(self.hub.acts, [("light.nightlight", "on", {})])

    async def test_yes_does_it(self):
        for reply in ("yes", "Yeah.", "yes please", "do it"):
            self.hub.acts.clear()
            out = await self.answer(reply)
            self.assertEqual((out["kind"], self.hub.acts), ("done", [("light.nightlight", "on", {})]), reply)

    async def test_no_asks_once_what_was_meant_and_does_nothing(self):
        for reply in ("no", "Nope.", "no thanks"):
            out = await self.answer(reply)
            self.assertEqual((out["kind"], out["text"], out["spoken"]), ("again", "OK, what did you mean?", "OK, what did you mean?"), reply)
        self.assertEqual(self.hub.acts, [])

    async def test_no_with_a_name_runs_the_sentence_on_it(self):
        out = await self.answer("no, the Christmas tree")
        self.assertEqual((out["kind"], self.hub.acts), ("done", [("switch.tree", "on", {})]))

    async def test_a_name_picks_one_of_several(self):
        add = lambda r, d: (self.hub.home.rooms[r].devices.append(d), self.hub.home.devices.__setitem__(d.id, d))
        add("living", Device("switch.garland", "Christmas Garland", "living", "switch", "off"))
        both = ("switch.tree", "switch.garland")
        out = await self.answer("yes", "turn on the christmas lights", both)
        self.assertEqual((out["kind"], out["text"], len(out["options"])), ("again", "Which one?", 2))
        await self.answer("the garland", "turn on the christmas lights", both)
        self.assertEqual(self.hub.acts, [("switch.garland", "on", {})])

    async def test_anything_else_is_a_new_sentence(self):
        out = await self.answer("turn off the kitchen lights")
        self.assertEqual(out["text"], "Kitchen lights off.")
        self.assertNotIn(("light.nightlight", "on", {}), self.hub.acts)


class Spoken(unittest.IsolatedAsyncioTestCase):
    """How speech-to-text writes what was said: words split or run together, Christmas for Xmas, numbers as words."""
    def setUp(self):
        self.hub = Hub()
        for rid, name in (("living", "Living Room"), ("porch", "Porch"), ("shed", "Shed"), ("bed", "Main Bedroom")):
            self.hub.home.rooms[rid] = Room(rid, name)
        add = lambda r, d: (self.hub.home.rooms[r].devices.append(d), self.hub.home.devices.__setitem__(d.id, d))
        add("living", Device("light.nightlight", "Living Room Nightlight", "living", "light", "off"))
        add("living", Device("media_player.left", "Left", "living", "media", "idle"))
        add("porch", Device("light.xmas", "Outdoor Xmas Light", "porch", "light", "off"))
        add("porch", Device("switch.bell", "Door Bell chime", "porch", "switch", "on"))
        add("shed", Device("cover.left_door", "Left door", "shed", "cover", "open"))
        add("bed", Device("light.dimmer", "Main Bedroom Dimmer", "bed", "light", "off"))

    async def say(self, text, room="living"): return await self.hub.commands.say(text, room)

    async def test_a_name_split_or_run_together_is_still_that_name(self):
        await self.say("turn off the living room night light")
        await self.say("turn on the night lights")
        await self.say("turn off the doorbell chime", "porch")
        self.assertEqual(self.hub.acts, [("light.nightlight", "off", {}), ("light.nightlight", "on", {}), ("switch.bell", "off", {})])

    async def test_christmas_is_xmas(self):
        await self.say("turn on the outdoor Christmas light")
        await self.say("turn off the outdoor x-mas light")
        self.assertEqual(self.hub.acts, [("light.xmas", "on", {}), ("light.xmas", "off", {})])

    async def test_a_longer_name_said_in_full_is_that_thing_wherever_it_is(self):
        out = await self.say("is the left door open?")
        self.assertEqual(out["text"], "Left door is open.")

    async def test_a_percentage_said_in_words(self):
        await self.say("set the main bedroom dimmer to fifty percent")
        await self.say("dim the main bedroom dimmer to forty per cent")
        await self.say("main bedroom dimmer to 30%")
        self.assertEqual([a[2] for a in self.hub.acts], [{"brightness_pct": 50}, {"brightness_pct": 40}, {"brightness_pct": 30}])


class Complete(unittest.IsolatedAsyncioTestCase):
    """The wall keyboard's completions (design/keyboard/, C): read-only, and never a sentence the grammar refuses."""

    async def test_every_sentence_offered_is_one_the_grammar_runs(self):
        offered = Hub().commands._sentences(None)
        self.assertGreater(len(offered), 8)
        for s in offered:
            hub = Hub()
            with self.subTest(said=s):
                self.assertIsNotNone(await hub.commands._grammar(s, None), f"offered but not understood: {s!r}")

    def test_what_is_typed_is_finished_from_the_house(self):
        c = Hub().commands
        self.assertEqual(c.complete("kitchen li")[:4], ["kitchen lights off", "kitchen lights on", "kitchen lights on at sunset", "dim the kitchen lights"])
        self.assertIn("movie in the den", c.complete("movie"))
        self.assertIn("lock the front door", c.complete("front"))
        self.assertEqual(c.complete("zzz"), [])

    def test_examples_are_this_houses_own_sentences(self):
        c = Hub().commands
        # one of them is a routine said with a time, so the time words are seen (design/routines/SayA-Kept)
        self.assertEqual(c.examples(), ["hallway lights off", "hallway lights on at sunset", "is anything on?"])
        self.assertEqual(c.examples("garage"), ["is the side door locked?", "hallway lights on at sunset", "is anything on?"])
        self.assertTrue(set(c.examples("garage")) <= set(c._sentences(None)))
        bare = Hub(); bare.home.rooms = {"attic": Room("attic", "Attic")}
        self.assertEqual(bare.commands.examples(), ["is anything on?"])

    async def test_refusals_offer_only_what_this_house_has(self):
        hub = Hub()
        with self.assertRaises(NotUnderstood) as c: await hub.commands.say("make me a sandwich", None)
        self.assertEqual(str(c.exception), 'Didn\'t catch that. Try "hallway lights off", "hallway lights on at sunset" or '
                                           '"is anything on?". Connect the assistant under Routines to ask in your own words.')
        with self.assertRaises(NotUnderstood) as c: await hub.commands.say("garage", None)
        self.assertEqual(str(c.exception), 'What should the Garage do? Try "is the side door locked?" or "close the garage door".')
        hub.home.rooms["attic"] = Room("attic", "Attic")
        hub.home.rooms["attic"].devices.append(Device("sensor.attic", "Attic temperature", "attic", "sensor.temperature", "60"))
        with self.assertRaises(NotUnderstood) as c: await hub.commands.say("attic", None)
        self.assertEqual(str(c.exception), "What should the Attic do?")

    def test_nothing_runs_and_the_room_on_screen_comes_first(self):
        hub = Hub()
        self.assertTrue(hub.commands.complete("", "garage")[0].endswith("garage door") or "garage" in hub.commands.complete("", "garage")[0])
        self.assertEqual(hub.acts, [])
        self.assertEqual(hub.commands.complete("is any"), ["is anything on?"])


class Heard(unittest.IsolatedAsyncioTestCase):
    """What the house heard (design/listening/): the spoken sentences only, today's and yesterday's, newest first, each
    with what came of it and who heard it."""
    def setUp(self):
        import tempfile, os
        from hub.events import EventLog
        self.dir = tempfile.mkdtemp()
        self.hub = Hub()
        self.hub.log = EventLog(os.path.join(self.dir, "events.db"))

    def tearDown(self): self.hub.log.db.close()

    async def test_only_what_was_said_out_loud_newest_first(self):
        await self.hub.commands.say("kitchen lights off", "kitchen", spoken=True)
        await self.hub.commands.say("kitchen lights on", None, spoken=False)
        with self.assertRaises(NotUnderstood): await self.hub.commands.say("dim the den land", None, spoken=True)
        rows = self.hub.commands.heard()
        self.assertEqual([r["said"] for r in rows], ["dim the den land", "kitchen lights off"])
        self.assertFalse(rows[0]["understood"]); self.assertIsNone(rows[0]["text"]); self.assertIsNone(rows[0]["room"])
        self.assertTrue(rows[1]["understood"]); self.assertTrue(rows[1]["text"]); self.assertEqual(rows[1]["room"], "Kitchen")

    async def test_names_the_screen_that_heard_it_when_the_house_knows(self):
        from hub.events import asked_by
        token = asked_by.set("Kitchen screen")
        try: await self.hub.commands.say("kitchen lights off", "kitchen", spoken=True)
        finally: asked_by.reset(token)
        self.assertEqual(self.hub.commands.heard()[0]["who"], "Kitchen screen")

    def test_today_and_yesterday_and_no_further(self):
        import time
        from hub.commands import heard_rows
        now = time.time()
        rows = [{"ts": now, "kind": "said", "subject": "home", "new": "good night", "detail": '{"spoken": true, "understood": true, "text": "Bedtime"}', "who": None},
                {"ts": now, "kind": "said", "subject": "home", "new": "typed", "detail": '{"spoken": false}', "who": None}]
        self.assertEqual([r["said"] for r in heard_rows(rows, self.hub.home.rooms)], ["good night"])
        self.hub.log.db.execute("INSERT INTO events(ts,kind,subject,new,source,detail) VALUES(?,?,?,?,?,?)",
                                (now - 3 * 86400, "said", "home", "long ago", "user", '{"spoken": true}'))
        self.assertEqual(self.hub.commands.heard(), [])
