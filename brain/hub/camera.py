# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Live video for the viewer.

Two ways, best first. WebRTC: the panel's offer and HA's answer cross here, then the browser and
HA's go2rtc talk to each other directly; the brain never sees a frame. Motion JPEG: HA's
`camera_proxy_stream` passed through one chunk at a time, for cameras HA cannot hand to go2rtc and
browsers that cannot do WebRTC. Stills (`/devices/{id}/image`) remain the floor under both, and
`Frames` below dates them: a still is only as new as the frame HA happens to be holding.
"""
import asyncio, hashlib, json, logging, re, time, urllib.request

log = logging.getLogger(__name__)
CONNECT_TIMEOUT = 15      # seconds to wait for HA to start an MJPEG stream
SESSION_WAIT = 10         # seconds a candidate waits for HA to name the session before it is dropped
CHUNK = 64 * 1024


BIG, SMALL = {"main", "clear", "high", "mainstream"}, {"sub", "fluent", "low", "substream"}
NOT_A_STREAM = {"snapshots", "autotrack", "insecure"}


def _size(entity: dict) -> int | None:
    """0 for a camera's full stream, 1 for its smaller one, None when its words don't say: Reolink's Clear and
    Fluent (by translation key), UniFi Protect's High and Low resolution channels, an ONVIF MainStream and SubStream."""
    said = " ".join(str(entity.get(k) or "") for k in ("translation_key", "original_name")).lower()
    words = set(re.split(r"[^a-z0-9]+", said)) | set(re.split(r"[^a-z0-9]+", str(entity.get("unique_id") or "").lower())[-2:])
    if words & NOT_A_STREAM: return None
    if words & BIG and not words & SMALL: return 0
    if words & SMALL and not words & BIG: return 1
    return None


def smaller_streams(entities: list[dict], cameras: set[str]) -> dict[str, str]:
    """Each camera that also has a smaller stream turned on, and that stream's entity (design/away-video/, B): a phone
    away watches the smaller one until somebody taps Sharper. Two streams of one camera are one unit in HA, told
    apart by their words; a two-lens camera is paired lens by lens. Anything unclear is left as it is."""
    groups: dict[tuple, dict[int, list[str]]] = {}
    for e in entities:
        eid = e["entity_id"]
        if eid not in cameras or not e.get("device_id"): continue
        size = _size(e)
        if size is None: continue
        lens = re.search(r"lens_?(\d+)", f"{e.get('translation_key') or ''} {e.get('unique_id') or ''}".lower())
        groups.setdefault((e["device_id"], lens and lens.group(1)), {}).setdefault(size, []).append(eid)
    return {g[0][0]: sorted(g[1])[0] for g in groups.values() if len(g.get(0, [])) == 1 and g.get(1)}


async def relay(ha, entity_id: str, ws, ice: list | None = None):
    """One viewer's WebRTC signaling, panel on one side and HA on the other. Returns when the panel hangs up.

    Panel → brain: {"type": "offer", "offer": sdp} once, then {"type": "candidate", "candidate": {…}} as ICE finds routes.
    Brain → panel: {"type": "config", "configuration": {"iceServers": […]}} first, then HA's own messages as
    they come: session, answer, candidate, error. `ws` needs send_text() and receive_text(). `ice` is added to HA's
    ICE servers: the relay's video relay, for a phone away (Address.video_relay).
    """
    try:
        cfg = await ha.send("camera/webrtc/get_client_config", entity_id=entity_id)
    except Exception as e:
        await ws.send_text(json.dumps({"type": "error", "code": "no_webrtc", "message": str(e)})); return
    cfg = dict(cfg or {})
    if ice:
        conf = dict(cfg.get("configuration") or {})
        conf["iceServers"] = list(conf.get("iceServers") or []) + list(ice)
        cfg["configuration"] = conf
    await ws.send_text(json.dumps({"type": "config", **cfg}))
    loop = asyncio.get_running_loop()
    session: asyncio.Future = loop.create_future()
    sub = None

    def on_event(ev):
        if ev.get("type") == "session" and not session.done(): session.set_result(ev.get("session_id"))
        loop.create_task(ws.send_text(json.dumps(ev)))

    try:
        while True:
            m = json.loads(await ws.receive_text())
            t = m.get("type")
            if t == "offer" and sub is None:
                try:
                    sub = await ha.subscribe("camera/webrtc/offer", on_event, entity_id=entity_id, offer=m.get("offer") or "")
                except Exception as e:
                    await ws.send_text(json.dumps({"type": "error", "code": "webrtc_offer_failed", "message": str(e)})); return
            elif t == "candidate" and sub is not None and m.get("candidate"):
                # The browser starts finding routes as soon as it has an offer, often before HA has named the session.
                try: sid = await asyncio.wait_for(asyncio.shield(session), SESSION_WAIT)
                except TimeoutError: continue
                try: await ha.send("camera/webrtc/candidate", entity_id=entity_id, session_id=sid, candidate=m["candidate"])
                except Exception as e: log.info("candidate for %s refused: %s", entity_id, e)
    finally:
        if sub is not None: await ha.unsubscribe(sub)    # HA closes the go2rtc session on unsubscribe


def mjpeg(url: str, token: str, entity_id: str):
    """Opens HA's motion-JPEG stream for a camera. Returns (content type, chunk iterator); raises if HA will not start it."""
    r = urllib.request.Request(f"{url}/api/camera_proxy_stream/{entity_id}", headers={"Authorization": f"Bearer {token}"})
    resp = urllib.request.urlopen(r, timeout=CONNECT_TIMEOUT)
    ctype = resp.headers.get("Content-Type") or "multipart/x-mixed-replace"

    def chunks():
        with resp:
            while True:
                b = resp.read1(CHUNK)      # read1: whatever has arrived, not a wait for a full chunk
                if not b: return
                yield b
    return ctype, chunks()


class Frames:
    """When each camera's picture last actually changed.

    HA hands back whatever the integration has, and for a cloud camera that is often the same frame
    for hours: Ring cuts its still out of the last recorded video and holds it until the next event,
    so a doorbell that saw nothing overnight answers every request with the same dark 4am frame. The
    panel used to date a picture from the moment it fetched the bytes, which made a four-hour-old
    frame wear a "Just now" chip.

    Nothing here makes the picture newer -- it makes the age true. The bytes are hashed and the time
    those bytes first appeared is kept; the same bytes keep their first time however often they are
    asked for, and the panel is told how old they are rather than left to guess.

    The age is "unchanged for", which is only a lower bound on the age of the picture: a hub that has
    just started has not been watching long enough to know a frame is old, and says so a few minutes
    later once the frame has not moved. The camera never tells anybody when it took the picture.
    """
    LIMIT = 64          # cameras remembered; more than a house has, and forgetting one only costs it its age

    def __init__(self):
        self._seen: dict[str, tuple[str, float]] = {}      # device id -> (digest, when those bytes first arrived)

    def stamp(self, device_id: str, data: bytes) -> tuple[str, int]:
        """(etag, whole seconds these bytes have been the answer)."""
        tag = hashlib.sha256(data).hexdigest()[:16]
        was = self._seen.get(device_id)
        if was is None or was[0] != tag:
            if device_id not in self._seen and len(self._seen) >= self.LIMIT:
                self._seen.pop(next(iter(self._seen)))
            was = self._seen[device_id] = (tag, time.time())
        return tag, max(0, int(time.time() - was[1]))
