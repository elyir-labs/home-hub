# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Smoke, carbon monoxide and water: sensors that are not a thing in a room, and only ever matter to urgent.py."""
import re

CLASSES = {"smoke": "smoke", "carbon_monoxide": "co", "moisture": "water"}
RAIN = re.compile(r"\brain", re.I)


def hazard(entity_id: str, device_class: str | None, name: str = "") -> str | None:
    """smoke, co or water, for a sensor that reports one. A rain sensor reports water and is not a leak."""
    if not entity_id.startswith("binary_sensor."): return None
    what = CLASSES.get(device_class or "")
    return None if what == "water" and RAIN.search(name) else what
