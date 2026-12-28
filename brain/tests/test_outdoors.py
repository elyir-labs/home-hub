# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The weather outside, for each Nest on our software: a heat pump's choice depends on it.

Run from brain/: .venv/bin/python -m unittest -v tests.test_outdoors
"""
import asyncio
import unittest
from types import SimpleNamespace
from unittest import mock

from hub import outdoors


class FakeHA:
    def __init__(self):
        self.sent = []

    async def call(self, domain, service, target, **data):
        self.sent.append((domain, service, data["topic"], data["payload"], data["retain"]))


def hub(weather):
    return SimpleNamespace(weather=weather, ha=FakeHA())


class Reading(unittest.TestCase):
    def test_fahrenheit_is_sent_in_celsius(self):
        o = outdoors.Outdoors(hub({"temperature": 39, "unit": "°F", "humidity": 71}))
        self.assertEqual(o.reading(), (3.9, 71))

    def test_celsius_stays_celsius(self):
        o = outdoors.Outdoors(hub({"temperature": -5, "unit": "°C", "humidity": 84.4}))
        self.assertEqual(o.reading(), (-5.0, 84))

    def test_nothing_without_both(self):
        for w in (None, {}, {"temperature": 40, "unit": "°F"}, {"humidity": 50}, {"temperature": "x", "humidity": 50}):
            self.assertIsNone(outdoors.Outdoors(hub(w)).reading(), w)

    def test_a_reading_the_thermostat_would_refuse_is_not_sent(self):
        self.assertIsNone(outdoors.Outdoors(hub({"temperature": 70, "unit": "°C", "humidity": 10})).reading())


class Sending(unittest.TestCase):
    def test_humidity_then_temperature_never_retained(self):
        h = hub({"temperature": 39, "unit": "°F", "humidity": 71})
        self.assertTrue(asyncio.run(outdoors.Outdoors(h).send("UNIT1")))
        self.assertEqual(h.ha.sent, [
            ("mqtt", "publish", "nestlocal/UNIT1/set/outdoor_humidity", "71", False),
            ("mqtt", "publish", "nestlocal/UNIT1/set/outdoor_temperature", "3.9", False),
        ])

    def test_no_weather_sends_nothing(self):
        h = hub(None)
        self.assertFalse(asyncio.run(outdoors.Outdoors(h).send("UNIT1")))
        self.assertEqual(h.ha.sent, [])

    def test_a_thermostat_coming_online_is_told_at_once_and_forgotten_when_it_goes(self):
        o = outdoors.Outdoors(hub({"temperature": 39, "unit": "°F", "humidity": 71}))
        started = []
        with mock.patch.object(outdoors.asyncio, "create_task", lambda c: started.append(c)):
            o._on_mqtt({"topic": "nestlocal/UNIT1/availability", "payload": "online"})
            o._on_mqtt({"topic": "nestlocal/UNIT1/state", "payload": "{}"})
        self.assertEqual((o.online, len(started)), ({"UNIT1"}, 1))
        asyncio.run(started[0])
        self.assertEqual(len(o.hub.ha.sent), 2)
        o._on_mqtt({"topic": "nestlocal/UNIT1/availability", "payload": "offline"})
        self.assertEqual(o.online, set())


if __name__ == "__main__":
    unittest.main()
