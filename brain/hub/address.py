# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Away from home: the house's own name on the maker's relay, and the switch that lets it be reached from outside.

Nobody chooses the name and no screen shows it (design/one-address/, B, 13 December 2026). People use the house
in Elyir Home with their Elyir account; underneath, each house still needs a name of its own so the relay can
carry its traffic without reading it and the browser keeps one house apart from another. The hub makes one up the
first time away from home is turned on. A house that chose a name before keeps it.

The house is complete without any of this. Reaching it away from home goes through the maker's relay,
which is an optional service somebody pays for (docs/service.md), and this module is the hub's half of
that conversation: take a name, keep the secret it came with, and ask the host to bring the tunnel up or down.
docs/away.md, step 4, is the build.

The secret is the house's whole credential to the relay and the service shows it exactly once, in the
answer to the claim. It is kept in brain-data, beside the passcode's hash, so a backup restored onto new
hardware is still the same house to the relay. It never goes to the panel.

The brain never runs docker. Turning outside on or off is a file the host is watching (away.request),
naming a want from a fixed pair, beside away.env carrying the values; host/away.sh checks every one of
them again before it writes a line of .env -- the same arrangement restart.request has, for the same
reason. Nothing here is on the path of a tap, a light or the panel coming up: with the service down the
house is exactly as it is now.

Paying is the Elyir account's (design/paying/, B): the page the offer names is account.elyir.com/hub. The hub's one
token on the account is elyir.py's: a house already on an account asks it for the wall's code, and one that isn't
is made known there first, with nobody in it, and whoever pays becomes its owner. The wall's code carries a
short-lived code for that page, never the token. Once somebody has paid, the hub asks the
account for a ticket every day and takes it to the relay itself, with its own secret, so the hub still has no
opinion about money: a ticket either carries the name or the name runs out.
"""
import json, logging, os, re, secrets, time, urllib.error, urllib.parse, urllib.request

from .settings import DATA
from .words import wording

log = logging.getLogger("hub.address")

API = os.environ.get("HUB_RELAY_API") or "https://api.elyir.app"
APP_HOME = "https://home.elyir.com"   # the Elyir Home app's own address (design/one-app/, A)
STATE = DATA / "address.json"      # {"house", "secret", "relay": {"addr", "token"}, "zone", "claimed", "want"}
VALUES = DATA / "away.env"         # what host/away.sh writes into .env, checked again there
REQUEST = DATA / "away.request"    # the host's home-hub-away.path is watching for exactly this
DONE = DATA / "away.json"          # host/away.sh's answer: what it did and when
OFFER_EVERY, STATUS_EVERY = 600, 60
PAID_EVERY = 600              # who pays and until when, for This hub
CARRY_WAITING = 5             # while somebody may be paying right now, how often the account is asked
RENEW_BEFORE = 20 * 86400     # a ticket is asked for again once the name is carried for less than this

HOUSE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$")
SECRET = re.compile(r"^[A-Za-z0-9_-]{16,128}$")
HOST = re.compile(r"^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$")


HIDDEN_LETTERS = "abcdefghjkmnpqrstvwxyz23456789"


def hidden_name() -> str:
    """h-7f3k2qmx: a name nobody reads, so it is made of letters nobody would pick, and is never anybody else's guess."""
    return "h-" + "".join(secrets.choice(HIDDEN_LETTERS) for _ in range(8))


class Unreachable(Exception):
    """The service did not answer. Said as a sentence, because it is the one failure a household can see."""


def _http(method: str, path: str, body: dict | None = None, secret: str | None = None, timeout: float = 8.0):
    """A path is the relay's service; a whole https address is the account's, which the offer named."""
    url = path if path.startswith("https://") else API.rstrip("/") + path
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", "User-Agent": "home-hub",
                                          **({"Authorization": f"Bearer {secret}"} if secret else {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:   # noqa: S310 -- API is ours, https, set by the maker
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw) if raw else None
        except ValueError: return e.code, None
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise Unreachable(wording("address.serviceDown")) from e


class Address:
    def __init__(self, hub, fetch=_http, now=time.time):
        self.hub, self.fetch, self.now = hub, fetch, now
        self._offer: tuple[float, dict] | None = None
        self._status: tuple[float, dict] | None = None
        self._paid: tuple[float, dict] | None = None
        self._tried = self._paying_until = 0.0
        self._turn: tuple[float, list] | None = None

    # ---- what is kept ----
    def _state(self) -> dict:
        try: return json.loads(STATE.read_text()) if STATE.exists() else {}
        except ValueError: return {}

    def _save(self, state: dict):
        STATE.parent.mkdir(parents=True, exist_ok=True)
        tmp = STATE.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=1))
        os.chmod(tmp, 0o600)
        os.replace(tmp, STATE)

    # ---- what the panel may offer ----
    def offer(self) -> dict:
        """Whether to offer an address at all, at what price, and where it is paid for.

        Closed until the service says it is open -- an address nobody can pay for is a promise the house
        cannot keep. HUB_AWAY_OFFER=on is the maker's own hub, carried by hand before payments exist: the
        panel then offers it with no price and no payment page, and the house waits to be turned on.
        """
        if os.environ.get("HUB_AWAY_OFFER") == "on":
            return {"open": True, "price": None, "pay": None, "by_hand": True}
        if self._offer and self.now() - self._offer[0] < OFFER_EVERY: return self._offer[1]
        try: code, body = self.fetch("GET", "/offer")
        except Unreachable: return {"open": False, "price": None, "pay": None}
        out = {"open": bool(body and body.get("open")), "price": (body or {}).get("price"), "pay": (body or {}).get("pay")} if code == 200 else {"open": False, "price": None, "pay": None}
        self._offer = (self.now(), out)
        return out

    # ---- taking one, and keeping it ----
    def claim(self, name: str = "", who: str = "the wall") -> dict:
        """Take a name for the house: the one given, or one made up here when none is (every new house since B)."""
        if self._state().get("house"): raise ValueError(wording("address.alreadyHas"))
        for _ in range(1 if name else 4):
            code, body = self.fetch("POST", "/houses", {"name": (name or hidden_name()).strip().lower()})
            if code != 409: break
        if code == 409: raise LookupError((body or {}).get("detail") or {"why": "taken", "suggestions": []})
        if code == 422: raise ValueError((body or {}).get("detail") or wording("address.notAnAddress"))
        if code == 429: raise ValueError((body or {}).get("detail") or wording("address.tooManyTries"))
        if code != 201 or not body: raise Unreachable(wording("address.couldNotTake"))
        relay = body.get("relay") or {}
        state = {"house": body["name"], "secret": body["secret"], "zone": body["address"].split(".", 1)[1],
                 "relay": {"addr": relay.get("addr") or "", "token": relay.get("token") or ""}, "claimed": self.now(), "want": "on"}
        self._save(state)
        self._status = None
        self.hub.log.add("home", "address", None, "claimed", source="hub", detail={"address": body["address"], "who": who})
        self._ask_host("on", state)
        # The name is the house's now, whatever the payment page says: a claim that failed here would be one that
        # cannot be made again. The wall asks /address/pay for the link once the page answers.
        try: pay = self.pay_link()
        except Unreachable: pay = None
        return {**self.summary(), "pay": pay}

    # ---- paying, from an Elyir account ----
    def _account(self) -> str | None:
        """The account's origin: the one the payment page is on. None while nothing can be paid for."""
        pay = self.offer().get("pay") or ""
        u = urllib.parse.urlsplit(pay)
        return f"https://{u.netloc}" if u.scheme == "https" and u.netloc else None

    def _token(self) -> tuple[str, str] | None:
        """Where the account answers and the house's token there, once the house is known to it."""
        el = self.hub.elyir
        return (self._account() or el.api, el.token) if el.token else None

    def pay_link(self) -> str | None:
        """The page the wall's code opens: the offer's payment page, told this house by a code that runs out within the
        hour. A house not on an account is made known to it the first time; a fresh code every time after."""
        s, api, pay = self._state(), self._account(), self.offer().get("pay")
        if not s.get("house") or not api: return None
        door = {"name": self.hub.settings.get("home_name") or wording("api.houseNameFallback"), "label": s["house"], "lan": self.lan_name() or ""}
        if self.hub.elyir.token:
            code, body = self.fetch("POST", f"{api}/v1/hub/code", door, secret=self.hub.elyir.token)
        else:
            code, body = self.fetch("POST", f"{api}/v1/hub", door)
            if code == 200 and body and SECRET.match(str(body.get("token", "")).removeprefix("hb_")):
                self.hub.elyir.adopt(str(body.get("hub") or ""), body["token"])
        if code != 200 or not body or not body.get("code"): raise Unreachable(wording("address.payDown"))
        self._paying_until = self.now() + 3600
        return f"{pay}{'&' if '?' in pay else '?'}{urllib.parse.urlencode({'c': body['code']})}"

    def carry(self) -> bool:
        """Ask the account for a ticket and take it to the relay. False, quietly, when nothing is paid or nobody answers."""
        s, acct = self._state(), self._token()
        if not s.get("house") or not acct: return False
        self._tried = self.now()
        try:
            code, body = self.fetch("POST", f"{acct[0]}/v1/hub/ticket", {}, secret=acct[1])
            if code != 200 or not body or not body.get("ticket"): return False
            code, _ = self.fetch("POST", f"/houses/{s['house']}/carry", {"ticket": body["ticket"]}, secret=s["secret"])
        except Unreachable:
            return False
        if code == 200:
            self._status = self._paid = None
            self.hub.elyir.owned()        # whoever paid is in the house now
        return code == 200

    def renew(self) -> bool:
        """Every few hours from the hub's own loop: a ticket once the name is carried for less than RENEW_BEFORE."""
        s = self._state()
        if not s.get("house") or not self._token(): return False
        until = self.status().get("entitled_until") or 0
        return until - self.now() < RENEW_BEFORE and self.carry()

    def paid(self) -> dict:
        """Who pays, how much and until when, as the account says: for This hub. Cached for ten minutes."""
        acct = self._token()
        if not acct: return {}
        if self._paid and self.now() - self._paid[0] < PAID_EVERY: return self._paid[1]
        try: code, body = self.fetch("GET", f"{acct[0]}/v1/hub", secret=acct[1])
        except Unreachable: return self._paid[1] if self._paid else {}
        plan = (body or {}).get("plan") or {}
        out = {"payer": body.get("payer"), "price": plan.get("price"), "paid_until": plan.get("until"),
               "cancels": bool(plan.get("cancels")), "free": bool(plan.get("free"))} if code == 200 and body else {}
        self._paid = (self.now(), out)
        return out

    def status(self) -> dict:
        """What the service says about this house: carried or not, and until when. Cached for a minute."""
        s = self._state()
        if not s.get("house"): return {}
        if self._status and self.now() - self._status[0] < STATUS_EVERY: return self._status[1]
        try: code, body = self.fetch("GET", f"/houses/{s['house']}", secret=s["secret"])
        except Unreachable: return self._status[1] if self._status else {}
        out = {k: (body or {}).get(k) for k in ("carried", "held_until", "entitled_until")} if code == 200 else {"lost": True}
        relay = (body or {}).get("relay") or {}
        if code == 200 and relay and relay != s.get("relay"):
            s["relay"] = {"addr": relay.get("addr") or "", "token": relay.get("token") or ""}
            self._save(s)
            if s.get("want") == "on": self._ask_host("on", s)      # the relay moved or its token changed: follow it
        self._status = (self.now(), out)
        return out

    def video_relay(self) -> list[dict]:
        """The relay's video relay, as ICE servers, for a phone watching a camera away from home (docs/away-video.md).
        Empty when the house isn't carried or the service can't say; the phone then tries without it. Each login
        lasts hours, so one is kept until an hour before it runs out."""
        s = self._state()
        if not s.get("house") or s.get("want") != "on": return []
        if self._turn and self.now() < self._turn[0]: return self._turn[1]
        try: code, body = self.fetch("POST", f"/houses/{s['house']}/turn", {}, secret=s["secret"])
        except Unreachable: return self._turn[1] if self._turn and self.now() < self._turn[0] + 3600 else []
        if code != 200 or not isinstance((body or {}).get("iceServers"), list):
            self._turn = (self.now() + 600, []); return []
        self._turn = (float(body.get("until") or 0) - 3600, body["iceServers"])
        return body["iceServers"]

    def turn(self, on: bool, who: str = "the wall") -> dict:
        s = self._state()
        if not s.get("house"): raise ValueError(wording("address.noneYet"))
        s["want"] = "on" if on else "off"
        self._save(s)
        self.hub.log.add("home", "address", None, "on" if on else "off", source="hub", detail={"who": who})
        self._ask_host(s["want"], s)
        return self.summary()

    def forget(self, who: str = "the wall") -> dict:
        """Give the name back. The house stops being reachable from outside and the name is anyone's."""
        s = self._state()
        if not s.get("house"): return self.summary()
        try: self.fetch("DELETE", f"/houses/{s['house']}", secret=s["secret"])
        except Unreachable: pass      # the service lets an unpaid name go on its own; forgetting here is what matters
        # Nobody keeps paying for a name the house gave back. The account ends the plan at the end of what is paid; and
        # if it never hears this (the hub was offline, or erased mid-way), it ends a plan whose house has stopped asking
        # for tickets on its own (docs/service.md, When a house stops).
        acct = self._token()
        if acct:
            try: self.fetch("DELETE", f"{acct[0]}/v1/hub", secret=acct[1])
            except Unreachable: pass
        self._ask_host("forget", {})      # off, and the secret taken out of .env as well
        STATE.unlink(missing_ok=True)
        self._status = None
        self.hub.log.add("home", "address", None, "released", source="hub", detail={"who": who})
        return self.summary()

    def _ask_host(self, want: str, s: dict):
        """away.env with the values, then away.request with the want -- on, off, or forget. The host checks both again."""
        house, secret = s.get("house", ""), s.get("secret", "")
        relay = s.get("relay") or {}
        lines = {"HUB_AWAY_HOUSE": house, "HUB_RELAY_SECRET": secret, "HUB_RELAY_TOKEN": relay.get("token", ""),
                 "HUB_RELAY_ADDR": relay.get("addr", ""), "HUB_AWAY_ZONE": s.get("zone", "")}
        ok = HOUSE.match(house) and SECRET.match(secret) and SECRET.match(lines["HUB_RELAY_TOKEN"]) and HOST.match(lines["HUB_RELAY_ADDR"]) and HOST.match(lines["HUB_AWAY_ZONE"])
        if want == "on" and not ok:
            log.warning("not asking the host to turn outside on: the service's answer did not look right")
            return
        tmp = VALUES.with_suffix(".tmp")
        tmp.write_text("".join(f"{k}={v}\n" for k, v in lines.items()) if ok else "")
        os.chmod(tmp, 0o600)
        os.replace(tmp, VALUES)
        REQUEST.write_text(json.dumps({"at": self.now(), "want": want}))

    def public_origin(self) -> str | None:
        """https://<house>.<zone>, once the house has an address: the one origin allowed to call this hub across names."""
        st = self._state()
        return f"https://{st['house']}.{st['zone']}" if st.get("house") and st.get("zone") else None

    def app_origin(self) -> str | None:
        """https://home.elyir.com: Elyir Home, the one app a phone keeps every house in (design/one-app/, A), and where a
        phone is sent into it. It exists exactly when the house has an address -- a house with none is never in it."""
        st = self._state()
        return APP_HOME if st.get("house") and st.get("zone") else None

    def app_origins(self) -> set[str]:
        """Every address the app is served from: its own, and houses.<zone>, where an old Home Screen app is left as it is
        (design/home-move/, A). Both are the same app, and a phone may hold its houses in either."""
        st = self._state()
        return {APP_HOME, f"https://houses.{st['zone']}"} if st.get("house") and st.get("zone") else set()

    def house(self) -> str | None:
        """The house's label in the zone (`jordan` of jordan.elyir.app): how the app names the house to claim from."""
        return self._state().get("house") or None

    def secret(self) -> str | None:
        """The house's credential to the maker's services. Never to the panel: pusher.py hands it only to the sender."""
        return self._state().get("secret") or None

    def lan_name(self) -> str | None:
        """The house's name at home, as host/away.sh last wrote it into .env -- read from the driver layer the brain
        can see, because away.sh writes it after the brain started and the brain's own environment would be stale."""
        if not self._state().get("house"): return None
        env = os.path.join(os.environ.get("HUB_DRIVER") or "/driver", ".env")
        try:
            with open(env) as f:
                for line in f:
                    if line.startswith("HUB_LAN_NAME="):
                        v = line.split("=", 1)[1].strip()
                        return v if HOST.match(v) and ".home." in v else None
        except OSError: return None
        return None

    # ---- what the panel shows ----
    def summary(self) -> dict:
        s = self._state()
        try: done = json.loads(DONE.read_text()) if DONE.exists() else {}
        except ValueError: done = {}
        out = {"offer": self.offer(), "house": s.get("house")}
        if s.get("house"):
            if self.now() < self._paying_until and self.now() - self._tried >= CARRY_WAITING and not self.status().get("carried"):
                self.carry()      # somebody may have just paid on their phone: the wall moves on without waiting for the day's ticket
            out |= {"address": f"{s['house']}.{s['zone']}", "want": s.get("want"), "on": done.get("on") is True and done.get("house") == s["house"],
                    "waiting": REQUEST.exists(), **self.status(), "paid": self.paid() or None}
        return out
