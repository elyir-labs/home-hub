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

from .voice import _read_event, _write_event

log = logging.getLogger("hub.ear")

HOST = os.environ.get("VOICE_STT_HOST") or "127.0.0.1"
PORT = int(os.environ.get("VOICE_STT_PORT") or 10300)
ENGINE = (os.environ.get("VOICE_STT") or "").strip().lower()
MODEL = (os.environ.get("VOICE_STT_MODEL") or "").strip()

TIMEOUT = float(os.environ.get("VOICE_STT_TIMEOUT") or 12.0)
MAX_SECONDS = 20
MAX_BYTES = 16000 * 2 * MAX_SECONDS * 3 + 4096    # room for a 48 kHz recording; the panel sends 16 kHz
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
        raise EarError("That was not a recording the hub can read.", 400) from e
    if width != 2 or channels not in (1, 2) or not 8000 <= rate <= 48000:
        raise EarError("That was not a recording the hub can read.", 400)
    if len(pcm) > rate * width * channels * MAX_SECONDS:
        raise EarError("That was too long to be one sentence.", 413)
    return pcm, rate, width, channels


def tidy(text: str) -> str:
    return " ".join(_NOISE.sub(" ", text or "").split())


async def recognize(pcm: bytes, rate: int, width: int, channels: int, language: str = "en",
                    host: str | None = None, port: int | None = None) -> str:
    """One recording to the speech model, its words back."""
    host, port = host or HOST, port or PORT
    try:
        reader, writer = await asyncio.open_connection(host, port)
    except OSError as e:
        raise EarError(f"nothing is listening at {host}:{port}: {e}") from e
    audio = {"rate": rate, "width": width, "channels": channels}
    try:
        await _write_event(writer, "transcribe", {"language": language})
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
                return await asyncio.wait_for(recognize(pcm, rate, width, channels, language), TIMEOUT)
        except TimeoutError as e:
            log.warning("the speech model took longer than %ss", TIMEOUT)
            raise EarError("The hub took too long to work out what was said. Try again, or type it.", 504) from e
        except EarError as e:
            log.warning("could not hear: %s", e)
            raise EarError("The hub couldn't listen just then. Try again, or type it.", 502) from e
