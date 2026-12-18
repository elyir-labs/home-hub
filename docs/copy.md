# Copy: how the words on screen should sound

This guide covers how the words on screen should sound. [`wording.md`](wording.md) covers which word
to use for what (*Anywhere*, *The hub*, *add*, *Not answering*); when the two disagree on a term,
wording.md wins. Both apply to everything a person reads or hears: the panel, the Elyir Home app, the
brain's sentences, toasts, errors, the band and notifications.

The words live in catalogs, not in components. See [Where the words live](#where-the-words-live) at
the end.

## The problem this fixes

A lot of the copy reads as if a machine wrote it. Each line seems fine on its own, but on a second
read many of them say very little, hedge where a fact was available, or are shaped to sound wise.
Three examples from December 2026:

1. "Each house decides what is worth telling you. Your browser's maker sees that one of your houses
   sent this phone something, and when, never what."
2. "Everything about the house that is not a light, a scene or a lock. Those never need the passcode;
   some of this does."
3. "Small things the house does on its own. Switch one off and it stops until you switch it back. A
   scene you pick by hand always wins for a while."

They share habits, listed under [Patterns to avoid](#patterns-to-avoid) below. Most of them came from
reading "say less, in plain words" as "write in short sentences that sound like sayings." Plain means
ordinary and specific, not terse and poetic.

## Who is reading

Someone in the household, maybe new to it, glancing at a phone or a wall screen while doing something
else. They want to know what something is, what state it's in, or what a button will do. They are not
reading for pleasure and they did not watch the product being built.

Write the way a good product team at Apple, Sonos or Nest would write for the same screen: direct,
specific, conventional where convention helps, and quiet.

## Principles

**1. Say the fact.** If the code knows a number, a name or a duration, use it. "For 2 hours", not "for a
while". "Apple", not "your browser's maker". "3 lights", not "some lights". A vague word where a fact
was available reads as evasive, even when it isn't.

**2. Most pages need no introduction.** The title and the rows already say what a page is. Add a line
under a heading only when the page holds something a person couldn't guess, such as a side effect, a
delay, a cost or a privacy point. Then write one sentence about that, not a summary of the page.

**3. Don't explain what the control already shows.** A switch turns things on and off. A Remove button
removes. Explain only what would surprise someone: "Turning this off also stops the porch light's
evening schedule."

**4. Conventional is good.** Notifications, Settings, Try again, Turn off, Sign out. A familiar word
costs the reader nothing. Inventing a fresher phrase for a standard thing makes the reader stop and
translate.

**5. Talk to the person, about their things.** Use "you" and "your". Buttons are verbs: *Turn off*,
*Add a house*, *Remove light*. The house or the hub can be the subject when it really does act on its
own ("The hub restarts at 3 AM"). Don't give it feelings, judgment or intent ("the house decides", "the
house knows", "keeps its own evenings").

**6. Sound like a product, not a narrator.** No aphorisms, no wordplay, no turns of phrase meant to be
noticed. If a line would work as a caption on a poster, it's probably wrong for a settings page.

**7. Errors say what happened and what to do.** "Couldn't reach the kitchen light. Check that it has
power." Nobody is blamed, and there's no "Oops". [wording.md's toast rule](wording.md#what-the-band-and-toasts-settled)
still applies.

**8. Be exact about privacy and money.** Name who sees what and who pays what. These are the lines
people read twice, so they must be true, complete and short.

## Patterns to avoid

Each of these is a tell. `npm run lint:words` flags the ones a script can find, and the words sheet
marks them beside each entry.

| Pattern | Looks like | Write instead |
| --- | --- | --- |
| **A twist at the end** | "…and when, never what." "Those never need the passcode; some of this does." | State the facts in order. "Apple can see when a notification arrives, not what it says." |
| **Describing by negation** | "Everything that is not a light, a scene or a lock." | Say what *is* here, or say nothing. |
| **Vague amounts and times** | a while, some, something, things, small things, soon, a bit | The number, the name, the duration. |
| **A stand-in for a proper noun** | your browser's maker, the model's maker, the service | Apple, Google, Anthropic. Fill it in at runtime when it varies. |
| **Saying the obvious** | "Switch one off and it stops until you switch it back." | Delete it. |
| **A fragment as an intro** | "Small things the house does on its own." | A full sentence, or nothing. |
| **Personifying the house** | the house decides, the house knows, the house only does what you tell it | "Routines run automatically." |
| **Lists of three for rhythm** | "a light, a scene or a lock"; "who, when and why" | Keep a list only when every item is needed. |
| **Semicolons and em dashes in UI text** | "It stays on the hub; the assistant only…" | Two sentences, or a comma. |
| **Reassurance nobody asked for** | "Nothing changes.", "That's it.", "No need to worry." | Say it only if the person would otherwise worry, and then say exactly what stays the same. |
| **Abstract nouns** | "the way back", "a change the machine is waiting for" | Use the concrete thing: "Undo", "an update that needs a restart". |

## The three examples, rewritten

| Before | After | Why |
| --- | --- | --- |
| Each house decides what is worth telling you. Your browser's maker sees that one of your houses sent this phone something, and when, never what. | Notifications are delivered by Apple. Apple can see when one arrives, but not what it says. | The first sentence said nothing. "Your browser's maker" becomes a name filled in for the browser in use (Apple, Google, Mozilla). |
| Everything about the house that is not a light, a scene or a lock. Those never need the passcode; some of this does. | *(no intro)* A lock icon on the rows that need the passcode. | The rows say what the page is. The passcode point belongs on the rows it applies to. |
| Small things the house does on its own. Switch one off and it stops until you switch it back. A scene you pick by hand always wins for a while. | Routines run automatically. If you choose a scene yourself, routines leave that room alone for 2 hours. | Drops the obvious. "A while" becomes the real hold from `DEFAULT_HOLD` in `brain/hub/intents.py` (4 hours for Movie, 12 for Guests, if those need saying). |

## Mechanics

- **Sentence case** for everything: headings, buttons, labels, tabs. "Add a house", not "Add a House".
- **Periods**: full sentences end with one. Headings, buttons, labels and single-phrase states don't
  ("Not answering", "Turn off").
- **Numbers** are digits: "5 minutes", "2 lights", "1 thing needs a look". Spell out only where a digit
  would look odd in a sentence ("one or two").
- **Times** have AM or PM: "11 PM", "7:30 AM". Durations use the largest whole unit: "2 hours", not
  "120 minutes".
- **Contractions** are fine and usually better: you're, isn't, can't, didn't.
- **Typography**: curly apostrophes and quotes (’ “ ”), the ellipsis character (…) for something in
  progress ("Saving…"), "·" between two short values on one line.
- **Length**: a toast is one sentence. A band line is one sentence that leads with its point. A page
  intro, when there is one, is one sentence.
- **American spelling**, as everywhere in this repository.

## Before you ship a line

1. Read it aloud. Would a person at a good product company write this on this screen?
2. Can you delete it? If the screen still makes sense without it, delete it.
3. Is every vague word one the code could make exact? Look for the number.
4. Does it say anything the label or button beside it already says?
5. Would it make sense to someone who joined the household yesterday?
6. Run `npm run lint:words -- --check` in `app/`. CI runs it too, and fails on a new line that matches a pattern above.

## Where the words live

Every word on screen is in a catalog file, one per area, with a note on where it shows:

| What | Catalog | Read with |
| --- | --- | --- |
| The panel | `app/src/words/<area>.json` | `t('area.key', { vars })`, or `<Words k="area.key">` for a sentence with a link inside |
| The Elyir Home app (`app/houses`) | `app/houses/src/words/<area>.json` | the same, from `houses/src/words` |
| The hub's sentences | `brain/hub/words/<module>.json`, one per module | `wording('module.key', **holes)` from `hub/words.py` |
| The brain's messages | `brain/hub/messages.py` (its `TABLE`) | `messages.say()` |

An entry looks like this:

```json
"lede": {
  "text": "Routines run automatically.",
  "where": "Under the Routines heading, first thing on the page",
  "note": "A hand-picked scene holds the room for 2 hours (DEFAULT_HOLD in brain/hub/intents.py)"
}
```

- `where` is required. Write it for someone who has never seen the screen.
- `note` holds facts and constraints: the real number behind a vague word, a length limit, a decision
  in AGENTS.md §5 that pins the phrase.
- Words that change with a count use `one` and `other` (and `zero` when zero reads differently):
  `{ "one": "1 thing needs a look", "other": "{n} things need a look" }`.
- Keys are written out in full at the call site, `t('routines.lede')`, so a search finds every use.
  `npm run typecheck` fails on a key that doesn't exist, and `tests/words.test.ts` (and `brain/tests/test_wording.py` for
  the hub) fails on an entry nothing uses or one without a `where`.
- `npm run lint` fails on words written straight into a template (`vue/no-bare-strings-in-template`).
  What it allows is punctuation, digits, the keys printed on a TV remote, and words that must match
  something typed or printed.
- Tests that pin a phrase to a component read it with `readSource()` from `tests/source.ts`, which puts
  the catalog's words back where each `t()` call is.

**To change a line**, edit its `text` in the catalog. To review many at once, run `npm run words-sheet`
in `app/` and open `design/Words.dc.html`: every entry by area, with its `where`, its `note` and any
pattern from the table above that it matches.
