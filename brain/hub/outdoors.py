# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The weather outside, for each Nest running our own software, as Google's cloud used to tell it.

A Nest with a heat pump chooses between the heat pump and its backup heat by the outdoor temperature. With no
reading it always picks the backup, which on a dual-fuel setup also runs without the fan: the house got cold air
on the first night with nestlocal (28 December 2026). nestlocal keeps the last reading only in memory, so it is
sent again the moment a thermostat comes online, and every few minutes after that.
"""
from __future__ import annotations

import asyncio
import logging

log = logging.getLogger("hub.outdoors")

BASE = "nestlocal"
EVERY = 600.0


def celsius(temperature, unit: str | None) -> float | None:
    try: t = float(temperature)
    except (TypeError, ValueError): return None
    return round((t - 32) * 5 / 9, 1) if (unit or "°F").upper().endswith("F") else round(t, 1)


class Outdoors:
    def __init__(self, hub):
        self.hub = hub
        self.online: set[str] = set()

    def reading(self) -> tuple[float, int] | None:
        w = self.hub.weather or {}
        c, h = celsius(w.get("temperature"), w.get("unit")), w.get("humidity")
        if c is None or not isinstance(h, (int, float)) or not -60 <= c <= 60: return None
        return c, round(h)

    async def send(self, unit: str) -> bool:
        r = self.reading()
        if not r: return False
        # nlclient drops a weather answer without both, so humidity goes first and the temperature completes it.
        for name, value in (("outdoor_humidity", r[1]), ("outdoor_temperature", r[0])):
            await self.hub.ha.call("mqtt", "publish", None, topic=f"{BASE}/{unit}/set/{name}", payload=str(value), qos=1, retain=False)
        return True

    async def _send(self, unit: str):
        try: await self.send(unit)
        except Exception as e: log.info("outdoors: could not tell %s the weather (%s)", unit, e)

    def _on_mqtt(self, ev):
        parts = str(ev.get("topic") or "").split("/")
        if len(parts) != 3 or parts[2] != "availability": return
        if str(ev.get("payload") or "").strip() == "online":
            self.online.add(parts[1])
            asyncio.create_task(self._send(parts[1]))
        else:
            self.online.discard(parts[1])

    async def keep(self):
        from .strip import subscribe_until_answered
        await subscribe_until_answered(self.hub, "outdoors", self._on_mqtt, f"{BASE}/+/availability")
        while True:
            await asyncio.sleep(EVERY)
            for unit in sorted(self.online): await self._send(unit)
