# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The hub as something a phone can find over Bluetooth, while it is on no network (nearby.py says when).

BlueZ, over the system bus the brain already reaches for the strips: one GATT service with an inbox the phone
writes to, an outbox the hub notifies on, and a line saying which hub this is; and an advertisement carrying
the service and the four letters on the label. Everything said through it is nearby.Session's.
"""
import asyncio, json, logging

from dbus_fast import BusType, Variant
from dbus_fast.aio import MessageBus
from dbus_fast.service import PropertyAccess, ServiceInterface, dbus_property, method

from .nearby import ABOUT, INBOX, OUTBOX, SERVICE, VERSION, Joiner, Session, pieces

log = logging.getLogger("hub.nearby")

ROOT = "/app/elyir/setup"
GATT_SERVICE, GATT_CHAR = "org.bluez.GattService1", "org.bluez.GattCharacteristic1"


class _Service(ServiceInterface):
    def __init__(self):
        super().__init__(GATT_SERVICE)

    @dbus_property(access=PropertyAccess.READ)
    def UUID(self) -> "s": return SERVICE

    @dbus_property(access=PropertyAccess.READ)
    def Primary(self) -> "b": return True


class _Characteristic(ServiceInterface):
    def __init__(self, uuid: str, flags: list[str], radio: "Radio"):
        super().__init__(GATT_CHAR)
        self.uuid, self.flags, self.radio, self.value = uuid, flags, radio, b""

    @dbus_property(access=PropertyAccess.READ)
    def UUID(self) -> "s": return self.uuid

    @dbus_property(access=PropertyAccess.READ)
    def Service(self) -> "o": return f"{ROOT}/s0"

    @dbus_property(access=PropertyAccess.READ)
    def Flags(self) -> "as": return self.flags

    @dbus_property(access=PropertyAccess.READ)
    def Value(self) -> "ay": return self.value

    @method()
    def ReadValue(self, options: "a{sv}") -> "ay":
        if self.uuid != ABOUT: return b""
        return json.dumps({"v": VERSION, "name": self.radio.nearby.name(), "proof": "label"}).encode()

    @method()
    def WriteValue(self, value: "ay", options: "a{sv}"):
        if self.uuid != INBOX: return
        device = options.get("device").value if "device" in options else ""
        mtu = options.get("mtu").value if "mtu" in options else 23
        self.radio.inbox.put_nowait((device, mtu, bytes(value)))

    @method()
    def StartNotify(self): pass

    @method()
    def StopNotify(self): pass

    def notify(self, data: bytes):
        self.value = data
        self.emit_properties_changed({"Value": data})


class _Objects(ServiceInterface):
    def __init__(self, radio: "Radio"):
        super().__init__("org.freedesktop.DBus.ObjectManager")
        self.radio = radio

    @method()
    def GetManagedObjects(self) -> "a{oa{sa{sv}}}":
        return self.radio.managed()


class _Advertisement(ServiceInterface):
    def __init__(self, short: str):
        super().__init__("org.bluez.LEAdvertisement1")
        self.short = short

    @dbus_property(access=PropertyAccess.READ)
    def Type(self) -> "s": return "peripheral"

    @dbus_property(access=PropertyAccess.READ)
    def ServiceUUIDs(self) -> "as": return [SERVICE]

    @dbus_property(access=PropertyAccess.READ)
    def LocalName(self) -> "s": return self.short

    @method()
    def Release(self): pass


class Radio:
    def __init__(self, nearby):
        self.nearby = nearby
        self.bus: MessageBus | None = None
        self.adapter = ""
        self.inbox: asyncio.Queue = asyncio.Queue()
        self.worker: asyncio.Task | None = None
        self.service = _Service()
        self.chars = {u: _Characteristic(u, f, self) for u, f in
                      ((INBOX, ["write", "write-without-response"]), (OUTBOX, ["notify"]), (ABOUT, ["read"]))}
        self.device, self.mtu, self.joiner, self.session = "", 23, Joiner(), None

    def paths(self) -> dict:
        return {f"{ROOT}/s0": self.service, **{f"{ROOT}/s0/c{i}": c for i, c in enumerate(self.chars.values())}}

    def managed(self) -> dict:
        out = {f"{ROOT}/s0": {GATT_SERVICE: {"UUID": Variant("s", SERVICE), "Primary": Variant("b", True)}}}
        for path, c in list(self.paths().items())[1:]:
            out[path] = {GATT_CHAR: {"UUID": Variant("s", c.uuid), "Service": Variant("o", f"{ROOT}/s0"),
                                     "Flags": Variant("as", c.flags)}}
        return out

    async def start(self):
        self.bus = await MessageBus(bus_type=BusType.SYSTEM).connect()
        root = self.bus.get_proxy_object("org.bluez", "/", await self.bus.introspect("org.bluez", "/"))
        objs = await root.get_interface("org.freedesktop.DBus.ObjectManager").call_get_managed_objects()
        self.adapter = next((p for p, i in objs.items() if "org.bluez.GattManager1" in i and "org.bluez.LEAdvertisingManager1" in i), "")
        if not self.adapter: raise RuntimeError("no Bluetooth adapter that can be found by a phone")
        self.bus.export(ROOT, _Objects(self))
        for path, iface in self.paths().items(): self.bus.export(path, iface)
        short = "Hub " + (self.nearby.name().split() or ["Hub"])[-1]
        self.bus.export(f"{ROOT}/adv", _Advertisement(short[:12]))
        adapter = self.bus.get_proxy_object("org.bluez", self.adapter, await self.bus.introspect("org.bluez", self.adapter))
        await adapter.get_interface("org.bluez.GattManager1").call_register_application(ROOT, {})
        await adapter.get_interface("org.bluez.LEAdvertisingManager1").call_register_advertisement(f"{ROOT}/adv", {})
        self.worker = asyncio.create_task(self.work())

    async def work(self):
        while True:
            device, mtu, piece = await self.inbox.get()
            if device != self.device or self.session is None:
                if self.session: self.session.close()
                self.device, self.joiner = device, Joiner()
                self.session = Session(self.nearby, self.send)
            self.mtu = mtu or 23
            try: message = self.joiner.add(piece)
            except ValueError:
                self.joiner = Joiner()
                continue
            if message is not None:
                try: await self.session.take(message)
                except Exception: log.exception("nearby: answering the phone")

    async def send(self, message: bytes):
        out = self.chars[OUTBOX]
        for p in pieces(message, self.mtu):
            out.notify(p)
            await asyncio.sleep(0.01)

    async def stop(self):
        if self.worker: self.worker.cancel()
        if self.session: self.session.close()
        if not self.bus: return
        try:
            adapter = self.bus.get_proxy_object("org.bluez", self.adapter, await self.bus.introspect("org.bluez", self.adapter))
            try: await adapter.get_interface("org.bluez.LEAdvertisingManager1").call_unregister_advertisement(f"{ROOT}/adv")
            except Exception: pass
            try: await adapter.get_interface("org.bluez.GattManager1").call_unregister_application(ROOT)
            except Exception: pass
        finally:
            self.bus.disconnect()
            self.bus = None
