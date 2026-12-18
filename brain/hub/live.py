# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The words as they are said (design/listening/, C, step 3).

A small streaming speech model, run as its own process from the brain's image (`python -m hub.live`, the
`hearing-live` service), so a screen can show a sentence while somebody is still saying it. It only ever
draws words on a screen: what the house acts on is still Whisper's reading of the whole recording
(`ear.py`), which got 25 of 30 test sentences right where this got 20. Measured on 17 December 2026 on
an N150: the first word shows about 0.9 s after speech starts, every word 0.5 s after it ends, and it
costs under a tenth of one core (docs/voice.md).

It speaks Wyoming to the brain on loopback, as the other voice parts do: transcribe with the house's names, audio-start,
audio-chunk..., audio-stop in; transcript-chunk out each time the words change, and transcript at the end. The names
are listened for (sherpa-onnx's hotwords), which needs the model's word pieces with their scores: `live-bpe.vocab`,
written once from the archive's bpe.model and kept beside this file, since a hub keeps only the four files below. Nothing is
kept: the audio lives for the length of one connection and the words are never logged.

The model is fetched on the first start into the service's own folder and checked against the hashes
below, because a model is code the hub runs. Without the internet that first time, the service says
so and tries again later; the house still hears, it just shows the words at the end.
"""
import array, asyncio, hashlib, logging, os, re, shutil, tarfile, time, urllib.request
from pathlib import Path

from .voice import _read_event, _write_event

log = logging.getLogger("hub.live")

HOST = "127.0.0.1"
PORT = int(os.environ.get("VOICE_STT_LIVE_PORT") or 10301)
DATA = Path(os.environ.get("HUB_DATA") or "/data")
RATE = 16000
MAX_SECONDS = 20
RETRY = 600
VOCAB = Path(__file__).with_name("live-bpe.vocab")
HOTWORDS_SCORE = 2.5     # measured on the NUC: 1.5 got 8 more of 364 sentences right, 2.5 got 14

NAME = "sherpa-onnx-streaming-zipformer-en-2023-06-26-mobile"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{NAME}.tar.bz2"
ARCHIVE_SHA256 = "4dad6f4849cad551042eb875505b3fdc0fac9f1c88d709165c48b921681e61dc"
FILES = {
    "tokens.txt": "49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb",
    "encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx": "ac01b68c61d1a716d90baea606b9683ddab07fbd097fc54398d19b027f390ef1",
    "decoder-epoch-99-avg-1-chunk-16-left-128.onnx": "85914f840b71110487ece7a30ebd0bd4b8fb5c2623215bba3aa5ab4c138fc591",
    "joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx": "abd5e30f3f16fc510605c6029dba33f10e4386bd75c5bdc30cf94076864db10d",
}


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""): h.update(block)
    return h.hexdigest()


def model_dir(data: Path = DATA) -> Path:
    return data / NAME


def have_model(data: Path = DATA) -> bool:
    d = model_dir(data)
    return all((d / f).is_file() and _sha256(d / f) == h for f, h in FILES.items())


def fetch(data: Path = DATA, url: str = URL, archive_sha256: str = ARCHIVE_SHA256, files: dict = FILES) -> Path:
    """The model, downloaded once and checked: the archive against its hash, then each file kept against its own.
    Only the four files the recognizer reads are kept; the archive is deleted."""
    d = model_dir(data)
    part = data / f"{NAME}.tar.bz2.part"
    data.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha256()
    try:
        with urllib.request.urlopen(url, timeout=60) as r, open(part, "wb") as out:
            for block in iter(lambda: r.read(1 << 20), b""):
                h.update(block); out.write(block)
        if h.hexdigest() != archive_sha256:
            raise ValueError("the downloaded model is not the one this hub was built for")
        new = data / f"{NAME}.new"
        shutil.rmtree(new, ignore_errors=True); new.mkdir()
        with tarfile.open(part, "r:bz2") as t:
            for m in t.getmembers():
                base = os.path.basename(m.name)
                if base in files and m.isfile():
                    src = t.extractfile(m)
                    with open(new / base, "wb") as out: shutil.copyfileobj(src, out)
        for f, want in files.items():
            if not (new / f).is_file() or _sha256(new / f) != want:
                raise ValueError(f"{f} in the downloaded model is not the one this hub was built for")
        shutil.rmtree(d, ignore_errors=True)
        new.rename(d)
        return d
    finally:
        part.unlink(missing_ok=True)


def recognizer(d: Path):
    import sherpa_onnx
    f = {k.split("-")[0].split(".")[0]: str(d / k) for k in FILES}
    return sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=f["tokens"], encoder=f["encoder"], decoder=f["decoder"], joiner=f["joiner"],
        num_threads=1, sample_rate=RATE, feature_dim=80, decoding_method="modified_beam_search", max_active_paths=4,
        hotwords_score=HOTWORDS_SCORE, modeling_unit="bpe", bpe_vocab=str(VOCAB))


def hotwords(names) -> str:
    """The house's names as the model's hotwords: its capitals, letters and apostrophes only, one phrase per slash."""
    out = []
    for n in names or ():
        w = " ".join(re.sub(r"[^A-Z' ]", " ", str(n).replace("’", "'").upper()).split())
        if w and w not in out: out.append(w)
    return "/".join(out[:200])


def samples(pcm: bytes) -> list[float]:
    """16-bit PCM as the floats the recognizer takes. A trailing odd byte is dropped rather than misread."""
    a = array.array("h"); a.frombytes(pcm[: len(pcm) & ~1])
    return [s / 32768 for s in a]


def words(rec, stream) -> str:
    r = rec.get_result(stream)
    return " ".join((r if isinstance(r, str) else r.text).lower().split())


async def serve_one(rec, reader, writer):
    """One sentence: words back each time they change, and once more at the end."""
    stream, said, fed, names = None, "", 0, []
    try:
        while True:
            ev = await _read_event(reader)
            if ev is None: return
            kind, d, payload = ev
            if kind == "transcribe":
                names = d.get("transcript_names") or []
            elif kind == "audio-start":
                if int(d.get("rate") or 0) != RATE or int(d.get("width") or 0) != 2 or int(d.get("channels") or 0) != 1:
                    return await _write_event(writer, "error", {"text": "live words need 16 kHz, 16-bit, mono"})
                hot = hotwords(names)
                stream = rec.create_stream(hot) if hot else rec.create_stream()
            elif kind == "audio-chunk" and stream is not None and payload:
                fed += len(payload)
                if fed > RATE * 2 * MAX_SECONDS: break
                stream.accept_waveform(RATE, samples(payload))
                while rec.is_ready(stream): rec.decode_stream(stream)
                now = words(rec, stream)
                if now != said:
                    said = now
                    await _write_event(writer, "transcript-chunk", {"text": said})
            elif kind == "audio-stop":
                break
        if stream is not None:
            stream.accept_waveform(RATE, [0.0] * int(RATE * 0.66))    # tail padding, as sherpa-onnx's own examples do
            stream.input_finished()
            while rec.is_ready(stream): rec.decode_stream(stream)
            await _write_event(writer, "transcript", {"text": words(rec, stream)})
    except (OSError, asyncio.IncompleteReadError, ValueError):
        pass
    finally:
        writer.close()
        try: await writer.wait_closed()
        except Exception: pass


async def main():
    while not have_model():
        try:
            log.info("fetching the live words model (once)")
            await asyncio.to_thread(fetch)
        except Exception as e:
            log.warning("could not fetch the live words model, trying again in %s s: %s", RETRY, e)
            await asyncio.sleep(RETRY)
    t0 = time.monotonic()
    rec = recognizer(model_dir())
    log.info("live words ready in %.1f s on %s:%s", time.monotonic() - t0, HOST, PORT)
    server = await asyncio.start_server(lambda r, w: serve_one(rec, r, w), HOST, PORT)
    async with server: await server.serve_forever()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    asyncio.run(main())
