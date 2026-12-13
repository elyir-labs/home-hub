# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The house on an Elyir account (design/account-signin/, B, 12 December 2026).

A person signs in to the Houses app with their Elyir account, the same one as Elyir Bench, and every house they
belong to opens without a code. The account only vouches for who somebody is and which houses they were invited
to: it hands their phone a pass good once for two minutes, and this house checks the pass with the account and
lets the phone in itself. So the house keeps the final word. It keeps its own list of phones, says each arrival on
every screen, and drops a phone the moment the account says its person was taken off the house or signed out.

The house joins an account once, with a code from a signed-in phone that can already change things, and from then
on tells the account every few minutes its name and where it answers. A house that never joins works as before:
the passcode, and a yes at the wall. Nothing here is on the wall in the word "Account", which is already the page
for the services the house signed into.
"""
import asyncio, json, logging, os, re, time, urllib.error, urllib.request
from pathlib import Path

from .settings import DATA

log = logging.getLogger("hub.elyir")

API = os.environ.get("HUB_ACCOUNT_API") or "https://cloud.elyir.app"
EVERY = 5 * 60
ROLES = ("owner", "change", "use")
PLACES = ("home", "anywhere")
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$")
UNREACHABLE = "The Elyir account isn't reachable right now. Try again in a minute."


class AccountError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def can_change(role: str | None) -> bool:
    return role in ("owner", "change")


class ElyirAccount:
    def __init__(self, hub, path: Path | None = None, api: str = API):
        self.hub, self.api = hub, api.rstrip("/")
        self.path = path or DATA / "elyir-account.json"
        try: self.state = json.loads(self.path.read_text()) if self.path.exists() else {}
        except Exception: self.state = {}

    # ---- what the house holds ----
    @property
    def linked(self) -> bool:
        """On a person's account. A house made known only to be paid for (adopt) isn't, until somebody pays."""
        return bool(self.state.get("token")) and not self.state.get("unowned")

    @property
    def token(self) -> str | None:
        return self.state.get("token") or None

    def adopt(self, hub: str, token: str) -> None:
        """Known to the account so that its away from home can be paid for, with nobody in it yet (address.py)."""
        if self.token: return
        self.state = {"hub": hub, "token": token, "unowned": True, "members": []}
        self._save()

    def owned(self) -> None:
        """Somebody paid, and is the house's owner on the account now. The next check fetches who."""
        if not self.state.get("unowned"): return
        self.state.pop("unowned")
        self.state["linked"] = time.time()
        self._save()
        self.hub.log.add("house", "elyir", None, "on an Elyir account", source="user", detail={})

    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f: f.write(json.dumps(self.state, indent=1))
        os.replace(tmp, self.path)

    def public(self, full: bool) -> dict:
        """What a screen is told. Who the house belongs to is the household's, so a phone that can't let others in
        hears only whether the house is on an account."""
        out = {"linked": self.linked}
        if full and self.linked:
            out["members"] = self.state.get("members") or []
            out["checked"] = self.state.get("checked")
        return out

    def _door(self) -> dict:
        a = self.hub.address
        return {"name": self.hub.settings.get("home_name") or "Home", "label": a.house() or "", "lan": a.lan_name() or ""}

    # ---- talking to the account ----
    def _call(self, method: str, path: str, body: dict | None = None, token: str | None = None) -> dict:
        req = urllib.request.Request(f"{self.api}{path}", method=method, data=json.dumps(body or {}).encode(),
                                     headers={"Content-Type": "application/json", "User-Agent": "Elyir home hub"})
        if token: req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req, timeout=15) as r: return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            try: why = json.loads(e.read() or b"{}").get("error") or ""
            except Exception: why = ""
            raise AccountError(e.code, why or UNREACHABLE)
        except Exception:
            raise AccountError(503, UNREACHABLE)

    async def call(self, method: str, path: str, body: dict | None = None, hub_token: bool = True) -> dict:
        if hub_token and not self.linked: raise AccountError(409, "This house isn't on an Elyir account.")
        got = await asyncio.to_thread(self._call, method, path, body, self.state.get("token") if hub_token else None)
        return got

    # ---- joining and leaving ----
    async def link(self, code: str) -> dict:
        """A code from a signed-in phone that can already change things here: the house is that person's from now on."""
        if self.linked: raise AccountError(409, "This house is on an Elyir account already.")
        code = (code or "").strip()
        if not code or len(code) > 200: raise AccountError(400, "That code isn't right. Make a new one.")
        # A house made known only to be paid for is claimed by the code rather than made again.
        got = await asyncio.to_thread(self._call, "POST", "/v1/hubs", {"code": code, **self._door()}, self.token)
        if not str(got.get("token") or "").startswith("hb_"): raise AccountError(503, UNREACHABLE)
        self.state = {"hub": got.get("hub"), "token": got["token"], "linked": time.time(), "members": []}
        self._save()
        self.hub.log.add("house", "elyir", None, "on an Elyir account", source="user", detail={})
        await self.check()
        return self.public(True)

    async def unlink(self, tell: bool = True) -> None:
        """Off the account: Start over, Moving out, or somebody who can change things here saying so. The account is
        told when it can be; the house forgets either way, and the phones that came in with it go."""
        if not self.token: return
        if tell:
            try: await asyncio.to_thread(self._call, "DELETE", "/v1/hubs/self", None, self.token)
            except AccountError as e: log.warning("the account wasn't told the house left: %s", e)
        self.state = {}
        try: self.path.unlink()
        except FileNotFoundError: pass
        self.hub.phones.drop_accounts(lambda p: True, "the house left the Elyir account")
        self.hub.log.add("house", "elyir", None, "off the Elyir account", source="user", detail={})
        self._changed()

    # ---- letting a phone in ----
    async def admit(self, pass_: str, name: str, kind: str, away: bool) -> tuple[dict, str]:
        """A pass the account gave a signed-in phone, checked once with the account. A person invited for home only
        is let in on the Wi-Fi and nowhere else, as every phone has been."""
        if not self.linked: raise AccountError(409, "This house isn't on an Elyir account.")
        got = await self.call("POST", "/v1/hubs/passes/check", {"pass": (pass_ or "")[:200]})
        email, role, place = str(got.get("email") or "").lower(), got.get("role"), got.get("place")
        if not email or role not in ROLES or place not in PLACES: raise AccountError(403, "That pass isn't for this house, or has run out.")
        if away and place != "anywhere":
            raise AccountError(403, "This house lets you in at home. Open it on its Wi‑Fi once, and it’s on this phone.")
        return self.hub.phones.with_account(name, kind, email, role, place, str(got.get("session") or ""))

    # ---- who the house belongs to ----
    async def invite(self, email: str, role: str, place: str, by: str) -> dict:
        email = (email or "").strip().lower()
        if not EMAIL.match(email): raise AccountError(400, "That doesn't look like an email address.")
        if role not in ("use", "change"): raise AccountError(400, "Use the house, or change things too.")
        if place not in PLACES: raise AccountError(400, "At home only, or anywhere.")
        got = await self.call("POST", "/v1/hubs/invites", {"email": email, "role": role, "place": place, "by": (by or "")[:40]})
        self.hub.log.add("house", "elyir", None, "invited", source="user", detail={"email": email, "role": role, "place": place})
        await self.check()
        return got

    async def change(self, email: str, role: str | None = None, place: str | None = None) -> None:
        email = (email or "").strip().lower()
        body = {"email": email}
        if role is not None:
            if role not in ROLES: raise AccountError(400, "Use the house, or change things too.")
            body["role"] = role
        if place is not None:
            if place not in PLACES: raise AccountError(400, "At home only, or anywhere.")
            body["place"] = place
        await self.call("PATCH", "/v1/hubs/members", body)
        await self.check()

    async def remove(self, email: str) -> None:
        email = (email or "").strip().lower()
        await self.call("DELETE", "/v1/hubs/members", {"email": email})
        self.hub.phones.drop_accounts(lambda p: p["account"]["email"] == email, "taken off the house")
        await self.check()

    # ---- keeping in step ----
    async def check(self) -> None:
        """Tell the account where the house answers, and hear who belongs. A phone a person signed in on goes when
        they are taken off the house or that sign-in ends -- but only on a list that says so, never on a failure."""
        if not self.linked: return
        try: got = await self.call("POST", "/v1/hubs/door", self._door())
        except AccountError as e:
            if e.status == 401:   # the account no longer knows this house: removed there, so off it here too
                await self.unlink(tell=False)
            return
        members = [m for m in (got.get("members") or []) if isinstance(m, dict) and m.get("email")]
        self.state["members"], self.state["checked"] = members, time.time()
        self._save()
        self.hub.phones.follow_accounts({m["email"].lower(): m for m in members if m.get("state") == "member"},
                                        got.get("live") if isinstance(got.get("live"), list) else None)
        self._changed()

    async def watch(self):
        while True:
            try: await self.check()
            except Exception: log.exception("keeping in step with the Elyir account")
            await asyncio.sleep(EVERY)

    def _changed(self):
        try: self.hub._broadcast(json.dumps({"type": "elyir"}))
        except Exception: pass
