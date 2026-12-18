// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The garage door board on a LiftMaster wire, watching: it tells the house where the door is.
//
// IT CANNOT MOVE A DOOR. Like listen.cpp the wire is read through one input pin and no pin is given
// to the UART's transmitter; unlike door.cpp it has no contact, announces a door with nowhere to
// send an ask (said.h) and listens for none (link.cpp). It can be left on a door for good.
//
// What it knows is what the opener says of its own accord (heard.h): shut, opening, open, closing,
// each said when the door starts or finishes moving. So after a restart the door is not known
// until it next moves, and the house is told exactly that rather than what was true before.
//
// It finds the house one of two ways (link.cpp). Built with a Wi-Fi and a hub, as door.cpp is, it
// joins them. Built without, it asks to be let in and is told both after a press on its button,
// and a five-second hold makes it forget them. Either way it takes its fixes from the hub, so it
// is flashed by cable once and never again (README.md, "Fixes without the cable").
#include "heard.h"
#include "light.h"
#include "link.h"
#include "said.h"
#include "secplus2.h"

#include <stdio.h>
#include <string.h>

#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "led_strip.h"
#include "nvs.h"

#include "../../../strip/firmware/main/press.h"

#ifndef RX_PIN
#define RX_PIN 4
#endif
#ifndef RX_INVERT
#define RX_INVERT 0
#endif
#ifndef BAUD
#define BAUD 9600
#endif
// The devkit's own: its color light and its BOOT button.
#ifndef GLOW_PIN
#define GLOW_PIN 48
#endif
#ifndef BUTTON_PIN
#define BUTTON_PIN 0
#endif

// The house's switch for the light to find the board by, kept through a restart. On until told.
static bool kept_find() {
    nvs_handle_t h;
    uint8_t on = 1;
    if (nvs_open("garage", NVS_READONLY, &h) != ESP_OK) return true;
    nvs_get_u8(h, "find", &on);
    nvs_close(h);
    return on != 0;
}

static void keep_find(bool on) {
    nvs_handle_t h;
    if (nvs_open("garage", NVS_READWRITE, &h) != ESP_OK) return;
    nvs_set_u8(h, "find", on ? 1 : 0);
    nvs_commit(h);
    nvs_close(h);
}

static const uart_port_t PORT = UART_NUM_1;

extern "C" void app_main(void) {
    uart_config_t config = {};
    config.baud_rate = BAUD;
    config.data_bits = UART_DATA_8_BITS;
    config.parity = UART_PARITY_DISABLE;
    config.stop_bits = UART_STOP_BITS_1;
    config.flow_ctrl = UART_HW_FLOWCTRL_DISABLE;
    ESP_ERROR_CHECK(uart_driver_install(PORT, 1024, 0, 0, nullptr, 0));
    ESP_ERROR_CHECK(uart_param_config(PORT, &config));
    ESP_ERROR_CHECK(uart_set_pin(PORT, UART_PIN_NO_CHANGE, RX_PIN, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE));
    if (RX_INVERT) ESP_ERROR_CHECK(uart_set_line_inverse(PORT, UART_SIGNAL_RXD_INV));

    led_strip_handle_t glow = nullptr;
    led_strip_config_t strip = {};
    strip.strip_gpio_num = GLOW_PIN;
    strip.max_leds = 1;
    strip.led_model = LED_MODEL_WS2812;
    strip.color_component_format = LED_STRIP_COLOR_COMPONENT_FMT_GRB;
    led_strip_rmt_config_t rmt = {};
    rmt.resolution_hz = 10 * 1000 * 1000;
    if (led_strip_new_rmt_device(&strip, &rmt, &glow) != ESP_OK) glow = nullptr;
    gpio_config_t button = {};
    button.pin_bit_mask = 1ull << BUTTON_PIN;
    button.mode = GPIO_MODE_INPUT;
    button.pull_up_en = GPIO_PULLUP_ENABLE;
    gpio_config(&button);

    printf("garage: watching a door on pin %d. This build cannot transmit, and cannot move a door.\n", RX_PIN);
    printf("garage: where the door is will not be known until it next moves.\n");
    hub::start(true);

    light::Lamp lamp;
    lamp.find = kept_find();
    light::Rgb lit = {1, 1, 1};   // not a color the light is ever asked for, so the first one is written
    light::What saying = light::DARK;
    bool said_find = !lamp.find;
    Press press;
    bool held = false;

    secplus2::Framer framer;
    contact::State door = contact::STARTING;
    const char *told_state = "";
    char told[128] = "";
    uint8_t bytes[64];
    for (;;) {
        int n = uart_read_bytes(PORT, bytes, sizeof(bytes), pdMS_TO_TICKS(50));
        for (int i = 0; i < n; i++) {
            if (!framer.feed(bytes[i])) continue;
            secplus2::Message m;
            contact::State now;
            if (secplus2::decode(framer.frame, m) != secplus2::OK || !heard::door(m, now) || now == door) continue;
            printf("%8.1f door %s\n", esp_timer_get_time() / 1e6, contact::word(door = now));
        }

        hub::tick(true);

        // The light and the button (light.h, press.h). A short press asks the board how it is, and
        // is the press that lets a board in no house into one. The long hold forgets the house,
        // red from the second it arms; a board built with its Wi-Fi has none to forget, so there
        // the hold is nothing and the light says nothing about it.
        const uint32_t ms = (uint32_t)(esp_timer_get_time() / 1000);
        const uint8_t button = press.tick(gpio_get_level((gpio_num_t)BUTTON_PIN) != 0, ms);
        if (button & Press::PRESSED) { lamp.press(ms); hub::pressed(); }
        if (hub::forgets()) {
            if (button & Press::ARMED) held = true;
            if (button & Press::LET_GO) held = false;
            if (button & Press::DONE) {
                printf("%8.1f held: forgetting the house\n", ms / 1e3);
                hub::forget();
            }
        }
        bool on;
        if (hub::find(on) && on != lamp.find) keep_find(lamp.find = on);
        const light::What what = lamp.what(hub::let_in(), hub::at_hub(), held, ms);
        if (what != saying) printf("%8.1f light %s\n", ms / 1e3, light::word(saying = what));
        const light::Rgb c = light::color(what, ms, lamp.cfg);
        if (glow && c != lit) {   // only when it changes: the light latches
            lit = c;
            led_strip_set_pixel(glow, 0, c.r, c.g, c.b);
            led_strip_refresh(glow);
        }
        if (hub::at_hub() && said_find != lamp.find) hub::shown(said_find = lamp.find);
        if (hub::arrived()) { told[0] = 0; told_state = ""; said_find = !lamp.find; }
        if (said::state(door) != told_state) hub::say("door", told_state = said::state(door));
        char now_told[sizeof(told)];
        said::watching(now_told, sizeof(now_told), door, hub::chip_id(), lamp.find);
        if (strcmp(now_told, told)) { strcpy(told, now_told); hub::say("door/said", told); }
    }
}
