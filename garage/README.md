# The garage door board

A board of our own that sits on a LiftMaster or Chamberlain opener's wall-button wires and lets the
hub see and move the door with nothing leaving the house. Written 28 November 2026, from "we have
connected most of the house but not the garage doors". The house it starts in has three openers, all
with a yellow learn button, which is the maker's Security+ 2.0.

## Where it stands

| | |
|---|---|
| **The wire's messages** | `firmware/main/secplus2.h` reads them. **One door has been heard** (2 December 2026: a wall button and its opener, 35 frames, every one read and written back byte for byte). Its two lookup tables are that door's, not the patent's. Its rolling code is read as the counter it is, also worked out from that door. **Nothing transmits yet**: there is no sending stage on the board and no program that speaks |
| **Listening** | `firmware/main/listen.cpp` builds for an ESP32-S3 and prints what is on the wire. Run on one door, wired at its wall button |
| **Watching** | `firmware/main/watch.cpp` listens the same way and tells the hub where the door is: shut, opening, open, closing. It cannot move a door. It builds, and replaying a real door's recording through it gives that door's moves and nothing else. **Not run on a board, and not seen by a hub.** Nothing on the panel knows yet that such a door cannot be moved |
| **Speaking** | Not written, on purpose: nothing transmits until listening has agreed with a real door |
| **What the data means** | Unknown. Which 32 bits mean open, closed, light or blocked is found by watching a door do each |
| **A door with only a button** | `firmware/main/contact.h` decides when the board may press, from two door switches. Its test passes and `door.cpp` builds. Never run on a door |
| **Panel** | Built: a garage door is a door and not a blind (`design/garage-door/`) |
| **Reaching the hub** | The door program joins a Wi-Fi and the hub's broker it is built with, and announces a garage door (`said.h`, `link.cpp`). Builds; never run against a hub |
| **Let in by a press** | A board built without a Wi-Fi asks to be let into a house over Bluetooth and is told the Wi-Fi and the hub after a press on its button (`way_in.h`, `link.cpp`). The rules have a test and it builds. **Not run on a board, and not tried against a hub.** The hub does not yet know a garage door board from a light strip when it finds one, and the screens for it are not drawn |
| **Board** | Specified in the hardware repository and not drawn |

## Where the protocol comes from

One public document: the maker's own US patent application **2011/0317835 A1**, "Method and
apparatus to facilitate wireline transmission of an encrypted rolling code". `secplus2.h` names the
figure or paragraph beside each rule. Other people's implementations exist under the GPL; none was
read for this, so the code is ours to license.

Two things follow from that, and both are worth knowing before trusting it:

- **The patent leaves choices open, and its lookup table is only an example.** A real door uses
  another, and the one in `secplus2.h` was worked out from what that door sent, with nobody's code:
  each half repeats its first byte inside the scrambled part, which gives the table away a row at a
  time. The rolling code's order came the same way: twenty presses of one button, and the one order
  of its trits that makes every step +1. Still marked UNCONFIRMED there: which bits are the
  speaker's number and which are what it says.
- **A capture is a house's own.** The frames carry that wall button's number, so they are kept out
  of this tree; the test holds the tables, not the frames.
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

If `export.sh` stops at *ESP-IDF Python virtual environment ... not found*, the tools were installed for another
Python than the one your shell finds first. Name the environment that exists before running it again, for example
`export IDF_PYTHON_ENV_PATH=~/.espressif/python_env/idf6.0_py3.10_env` (`ls ~/.espressif/python_env` lists them).

Then press the wall button and watch. `heard` lines are the bytes as they came; `message` lines are
what `secplus2.h` made of them.

| What you see | What it means |
|---|---|
| Nothing at all | Wiring, or the divider's middle is under the pin's threshold |
| `heard` lines that never start `55 01 00` | Wrong speed (`-DBAUD=`) or upside down (`-DRX_INVERT=1`) |
| `frame not read: …` | The wire is right and this door differs from the one `secplus2.h` was worked out from; keep the `heard` lines, they are what it is put right from |
| `message` lines | It reads. `fixed` is who is speaking (the wall button and the opener each have their own), `data` what is said. `rolling` is that speaker's counter, one more for every message it sends |

Keep the output of a session where each of these is done once, a few seconds apart: wall button to
open, to stop, to close, the light button, the lock button, and a hand through the safety beam while
it closes. That log is what the meanings are worked out from, and its first frame goes into
`test_secplus2_native.cpp` as a test.

### What one door was heard to say

Recorded on 2 December 2026 with the board at a wall button, while the light button, the door
button and a remote were each used in turn, starting from an open door. Two things speak on the wire, each with its own number
in `fixed`. The values are that door's; another opener may differ, and the names for the bits
inside them are still to be worked out.

| Who | `data` | When |
|---|---|---|
| Wall button | `00008192` | Its light button, once per press |
| Wall button | `01018082`, then `00018092` | Its door button, once per press |
| Opener | ends `81` | The door has reached open |
| Opener | ends `c5` | The door has started closing |
| Opener | ends `b2` | The door has reached shut |
| Opener | ends `d4` | The door has started opening |
| Opener | `000084e0`, twice | Just after the door starts moving, either way |

The opener says the same whether the wall button or a remote moved the door, and says nothing
when only the light is switched. So a board that only listens already knows shut, opening, open
and closing without a switch on the door.

**The rolling code is read.** It is a counter for each speaker, one more for every message: in
that door's recordings the wall button's went up by exactly one at every message, and the opener's
too where nothing was missed. A few bits this file calls the fixed code change with what is said
(`fixed` above shows three values for each speaker), so the split between who and what is not
settled.

### Speaking: a wall button of its own, on a bench

`firmware/main/speak.cpp` (`-DAPP=speak`) listens as the listener does and, from the keyboard, says
what a wall button says: `d` the door button, `l` the light button, `n` "learn me"
(`firmware/main/speak.h`). It speaks with **a number of its own**, made from its chip, and never the
house's wall button's: running that button's counter ahead would make the opener turn the real one
away. Its count is kept in flash before it is used, so none is ever said twice.

The wire is pulled low through **one small N-channel MOSFET**: drain to red, source to white, gate
to `TX_PIN` (5) through about 1 kΩ, with 100 kΩ from gate to white. A logic-level part rated well
over the wire's 12.4 V, such as a 2N7000 or a BSS138. Resting, the pin is low and the transistor off.

**Built, not run.** Whether an opener takes these messages from a number it has learned, and how
it learns one, is what the bench is for, standing at the door with its own wall button in reach.
A check that needs no door: with `-DRX_INVERT=1`, a jumper from pin 5 to pin 4 and nothing on the
wire, every message said should be heard back as "ours".

### Watching a door for the house

`watch.cpp` is the listener with one more job: what the opener says about its door goes to the hub
as a garage door that can be seen and not moved. Same wiring, same pin, still no transmitter.

```sh
idf.py -B build-watch -DAPP=watch build      # asks to be let into a house by a press (below)
idf.py -B build-watch -DAPP=watch -DWIFI_NAME=... -DWIFI_PASSWORD=... \
       -DHUB=hub -DHUB_USER=... -DHUB_PASSWORD=... build      # a desk build: it is handed its house
```

Two things to know before trusting it:

- **It knows nothing until the door moves.** The opener only speaks when the door starts or
  finishes, so a board that has just started says the door is not known, and is right to.
- **Its reading is one door's** (`heard.h`). An opener that words things differently will leave the
  door not known, never wrong: anything that is not exactly one of the four is ignored.

### The light and the button

The watching program drives the board's one color light and reads its one button
(`firmware/main/light.h`, `design/garage-board-light/`): blinking amber while it joins, green for the
minute after it reaches the hub, then a low warm light so the box can be found in a dark garage.
Slow amber is five minutes without the Wi-Fi or the hub. A short press makes it say how it is for a
minute. The house turns the light to find it by off or on by sending `OFF` or `ON` to
`garage/<chip>/find/set`, the board keeps that through a restart and says it back on `find`.

On a devkit the light is the board's own WS2812 (`-DGLOW_PIN=`, 48 unless told) and the button is
BOOT (`-DBUTTON_PIN=`, 0). The switch for the light to find it by is on the door's pane.

### Let in by a press

A watching board built without a Wi-Fi belongs to no house, and breathes white to say so. It is let
into one the way a light strip is, so the hub needs nothing new to talk to it
(`firmware/main/way_in.h`; the hub's half is `brain/hub/strip_door.py`):

- **It can be found.** It advertises over Bluetooth LE the service
  `1775244d-6b43-439b-877c-060f2d9bed07` and, in its scan response, the name `PROV_GD_` and the
  last six digits of its own address. `PROV_` is what the hub looks for and `GD_` is how it will
  tell a garage door board from a strip.
- **Anything may talk to it, and nothing is handed the Wi-Fi without a press.** The session is
  Espressif's (protocomm, SRP6a) with a user and password that are public: `wifiprov`, `press`. The
  hub opens it and asks `press` whether the button has been pressed. Until it has, the board refuses
  a write to `prov-config` outright. A short press opens that for two minutes and rings the hub.
- **Then it is told where the hub is,** on `hub`, as lines of `mhost=`, `muser=`, `mpass=` and
  `base=`. It keeps all four, and speaks under `garage/` whatever `base` says.
- **It keeps its house.** The Wi-Fi is kept where the Wi-Fi keeps its own and the rest under
  `garage`, so from the next start it joins by itself with Bluetooth off. The light goes from white
  to blinking amber to green as it does.
- **Holding the button for five seconds forgets the house.** The light is red from the first
  second to say which press this is. The Wi-Fi, the hub and that it was ever let in are erased, the
  board starts again and breathes white. The switch for its light and what a door program learned
  about its door are kept. A desk build has nothing to forget: there the hold does nothing and the
  light does not go red.

**None of this has been run on a board or tried against a hub.** It builds, and
`test_way_in_native.cpp` holds the gate, the name, where each thing is asked and how the hub's
lines are read. Still to do on the hub's side: knowing a `PROV_GD_` board when it finds one, and
sending `base=garage`. The door program has no button yet, so a door board built without a Wi-Fi is
still worked from the keyboard alone.

### Fixes without the cable

A board that reaches the hub takes its fixes from the hub, with the light strip's own code
(`strip/firmware/main/fwupdate.h`): the hub offers a newer image over the broker, the board fetches
it, checks it against the hash it was told, writes it beside the one running, and goes back by
itself if the new one never reaches the hub. A board takes only its own program's image, so one
that watches is never handed the one that moves a door.

That needs two things a cable puts there once: the two-slot layout (`partitions.csv`) and a
bootloader that can go back. Any build from here on has both, so a board is flashed by cable one
last time and then left where it is.

**The board's half is built and flashed on one board; no update has yet been taken over Wi-Fi.**
The hub's half (a third kind in `brain/hub/bridge_updates.py`, and `tools/dev.sh garage` to send a
working-tree build) is not written.

## The second bench: a door with only a button

The shop's two roller doors (Automatic Technology GDO-6V4) do not talk. Their opener has an input,
OSC, that a contact to 0V presses: one press moves the door, the next stops it, the next sends it
back. Measured 30 November 2026: 5 V on OSC at rest, 35 V on V+, and a safety beam that reverses
the door. `contact.h` is the rules for pressing that button without seeing the opener's mind; its
opening comment is the list, and the short of it is that the board presses only from a place its two
switches vouch for, warns before any close, and never presses on its own.

**THIS BUILD MOVES A REAL DOOR.** Keep the doorway clear and stand where the whole door can be seen.

    board pin 47 ──[ 330 Ω ]──▶ optocoupler LED ── board GND
                                optocoupler out: collector ── OSC
                                                 emitter ──── 0V

    board pin 10 ── magnet switch, made when FULLY CLOSED ── board GND
    board pin 9  ── magnet switch, made when FULLY OPEN ──── board GND
    board pin 17 ── beeper (through a transistor)    board pin 16 ── warning light

The optocoupler keeps the opener's side and the board's side apart, so the board can be on a laptop.
The opener's terminals are push-in levers and want ferrules. **Set each switch to make a little
before the door stops**, not exactly as it stops: a stop asked for in the door's last moment is then
refused instead of landing on a door that has already arrived, which would start it again.

    cd garage/firmware
    . ~/esp/esp-idf-v6.0.2/export.sh
    idf.py -B build-door -DAPP=door -DSDKCONFIG=build-door/sdkconfig build
    idf.py -B build-door flash monitor

In the monitor, `o` opens, `c` closes and `s` stops, and every answer is printed.

**Closing is earned.** A board starts out refusing to close the door. It keeps track of what it has
seen the door do (`proof.h`): shut, open, shut again, and turned back while closing, which is what a
door does when its safety sensors see something in the way. `g` tells it the door closes, and it
believes that only with all four seen; it then remembers through a restart, and `f` forgets. This is
the setup the household will do from a phone (`design/garage-door-setup/`, B), by hand. The board
cannot tell a door turned back by its sensors from one stopped and sent back with its remote, so
leave the remote alone for that step and press `g` only if the door turned back by itself.

Once it may close, it warns for five seconds first. That five seconds is a placeholder: the number
has to be read from UL 325 before any door is closed with nobody watching.

Try these in order, and stop at the first surprise:

| Do | Expect |
|---|---|
| Power the board with the door closed, and wait a minute | `door closed`, and the door does not move |
| Move a magnet away from and back to each switch by hand, door still | The state follows; nothing is pressed |
| `s` with the door closed | `not moving`, and the door does not move |
| `o` | `doing`, one press of a second, `door opening`, then `door open` |
| `o` again, then `s` half way | `door stopped`, and the door stops |
| `c`, on a board that has seen nothing yet | `no beam`, and nothing happens |
| `g`, too soon | `not yet`, and which of the four it has not seen |
| With the door's own remote: open, shut, open, start it closing, slide a broom across the doorway | The door goes back up |
| `g` | `this door may be closed from here` |
| `c`, then `s` during the warning | `warning`, then `canceled`, and the door does not move |
| `c` and wait | Five seconds of warning, a press, `door closing` with the warning still on, `door closed` |
| Restart the board, then `c` | It still closes: the permission was kept |
| Restart the board with the door half way | `door lost`, and every ask is refused until the door is at an end |


### Two doors on one board

The shop's two roller openers are the same model and stand side by side, so one board works both
(`garage-board.md`): build with `-DDOORS=2`. Each door is its own `contact.h` and its own `proof.h`,
with its own contact and switches (the second's on pins 39, 12 and 11 unless told
`-DCONTACT2_PIN=` and so on), and it is a device of its own to the house, `garage_<chip>_2`, on
`door2`, `door2/set`, `door2/said` and `setup2/set`. They share the warning. On the keyboard the
second door's keys are the first's in capitals. The board says `doors` = `2` so the hub knows.

**Built, not run.** In the shop the door sensors are to be wireless (`garage-board.md`), which waits on
the house's door sensor; until then the two pairs of switches are wired.

**The A3144 Hall switches in stock stand in for them on the bench**, with nothing to change in the
firmware: each is a switch that pulls its pin low while a magnet is at it, which is exactly what a
door switch is to `door.cpp`.

| A3144 pin (flat face toward you, legs down) | Goes to |
|---|---|
| 1, left | 5 V. It needs 4.5 V or more, so not the 3.3 V pin |
| 2, middle | Ground |
| 3, right | The door's closed or open pin. The board's own pull-up holds it at 3.3 V, so 5 V never reaches the pin |

Four of them for two doors: door 1's closed and open on pins 10 and 9, door 2's on 12 and 11. Only one
pole of a magnet makes an A3144 switch, so if a magnet does nothing, turn it over. A magnet on the end
of a stick, slid from the closed switch to the open one, is a door moving, and pulling it back half
way is a door that stopped. The contact outputs (pins 47 and 39) can drive an LED through a resistor
to stand in for the opener until a real one is on the end.

## The third bench: the same door, in the house

Built with a Wi-Fi and a hub, the door program is also a garage door on the panel. It reaches the
house as the light strip does: it joins the hub's broker and announces itself, and the house makes
it a device. A board in a box is told the Wi-Fi and the hub when somebody presses its button
("Let in by a press", above); the door program has no button yet, so a desk build is handed them
(one line):

    idf.py -B build-door -DAPP=door -DSDKCONFIG=build-door/sdkconfig -DWIFI_NAME=... -DWIFI_PASSWORD=...
           -DHUB=hub -DHUB_USER=... -DHUB_PASSWORD=... build

`HUB` is the hub's name or address, and the user and password are the broker's
(`driver-layer/mqtt-auth.sh`). **They are compiled into the program**, so a build made this way stays
on the desk, and `build-door/` is never committed.

What to expect, and none of it has been seen yet:

| Do | Expect |
|---|---|
| Power the board | `at the hub, announced as a garage door` in the monitor, and a Garage door among the house's things, with no room yet |
| Give it a room | A tile drawn as a door, Closed |
| Open it from the panel (two taps) | `asked by the hub to open: doing`, the door opens, the tile follows |
| Stop it half way from the panel | The tile says Open: a door that is not shut is open, wherever it stopped |
| Close it from the panel | Five seconds of the board's warning before the door moves. The panel does not show the wait yet |
| Unplug the board | The tile goes quiet, as any device that stops answering does |

What the house hears is less than the board knows. A door stopped half way, one found between its
switches, and one the board refused to move all read as Open on the panel, and only the monitor
says why. Those words are the panel's next boards.

## The wall unit: a key per door

The product moved to the wall on 9 December 2026 (hardware `garage/unit/`, A quiet, with a light to
find each key by): a unit of ours on the wall surface, like the maker's wall button, for one, two
or three doors. `-DAPP=unit` is its firmware, for one or two LiftMaster doors on one devkit.

Each door is a wall button of ours to its opener, on that opener's own pair of wires: tapped at the
maker's wall button's screws where one is already on the wall, or run to the red and white terminals
on the opener, as a maker's button is wired. The maker's button can stay on the same pair.

    idf.py -B build-unit -DAPP=unit build flash monitor            # two doors
    idf.py -B build-unit -DAPP=unit -DDOORS=1 build flash monitor  # one

| What | Door 1 | Door 2 |
|---|---|---|
| Hearing (100 kΩ / 33 kΩ divider from red, as Bench 1) | GPIO 4 | GPIO 6 |
| Speaking (2N7000 gate through 1 kΩ, 100 kΩ to white, as Bench 2) | GPIO 5 | GPIO 7 |
| Door key, to ground | GPIO 8 | GPIO 11 |
| Light key, to ground | GPIO 9 | GPIO 12 |
| Lock key, to ground | GPIO 10 | GPIO 13 |

Both doors' white wires go to the board's ground, so **measure between the two white wires first**,
DC and AC, with both openers on: it must read 0 V. If it does not, the doors cannot share a board
without an isolator, and the unit is built for one door.

The key lights are one chain of five WS2812s on GPIO 14: door 1's key, door 1's lock, door 2's key,
door 2's lock, the warning light. The shop's round WS2812B boards will do. Power them from 5 V through
one 1N4148 (about 4.3 V), so the devkit's 3.3 V data is high enough for them without a level shifter.
The devkit's own light shows what door 1's key shows, and BOOT is the press that lets the unit into
the house, as on every board.

What the keys do now:

- **A door key** says the door button on its wire as it goes down. Its light is bright for a moment,
  then low and warm again once the opener says anything about its door. If the opener says nothing
  within three seconds, or the press could not be said, it is red for five: press again only then.
- **A light key** says the light button. It is never judged: the opener's answer to it is not known.
- **A lock key** does nothing yet. What locks an opener's remotes has not been heard on the wire:
  listen while pressing the maker's lock button to find it.
- **The house** sees each door as a watched door, and cannot move one from here. Closing a door
  nobody is watching waits for the unit's beeper and warning light.

**Power.** The unit runs from a USB charger for now. The wall-button wire rests at 12.4 V, and a
unit fed from it would need no outlet, but that wire is also how the opener and its buttons talk:
whatever the unit draws comes through the opener's pull-up and lowers the same voltage the messages
ride on. Whether it can supply a Wi-Fi radio's bursts without garbling them is unmeasured. The test
is a known load across red and white while the door is worked and the messages are read.

## The tests

    cd garage/firmware
    c++ -std=c++17 -O1 -o /tmp/secplus2 test_secplus2_native.cpp && /tmp/secplus2
    c++ -std=c++17 -O1 -o /tmp/contact test_contact_native.cpp && /tmp/contact
    c++ -std=c++17 -O1 -o /tmp/said test_said_native.cpp && /tmp/said
    c++ -std=c++17 -O1 -o /tmp/proof test_proof_native.cpp && /tmp/proof
    c++ -std=c++17 -O1 -o /tmp/heard test_heard_native.cpp && /tmp/heard
    c++ -std=c++17 -O1 -o /tmp/light test_light_native.cpp && /tmp/light
    c++ -std=c++17 -O1 -o /tmp/speak test_speak_native.cpp && /tmp/speak
    c++ -std=c++17 -O1 -o /tmp/way_in test_way_in_native.cpp && /tmp/way_in
    c++ -std=c++17 -O1 -o /tmp/keys test_keys_native.cpp && /tmp/keys
