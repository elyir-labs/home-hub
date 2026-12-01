# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Finding out which wall switches hear each other directly (design/switch-links/, B).

Switches repeat everything they hear, so nothing in the ordinary traffic says who is beside whom. This
asks. One switch at a time is told to call out a few times with a counter of 0, which no other switch
passes on, while every other switch counts what it hears from that one. Whoever counted any is beside it.
A house of twelve switches is twelve rounds, each about half a minute.

It is a setting written to every switch, under each switch's own key, through the bridge (its `links`
word on caps). All of it is timed: a caller stops after its calls and a listener after about a minute,
and each is told to stop as well, so a round that is cut short still ends by itself.

Run on a real house on 30 November 2026: nine switches, under six minutes, every one answered every
round. Of the 72 answers 68 had heard the caller, and the four that had not were all heard the other way
round, so hearing is not always mutual and a line is drawn when either end says so. While it runs the
bridge's own count of how far each switch is reads high for a few minutes, then settles.

WHAT A ROUND CAN AND CANNOT SAY. A listener that answered and counted nothing does not hear the caller.
A listener that did not answer, or answered about somebody else's calls, was not measured, and nothing is
concluded about it: the other direction's round may still draw the line. A switch that stops answering
twice running is left out of the rest, so one dead switch does not cost a quarter of a minute a round.
"""
import asyncio, logging

log = logging.getLogger("hub.switch_links")

CALLS_LOG = 3        # 2^(n-1) calls: four, a second apart
CALLS_TAKE = 6       # seconds from telling a switch to call until the last call is out
LINK_WAIT = 10
GIVE_UP_AFTER = 2    # rounds a switch may fail to answer before it is left out


async def survey(config, keys: dict[str, str], progress=None, sleep=asyncio.sleep) -> dict:
    """`config(cmd)` asks the bridge and returns its answer; `keys` is each switch's own key by address.
    Returns {"hears": {addr: [addrs]}, "measured": [addrs that answered as listeners], "left_out": [addrs]}."""
    order = sorted(keys)
    hears: dict[str, set] = {a: set() for a in order}
    measured: set[str] = set()
    missed: dict[str, int] = {a: 0 for a in order}

    def out(a): return missed[a] >= GIVE_UP_AFTER

    async def stop(cmd) -> None:
        try: await config(cmd)
        except Exception as e: log.info("switch links: could not say stop (%s)", e)

    async def ask(cmd_of, a) -> dict | None:
        body = await config(cmd_of(a))
        if body and body.get("step") == "link":
            # The bridge changes which switch it talks through now and then, and is back in seconds.
            await sleep(LINK_WAIT)
            body = await config(cmd_of(a))
            if body and body.get("step") == "link": raise ConnectionError(body.get("why") or "the bridge lost the switches")
        if body and body.get("ok"):
            missed[a] = 0
            return body
        missed[a] += 1
        return None

    try:
        for i, caller in enumerate(order):
            if progress: progress(i, len(order))
            if out(caller): continue
            told = [l for l in order if l != caller and not out(l)
                    and await ask(lambda a, c=caller: f"listen {a} {keys[a]} {c}", l)]
            if not told: continue
            try:
                if not await ask(lambda a: f"call {a} {keys[a]} {CALLS_LOG}", caller): continue
                await sleep(CALLS_TAKE)
                for l in told:
                    body = await ask(lambda a: f"heard {a} {keys[a]}", l)
                    if not body or str(body.get("from", "")).lower() != caller: continue
                    measured.add(l)
                    if int(body.get("count") or 0) >= 1: hears[l].add(caller)
            finally:
                await stop(f"call {caller} {keys[caller]} 0")
    finally:
        for a in order:
            if not out(a): await stop(f"listen {a} {keys[a]} 0000")
    if progress: progress(len(order), len(order))
    return {"hears": {a: sorted(v) for a, v in hears.items() if a in measured},
            "measured": sorted(measured), "left_out": sorted(a for a in order if out(a))}
