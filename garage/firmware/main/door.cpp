// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The garage door board on an opener that only has a button, on a breadboard: contact.h with pins.
//
// THIS BUILD CAN MOVE A DOOR. It closes a contact across the opener's button terminals when it is
// asked to and contact.h agrees. It is asked from the keyboard, in `idf.py monitor`: o to open, c to
// close, s to stop. Built with a Wi-Fi and a hub (link.cpp) it is also a garage door in the house,
// and the panel asks the same three things. Stand where the door can be seen.
//
// What is wired to what (README.md has the drawing):
//   CONTACT_PIN  drives the relay or optocoupler whose output sits across OSC and 0V. High closes
//                it. The pin is written low before it is made an output, so a restart cannot press.
//   CLOSED_PIN   a magnet switch from the pin to ground, made when the door is fully closed.
//   OPEN_PIN     the same, made when fully open. Both are pulled up here, so a cut wire reads as a
//                door at neither end, which contact.h will not press.
//   BEEP_PIN, LIGHT_PIN  the warning. High is on; they pulse together.
//
// TWO DOORS, ONE BOARD (DOORS=2 at build): the shop's pair of roller doors, side by side
// (garage-board.md). Each door is its own contact.h and its own proof.h, with its own contact and
// switches, and nothing one door does is a reason for the other to do anything. They share the
// warning: it sounds while either is about to close. On the keyboard the second door's keys are
// the first's in capitals.
//
// WHETHER IT MAY CLOSE THE DOOR IS EARNED, NOT BUILT IN. A board starts out opening and stopping a
// door and refusing to close it. It is told the door closes (g on the keyboard, or the setup page's
// tap) and believes it only if it has itself seen the door shut, open, shut again and turned back
// while closing (proof.h). That is kept through a restart; f forgets it. BEAM=1 at build skips all
// of this for a bench with no door on it, and is never how a door in a house is set up.
#include "contact.h"
#include "link.h"
#include "proof.h"
#include "said.h"

#include <stdio.h>

#include "driver/gpio.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"

#ifndef CONTACT_PIN
#define CONTACT_PIN 47
#endif
#ifndef CLOSED_PIN
#define CLOSED_PIN 10
#endif
#ifndef OPEN_PIN
#define OPEN_PIN 9
#endif
#ifndef BEEP_PIN
#define BEEP_PIN 17
#endif
#ifndef LIGHT_PIN
#define LIGHT_PIN 16
#endif
#ifndef BEAM
#define BEAM 0
#endif
#ifndef DOORS
#define DOORS 1
#endif
// The second door's, on an S3 devkit's free pins. Unverified against the shop board's layout.
#ifndef CONTACT2_PIN
#define CONTACT2_PIN 39
#endif
#ifndef CLOSED2_PIN
#define CLOSED2_PIN 12
#endif
#ifndef OPEN2_PIN
#define OPEN2_PIN 11
#endif
static_assert(DOORS == 1 || DOORS == 2, "a board works one door or two");

struct Pins { int contact, closed, open; };
static const Pins PINS[2] = {{CONTACT_PIN, CLOSED_PIN, OPEN_PIN}, {CONTACT2_PIN, CLOSED2_PIN, OPEN2_PIN}};
static const char *KEPT_AS[2] = {"closes", "closes2"};

// The one thing kept through a restart, for each door: that it has been seen to turn back, and may be closed.
static bool kept(int d) {
    nvs_handle_t h;
    uint8_t closes = 0;
    if (nvs_open("garage", NVS_READONLY, &h) != ESP_OK) return false;
    nvs_get_u8(h, KEPT_AS[d], &closes);
    nvs_close(h);
    return closes == 1;
}

static void keep(int d, bool closes) {
    nvs_handle_t h;
    if (nvs_open("garage", NVS_READWRITE, &h) != ESP_OK) return;
    nvs_set_u8(h, KEPT_AS[d], closes ? 1 : 0);
    nvs_commit(h);
    nvs_close(h);
}

static void output(int pin) {
    gpio_set_level((gpio_num_t)pin, 0);
    gpio_config_t config = {};
    config.pin_bit_mask = 1ull << pin;
    config.mode = GPIO_MODE_OUTPUT;
    config.pull_down_en = GPIO_PULLDOWN_ENABLE;
    ESP_ERROR_CHECK(gpio_config(&config));
    gpio_set_level((gpio_num_t)pin, 0);
}

static void input(int pin) {
    gpio_config_t config = {};
    config.pin_bit_mask = 1ull << pin;
    config.mode = GPIO_MODE_INPUT;
    config.pull_up_en = GPIO_PULLUP_ENABLE;
    ESP_ERROR_CHECK(gpio_config(&config));
}

// What one door has said, so each thing is said again only when it changes.
struct Said {
    contact::State state = contact::STARTING;
    bool stuck = false, contact = false, warn = false;
    const char *answer = nullptr;
    char told[256] = "";
    const char *told_state = "";
};

static const char *name(int d) { return DOORS == 1 ? "door" : d ? "door 2" : "door 1"; }

extern "C" void app_main(void) {
    for (int d = 0; d < DOORS; d++) { output(PINS[d].contact); input(PINS[d].closed); input(PINS[d].open); }
    output(BEEP_PIN);
    output(LIGHT_PIN);

    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);

    contact::Door door[DOORS];
    proof::Seen seen[DOORS];
    Said said[DOORS];
    for (int d = 0; d < DOORS; d++) {
        door[d].cfg.beam = BEAM || kept(d);
        printf("garage: %s: contact on pin %d, closed switch %d, open switch %d. %s\n", name(d), PINS[d].contact,
               PINS[d].closed, PINS[d].open,
               door[d].cfg.beam ? "It has been seen to turn back, so it may be closed after a warning."
                                : "It has not been seen to turn back, so it will not be closed from here.");
    }
    printf("garage: o opens, c closes, s stops. g says it closes, f forgets that.%s THIS MOVES A REAL DOOR.\n",
           DOORS == 2 ? " Capitals for door 2." : "");
    hub::start();

    for (;;) {
        const uint32_t now = (uint32_t)(esp_timer_get_time() / 1000);
        const int key = getchar();
        const int key_door = (DOORS == 2 && key >= 'A' && key <= 'Z') ? 1 : 0;
        const int k = key_door ? key - 'A' + 'a' : key;

        int hub_door = -1;
        contact::Ask hub_what = contact::ASK_STOP;
        if (!hub::asked(hub_door, hub_what) || hub_door < 0 || hub_door >= DOORS) hub_door = -1;
        int told_door = -1;
        said::Setup told_word = said::CLOSES;
        if (!hub::told(told_door, told_word) || told_door < 0 || told_door >= DOORS) told_door = -1;

        bool warn = false, whole = true;
        for (int d = 0; d < DOORS; d++) {
            contact::Door &dr = door[d];
            proof::Seen &sn = seen[d];
            Said &sd = said[d];
            dr.tick(gpio_get_level((gpio_num_t)PINS[d].closed) == 0, gpio_get_level((gpio_num_t)PINS[d].open) == 0, now);
            sn.feed(dr.state, dr.contact);

            contact::Ask what = contact::ASK_STOP;
            const char *by = nullptr;
            if (key_door == d && (k == 'o' || k == 'c' || k == 's')) {
                what = k == 'o' ? contact::ASK_OPEN : k == 'c' ? contact::ASK_CLOSE : contact::ASK_STOP;
                by = "the keyboard";
            } else if (hub_door == d) {
                what = hub_what;
                by = "the hub";
            }
            if (by) {
                sd.answer = contact::word(dr.ask(what, now));
                printf("%s, asked by %s to %s: %s\n", name(d), by,
                       what == contact::ASK_OPEN ? "open" : what == contact::ASK_CLOSE ? "close" : "stop", sd.answer);
            }

            said::Setup word = said::CLOSES;
            bool was_told = false;
            if (key_door == d && (k == 'g' || k == 'f')) { was_told = true; word = k == 'g' ? said::CLOSES : said::FORGET; }
            else if (told_door == d) { was_told = true; word = told_word; }
            if (was_told && word == said::FORGET) {
                sn.forget();
                dr.cfg.beam = BEAM;
                keep(d, false);
                printf("%s forgotten: it is not closed from here\n", name(d));
            } else if (was_told && sn.may_close()) {
                dr.cfg.beam = true;
                keep(d, true);
                printf("%s may be closed from here\n", name(d));
            } else if (was_told) {
                printf("%s, not yet: seen shut %d, open %d, there and back %d, turned back %d\n", name(d), sn.shut, sn.open,
                       sn.again, sn.stopped);
            }

            gpio_set_level((gpio_num_t)PINS[d].contact, dr.contact);
            warn = warn || dr.warn;
            whole = whole && dr.state != contact::FAULT;

            if (dr.state != sd.state) printf("%s %s\n", name(d), contact::word(sd.state = dr.state));
            if (dr.contact != sd.contact) printf("%s contact %s\n", name(d), (sd.contact = dr.contact) ? "closed" : "open");
            if (dr.warn != sd.warn) printf("%s warning %s\n", name(d), (sd.warn = dr.warn) ? "on" : "off");
            if (dr.stuck != sd.stuck && (sd.stuck = dr.stuck)) printf("%s: the press moved nothing\n", name(d));
        }

        const bool pulse = warn && (now / 250) % 2 == 0;
        gpio_set_level((gpio_num_t)BEEP_PIN, pulse);
        gpio_set_level((gpio_num_t)LIGHT_PIN, pulse);

        // A new image keeps its place only on a board whose switches make sense.
        hub::tick(whole);

        // Said when it changes, and all of it again whenever the board arrives at the hub.
        const bool again = hub::arrived();
        for (int d = 0; d < DOORS; d++) {
            Said &sd = said[d];
            if (again) { sd.told[0] = 0; sd.told_state = ""; }
            char leaf[24];
            said::leaf(leaf, sizeof(leaf), "door", d);
            if (said::state(door[d].state) != sd.told_state) hub::say(leaf, sd.told_state = said::state(door[d].state));
            char now_told[sizeof(sd.told)];
            said::detail(now_told, sizeof(now_told), door[d], seen[d], sd.answer);
            said::leaf(leaf, sizeof(leaf), "door", d, "said");
            if (strcmp(now_told, sd.told)) { strcpy(sd.told, now_told); hub::say(leaf, sd.told); }
        }

        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
