// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The garage wall unit: a key per door, on the wall, speaking to each LiftMaster opener on its own
// wall-button wire (hardware garage/unit/QuietA, chosen 9 December 2026). It is a wall button of
// ours to each opener, learned like any other, so the maker's button can stay beside it or go.
//
// THIS BUILD MOVES DOORS, but only from its own keys, pressed by somebody standing at them. The
// house sees each door the way watch.cpp shows it, and cannot move one from here: a close nobody
// is watching needs the unit's beeper and warning light first, and they are not wired yet.
//
// Each door is its own wire and its own UART, transistor and divider (README.md, "The wall unit"),
// its own number to its opener (speak::own_number) and its own counter in flash. The keys pull to
// ground. The key lights are one chain of WS2812s, written only when a color changes (keys.h):
// door 1's key, door 1's lock, door 2's key, door 2's lock, then the unit's warning light.
#include "heard.h"
#include "keys.h"
#include "light.h"
#include "link.h"
#include "said.h"
#include "secplus2.h"
#include "speak.h"

#include <stdio.h>
#include <string.h>

#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_mac.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "led_strip.h"
#include "nvs.h"

#include "../../../strip/firmware/main/press.h"

#ifndef DOORS
#define DOORS 2
#endif
#ifndef RX_PIN
#define RX_PIN 4
#endif
#ifndef TX_PIN
#define TX_PIN 5
#endif
#ifndef RX2_PIN
#define RX2_PIN 6
#endif
#ifndef TX2_PIN
#define TX2_PIN 7
#endif
#ifndef RX_INVERT
#define RX_INVERT 0
#endif
#ifndef BAUD
#define BAUD 9600
#endif
// Door, light and lock keys, door 1 then door 2.
#ifndef KEY_PINS
#define KEY_PINS {8, 9, 10, 11, 12, 13}
#endif
#ifndef KEYLIGHT_PIN
#define KEYLIGHT_PIN 14
#endif
// The devkit's own color light, which shows what door 1's key shows, and its BOOT button: the press.
#ifndef GLOW_PIN
#define GLOW_PIN 48
#endif
#ifndef BUTTON_PIN
#define BUTTON_PIN 0
#endif

static_assert(DOORS == 1 || DOORS == 2, "a wall unit works one door or two");

static const uint32_t RX_FLAG = RX_INVERT ? UART_SIGNAL_RXD_INV : 0;
enum { KEY_DOOR, KEY_LIGHT, KEY_LOCK, KEYS_PER_DOOR };
static const int LIGHTS = 5, WARNING = 4;

struct Wire {
    uart_port_t port;
    int rx, tx;
    const char *count_key;
    uint64_t who;
    secplus2::Framer framer;
    int64_t last_heard;
    contact::State door;
    keys::Door key;
    bool locked;   // the unit's own word: what the opener says of its lock is not known on the wire yet
};

static Wire wires[DOORS] = {
    {UART_NUM_1, RX_PIN, TX_PIN, "count", 0, {}, 0, contact::STARTING, {}, false},
#if DOORS == 2
    {UART_NUM_2, RX2_PIN, TX2_PIN, "count2", 0, {}, 0, contact::STARTING, {}, false},
#endif
};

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

// The count, kept in flash before it is used: a count is never said twice, even across a restart.
// Door 1's is speak.cpp's, so a bench board that became a wall unit carries on where it was.
static bool next_count(const char *key, uint32_t &count) {
    nvs_handle_t h;
    count = 1;
    if (nvs_open("speak", NVS_READWRITE, &h) != ESP_OK) return false;
    nvs_get_u32(h, key, &count);
    const bool kept = nvs_set_u32(h, key, count + 1) == ESP_OK && nvs_commit(h) == ESP_OK;
    nvs_close(h);
    return kept;
}

static void open_wire(Wire &w) {
    uart_config_t config = {};
    config.baud_rate = BAUD;
    config.data_bits = UART_DATA_8_BITS;
    config.parity = UART_PARITY_DISABLE;
    config.stop_bits = UART_STOP_BITS_1;
    config.flow_ctrl = UART_HW_FLOWCTRL_DISABLE;
    ESP_ERROR_CHECK(uart_driver_install(w.port, 1024, 256, 0, nullptr, 0));
    ESP_ERROR_CHECK(uart_param_config(w.port, &config));
    // Turned over before the pin is given to the UART, so the transistor is never on at start.
    ESP_ERROR_CHECK(uart_set_line_inverse(w.port, RX_FLAG | UART_SIGNAL_TXD_INV));
    ESP_ERROR_CHECK(uart_set_pin(w.port, w.tx, w.rx, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE));
}

// Nobody else is speaking on this wire: nothing heard for a while. Gives up after a second.
static void wait_for_quiet(Wire &w) {
    const int64_t give_up = esp_timer_get_time() + 1000000;
    while (esp_timer_get_time() < give_up) {
        size_t waiting = 0;
        uart_get_buffered_data_len(w.port, &waiting);
        if (!waiting && esp_timer_get_time() - w.last_heard > 40000) return;
        vTaskDelay(pdMS_TO_TICKS(5));
    }
}

// A message starts with a break, the wire held low for longer than a byte (speak.cpp).
static void say_frame(Wire &w, const uint8_t *frame) {
    wait_for_quiet(w);
    uart_set_line_inverse(w.port, RX_FLAG);
    esp_rom_delay_us(13 * 1000000 / BAUD + 300);
    uart_set_line_inverse(w.port, RX_FLAG | UART_SIGNAL_TXD_INV);
    esp_rom_delay_us(2 * 1000000 / BAUD);
    uart_write_bytes(w.port, frame, secplus2::FRAME);
    uart_wait_tx_done(w.port, pdMS_TO_TICKS(100));
}

static bool say(Wire &w, int door, speak::Say what) {
    speak::Message m[2];
    const int n = speak::messages(what, w.who, m);
    uint32_t count = 0;
    for (int i = 0; i < n; i++) {
        if (m[i].next_count && !next_count(w.count_key, count)) {
            printf("door %d: the count could not be kept, so nothing was said\n", door + 1);
            return false;
        }
        uint8_t frame[secplus2::FRAME];
        secplus2::encode({count, m[i].fixed, m[i].data}, frame);
        say_frame(w, frame);
        printf("door %d: said %s, count %lu\n", door + 1, speak::word(what), (unsigned long)count);
        if (i + 1 < n) vTaskDelay(pdMS_TO_TICKS(250));
    }
    return true;
}

static void hear(Wire &w, int door) {
    uint8_t bytes[64];
    const int n = uart_read_bytes(w.port, bytes, sizeof(bytes), 0);
    if (n <= 0) return;
    w.last_heard = esp_timer_get_time();
    for (int i = 0; i < n; i++) {
        if (!w.framer.feed(bytes[i])) continue;
        secplus2::Message m;
        if (secplus2::decode(w.framer.frame, m) != secplus2::OK || !heard::opener(m)) continue;
        w.key.answered();
        contact::State now;
        if (heard::door(m, now) && now != w.door)
            printf("%8.1f door %d %s\n", w.last_heard / 1e6, door + 1, contact::word(w.door = now));
    }
}

static led_strip_handle_t chain(int pin, int count) {
    led_strip_handle_t s = nullptr;
    led_strip_config_t strip = {};
    strip.strip_gpio_num = pin;
    strip.max_leds = count;
    strip.led_model = LED_MODEL_WS2812;
    strip.color_component_format = LED_STRIP_COLOR_COMPONENT_FMT_GRB;
    led_strip_rmt_config_t rmt = {};
    rmt.resolution_hz = 10 * 1000 * 1000;
    return led_strip_new_rmt_device(&strip, &rmt, &s) == ESP_OK ? s : nullptr;
}

static void input(int pin) {
    gpio_config_t c = {};
    c.pin_bit_mask = 1ull << pin;
    c.mode = GPIO_MODE_INPUT;
    c.pull_up_en = GPIO_PULLUP_ENABLE;
    gpio_config(&c);
}

extern "C" void app_main(void) {
    uint8_t mac[6];
    esp_efuse_mac_get_default(mac);
    for (int d = 0; d < DOORS; d++) {
        wires[d].who = speak::own_number(mac, d);
        open_wire(wires[d]);
        printf("garage: door %d is a wall button of its own, number %010llx, hearing on %d, speaking on %d\n", d + 1,
               (unsigned long long)wires[d].who, wires[d].rx, wires[d].tx);
    }
    const int key_pins[] = KEY_PINS;
    static_assert(sizeof(key_pins) / sizeof(key_pins[0]) >= DOORS * KEYS_PER_DOOR, "a door, light and lock key for each door");
    for (int i = 0; i < DOORS * KEYS_PER_DOOR; i++) input(key_pins[i]);
    input(BUTTON_PIN);
    led_strip_handle_t lights = chain(KEYLIGHT_PIN, LIGHTS), glow = chain(GLOW_PIN, 1);
    printf("garage: a wall unit for %d door%s. Its keys move real doors.\n", DOORS, DOORS == 2 ? "s" : "");

    hub::start(true);

    light::Lamp lamp;
    lamp.find = kept_find();
    light::Rgb lit[LIGHTS], glowing = {1, 1, 1};
    for (auto &c : lit) c = {1, 1, 1};   // never asked for, so the first colors are written
    light::What saying = light::DARK;
    bool said_find = !lamp.find, held = false;
    Press keys_down[DOORS * KEYS_PER_DOOR], press;
    for (auto &k : keys_down) k.shortest = 30;
    const char *told_state[DOORS] = {};
    char told[DOORS][128] = {};

    for (;;) {
        for (int d = 0; d < DOORS; d++) hear(wires[d], d);
        hub::tick(true);
        const uint32_t ms = (uint32_t)(esp_timer_get_time() / 1000);

        // A door key acts as it goes down, as the maker's does: on the way up would be a beat late.
        for (int d = 0; d < DOORS; d++) {
            Wire &w = wires[d];
            for (int k = 0; k < KEYS_PER_DOOR; k++) {
                const uint8_t ev = keys_down[d * KEYS_PER_DOOR + k].tick(gpio_get_level((gpio_num_t)key_pins[d * KEYS_PER_DOOR + k]) != 0, ms);
                if (!(ev & Press::DOWN) || !w.key.may_press(ms)) continue;
                if (k == KEY_DOOR) {
                    if (say(w, d, speak::DOOR)) w.key.sent(ms, true);
                    else w.key.failed(ms);
                } else if (k == KEY_LIGHT) {
                    if (say(w, d, speak::LIGHT)) w.key.sent(ms, false);
                    else w.key.failed(ms);
                } else {
                    printf("door %d: the lock key. What locks an opener is not known on the wire yet, so nothing was said\n", d + 1);
                }
            }
        }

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

        light::Rgb want[LIGHTS] = {};
        for (int d = 0; d < DOORS; d++) {
            want[d * 2] = keys::color(wires[d].key.shown(lamp.find, ms), what, ms, lamp.cfg);
            want[d * 2 + 1] = keys::lock_color(wires[d].locked, lamp.cfg);
        }
        want[WARNING] = {0, 0, 0};
        bool changed = false;
        for (int i = 0; i < LIGHTS; i++) {
            if (want[i] == lit[i]) continue;
            lit[i] = want[i];
            changed = true;
            if (lights) led_strip_set_pixel(lights, i, want[i].r, want[i].g, want[i].b);
        }
        if (changed && lights) led_strip_refresh(lights);   // only when it changes: the lights latch
        if (glow && want[0] != glowing) {
            glowing = want[0];
            led_strip_set_pixel(glow, 0, glowing.r, glowing.g, glowing.b);
            led_strip_refresh(glow);
        }

        if (hub::at_hub() && said_find != lamp.find) hub::shown(said_find = lamp.find);
        if (hub::arrived()) {
            for (int d = 0; d < DOORS; d++) { told[d][0] = 0; told_state[d] = nullptr; }
            said_find = !lamp.find;
        }
        for (int d = 0; d < DOORS; d++) {
            char leaf[16], said_leaf[16], now_told[sizeof(told[0])];
            said::leaf(leaf, sizeof(leaf), "door", d);
            said::leaf(said_leaf, sizeof(said_leaf), "door", d, "said");
            if (said::state(wires[d].door) != told_state[d]) hub::say(leaf, told_state[d] = said::state(wires[d].door));
            said::watching(now_told, sizeof(now_told), wires[d].door, hub::chip_id(), lamp.find);
            if (strcmp(now_told, told[d])) { strcpy(told[d], now_told); hub::say(said_leaf, told[d]); }
        }
        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
