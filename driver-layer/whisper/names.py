# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The house's hearing, listening for the house's own names.

Whisper writes a name it has never heard as whatever it sounds like ("facial LED plant"), and the cure is a prompt
of the names in the house. wyoming-faster-whisper can build one, but only by asking Home Assistant for its names,
which are not the names the household sees. The brain sends its own with every sentence, in Wyoming's field for
exactly this (`transcript_names` on `transcribe`), and the server does not read that field yet. This runs the
server with that one thing added: the names that came with a sentence become its prompt, budgeted the server's own
way (vocabulary.py), and a sentence that came with none is heard as before.

Run in the wyoming-whisper image by driver-layer/docker-compose.yml. Should an image not have the parts this leans
on, it says so in the log and the server runs as it is: the house still hears, without the names.
"""
import logging

from wyoming_faster_whisper import __main__ as server

log = logging.getLogger("names")


def prompt(names, count, prefix=None, max_tokens=None):
    from wyoming_faster_whisper.vocabulary import DEFAULT_PROMPT_MAX_TOKENS, RecognitionContext
    return RecognitionContext(priority_entities=[str(n) for n in names]).whisper_prompt(
        count, max_tokens or DEFAULT_PROMPT_MAX_TOKENS, prefix)


def listen_for_names():
    from wyoming.asr import Transcribe
    from wyoming_faster_whisper.dispatch_handler import DispatchEventHandler as Handler
    from wyoming_faster_whisper.vocabulary import estimate_tokens

    handle, initial = Handler.handle_event, Handler._initial_prompt

    async def handle_event(self, event):
        if Transcribe.is_type(event.type):
            self._said_names = list(Transcribe.from_event(event).transcript_names or [])
        return await handle(self, event)

    async def initial_prompt(self, wait=True):
        names = getattr(self, "_said_names", None)
        if not names: return await initial(self, wait)
        exact = getattr(self._transcriber, "count_prompt_tokens", None)

        def count(text):
            n = exact(text) if exact else None
            return n if n is not None else estimate_tokens(text)

        return prompt(names, count, self._loader.initial_prompt)

    Handler.handle_event, Handler._initial_prompt = handle_event, initial_prompt


if __name__ == "__main__":
    try:
        listen_for_names()
    except (ImportError, AttributeError) as e:
        logging.basicConfig(level=logging.INFO)
        log.warning("hearing without the house's names: this server has no place for them (%s)", e)
    server.run()
