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

// The one thing kept through a restart: that this door has been seen to turn back, and may be closed.
static bool kept() {
    nvs_handle_t h;
    uint8_t closes = 0;
    if (nvs_open("garage", NVS_READONLY, &h) != ESP_OK) return false;
    nvs_get_u8(h, "closes", &closes);
    nvs_close(h);
    return closes == 1;
}

static void keep(bool closes) {
    nvs_handle_t h;
    if (nvs_open("garage", NVS_READWRITE, &h) != ESP_OK) return;
    nvs_set_u8(h, "closes", closes ? 1 : 0);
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

extern "C" void app_main(void) {
    output(CONTACT_PIN);
    output(BEEP_PIN);
    output(LIGHT_PIN);
    input(CLOSED_PIN);
    input(OPEN_PIN);

    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);

    contact::Door door;
    proof::Seen seen;
    door.cfg.beam = BEAM || kept();

    printf("garage: a door with a button. Contact on pin %d, closed switch %d, open switch %d.\n", CONTACT_PIN,
           CLOSED_PIN, OPEN_PIN);
    printf("garage: %s\n", door.cfg.beam ? "this door has been seen to turn back, so it may be closed after a warning."
                                          : "this door has not been seen to turn back, so it will not be closed from here.");
    printf("garage: o opens, c closes, s stops. g says it closes, f forgets that. THIS MOVES A REAL DOOR.\n");
    hub::start();

    contact::State said = contact::STARTING;
    bool said_stuck = false, said_contact = false, said_warn = false;
    const char *answer = nullptr;
    char told[256] = "";
    const char *told_state = "";
    for (;;) {
        const uint32_t now = (uint32_t)(esp_timer_get_time() / 1000);
        door.tick(gpio_get_level((gpio_num_t)CLOSED_PIN) == 0, gpio_get_level((gpio_num_t)OPEN_PIN) == 0, now);
        seen.feed(door.state, door.contact);

        const int key = getchar();
        contact::Ask what;
        bool asked = key == 'o' || key == 'c' || key == 's';
        const char *by = "the keyboard";
        if (asked) what = key == 'o' ? contact::ASK_OPEN : key == 'c' ? contact::ASK_CLOSE : contact::ASK_STOP;
        else if ((asked = hub::asked(what))) by = "the hub";
        if (asked) {
            answer = contact::word(door.ask(what, now));
            printf("asked by %s to %s: %s\n", by, what == contact::ASK_OPEN ? "open" : what == contact::ASK_CLOSE ? "close" : "stop", answer);
        }

        said::Setup word;
        bool was_told = key == 'g' || key == 'f';
        if (was_told) word = key == 'g' ? said::CLOSES : said::FORGET;
        else was_told = hub::told(word);
        if (was_told && word == said::FORGET) {
            seen.forget();
            door.cfg.beam = BEAM;
            keep(false);
            printf("forgotten: this door is not closed from here\n");
        } else if (was_told && seen.may_close()) {
            door.cfg.beam = true;
            keep(true);
            printf("this door may be closed from here\n");
        } else if (was_told) {
            printf("not yet: seen shut %d, open %d, there and back %d, turned back %d\n", seen.shut, seen.open, seen.again, seen.stopped);
        }

        gpio_set_level((gpio_num_t)CONTACT_PIN, door.contact);
        const bool pulse = door.warn && (now / 250) % 2 == 0;
        gpio_set_level((gpio_num_t)BEEP_PIN, pulse);
        gpio_set_level((gpio_num_t)LIGHT_PIN, pulse);

        if (door.state != said) printf("door %s\n", contact::word(said = door.state));
        if (door.contact != said_contact) printf("contact %s\n", (said_contact = door.contact) ? "closed" : "open");
        if (door.warn != said_warn) printf("warning %s\n", (said_warn = door.warn) ? "on" : "off");
        if (door.stuck != said_stuck && (said_stuck = door.stuck)) printf("the press moved nothing\n");

        // A new image keeps its place only on a board whose switches make sense.
        hub::tick(door.state != contact::FAULT);

        // Said when it changes, and all of it again whenever the board arrives at the hub.
        if (hub::arrived()) { told[0] = 0; told_state = ""; }
        if (said::state(door.state) != told_state) hub::say("door", told_state = said::state(door.state));
        char now_told[sizeof(told)];
        said::detail(now_told, sizeof(now_told), door, seen, answer);
        if (strcmp(now_told, told)) { strcpy(told, now_told); hub::say("door/said", told); }

        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
