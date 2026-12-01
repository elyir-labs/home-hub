# The garage door board

A board of our own that sits on a LiftMaster or Chamberlain opener's wall-button wires and lets the
hub see and move the door with nothing leaving the house. Written 28 November 2026, from "we have
connected most of the house but not the garage doors". The house it starts in has three openers, all
with a yellow learn button, which is the maker's Security+ 2.0.

## Where it stands

| | |
|---|---|
| **The wire's messages** | `firmware/main/secplus2.h` reads and writes them. Its test passes. **No opener has been heard yet**, so it is the patent's word and not a door's |
| **Listening** | `firmware/main/listen.cpp` builds for an ESP32-S3 and prints what is on the wire. Never run on a door |
| **Speaking** | Not written, on purpose: nothing transmits until listening has agreed with a real door |
| **What the data means** | Unknown. Which 32 bits mean open, closed, light or blocked is found by watching a door do each |
| **Board, hub, panel** | Not started. A screen for it is drawn in `design/` first |

## Where the protocol comes from

One public document: the maker's own US patent application **2011/0317835 A1**, "Method and
apparatus to facilitate wireline transmission of an encrypted rolling code". `secplus2.h` names the
figure or paragraph beside each rule. Other people's implementations exist under the GPL; none was
read for this, so the code is ours to license.

Two things follow from that, and both are worth knowing before trusting it:

- **The patent leaves choices open**, and `secplus2.h` marks each one UNCONFIRMED: how the rolling
  code is mirrored, which trit leads, which bits go in which group. A frame carries its own evidence
  (each half repeats its first byte inside the scrambled part), so a capture says which reading is wrong.
- **Writing from a patent settles whose code it is, not whether the maker has patents on the method.**
  That application is listed as abandoned, but the maker holds others and has gone to court over this
  protocol. It does not matter for a board in our own garage; it is a question for a lawyer before one is sold.

## The first bench: listening

The opener's wall-button terminals are the red and white screws. The wall button stays connected;
the board is added beside it.

**Measure before connecting anything.** With a multimeter, red to white, door idle: write the
voltage down. An ESP32 pin takes 3.3 V and no more, and the wire carries more than that, so it goes
through two resistors:

    red ──[ R1 ]──┬──[ R2 ]── white ── board GND
                  └── board pin 4

Choose them so that `V × R2 / (R1 + R2)` lands between 2.6 V and 3.3 V for the voltage you measured,
with R1 at 47k or more so the board is no load on the wire. Check the middle point with the meter
before the board's pin is on it.

**Measured 1 December 2026: 12.4 V, red to white, on all three doors.** So R1 is 100k and R2 is 33k, which
puts 3.1 V on the pin. That is the wire at rest; nothing is known yet about it carrying a message.

    cd garage/firmware
    . ~/esp/esp-idf-v6.0.2/export.sh
    idf.py set-target esp32s3
    idf.py build flash monitor

Then press the wall button and watch. `heard` lines are the bytes as they came; `message` lines are
what `secplus2.h` made of them.

| What you see | What it means |
|---|---|
| Nothing at all | Wiring, or the divider's middle is under the pin's threshold |
| `heard` lines that never start `55 01 00` | Wrong speed (`-DBAUD=`) or upside down (`-DRX_INVERT=1`) |
| `frame not read: …` | The wire is right and `secplus2.h` reads the patent wrongly; the reason says where |
| `message` lines whose rolling number goes up by one | It works |

Keep the output of a session where each of these is done once, a few seconds apart: wall button to
open, to stop, to close, the light button, the lock button, and a hand through the safety beam while
it closes. That log is what the meanings are worked out from, and its first frame goes into
`test_secplus2_native.cpp` as a test.

## The test

    cd garage/firmware
    c++ -std=c++17 -O1 -o /tmp/secplus2 test_secplus2_native.cpp && /tmp/secplus2
