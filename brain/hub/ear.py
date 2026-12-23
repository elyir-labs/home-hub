# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The house, hearing.

A panel records one sentence and sends it here as a WAV; a speech model in its own container (Wyoming,
faster-whisper) turns it into words, and the words go to /say exactly as if they had been typed. This is
docs/voice.md's shape 2, and `voice.py`'s opposite number: that file is the answer, this one is the question.

Nothing is kept. The recording lives in memory for the length of one request and is never written down or
logged; what the house made of it is logged by /say, as text, like any other sentence.
"""
import asyncio, io, logging, os, re, wave

from .model import CONTROLS, kind_of
from .voice import _read_event, _write_event
from .words import wording

log = logging.getLogger("hub.ear")

HOST = os.environ.get("VOICE_STT_HOST") or "127.0.0.1"
PORT = int(os.environ.get("VOICE_STT_PORT") or 10300)
ENGINE = (os.environ.get("VOICE_STT") or "").strip().lower()
MODEL = (os.environ.get("VOICE_STT_MODEL") or "").strip()

TIMEOUT = float(os.environ.get("VOICE_STT_TIMEOUT") or 12.0)
# The words as they are said (hub/live.py): on wherever the house hears, unless VOICE_STT_LIVE=off.
LIVE = (os.environ.get("VOICE_STT_LIVE") or "").strip().lower() != "off"
LIVE_PORT = int(os.environ.get("VOICE_STT_LIVE_PORT") or 10301)

MAX_SECONDS = 20
MAX_BYTES = 16000 * 2 * MAX_SECONDS * 3 + 4096    # room for a 48 kHz recording; the panel sends 16 kHz
LIVE_AUDIO = {"rate": 16000, "width": 2, "channels": 1}
LIVE_MAX = 16000 * 2 * MAX_SECONDS
CHUNK = 8192

# Whisper writes what it thinks it heard in a quiet room: [BLANK_AUDIO], (wind blowing), ♪.
_NOISE = re.compile(r"\[[^\]]*\]|\([^)]*\)|[♪♫]")


class EarError(Exception):
    def __init__(self, msg, status=502):
        super().__init__(msg); self.status = status


def unwrap(wav: bytes) -> tuple[bytes, int, int, int]:
    """The PCM inside a WAV, with its rate, sample width and channels."""
    try:
        with wave.open(io.BytesIO(wav), "rb") as w:
            rate, width, channels = w.getframerate(), w.getsampwidth(), w.getnchannels()
            pcm = w.readframes(w.getnframes())
    except (wave.Error, EOFError) as e:
        raise EarError(wording("ear.notReadable"), 400) from e
    if width != 2 or channels not in (1, 2) or not 8000 <= rate <= 48000:
        raise EarError(wording("ear.notReadable"), 400)
    if len(pcm) > rate * width * channels * MAX_SECONDS:
        raise EarError(wording("ear.tooLong"), 413)
    return pcm, rate, width, channels


def house_words(home) -> list[str]:
    """The names this house is spoken to with: its rooms, then the things in them that can be worked. Both speech models
    listen for them, because a name they have never heard is otherwise written as whatever it sounds like (an LED
    plug as an "LED plant"). Measured on the NUC, 18 December 2026: with room noise, Whisper got 83% of commands that
    use a name right with them against 76% without, and the live model 54% against 45% (docs/voice.md)."""
    if home is None: return []
    rooms = [r.name for r in home.rooms.values() if r.id != "unassigned" and r.devices]
    things = [d.name for d in home.devices.values() if d.room_id != "unassigned" and kind_of(d).split(".")[0] in CONTROLS]
    seen, out = set(), []
    for n in rooms + things:
        n = " ".join(str(n or "").split())
        if n and n.lower() not in seen: seen.add(n.lower()); out.append(n)
    return out


def tidy(text: str) -> str:
    return " ".join(_NOISE.sub(" ", text or "").split())


async def recognize(pcm: bytes, rate: int, width: int, channels: int, language: str = "en",
                    host: str | None = None, port: int | None = None, names: list[str] | None = None) -> str:
    """One recording to the speech model, its words back. `names` go in Wyoming's own field for the names a
    sentence may hold; driver-layer/whisper/names.py is what makes the server read it."""
    host, port = host or HOST, port or PORT
    try:
        reader, writer = await asyncio.open_connection(host, port)
    except OSError as e:
        raise EarError(f"nothing is listening at {host}:{port}: {e}") from e
    audio = {"rate": rate, "width": width, "channels": channels}
    try:
        await _write_event(writer, "transcribe", {"language": language, **({"transcript_names": list(names)} if names else {})})
        await _write_event(writer, "audio-start", audio)
        for i in range(0, len(pcm), CHUNK):
            await _write_event(writer, "audio-chunk", audio, pcm[i:i + CHUNK])
        await _write_event(writer, "audio-stop", {})
        while True:
            ev = await _read_event(reader)
            if ev is None: raise EarError("the speech model closed the connection before answering")
            kind, d, _ = ev
            if kind == "transcript": return tidy(str(d.get("text") or ""))
            if kind == "error": raise EarError(str(d.get("text") or "the speech model refused the recording"))
    except (OSError, asyncio.IncompleteReadError, ValueError) as e:
        raise EarError(f"the speech model at {host}:{port} dropped the connection: {e}") from e
    finally:
        writer.close()
        try: await writer.wait_closed()
        except Exception: pass


class Ear:
    def __init__(self, hub):
        self.hub = hub
        self._one = asyncio.Lock()    # one sentence at a time: two walls talking at once wait their turn

    @property
    def enabled(self) -> bool:
        """Whether this hub can hear the house's language. A model named *.en hears English only."""
        if not ENGINE: return False
        english = (getattr(self.hub, "language", "") or "en").lower().split("-")[0] == "en"
        return english or not MODEL.endswith(".en")

    @property
    def live(self) -> bool:
        """Whether a screen can show the words while they are said, as well as hear the sentence."""
        return self.enabled and LIVE

    async def live_words(self, receive, send, host: str | None = None, port: int | None = None) -> bool:
        """Pass a screen's audio to the live model as it arrives, and its words back each time they change.

        `receive()` gives the next 16 kHz 16-bit mono chunk, or None when the sentence is over; `send(words)`
        shows them. What the house acts on still comes from `hear()`: these words are only ever drawn.
        False where the live model is not there, which a screen takes quietly."""
        try:
            reader, writer = await asyncio.open_connection(host or HOST, port or LIVE_PORT)
        except OSError as e:
            log.info("no live words: %s", e)
            return False

        names = house_words(getattr(self.hub, "home", None))

        async def up():
            fed = 0
            try:
                if names: await _write_event(writer, "transcribe", {"language": "en", "transcript_names": names})
                await _write_event(writer, "audio-start", LIVE_AUDIO)
                while (chunk := await receive()) is not None:
                    fed += len(chunk)
                    if fed > LIVE_MAX: break
                    await _write_event(writer, "audio-chunk", LIVE_AUDIO, chunk)
                await _write_event(writer, "audio-stop", {})
            except (OSError, ConnectionError):
                pass

        feeding = asyncio.create_task(up())
        try:
            while (ev := await _read_event(reader)) is not None:
                kind, d, _ = ev
                if kind == "transcript-chunk": await send(tidy(str(d.get("text") or "")))
                elif kind in ("transcript", "error"): break
        except Exception as e:
            log.info("live words ended: %s", e)
        finally:
            feeding.cancel()
            writer.close()
            try: await writer.wait_closed()
            except Exception: pass
        return True

    def status(self) -> dict:
        return {"enabled": self.enabled, "engine": ENGINE or None, "model": MODEL or None,
                "where": f"{HOST}:{PORT}" if ENGINE else None}

    async def hear(self, wav: bytes) -> str:
        """The words in one recording, or "" where nobody said anything."""
        pcm, rate, width, channels = unwrap(wav)
        if len(pcm) < rate * width * channels // 5: return ""
        language = (getattr(self.hub, "language", "") or "en").split("-")[0].lower()
        try:
            async with self._one:
                # Measured with base.en only; on 2 December's test a prompt made tiny.en (a Pi's) and small.en worse.
                names = house_words(getattr(self.hub, "home", None)) if MODEL.startswith("base") else []
                return await asyncio.wait_for(recognize(pcm, rate, width, channels, language, names=names), TIMEOUT)
        except TimeoutError as e:
            log.warning("the speech model took longer than %ss", TIMEOUT)
            raise EarError(wording("ear.tooSlow"), 504) from e
        except EarError as e:
            log.warning("could not hear: %s", e)
            raise EarError(wording("ear.couldntListen"), 502) from e
