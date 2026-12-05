<!-- SPDX-FileCopyrightText: 2026 Temitope Adeyeri -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# The door sensor

The house's own door sensor: a bar on the frame with a magnet switch, one button and one light, and a magnet on
the door (`design/door-sensor/`; the object is `door/door-sensor.md` in the hardware repository). This is its
firmware, for a Nordic nRF52840, written on Zephyr (Nordic's nRF Connect SDK), as the remote's is.

**Where it stands (2 December 2026).** The rules and the bytes it sends are written and tested on a computer. The
part that touches pins and the radio (`main.c`, `mesh.c`) has never been compiled, because the SDK is not installed
on the machine it was written on, and it has never run on a board. Expect to fix it when it first builds.

## What it does

| When | It does |
|---|---|
| It has no house yet | Says it is here every two seconds over plain Bluetooth, with whether the door is open. |
| Its button is pressed | Blinks, and lets a hub in for two minutes. This is the press on the thing itself that everything we make asks for, and the gate is here on the sensor. |
| A hub lets it in | Blinks, says where the door is, and for ten minutes blinks at every movement, which is the Add page's last step. |
| The door moves | Waits 60 ms for it to hold still, then says so once. A slam is one movement. |
| Half an hour passes | Says where the door is again, so one lost message heals. |
| Its button is pressed, once it has a house | Blinks and says where the door is: a way to ask whether it is alive. |
| Its button is held ten seconds | Leaves the house and goes back to saying it is here. |
| Once a day | Listens for two seconds, to keep in step with the mesh's keys. |

Between those it is asleep with the mesh suspended, and nothing can reach it.

## How it speaks

**Before it has a house:** manufacturer data in an ordinary advertisement, thirteen bytes, laid out in `src/wire.h`.
The hub reads the same bytes in `brain/hub/door_sensor.py`, and both are held to `tests/advert-vectors.json`.
The identifier in the first two bytes is the one the standard sets aside for development; a real one is needed
before anything ships.

**Once it has a house:** Bluetooth Mesh as the standard defines it, through Zephyr's own stack. The door is a
Generic OnOff Server whose "on" is open, published without being asked. Nothing in it belongs to any one maker's
devices.

## On a dev board

Until the sensor's own board exists it runs on any nRF52840 dev board, wired by hand. `app.overlay` names the pins
by the chip's own numbers, so it does not care which board.

| Chip pin | Line |
|---|---|
| P0.17 | the magnet switch's output (a reed switch: between this pin and GND) |
| P0.20 | the button, to GND |
| P0.15 | the light. On the Pro Micro style nRF52840 boards this is the board's own LED. |
| 3.3 V and GND | the magnet switch's supply, if it is a Hall switch |

Both inputs use the chip's pull-ups. To measure what it draws, feed 3 V into the board's 3.3 V pin and leave USB
unplugged; the board's charger and regulator otherwise drown the number.

## Building

Needs the nRF Connect SDK; `remote/README.md` says how to install it. Then, with the board's name as the SDK
knows it:

```sh
west build -b <board> sensor
west flash        # or copy build/zephyr/zephyr.uf2 onto the board's USB drive
```

## Tests

```sh
sensor/tests/run.sh
```

No Nordic toolchain needed. It builds `door.c` and `wire.c` with the computer's own compiler, runs the rules, and
compares the bytes with `advert-vectors.json`.

## Not done

1. **It has never been built or run.** See the top of this page.
2. **The hub cannot let it in yet.** Joining needs the hub to act as the mesh's provisioner and then tell the door
   where to publish. Until then a press opens the sensor and nothing comes in.
3. **The cell's voltage is not read.** It reports 3.0 V.
4. **What it draws is not measured**, asleep or sending. Suspending the mesh between messages is the plan for a
   coin cell; whether it reaches the two microamps the hardware page assumes is found out on the bench.
5. **OnOff or the Sensor model.** OnOff is what every mesh device understands. The standard's Sensor model is the
   fuller answer and is worth another look before this is fixed.
