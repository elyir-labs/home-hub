# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pairing a radio device from the panel.

One session at a time. Zigbee opens Zigbee2MQTT's join window over MQTT and listens to its bridge
events; Z-Wave asks Z-Wave JS to include a node and answers its questions (security classes are
granted as asked, an S2 PIN is asked of the person); Matter commissions with the code on the
device. Whatever joins lands in Home Assistant, then in the house under New devices.

A Z-Wave switch stays tied to the hub it was set up with until some hub tells it to let go, and any
hub can. So the same session also frees one that was used somewhere else (design/other-switch/,
second page, A), and tells one of the house's own that it is leaving. Both are the radio's exclusion,
which acts on whichever switch is tapped: one of the house's that answers when it was not the one
meant is remembered, and goes back to its room and name when it joins again.

And a Z-Wave switch with a square code on it joins by that code (design/other-switch/CodeOnA): the
radio is told to expect it, and it comes in by itself once it has power, with nothing tapped and no
5-digit code asked. An older code that cannot do that still answers the 5-digit question for the taps.
"""
import asyncio, json, logging, re, time
from . import things

from .words import wording

log = logging.getLogger("hub.pair")
WINDOW = 240        # seconds a join window stays open
SETTLE = 30         # seconds a Zigbee device has after its interview to finish joining before the window closes
FREE = 60           # seconds the radio listens for a switch to free: long enough to walk to it, short because it acts on any switch tapped
LEAVE = 120         # ...and for one of the house's own to say it is leaving
KEPT_FOR = 3600     # how long a switch freed by mistake is remembered, to go back where it was
EXPECT = 600        # how long the screen waits on a switch that joins by itself; the radio goes on expecting it after that
KNOWN_FOR = 900     # how long a code that was read answers the 5-digit question for the taps that follow
LONG_RANGE = 1      # the engine's number for joining at long reach
LIVE = ("listening", "found", "pin", "working", "freeing", "leaving", "expecting")
NODE = re.compile(r"^\d+-(\d+)$")     # a Z-Wave device's identifier in the registry: its network, then its number on it
TOPIC_EVENT, TOPIC_JOIN = "zigbee2mqtt/bridge/event", "zigbee2mqtt/bridge/request/permit_join"
KINDS = {"zigbee": "Zigbee", "zwave": "Z-Wave", "matter": "Matter"}


class Said(RuntimeError):
    """A reason the house wrote for a person, shown as it is; any other error is the engine's and stays in the log."""


class Pairing:
    def __init__(self, hub):
        self.hub = hub
        self.session: dict | None = None
        self._sub: int | None = None
        self._timer: asyncio.Task | None = None
        self._settle: asyncio.Task | None = None
        self._entry: str | None = None      # zwave_js config entry, needed by every Z-Wave command
        self._ours: dict[int, dict] = {}    # the house's own Z-Wave things as they were when the radio began freeing: number -> hw, name, room
        self._removed: int | None = None    # one of ours answered while freeing
        self._asked_stop = False            # the radio stopping because the house told it to is not a switch letting go
        self._kept: dict | None = None      # a switch of the house's freed by mistake, waiting to be put back
        self._read: dict | None = None      # a code that was read off a switch which still has to be tapped: its DSK, and when

    # ---- what the panel sees ----
    def status(self) -> dict:
        if not self.session: return {"state": "idle"}
        s = dict(self.session)
        s["seconds_left"] = max(0, int(s.get("until", 0) - time.time())) if s.get("until") else None
        s.pop("until", None)
        return s

    def _set(self, state, text, **more):
        if not self.session: return
        self.session.update(state=state, text=text, **more)
        self.hub._broadcast(json.dumps({"type": "pair", "pair": self.status()}))

    # ---- starting and stopping ----
    async def start(self, kind: str, code: str | None = None, shared: bool = False) -> dict:
        if kind not in KINDS: raise ValueError(wording("pairing.kindsOnly"))
        if self.session and self.session["state"] in LIVE: await self.stop()
        self.session = {"kind": kind, "state": "working", "text": wording("pairing.opening"), "device": None, "needs": None, "until": None}
        try:
            if kind == "zigbee": await self._start_zigbee()
            elif kind == "zwave" and (code or "").strip(): await self._start_by_code(code.strip())
            elif kind == "zwave": await self._start_zwave()
            else: await self._start_matter(code or "", shared)
        except Exception as e:
            log.warning("%s pairing could not start: %s", kind, e)
            self._set("failed", str(e) if isinstance(e, Said) else wording("pairing.couldNotStart"))
        return self.status()

    async def stop(self) -> dict:
        s = self.session
        if self._timer: self._timer.cancel(); self._timer = None
        if self._settle: self._settle.cancel(); self._settle = None
        if self._sub is not None:
            try: await self.hub.ha.unsubscribe(self._sub)
            except Exception: pass
            self._sub = None
        if s and s["kind"] == "zigbee":
            try: await self.hub.ha.call("mqtt", "publish", None, topic=TOPIC_JOIN, payload=json.dumps({"time": 0}))
            except Exception: pass
        if s and s["kind"] == "zwave" and self._entry:
            freeing = s["state"] in ("freeing", "leaving")
            self._asked_stop = freeing
            # one the radio is expecting goes on being expected: walking away from the screen is not taking the code back
            if s["state"] != "expecting":
                try: await self.hub.ha.send("zwave_js/stop_exclusion" if freeing else "zwave_js/stop_inclusion", entry_id=self._entry)
                except Exception: pass
        if s and s["state"] in LIVE:
            self._set("closed", wording("pairing.stopped"))
        return self.status()

    def _arm(self, seconds=WINDOW):
        self.session["until"] = time.time() + seconds
        if self._timer: self._timer.cancel()
        self._timer = asyncio.create_task(self._expire(seconds))

    async def _expire(self, seconds):
        await asyncio.sleep(seconds)
        if self.session and self.session["state"] in ("listening", "found"):
            await self.stop()
            self._set("closed", wording("pairing.nothingAdded"))

    # ---- Zigbee, through Zigbee2MQTT over MQTT ----
    async def _start_zigbee(self):
        self._sub = await self.hub.ha.subscribe("mqtt/subscribe", self._on_zigbee, topic=TOPIC_EVENT)
        await self.hub.ha.call("mqtt", "publish", None, topic=TOPIC_JOIN, payload=json.dumps({"time": WINDOW}))
        self._arm()
        self._set("listening", wording("pairing.zigbeeListening"))

    def _on_zigbee(self, ev):
        try: m = json.loads(ev.get("payload") or "{}")
        except Exception: return
        t, d = m.get("type"), m.get("data") or {}
        name = d.get("friendly_name") or d.get("ieee_address") or wording("pairing.aDevice")
        if t in ("device_joined", "device_announce"):
            self._set("found", wording("pairing.joining", name=name), device={"id": d.get("ieee_address"), "name": name})
        elif t == "device_interview":
            st = d.get("status")
            if st == "started": self._set("found", wording("pairing.foundAsking"), device={"id": d.get("ieee_address"), "name": name})
            elif st == "successful":
                defn = d.get("definition") or {}
                what = " ".join(x for x in (defn.get("vendor"), defn.get("description") or defn.get("model")) if x) or name
                if self._settle: self._settle.cancel()
                self._set("found", wording("pairing.nearlyThere"), device={"id": d.get("ieee_address"), "name": what})
                self._settle = asyncio.create_task(self._settle_zigbee(what, d.get("supported", True), d.get("ieee_address")))
            elif st == "failed":
                self._set("failed", wording("pairing.wouldNotSay"))
        elif t == "device_leave" and self._settle and d.get("ieee_address") == ((self.session or {}).get("device") or {}).get("id"):
            self._settle.cancel(); self._settle = None
            self._set("listening", wording("pairing.droppedOff"), device=None)

    async def _settle_zigbee(self, what, supported, ieee):
        # Closing the window makes the radio forget the key a new device uses to fetch its own, and a
        # Zigbee 3.0 device still fetching it gives up and leaves about 20 s later, blinking as if never
        # added. So the window stays open a while after the interview, and a device that leaves in that
        # time has not joined.
        if self.session and self.session.get("until", 0) - time.time() < SETTLE + 10:
            await self.hub.ha.call("mqtt", "publish", None, topic=TOPIC_JOIN, payload=json.dumps({"time": SETTLE + 10}))
            self._arm(SETTLE + 10)
        await asyncio.sleep(SETTLE)
        self._settle = None
        await self._finish_zigbee(what, supported, ieee)

    async def _finish_zigbee(self, what, supported, ieee):
        hw = await self._bring_back(ieee)
        self._set("done" if supported else "failed",
                  wording("pairing.joinedNamed", name=what) if supported
                  else wording("pairing.joinedUnsupported", name=what),
                  device={"id": ieee, "name": what, "hw": hw})
        self.hub.log.add("home", "device", None, what, source="user", detail={"paired": "zigbee", "id": ieee})
        await self.stop()

    async def _bring_back(self, ieee) -> str | None:
        """Which device in the house this is, so the panel can ask its room even when the house had it
        already (reset and paired again) and nothing new arrives to be seen."""
        # A device the house once took out by switching it off comes back switched off, in its old room
        # under its old name, and New devices never shows it. Joining again is asking for it back.
        if not ieee: return None
        try:
            rows = await self.hub.ha.send("config/device_registry/list") or []
            row = next((d for d in rows if things.zigbee(d) == ieee), None)
            if row and row.get("disabled_by") == "user":
                await self.hub.ha.send("config/device_registry/update", device_id=row["id"], disabled_by=None, area_id=None, name_by_user=None)
            return row["id"] if row else None
        except Exception as e:
            log.warning("could not switch %s back on: %s", ieee, e)
            return None

    # ---- Z-Wave, through Z-Wave JS ----
    async def _zwave_entry(self) -> str:
        rows = await self.hub.ha.send("config_entries/get")
        for e in rows:
            if e.get("domain") == "zwave_js" and e.get("state") == "loaded": return e["entry_id"]
        raise Said(wording("pairing.noConnection"))

    async def _start_zwave(self):
        self._entry = await self._zwave_entry()
        self._sub = await self.hub.ha.subscribe("zwave_js/add_node", self._on_zwave, entry_id=self._entry, inclusion_strategy=0)
        self._arm()
        self._set("listening", wording("pairing.zwaveListening"))

    def _on_zwave(self, ev):
        e = ev.get("event")
        if e == "node found": self._set("found", wording("pairing.foundBringing"))
        elif e == "grant security classes":
            req = (ev.get("requested_grant") or {})
            classes = req.get("securityClasses") or req.get("security_classes") or []
            asyncio.create_task(self._grant(classes, bool(req.get("clientSideAuth") or req.get("client_side_auth"))))
        elif e == "validate dsk and enter pin" and self._answers(ev.get("dsk")):
            asyncio.create_task(self._answer())
        elif e == "validate dsk and enter pin":
            self._set("pin", wording("pairing.pinAsk"), needs="pin", dsk=ev.get("dsk"))
        elif e == "node added":
            node = ev.get("node") or {}
            self._set("found", (wording("pairing.foundAskingInsecure") if ev.get("low_security") else wording("pairing.foundAsking")), device={"id": node.get("node_id"), "name": None})
        elif e == "interview stage completed":
            self._set("found", wording("pairing.gettingToKnow", stage=ev.get('stage')))
        elif e == "device registered":
            dev = ev.get("device") or {}
            name = dev.get("name_by_user") or dev.get("name") or " ".join(x for x in (dev.get("manufacturer"), dev.get("model")) if x) or wording("pairing.theDevice")
            self.session["device"] = {"id": dev.get("id"), "name": name}
            kept, self._kept = self._kept, None
            if kept and time.time() - kept["at"] < KEPT_FOR and dev.get("id"):
                self.session["device"]["name"] = kept["name"] or name
                asyncio.create_task(self._put_back(dev["id"], kept))
        elif e == "interview completed":
            name = (self.session.get("device") or {}).get("name") or wording("pairing.theDevice")
            self._set("done", wording("pairing.joinedNamed", name=name))
            self.hub.log.add("home", "device", None, name, source="user", detail={"paired": "zwave"})
            asyncio.create_task(self.stop())
        elif e == "interview failed":
            self._set("failed", wording("pairing.couldNotLearn"))
        elif e in ("inclusion failed", "inclusion aborted"):
            self._set("failed", wording("pairing.didNotComplete"))
        elif e == "inclusion stopped" and self.session and self.session["state"] == "listening":
            self._set("closed", wording("pairing.stopped"))

    # ---- by the code on the switch ----
    async def _start_by_code(self, code: str):
        self._entry = await self._zwave_entry()
        try: info = await self.hub.ha.send("zwave_js/parse_qr_code_string", entry_id=self._entry, qr_code_string=code)
        except Exception as e:
            log.info("a code that could not be read as a switch's: %s", e)
            return self._set("failed", wording("pairing.codeNotUsable"))
        can = False
        if info.get("version") == 1:        # the kind of code a switch can join by on its own
            try: can = bool((await self.hub.ha.send("zwave_js/supports_feature", entry_id=self._entry, feature=0) or {}).get("supported"))
            except Exception: can = False
        if not can:
            # It still has to be tapped. The code has the 5 digits the taps would otherwise ask for.
            self._read = {"dsk": info.get("dsk") or "", "at": time.time()}
            return self._set("tap", wording("pairing.mustTap"))
        more = {}
        if LONG_RANGE in (info.get("supportedProtocols") or []):
            try:
                net = await self.hub.ha.send("zwave_js/network_status", entry_id=self._entry) or {}
                if (net.get("controller") or {}).get("supports_long_range"): more["protocol"] = LONG_RANGE
            except Exception: pass
        self._ours = await self._our_switches()
        await self.hub.ha.send("zwave_js/provision_smart_start_node", entry_id=self._entry, qr_provisioning_information=info, **more)
        self.session["until"] = time.time() + EXPECT
        if self._timer: self._timer.cancel()
        self._timer = asyncio.create_task(self._expect(EXPECT))
        self._set("expecting", wording("pairing.expecting"))

    async def _expect(self, seconds, every=5):
        """Nothing announces a switch that joins by itself, so look for one the house did not have."""
        seen_at, until = None, time.time() + seconds
        while time.time() < until:
            await asyncio.sleep(every)
            if not self.session or self.session["state"] not in ("expecting", "found"): return
            try: now = await self._our_switches()
            except Exception: continue
            new = [v for k, v in now.items() if k not in self._ours]
            if not new: continue
            seen_at = seen_at or time.time()
            name = new[0]["name"]
            # it is in the registry before it has said what it is, called after its number until then
            if re.match(r"^Node \d+$", name) and time.time() - seen_at < 90:
                if self.session["state"] != "found": self._set("found", wording("pairing.foundAsking"), device={"id": new[0]["hw"], "name": None})
                continue
            self._set("done", wording("pairing.joinedNamed", name=name), device={"id": new[0]["hw"], "name": name})
            self.hub.log.add("home", "device", None, name, source="user", detail={"paired": "zwave", "by": "code"})
            self._timer = None
            return
        self._timer = None
        if self.session and self.session["state"] == "expecting":
            self._set("later", wording("pairing.later"))

    def _answers(self, asked) -> bool:
        r = self._read
        if not r or time.time() - r["at"] > KNOWN_FOR or not asked or len(r["dsk"]) < 6: return False
        return r["dsk"][5:] == str(asked) or r["dsk"].endswith(str(asked))

    async def _answer(self):
        r, self._read = self._read, None
        try: await self.hub.ha.send("zwave_js/validate_dsk_and_enter_pin", entry_id=self._entry, pin=r["dsk"][:5])
        except Exception as e:
            log.warning("the code that was read did not answer: %s", e)
            self._set("pin", wording("pairing.pinAsk"), needs="pin")

    # ---- letting go: a switch that was set up somewhere else, and one of ours that is leaving ----
    async def _listen_to_free(self, state: str, text: str, seconds: int, **more):
        """Put the radio where a tapped switch is told to let go of its hub, whichever hub that is."""
        if self.session and self.session["state"] in LIVE: await self.stop()
        self.session = {"kind": "zwave", "state": "working", "text": wording("pairing.oneMoment"), "device": None, "needs": None, "until": None, **more}
        self._removed, self._asked_stop = None, False
        try:
            self._entry = await self._zwave_entry()
            self._ours = await self._our_switches()
            self._sub = await self.hub.ha.subscribe("zwave_js/remove_node", self._on_free, entry_id=self._entry)
        except Exception as e:
            log.warning("could not start freeing: %s", e)
            self._set("failed", str(e) if isinstance(e, Said) else wording("pairing.couldNotStart"))
            return self.status()
        self.session["until"] = time.time() + seconds
        if self._timer: self._timer.cancel()
        self._timer = asyncio.create_task(self._unheard(seconds))
        self._set(state, text)
        return self.status()

    async def free(self) -> dict:
        return await self._listen_to_free("freeing", wording("pairing.tapToFree"), FREE)

    async def leave(self, hw: str, name: str) -> dict:
        """One of the house's own is being removed, and has to hear it."""
        return await self._listen_to_free("leaving", wording("pairing.waitingForTaps", name=name), LEAVE, device={"id": hw, "name": name})

    async def gone(self, hw: str, name: str):
        """Remove one that cannot be told: broken, or already off the wall. The radio checks that it really
        is not answering, and refuses otherwise -- a switch that still answers has to be told."""
        if self.session and self.session["state"] in LIVE: await self.stop()
        try: await self.hub.ha.send("zwave_js/remove_failed_node", device_id=hw)
        except Exception as e:
            log.info("%s would not go as gone: %s", name, e)
            raise ValueError(wording("pairing.stillAnswering", name=name))
        self.hub.log.add("home", "device", None, "forgotten", source="user", detail={"name": name, "untold": True})

    async def _our_switches(self) -> dict[int, dict]:
        rows = await self.hub.ha.send("config/device_registry/list") or []
        out = {}
        for d in rows:
            if self._entry not in (d.get("config_entries") or []): continue
            for ident in d.get("identifiers") or []:
                m = NODE.match(str(ident[1])) if len(ident) == 2 and ident[0] == "zwave_js" else None
                if m: out[int(m.group(1))] = {"hw": d.get("id"), "name": d.get("name_by_user") or d.get("name") or wording("pairing.aSwitch"), "room": d.get("area_id")}
        return out

    async def _unheard(self, seconds):
        await asyncio.sleep(seconds)
        s = self.session
        if not s or s["state"] not in ("freeing", "leaving"): return
        leaving, name = s["state"] == "leaving", (s.get("device") or {}).get("name")
        await self.stop()
        self._set("closed", wording("pairing.tapsNotHeard", name=name) if leaving
                  else wording("pairing.tapNotHeard"))

    def _on_free(self, ev):
        s = self.session
        if not s or s["state"] not in ("freeing", "leaving"): return
        e = ev.get("event")
        if e == "node removed":
            self._removed = (ev.get("node") or {}).get("node_id")
            asyncio.create_task(self._one_of_ours_left(self._removed))
        elif e == "exclusion stopped":
            # The radio stops by itself once a switch has answered. One of ours is dealt with above; anything
            # else that answered was tied to some other hub, and is free now.
            if self._asked_stop or self._removed is not None: return
            asyncio.create_task(self._freed_a_stranger())
        elif e == "exclusion failed":
            self._set("failed", wording("pairing.radioCouldNot"))

    async def _freed_a_stranger(self):
        leaving, name = self.session["state"] == "leaving", (self.session.get("device") or {}).get("name")
        await self._close_stream()
        if leaving: self._set("failed", wording("pairing.differentSwitch", name=name))
        else: self._set("freed", wording("pairing.letGo"))

    async def _one_of_ours_left(self, node_id):
        s = self.session
        was = self._ours.get(node_id) or {"hw": None, "name": wording("pairing.aSwitch"), "room": None}
        meant = (s.get("device") or {}).get("id") if s["state"] == "leaving" else None
        await self._close_stream()
        if meant and was["hw"] == meant:
            self._set("left", wording("pairing.gone", name=was['name']))
            self.hub.log.add("home", "device", None, "forgotten", source="user", detail={"name": was["name"]})
            return
        # Not the one that was meant: it was in this house a moment ago and nobody asked for it to go.
        self._kept = {**was, "at": time.time()}
        if meant: self._set("failed", wording("pairing.wrongOneTaken", was=was['name'], meant=s['device']['name']))
        else: self._set("freed", wording("pairing.oursFreed", name=was['name']), ours=True)

    async def _close_stream(self):
        if self._timer: self._timer.cancel(); self._timer = None
        if self._sub is not None:
            try: await self.hub.ha.unsubscribe(self._sub)
            except Exception: pass
            self._sub = None

    async def _put_back(self, hw: str, kept: dict):
        """A switch of the house's that was freed by mistake has joined again, as a new thing with no name
        and no room. Give it the ones it had."""
        try: await self.hub.ha.send("config/device_registry/update", device_id=hw, name_by_user=kept["name"], area_id=kept["room"])
        except Exception as e: log.warning("could not put %s back where it was: %s", kept.get("name"), e)

    async def _grant(self, classes, csa):
        try: await self.hub.ha.send("zwave_js/grant_security_classes", entry_id=self._entry, securityClasses=classes, clientSideAuth=csa)
        except Exception as e: log.warning("grant failed: %s", e)

    async def pin(self, pin: str) -> dict:
        if not self.session or self.session.get("needs") != "pin": raise ValueError(wording("pairing.noCodeAsked"))
        if not (pin.isdigit() and len(pin) == 5): raise ValueError(wording("pairing.fiveDigits"))
        await self.hub.ha.send("zwave_js/validate_dsk_and_enter_pin", entry_id=self._entry, pin=pin)
        self._set("found", wording("pairing.checkingCode"), needs=None)
        return self.status()

    # ---- Matter, with the code on the device ----
    # A code from another app's sharing menu (Google Home's) opens a window on a thing that is already on the
    # Wi-Fi, so it is looked for there only; a new thing may still be waiting over Bluetooth.
    async def _start_matter(self, code: str, shared: bool = False):
        code = code.strip()
        if not code: raise Said(wording("pairing.matterCodeNeeded"))
        self._set("working", wording("pairing.matterTalking"))
        self._timer = asyncio.create_task(self._commission(code, shared))

    async def _commission(self, code, shared=False):
        try:
            await self.hub.ha.send("matter/commission", code=code, network_only=shared)
            self._set("done", wording("pairing.matterJoined"))
            self.hub.log.add("home", "device", None, "Matter device", source="user", detail={"paired": "matter"})
        except Exception as e:
            msg = str(e)
            self._set("failed", wording("pairing.sharedFailed" if shared else "pairing.matterFailed") + (f" ({msg})" if msg else ""))
