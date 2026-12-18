# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Sentences that used to say something untrue or broken: "1 minutes", "Den screens paused", the ninth
controller called the eighth, "about 0 seconds". Each is pinned to what the code now says."""
from types import SimpleNamespace

from hub.commands import _noun
from hub.restart import plainly
from hub.roofline import _ordinal
from hub.words import wording


def thing(name, **attrs):
    return SimpleNamespace(name=name, attrs=attrs)


def test_counts_say_one_in_the_singular():
    assert wording("api.tooManyTries", n=1) == "Too many tries. Wait 1 second."
    assert wording("api.tooManyCodes", n=1) == "Too many codes that weren't right. Wait 1 minute."
    assert wording("commands.minutesFor", n=1) == "1 minute"


def test_tvs_speakers_and_garage_doors_are_called_what_they_are():
    assert _noun("media", [thing("Den TV"), thing("Bedroom television")]) == "TV"
    assert _noun("media", [thing("Kitchen"), thing("Porch")]) == "speaker"
    assert _noun("media", [thing("Den TV"), thing("Porch")]) == "thing"
    assert _noun("cover", [thing("Left", device_class="garage"), thing("Right", device_class="garage")]) == "garage door"
    assert _noun("cover", [thing("Bay window", device_class="shade")]) == "blind"


def test_controllers_past_the_eighth_are_numbered():
    assert [_ordinal(n) for n in (9, 11, 12, 21, 22, 23)] == ["9th", "11th", "12th", "21st", "22nd", "23rd"]


def test_a_short_restart_is_never_about_zero_seconds():
    assert plainly(5) == "about 10 seconds"


def test_no_occasion_reads_as_one():
    assert wording("roofline.noneShowing") == "No occasion is showing on the roofline."
    assert wording("controller.nextSupply", was=wording("controller.anotherSupply")) == "Plug the other supply back in"
