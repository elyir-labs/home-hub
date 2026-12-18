# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Letting the hub back into its own engine when the engine refuses its key (design/reconnecting/, A).

The hub made the engine's account at setup and kept its password, so a refused key is first answered by
signing in again with that password and making a new key. When the password is refused too, the host sets
a new one with the engine's own command (host/rekey.sh) and starts the engine again, and the hub signs in
with that. Nobody in the house is asked anything: while this happens every screen says only that the hub
is starting, and a person is asked for only when both have failed.
"""
import asyncio, json, logging, time

from . import ha_setup
from .settings import DATA

log = logging.getLogger("hub.rekey")
REQUEST = DATA / "rekey.request"   # the host's home-hub-rekey.path is watching for exactly this
ANSWER = DATA / "rekey.json"       # the host's answer, readable only by root
WAIT = 300                         # seconds the host has to stop the engine, set the password and start it
EVERY = 3600                       # a new password at most once an hour, so a hub that keeps failing doesn't keep restarting its engine


class Rekey:
    def __init__(self, hub):
        self.hub = hub
        self.asked = 0.0

    async def let_in(self) -> str | None:
        """How the hub got back in ("signed in" or "new password"), or None when it could not."""
        acct = self.hub.settings.get("ha") or {}
        user, pw = acct.get("username"), acct.get("password")
        if not user or not pw: return None
        try:
            await self.hub.sign_in(user, pw)
            return "signed in"
        except Exception as e:
            log.warning("the engine refused the kept password: %s", e)
        if time.time() - self.asked < EVERY: return None
        self.asked = time.time()
        pw = await self.new_password()
        if not pw or not await self.engine_back(): return None
        try:
            await self.hub.sign_in(user, pw)
            return "new password"
        except Exception as e:
            log.warning("the engine refused the new password too: %s", e)
            return None

    async def new_password(self) -> str | None:
        ANSWER.unlink(missing_ok=True)
        try: REQUEST.write_text(json.dumps({"at": int(time.time())}))
        except OSError as e:
            log.warning("could not ask the host for a new password: %s", e); return None
        until = time.time() + WAIT
        while time.time() < until:
            if ANSWER.exists():
                try: said = json.loads(ANSWER.read_text())
                except (OSError, ValueError): said = {}
                ANSWER.unlink(missing_ok=True)
                if said.get("ok") and said.get("password"): return said["password"]
                log.warning("the host could not set a new password: %s", said.get("why"))
                return None
            await asyncio.sleep(2)
        log.warning("the host did not answer about a new password")
        return None

    async def engine_back(self) -> bool:
        until = time.time() + WAIT
        while time.time() < until:
            try:
                await asyncio.to_thread(ha_setup.driver_state, self.hub.ha_url)
                return True
            except Exception:
                await asyncio.sleep(3)
        return False
