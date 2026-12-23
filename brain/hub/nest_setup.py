# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Adding Nest through the Google account: a job for a computer, in six steps the house keeps count of.

Google makes every home bring a key of its own for Nest's cameras, doorbells and older thermostats, made on its
developer pages (design/nest/, A with B's button). That cannot be done on a wall, so the wall says so and the job
moves to a computer, where `/nest` shows six steps with one open at a time. The house ticks a step itself where it
can see that it worked (the key, the Nest project, the sign-in, the first devices) and takes the person's word for
the two it cannot see (the Google project and its two services).

Nobody on that computer is one of the house's phones, so it is let in for this job alone: a grant, kept for a day,
that opens `/nest/setup` and nothing else. A grant comes from the house's passcode typed on that computer at home,
or from a link a phone made for somebody helping (Ask someone to do it). The link works once, for a day, from
anywhere the house can be reached. A helper never sees the Google sign-in: that is the household's account, and
their step comes back to the house's own screens as a sign-in waiting.

Everything here is about one integration on purpose. Another account that needs a key of its own gets this
treatment when it is drawn, not by generalizing this one in advance.
"""
import hashlib, secrets, time

from .words import wording

HANDLER = "nest"
STEPS = ("project", "services", "key", "nest", "signin", "hear")
SAID = ("project", "services")       # Google doesn't let the house see these, so the person says them
DAY = 24 * 3600
COOKIE = "hub-nest"
# HA's Nest flow after the sign-in: which Pub/Sub topic the devices' news comes on, and a subscription to it. The
# defaults are the ones a person would pick (the Device Access project's own topic, a new subscription), so the
# house answers them; only a topic it had to make needs a person, to paste its name into Google's console.
ANSWERED = ("pubsub_topic", "pubsub_subscription")
GOOGLES_OWN_TOPIC = "projects/sdm-prod/"
FLOW_AT = {"cloud_project": "nest", "device_project": "nest", "external": "signin", "pubsub_topic": "hear",
           "pubsub_topic_confirm": "hear", "pubsub_subscription": "hear"}


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class NestSetup:
    def __init__(self, hub):
        self.hub = hub

    # ---- what is kept ----
    def _kept(self) -> dict:
        return dict(self.hub.settings.data.get("nest_setup") or {})

    def _keep(self, **changes):
        self.hub.settings.set(nest_setup={**self._kept(), **changes})

    # ---- who may do this job ----
    def make_link(self) -> tuple[str, float]:
        """A link for somebody helping: one use, one day, and the only thing it opens is this job."""
        token, until = secrets.token_urlsafe(18), time.time() + DAY
        self._keep(link={"hash": _hash(token), "until": until})
        return token, until

    def open(self, link: str | None = None) -> tuple[str, dict] | None:
        """Exchange a helper's link (spending it), or a proof made by the caller (passcode, phone), for a grant."""
        now = time.time()
        helper = False
        if link is not None:
            held = self._kept().get("link") or {}
            if not held or held.get("until", 0) < now or not secrets.compare_digest(held.get("hash", ""), _hash(link)): return None
            self._keep(link=None)
            helper = True
        token = secrets.token_urlsafe(24)
        grant = {"hash": _hash(token), "until": now + DAY, "helper": helper}
        grants = [g for g in self._kept().get("grants") or [] if g.get("until", 0) > now]
        self._keep(grants=[*grants, grant])
        return token, grant

    def grant_for(self, token: str | None) -> dict | None:
        if not token: return None
        h, now = _hash(token), time.time()
        return next((g for g in self._kept().get("grants") or [] if g.get("until", 0) > now and secrets.compare_digest(g.get("hash", ""), h)), None)

    def helping(self) -> dict | None:
        """Somebody has been asked to help, and can still: an unspent link, or a helper already in."""
        now, kept = time.time(), self._kept()
        ends = [g["until"] for g in kept.get("grants") or [] if g.get("helper") and g.get("until", 0) > now]
        if (kept.get("link") or {}).get("until", 0) > now: ends.append(kept["link"]["until"])
        return {"until": max(ends)} if ends else None

    def stop_helping(self):
        """Stop on the Accounts row: the link and anybody it let in are shut out at once."""
        self._keep(link=None, grants=[g for g in self._kept().get("grants") or [] if not g.get("helper")])

    # ---- how far it has got ----
    async def said(self, step: str) -> None:
        if step not in SAID: raise ValueError(wording("nest_setup.notSaid"))
        self._keep(said=sorted({*self._kept().get("said", []), step}))

    async def _has_key(self) -> bool:
        try: return any(c.get("domain") == HANDLER for c in await self.hub.ha.send("application_credentials/list") or [])
        except Exception: return False

    async def _entry(self) -> dict | None:
        try: return next((e for e in await self.hub.ha.send("config_entries/get") or [] if e.get("domain") == HANDLER), None)
        except Exception: return None

    async def _heard(self, entry: dict) -> int:
        try: devices = await self.hub.ha.send("config/device_registry/list") or []
        except Exception: return 0
        return sum(1 for d in devices if entry.get("entry_id") in (d.get("config_entries") or []))

    async def _flow(self) -> dict | None:
        """The Nest conversation in the engine, picked up where it was, or started again where the key lets it."""
        add, step = self.hub.add, None
        if fid := self._kept().get("flow"):
            try: step = await add.step(fid)
            except Exception: step = None
        if not step or step.get("type") == "abort":
            step = await add.start(HANDLER)
        for _ in range(len(ANSWERED) + 1):
            if step.get("type") == "form" and step.get("step_id") in ANSWERED:
                step = await add.submit(step["flow_id"], {f["name"]: f["default"] for f in step.get("fields") or [] if f.get("default") is not None})
            elif step.get("step_id") == "pubsub_topic_confirm" and GOOGLES_OWN_TOPIC in (step.get("description") or ""):
                step = await add.submit(step["flow_id"], {})
            else: break
        self._keep(flow=step.get("flow_id"))
        return step

    async def state(self, helper: bool = False) -> dict:
        said = set(self._kept().get("said", []))
        entry = await self._entry()
        key = bool(entry) or await self._has_key()
        step, at, heard = None, None, 0
        if entry:
            heard = await self._heard(entry)
            at = None if heard else "hear"
            self._keep(flow=None)
        elif not key:
            at = next((s for s in SAID if s not in said), "key")
        else:
            step = await self._flow()
            at = FLOW_AT.get(step.get("step_id") or "") or FLOW_AT.get(step.get("type") or "") or "nest"
            if step.get("type") == "create_entry": at, step = "hear", None
        reached = STEPS.index(at) if at else len(STEPS)
        steps = []
        for i, s in enumerate(STEPS):
            done = i < reached or (s in SAID and s in said)
            steps.append({"id": s, "state": "now" if s == at else ("said" if s in SAID else "seen") if done else "later"})
        if step and step.get("type") == "external" and helper:
            step = {**step, "url": None}        # the household's own account: their step, on their own screen
        return {"steps": steps, "at": at, "done": sum(1 for s in steps if s["state"] in ("said", "seen")), "of": len(STEPS),
                "flow": step, "heard": heard, "helper": helper, "helping": self.helping()}

    async def waiting(self) -> dict | None:
        """The household's turn: the sign-in is reached, for the house's own screens to offer like any other."""
        fid = self._kept().get("flow")
        if not fid: return None
        try: step = await self.hub.add.step(fid)
        except Exception: return None
        return {"flow_id": fid, "handler": HANDLER, "kind": step.get("kind"), "title": step.get("kind"), "source": "user"} if step.get("type") == "external" else None
