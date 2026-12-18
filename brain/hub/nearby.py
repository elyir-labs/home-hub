# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A hub with no network, set up by a phone standing beside it, over Bluetooth (design/app-setup/, A).

Elyir Home reads the code on the hub's label, and the phone and the hub prove to each other that they both
hold its password without ever sending it: SPAKE2 (RFC 9382, P-256), so somebody listening learns nothing and
somebody guessing gets one guess per try. The key it agrees seals everything after it, the house's Wi-Fi
password included. Then the phone asks what the hub can hear and hands it one; the joining itself is the
host's, through Network, exactly as the hub's own Wi-Fi does it (design/setup-network/, A).

The hub offers this only while it is on no network: the host writes `network.nearby` and the label's password
beside it then, and takes them away once the hub is home. The protocol is docs/apps.md's "Setting up a hub
from the app"; the Bluetooth half is nearby_bluez.py, and the shell in the store app carries bytes only.
"""
import asyncio, hashlib, hmac, json, logging, os, struct, time
from pathlib import Path

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from ecdsa import NIST256p
from ecdsa.ellipticcurve import INFINITY, PointJacobi

from .settings import DATA

log = logging.getLogger("hub.nearby")

NEARBY = DATA / "network.nearby"          # the host: this hub is on no network, and its name
LABEL = DATA / "network.label-key"        # the host: the label's password, root's alone, only while it is

SERVICE = "6e1f0001-4c2b-4f61-9a3e-6c7970686f6e"
INBOX = "6e1f0002-4c2b-4f61-9a3e-6c7970686f6e"     # the phone writes here
OUTBOX = "6e1f0003-4c2b-4f61-9a3e-6c7970686f6e"    # the hub notifies here
ABOUT = "6e1f0004-4c2b-4f61-9a3e-6c7970686f6e"     # read: {v, name, proof}

VERSION = 1
PHONE, HUB = b"elyir home", b"elyir hub"
TRIES, TRIES_WINDOW, REST = 20, 600, 600   # one guess per hello: at most twenty in ten minutes, then a rest
JOIN_WAIT = 240

G, ORDER = NIST256p.generator, NIST256p.order
M = PointJacobi.from_bytes(NIST256p.curve, bytes.fromhex("02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f"))
N = PointJacobi.from_bytes(NIST256p.curve, bytes.fromhex("03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49"))


# ---------------------------------------------------------------- SPAKE2, RFC 9382, P-256, SHA-256, HKDF, HMAC

def password_scalar(code: str) -> int:
    """The label's eight characters as w. Spaces, dashes and case are how people copy it, not part of it."""
    plain = "".join(c for c in code.upper() if c.isalnum())
    return int.from_bytes(hashlib.sha512(b"elyir hub setup v1\0" + plain.encode()).digest(), "big") % ORDER


def _enc(p) -> bytes:
    return p.to_bytes("uncompressed")


def _dec(data: bytes):
    if len(data) != 65 or data[0] != 4: raise ValueError("not an uncompressed point")
    try: p = PointJacobi.from_bytes(NIST256p.curve, data)
    except Exception as e: raise ValueError("not a point on P-256") from e
    # from_bytes takes any x and y; a point off the curve would leak the hub's secret a bit at a time.
    if p == INFINITY or not NIST256p.curve.contains_point(p.x(), p.y()): raise ValueError("not a point on P-256")
    return p


def _len(b: bytes) -> bytes:
    return struct.pack("<Q", len(b)) + b


def transcript(a: bytes, b: bytes, pa: bytes, pb: bytes, k: bytes, w: int) -> bytes:
    return b"".join(_len(x) for x in (a, b, pa, pb, k, w.to_bytes(32, "big")))


def keys(tt: bytes, aad: bytes = b"") -> dict:
    h = hashlib.sha256(tt).digest()
    ke, ka = h[:16], h[16:]
    kc = HKDF(hashes.SHA256(), 32, None, b"ConfirmationKeys" + aad).derive(ka)
    return {"ke": ke, "ca": hmac.new(kc[:16], tt, "sha256").digest(), "cb": hmac.new(kc[16:], tt, "sha256").digest()}


def first(w: int, x: int, mask=M) -> bytes:
    return _enc(G * x + mask * w)


def shared(w: int, mine: int, theirs: bytes, mask) -> bytes:
    k = (_dec(theirs) + mask * (ORDER - w)) * mine
    if k == INFINITY: raise ValueError("the point at infinity")
    return _enc(k)


def sealing(ke: bytes) -> tuple[AESGCM, AESGCM]:
    """(phone to hub, hub to phone): one key each way, so a message can never be sent back to its sender."""
    def one(info: bytes) -> AESGCM:
        return AESGCM(HKDF(hashes.SHA256(), 16, None, info).derive(ke))
    return one(b"elyir hub setup phone to hub"), one(b"elyir hub setup hub to phone")


def nonce(n: int) -> bytes:
    return b"\0\0\0\0" + n.to_bytes(8, "big")


# ---------------------------------------------------------------- frames: a message in pieces the size of the link

def pieces(message: bytes, mtu: int) -> list[bytes]:
    """Each piece is one write or one notification: a byte saying whether more follow, then up to mtu - 4."""
    room = max(16, mtu - 4)
    parts = [message[i:i + room] for i in range(0, len(message), room)] or [b""]
    return [bytes([1 if i < len(parts) - 1 else 0]) + p for i, p in enumerate(parts)]


class Joiner:
    """Puts the pieces of one message back together."""
    LIMIT = 8192

    def __init__(self):
        self.buf = b""

    def add(self, piece: bytes) -> bytes | None:
        if not piece: return None
        self.buf += piece[1:]
        if len(self.buf) > self.LIMIT: self.buf = b""; raise ValueError("a message too long to be one")
        if piece[0] & 1: return None
        out, self.buf = self.buf, b""
        return out


# ---------------------------------------------------------------- one phone, from hello to the hub being home

class Session:
    """What the hub says to one phone. Bytes in, messages out through `send`; nothing here knows it is Bluetooth."""

    def __init__(self, nearby: "Nearby", send):
        self.nearby, self.send = nearby, send
        self.state = "new"
        self.inn = self.out = None
        self.n_in = self.n_out = 0
        self.watch: asyncio.Task | None = None

    async def plain(self, m: dict):
        await self.send(json.dumps(m, separators=(",", ":")).encode())

    async def sealed(self, m: dict):
        data = self.out.encrypt(nonce(self.n_out), json.dumps(m, separators=(",", ":")).encode(), None)
        self.n_out += 1
        await self.send(data)

    async def take(self, data: bytes):
        try:
            if self.state == "open": return await self.request(self.open(data))
            m = json.loads(data)
            if not isinstance(m, dict): raise ValueError("not a message")
        except Exception:
            log.info("nearby: a message that could not be read; starting over")
            self.close()
            return await self.plain({"t": "no", "why": "unreadable"})
        if m.get("t") == "hello": return await self.hello(m)
        if m.get("t") == "cA" and self.state == "proving": return await self.confirm(m)
        await self.plain({"t": "no", "why": "order"})

    def open(self, data: bytes) -> dict:
        m = json.loads(self.inn.decrypt(nonce(self.n_in), data, None))
        self.n_in += 1
        if not isinstance(m, dict): raise ValueError("not a message")
        return m

    async def hello(self, m: dict):
        self.close()
        if m.get("v") != VERSION: return await self.plain({"t": "no", "why": "version", "v": VERSION})
        code = self.nearby.code()
        if not code: return await self.plain({"t": "no", "why": "home"})
        if not self.nearby.try_allowed(): return await self.plain({"t": "no", "why": "rest"})
        try:
            pa = bytes.fromhex(str(m.get("pA") or ""))
            w = password_scalar(code)
            y = int.from_bytes(os.urandom(48), "big") % (ORDER - 1) + 1
            pb = first(w, y, N)
            k = shared(w, y, pa, M)
        except Exception:
            return await self.plain({"t": "no", "why": "unreadable"})
        self.keys = keys(transcript(PHONE, HUB, pa, pb, k, w))
        self.state = "proving"
        await self.plain({"t": "pB", "pB": pb.hex(), "cB": self.keys["cb"].hex(), "name": self.nearby.name()})

    async def confirm(self, m: dict):
        try: good = hmac.compare_digest(bytes.fromhex(str(m.get("cA") or "")), self.keys["ca"])
        except ValueError: good = False
        if not good:
            self.close()
            return await self.plain({"t": "no", "why": "code"})
        self.inn, self.out = sealing(self.keys["ke"])
        self.keys, self.state = None, "open"
        log.info("nearby: a phone beside the hub holds its label")
        await self.sealed({"t": "ready", "name": self.nearby.name()})

    async def request(self, m: dict):
        t = m.get("t")
        if t == "scan":
            found = await self.nearby.net().scan()
            return await self.sealed({"t": "networks", "list": found.get("networks") or [], "can_change": bool(found.get("can_change"))})
        if t == "join":
            ssid, password = str(m.get("ssid") or "").strip(), str(m.get("password") or "")
            if not ssid: return await self.sealed({"t": "no-join", "ssid": "", "why": "name"})
            try: await self.nearby.join(ssid, password)
            except ValueError as e: return await self.sealed({"t": "no-join", "ssid": ssid, "why": "refused", "said": str(e)})
            if self.watch: self.watch.cancel()
            self.watch = asyncio.create_task(self.follow(ssid, time.time()))
            return await self.sealed({"t": "trying", "ssid": ssid})
        if t == "status": return await self.sealed(self.nearby.status())
        await self.sealed({"t": "no", "why": "unknown"})

    async def follow(self, ssid: str, since: float):
        """Tell the phone how the join went, in the host's own words for it."""
        end = since + JOIN_WAIT
        while time.time() < end:
            await asyncio.sleep(1)
            said = self.nearby.outcome(ssid, since)
            if said:
                try: await self.sealed(said)
                except Exception: log.info("nearby: the phone had gone before it could be told")
                return
        try: await self.sealed({"t": "no-join", "ssid": ssid, "why": "unreachable"})
        except Exception: pass

    def close(self):
        if self.watch: self.watch.cancel()
        self.state, self.inn, self.out, self.n_in, self.n_out, self.watch = "new", None, None, 0, 0, None


class Nearby:
    """Whether this hub offers itself over Bluetooth now, and what it says to the phone that came."""

    def __init__(self, hub, nearby: Path = NEARBY, label: Path = LABEL, radio=None):
        self.hub, self.nearby_path, self.label_path = hub, nearby, label
        self.radio_factory = radio
        self.radio = None
        self.tries: list[float] = []
        self.resting_until = 0.0

    def _host(self) -> dict:
        try:
            d = json.loads(self.nearby_path.read_text())
            return d if isinstance(d, dict) else {}
        except Exception:
            return {}

    def offered(self) -> bool:
        return bool(self._host().get("name")) and bool(self.code())

    def name(self) -> str:
        return str(self._host().get("name") or "")

    def code(self) -> str:
        try: return self.label_path.read_text().strip()
        except OSError: return ""

    def net(self):
        return self.hub.net

    def try_allowed(self, now: float | None = None) -> bool:
        now = time.time() if now is None else now
        if now < self.resting_until: return False
        self.tries = [t for t in self.tries if now - t < TRIES_WINDOW] + [now]
        if len(self.tries) > TRIES:
            self.resting_until, self.tries = now + REST, []
            log.info("nearby: too many tries; resting for ten minutes")
            return False
        return True

    async def join(self, ssid: str, password: str):
        hub = self.hub
        if getattr(hub, "driver", None) == "ready" and sum(1 for p in hub.bridge.pucks.values() if p.get("online")):
            await hub.bridge.move(ssid, password)
        hub.net.join(ssid, password)

    def outcome(self, ssid: str, since: float) -> dict | None:
        """On, refused, or not yet. Only a picture the host wrote after this join started counts."""
        host = self.hub.net._host()
        if float(host.get("at") or 0) <= since: return None
        s = self.hub.net.state()
        if s.get("moving"): return None
        if s.get("reverted") == ssid:
            return {"t": "no-join", "ssid": ssid, "why": s.get("reverted_why") or "unreachable"}
        if s.get("how") == "wifi" and s.get("ssid") == ssid:
            return {"t": "on", "ssid": ssid, "name": s.get("name"), "ip": s.get("ip")}
        return None

    def status(self) -> dict:
        s = self.hub.net.state()
        return {"t": "status", "how": s.get("how"), "ssid": s.get("ssid"), "moving": bool(s.get("moving")),
                "name": s.get("name"), "ip": s.get("ip")}

    async def run(self, every: float = 5):
        """Offer the hub while the host says it is on no network, and stop once it is home."""
        while True:
            try:
                want = self.offered()
                if want and not self.radio: await self.start()
                elif not want and self.radio: await self.stop()
            except Exception:
                log.exception("nearby: keeping the hub findable")
                await self.stop()
                await asyncio.sleep(60)
            await asyncio.sleep(every)

    async def start(self):
        factory = self.radio_factory
        if factory is None:
            try: from .nearby_bluez import Radio as factory
            except Exception as e:
                log.info("nearby: no Bluetooth here to be found by (%s)", e)
                self.radio_factory = factory = lambda *_: None
                return
        self.radio = factory(self)
        if self.radio is None: return
        try:
            await self.radio.start()
            log.info("nearby: %s can be set up from a phone beside it", self.name())
        except Exception as e:
            log.info("nearby: Bluetooth would not offer the hub (%s)", e)
            self.radio = None
            raise

    async def stop(self):
        radio, self.radio = self.radio, None
        if radio:
            try: await radio.stop()
            except Exception: log.exception("nearby: stopping")
            log.info("nearby: the hub is home, and no longer offered over Bluetooth")
