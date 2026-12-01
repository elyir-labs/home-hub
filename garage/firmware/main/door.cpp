// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The garage door board on an opener that only has a button, on a breadboard: contact.h with pins.
//
// THIS BUILD CAN MOVE A DOOR. It closes a contact across the opener's button terminals when it is
// asked to and contact.h agrees. It is asked from the keyboard, in `idf.py monitor`, because it
// joins no network yet: o to open, c to close, s to stop. Stand where the door can be seen.
//
// What is wired to what (README.md has the drawing):
//   CONTACT_PIN  drives the relay or optocoupler whose output sits across OSC and 0V. High closes
//                it. The pin is written low before it is made an output, so a restart cannot press.
//   CLOSED_PIN   a magnet switch from the pin to ground, made when the door is fully closed.
//   OPEN_PIN     the same, made when fully open. Both are pulled up here, so a cut wire reads as a
//                door at neither end, which contact.h will not press.
//   BEEP_PIN, LIGHT_PIN  the warning. High is on; they pulse together.
//   BEAM         1 once the door's safety beam has been seen to reverse it. Left at 0, this build
//                opens and stops the door and refuses to close it.
#include "contact.h"

#include <stdio.h>

#include "driver/gpio.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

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

    contact::Door door;
    door.cfg.beam = BEAM;

    printf("garage: a door with a button. Contact on pin %d, closed switch %d, open switch %d.\n", CONTACT_PIN,
           CLOSED_PIN, OPEN_PIN);
    printf("garage: %s\n", BEAM ? "it has a safety beam, so it may be closed after a warning."
                                : "no safety beam was declared (BEAM=1), so it will not be closed from here.");
    printf("garage: o opens, c closes, s stops. THIS MOVES A REAL DOOR.\n");

    contact::State said = contact::STARTING;
    bool said_stuck = false, said_contact = false, said_warn = false;
    for (;;) {
        const uint32_t now = (uint32_t)(esp_timer_get_time() / 1000);
        door.tick(gpio_get_level((gpio_num_t)CLOSED_PIN) == 0, gpio_get_level((gpio_num_t)OPEN_PIN) == 0, now);

        const int key = getchar();
        if (key == 'o' || key == 'c' || key == 's') {
            const contact::Ask what = key == 'o' ? contact::ASK_OPEN : key == 'c' ? contact::ASK_CLOSE : contact::ASK_STOP;
            printf("asked to %s: %s\n", key == 'o' ? "open" : key == 'c' ? "close" : "stop", contact::word(door.ask(what, now)));
        }

        gpio_set_level((gpio_num_t)CONTACT_PIN, door.contact);
        const bool pulse = door.warn && (now / 250) % 2 == 0;
        gpio_set_level((gpio_num_t)BEEP_PIN, pulse);
        gpio_set_level((gpio_num_t)LIGHT_PIN, pulse);

        if (door.state != said) printf("door %s\n", contact::word(said = door.state));
        if (door.contact != said_contact) printf("contact %s\n", (said_contact = door.contact) ? "closed" : "open");
        if (door.warn != said_warn) printf("warning %s\n", (said_warn = door.warn) ? "on" : "off");
        if (door.stuck != said_stuck && (said_stuck = door.stuck)) printf("the press moved nothing\n");

        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
