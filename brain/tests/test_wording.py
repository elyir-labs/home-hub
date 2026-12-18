# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The hub's words catalog (hub/words/*.json): the lookup, and that every entry says where it shows and is used."""
import json
import re
from pathlib import Path

import pytest

from hub import words

HUB = Path(words.__file__).parent


@pytest.fixture
def area(monkeypatch):
    monkeypatch.setattr(words, "catalog", lambda: {"a": {"about": "x", "words": {
        "plain": {"text": "Hello {name}.", "where": "x"},
        "count": {"zero": "Nothing", "one": "1 thing", "other": "{n} things", "where": "x"},
        "bare": {"one": "1 room", "other": "{n} rooms", "where": "x"},
    }}})


def test_fills_holes_and_leaves_a_missing_one_showing(area):
    assert words.wording("a.plain", name="Ada") == "Hello Ada."
    assert words.wording("a.plain") == "Hello {name}."


def test_picks_the_form_for_the_count(area):
    assert [words.wording("a.count", n=k) for k in (0, 1, 4)] == ["Nothing", "1 thing", "4 things"]
    assert words.wording("a.bare", n=0) == "0 rooms"


def test_every_area_says_what_it_is_and_every_entry_where_it_shows():
    for f in sorted((HUB / "words").glob("*.json")):
        a = json.loads(f.read_text(encoding="utf-8"))
        assert a["about"].strip(), f.name
        for k, e in a["words"].items():
            assert e.get("where", "").strip(), f"{f.stem}.{k}"
            assert "text" in e or ("one" in e and "other" in e), f"{f.stem}.{k}"


def test_every_entry_is_used_and_every_key_used_exists():
    code = "\n".join(p.read_text(encoding="utf-8") for p in HUB.glob("*.py"))
    have = {f"{area}.{k}" for area, a in words.catalog().items() for k in a["words"]}
    called = set(re.findall(r"""wording\(\s*["'](\w+\.\w+)["']""", code))
    assert sorted(called - have) == [], "keys used that the catalog does not have"
    # a key counts as used wherever it is written in full, so wording("a.x" if c else "a.y") uses both
    unused = sorted(k for k in have if f'"{k}"' not in code and f"'{k}'" not in code)
    assert unused == [], "entries nothing uses (keys are written out in full at the call site)"


def test_the_house_never_says_i():
    """design/words-house-says/, A: the house speaks of itself as the house, on screen and out loud. "I" is the person's."""
    first = re.compile(r"(^|[.?!]\s)I\b|\bI['’](ve|ll|m|d)\b")
    said = [f"{area}.{k}" for area, a in words.catalog().items() for k, e in a["words"].items()
            if any(first.search(e.get(f) or "") for f in ("text", "zero", "one", "other"))]
    assert said == []


def test_an_error_is_shown_only_in_the_house_words():
    """Where a hole holds an error from another program, the sentence is either a guard (lowercase, so the panel's
    plainError() shows its general line) or gives it as the other side's own words, after "It said:"."""
    shown = [f"{area}.{k}" for area in ("api", "pairing", "provision", "rooms") for k, e in words.catalog()[area]["words"].items()
             if re.search(r"\{(why|error)\}", e.get("text") or "") and e["text"][0].isupper() and "It said: {" not in e["text"]]
    assert shown == []


def test_no_dash_or_semicolon_in_a_sentence():
    """docs/copy.md: two sentences, or a comma. A guard (lowercase) is not read by anybody but its writer."""
    said = [f"{area}.{k}" for area, a in words.catalog().items() for k, e in a["words"].items()
            for f in ("text", "zero", "one", "other") if (e.get(f) or "")[:1].isupper() and re.search(r"—|;", e[f])]
    assert said == []


def test_no_reply_is_written_outside_the_catalog():
    """AGENTS.md §6: every word a person reads lives in hub/words/. A sentence typed straight into an error or a
    Said() is one the words sheet never shows, so nobody reviews it, and it drifts from how the house speaks."""
    import ast
    sentence = re.compile(r"^[A-Z][a-z’']*\s\S.*[.?!]$")
    found = []
    for path in sorted(HUB.parent.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text())):
            if not isinstance(node, ast.Call): continue
            name = getattr(node.func, "id", None) or getattr(node.func, "attr", None)
            if name not in ("HTTPException", "Said"): continue
            for arg in [*node.args, *(k.value for k in node.keywords if k.arg == "detail")]:
                first = arg.values[0] if isinstance(arg, ast.JoinedStr) and arg.values else arg
                if isinstance(first, ast.Constant) and isinstance(first.value, str) and sentence.match(first.value.strip() + ("." if isinstance(arg, ast.JoinedStr) else "")):
                    found.append(f"{path.relative_to(HUB.parent)}:{node.lineno} {first.value}")
    assert found == []
