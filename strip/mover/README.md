# strip/mover

A one-time app that turns a WLED controller into one of our strips over its own Wi-Fi. Today that means
BTF-LIGHTING's **SP803E**: an original ESP32 with 4 MB and no PSRAM, which ships running WLED 0.15.3 and
whose USB-C port cannot program it. The only way onto it is WLED's own update page, which writes an app into
WLED's spare slot. This is that app. It is small (about 830 KB: Wi-Fi, a web page and the flash; no
Bluetooth, no Matter) and it does nothing destructive unless every check on its page says yes.

The firmware it installs is the strip firmware built for the `sp803e` board (`strip/firmware`, README, "The
SP803E"). The table it writes is `strip/firmware/partitions-sp803e.csv`, made into bytes at build time.

## Build

    export IDF_PYTHON_ENV_PATH=~/.espressif/python_env/idf6.0_py3.10_env
    . ~/esp/esp-idf-v6.0.2/export.sh && . ~/esp/esp-matter/export.sh

    cd strip/mover
    idf.py -B build set-target esp32          # once
    idf.py -B build build                     # -> strip/mover/build/strip-mover.bin

    cd ../firmware
    idf.py -B build-sp803e -DSTRIP_BOARD=sp803e set-target esp32     # once
    idf.py -B build-sp803e -DSTRIP_BOARD=sp803e build                # -> build-sp803e/strip-sp803e.bin

The two files that go to the unit are `strip/mover/build/strip-mover.bin` (to WLED's update page) and
`strip/firmware/build-sp803e/strip-sp803e.bin` (to the mover). The mover's own tests run on a Mac:

    c++ -std=c++17 -O1 -o /tmp/layout test_layout_native.cpp && /tmp/layout

## The procedure

You need: the unit running WLED on the house Wi-Fi, a computer on the same network, `curl` and `shasum`.
**Read the page after every step.** It is the only console the unit has.

1. **Note WLED's address** (WLED's Info page, or the router). Nothing about WLED needs saving: its Wi-Fi is read
   by the mover, and the strip firmware is set up afresh.

2. **Put the mover on.** Open `http://<WLED's address>/update`, choose `strip-mover.bin`, tick **Ignore firmware
   validation**, and Update. WLED writes the mover into its spare slot (0x190000) and restarts into it. WLED is
   still whole in the other slot.

3. **Open the mover's page**: `http://elyir-mover.local/` (or the same address WLED had; the MAC is the same). If
   it reads WLED's Wi-Fi it is on the house network within seconds. If it cannot, or cannot join within half a
   minute, it also makes its own network, **`elyir-mover`, password `elyir-mover`**, at `http://192.168.4.1/`.
   You can give it the house Wi-Fi there, in memory only:

       curl -X POST http://192.168.4.1/wifi -d 'ssid=<name>&psk=<password>'

   Read every line under **checks**. MODE must be `WLED's table: ready to convert` and every check `ok`. Keep a copy
   of the bootloader for later: `curl -o sp803e-bootloader.bin http://elyir-mover.local/bootloader`.

   **If anything says NO, stop.** Nothing has been written. Go back to WLED with
   `curl -X POST http://elyir-mover.local/back` and send the page to whoever can read it.

4. **Let the mover replace WLED.** This is the first step that cannot be undone without a cable:

       curl -X POST http://elyir-mover.local/move

   The mover copies itself to 0x10000 over WLED, checks the copy byte for byte, points otadata at it and restarts.
   About half a minute later the page is back with STEP `waiting for the image`.

5. **Send the strip firmware**, with its SHA-256:

       cd strip/firmware/build-sp803e
       sha=$(shasum -a 256 strip-sp803e.bin | cut -d' ' -f1)
       curl --data-binary @strip-sp803e.bin -H 'Content-Type: application/octet-stream' \
            "http://elyir-mover.local/app?sha=$sha"

   It is written raw at 0x1D0000, read back, hashed, and checked the way WLED's bootloader will check it (below).
   The answer ends `next: curl -X POST .../switch`, or says why it refused. The page is busy while the upload
   runs (about half a minute); it refreshes itself afterwards. **The upload runs over the end of WLED's file
   system**, so from here on a restart of the mover cannot read the Wi-Fi again and comes up on its own network
   instead; that is expected.

6. **Switch.**

       curl -X POST http://elyir-mover.local/switch

   The answer lists four steps (below), then the unit restarts into the strip firmware, which advertises over
   Bluetooth for setting up like any new strip. The mover's page is gone. **If the mover's page comes back
   later, the strip firmware did not stay up**; see "If the strip firmware does not stay up".

## Everything on the page

| | |
|---|---|
| `GET /` | the page: mode, step, last error, every check, the live table, the table the switch writes, the images in each slot, the switch's steps, what to do next, and a log kept across restarts. Refreshes every 5 s |
| `GET /status` | the same as text |
| `GET /bootloader` | the bytes at 0x1000-0x8000, read only |
| `GET /table` | the sector at 0x8000 |
| `GET /coredump` | the strip firmware's core dump partition, once the table is ours |
| `POST /wifi` | `ssid=...&psk=...`, kept in memory only |
| `POST /back` | WLED again, while it is still whole in the other slot |
| `POST /move` | replace WLED with the mover at 0x10000 |
| `POST /app?sha=` | the strip firmware, raw body, written at 0x1D0000 and checked |
| `POST /check?sha=` | check an image already at 0x1D0000 (after a restart, instead of sending it again) |
| `POST /switch` | the switch; `?stop=1`, `2` or `3` stops after that step without restarting (the rehearsal) |
| `POST /restart` | restart; safe at any moment the page is reachable |

The page is also announced as `elyir-mover.local` over mDNS. Convert one unit at a time, or the second takes the
same name.

## What it refuses

Every one of these stops the mover before it writes anything, and the page says which:

- the chip is not an original ESP32, or the flash is not exactly 4 MB, or the bootloader at 0x1000 is missing or
  its header does not say 4 MB;
- the table at 0x8000 is not exactly WLED's (`nvs` 0x9000/0x5000, `otadata` 0xE000/0x2000, `app0` 0x10000/0x180000,
  `app1` 0x190000/0x180000, `spiffs` 0x310000/0xF0000, those names, no flags, and a correct MD5 if it has one) --
  or exactly ours, which is the recovery case below;
- the table the mover carries is not exactly `partitions-sp803e.csv` as `main/layout.h` writes it down;
- its own image is not one WLED's bootloader can start, is not at 0x10000 or 0x190000, or (before taking an image)
  reaches 0x1D0000;
- the image sent is not exactly the bytes named by the SHA-256, is not `strip-sp803e`, is not an ESP32 image for 4
  MB, or is one the 3.3 bootloader could not start.

And whatever it is asked, it never writes below 0x8000, never over its own image, and writes 0x8000 only inside
the switch (`layout::may_write`).

## What the bootloader does

An SP803E keeps the second-stage bootloader that is on it now for the rest of its life: rewriting 0x1000 over
the air is the one step a power cut can never be forgiven. WLED 0.15.3's ESP32 build is Arduino-ESP32 1.0.6
(Aircoookie's 1.0.6.4 fork), whose bootloader is ESP-IDF 3.3. **That BTF flashed that bootloader is an assumption**:
`GET /bootloader` gives the bytes, and the mover's page shows the version string it finds in them. What follows
was read from ESP-IDF v3.3.6's own source (`components/bootloader_support/src/bootloader_utility.c`,
`bootloader_common.c`, `esp_image_format.c`, `flash_partitions.c`).

**Can it start an app built with ESP-IDF 6? Yes, with four conditions, all held by the build and checked by the
mover on the image it is sent (`layout::startable`):**

- `unpack_load_app` maps exactly one segment as DROM and one as IROM (the last of each, with an error, if there are
  more). Our image has one of each.
- `verify_load_addresses` refuses any segment loaded over the bootloader's loader code (0x40078000-0x40080000), its
  stack (32 KB below 0x3FFE3F20) or its data (0x3FFF0000 up). ESP-IDF 5.1's
  `CONFIG_ESP_SYSTEM_ESP32_SRAM1_REGION_AS_IRAM` does exactly that, so it is off and the release script refuses a
  config with it on. Our IRAM ends at 0x4009C924 and our loaded DRAM at 0x3FFC4BD8.
- `bootloader_common_check_chip_validity` wants chip id 0 and a minimum revision the chip meets: ours is v0.0.
- the header's flash size is used by the app to set itself up: ours says 4 MB, DIO, 40 MHz. The read mode stays
  whatever the bootloader chose; an ESP32 app sets only the clock from its header (`configure_flash` in ESP-IDF 6's
  `cpu_start.c`), and 40 MHz is safe on every chip.

`APP_COMPATIBLE_PRE_V2_1_BOOTLOADERS` is not needed (3.3 sets the crystal frequency, which ESP-IDF 6 asserts) and no
longer exists in ESP-IDF 6; `PRE_V3_1` (no MD5 in the table) is not needed either, since 3.3 reads an MD5.

**Which slot it starts.** `bootloader_utility_get_selected_boot_partition` takes the valid otadata entry with the
higher sequence (valid: not 0xFFFFFFFF, CRC of the sequence intact, and -- in 3.3 whether or not rollback is built
in -- state neither invalid nor aborted) and starts slot `(seq - 1) % 2`; with no valid entry and no factory app it
starts slot 0. Then `bootloader_utility_load_boot_image` tries that slot, and **if the image there does not load,
tries every slot below it, then every slot above it**. That fallback is real, and it is what the switch's order rests
on. `test_layout_native.cpp` holds `layout::first_slot` to these rules.

**Rollback.** Arduino-ESP32 1.0.6's `sdkconfig` has `CONFIG_APP_ROLLBACK_ENABLE` unset, so its bootloader almost
certainly never takes an image back. The strip firmware therefore works either way (`strip/firmware/main/trial.h`):

- with a bootloader that has rollback, a new image arrives *pending* and everything is as on every other strip;
- with one that does not, the image still finds itself *new* after the restart into it, which is how it knows: it
  runs the same three-minute trial itself, counts its starts in nvs, and gives up on the third start that never
  proved itself. Marking itself invalid is enough to go back, because 3.3 passes over an invalid entry with or
  without rollback. What it cannot catch is a crash before `app_main`.
- the first image after the mover is written *undefined*, which no bootloader touches, with the mover's entry left
  in the other sector. It counts its starts the same way and gives up to the mover on the third, and it has proved
  itself after ten minutes up or once it reaches the hub. This is the way back from an image that cannot run on an
  ESP32 without PSRAM, on a unit with no console.

## Why the switch is in this order

The switch is four steps, each read back before the next:

1. **nvs erased** (0x9000-0xE000) and **0x390000-0x400000 erased** (the tail of WLED's file system, where our data
   partitions go, so the strip firmware finds them as a fresh unit would).
2. **WLED's app1 header erased** (one sector at 0x190000), so the slot the old table calls 1 can never be started.
3. **otadata**: a new entry with an even sequence, so slot 1 first, state *undefined*, written into the sector that
   does **not** hold the active entry. Under the old table slot 1 is 0x190000, now not an image, so 3.3 falls back to
   slot 0: the mover. A second switch after a power cut leaves otadata alone.
4. **the table** at 0x8000: one sector erased, 3 KB written, read back. Under the new table slot 1 is 0x1D0000, the
   checked image. If it does not read back after three tries the mover does **not** restart, and says so.

| power cut during or after | next start |
|---|---|
| WLED's update page writing the mover | WLED (otadata not yet changed) |
| the mover running at 0x190000, before `/move` | the mover again; WLED still whole (`/back`) |
| `/move`'s copy, before otadata | the mover at 0x190000 again; WLED is partly overwritten, `/move` again |
| `/move`'s otadata write | the old entry still stands: the mover at 0x190000 |
| `/app`, `/check` | the mover at 0x10000, on its own network (WLED's files are overwritten); send or check again |
| switch step 1, 2 | the mover at 0x10000, nothing else changed |
| switch step 3, half written | the other entry still stands: the mover |
| switch step 3, written | slot 1 is not an image under the old table; 3.3 falls back to the mover |
| **switch step 4, the table sector** | **nothing to start: needs a cable** |
| after step 4 | the strip firmware |

**The one window** is the table sector: an erase (typically 45 ms, at most about 400 ms on the 4 MB parts these
boards carry) and the first 128 bytes of the write. Once the first four entries are down (nvs, otadata, ota_0, ota_1),
a cut leaves a shorter table that 3.3 still accepts, because the rest of the erased sector reads as the end of the
table and the MD5 is optional to it. There is no order that avoids the erase: the bootloader reads the table only at
0x8000, and a flash bit can only be cleared, not set, without one.

## If the strip firmware does not stay up

It goes back to the mover on its third start (above), and the mover comes up in its recovery mode: MODE `our table:
the mover is back`, on its own network `elyir-mover`. Then:

    curl -o coredump.bin http://192.168.4.1/coredump     # espcoredump.py info_corefile -c coredump.bin -t raw build-sp803e/strip-sp803e.elf
    curl --data-binary @strip-sp803e.bin -H 'Content-Type: application/octet-stream' "http://192.168.4.1/app?sha=$sha"
    curl -X POST http://192.168.4.1/switch

In recovery the switch erases nvs, writes otadata for slot 1, and leaves the table, which is already ours. This
works only until the strip firmware takes its first update from the hub, which writes over the mover in ota_0.

## Rehearsal (optional)

Worth doing once on a board with a working USB serial port, such as a TTGO ESP32-WROOM-32 (4 MB), because it is the
only place the power cuts in the table above can be tried. **Nothing here touches the SP803E.**

1. Put the official WLED 0.15.3 ESP32 release on it, with WLED's own installer (`install.wled.me`, Chrome, choose
   0.15.3 and ESP32) or esptool, and join it to the house Wi-Fi from WLED's page. Then dump what the installer put at
   0x1000 and compare it with the SP803E's `GET /bootloader`; if they differ, the rehearsal says less about the unit.
2. Keep a serial monitor open throughout (`idf.py -p <port> monitor` from `strip/mover`, or any 115200 terminal).
3. Follow the procedure above, cutting the power at each safe moment and checking the next start is the one the
   table says:
   - after step 2 (the mover at 0x190000): expect the mover again, WLED whole; try `/back` once, then put the mover on again;
   - while `/move` copies (STEP says copying): expect the mover at 0x190000; `/move` again;
   - during `/app`: expect the mover at 0x10000 on its own network; `/check` or send again;
   - `POST /switch?stop=1`, cut; `POST /switch?stop=2`, cut; `POST /switch?stop=3`, cut: each time expect the mover
     at 0x10000 (after stop=3, otadata picks slot 1 and the log on the serial port shows the 3.3 bootloader failing
     on 0x190000 and falling back), and then `/check` and the next stop;
   - finally `POST /switch` and expect the strip firmware.
4. To try the way back, flash a strip image that cannot start (any build that panics in `app_main`) instead, and
   expect the mover in recovery mode after its third start.
5. To start the board again from nothing: `esptool.py erase_flash`, then step 1.

The table write itself is not rehearsed: it is the window, and there is nothing to learn from losing a board in it.
