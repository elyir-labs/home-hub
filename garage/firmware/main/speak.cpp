// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The garage door board as a wall button of its own, on a bench: it listens as listen.cpp does, and
// from the keyboard it says what a wall button says (speak.h).
//
// THIS BUILD CAN MOVE A DOOR. Stand where the door can be seen, with the opener's own wall button
// in reach. It is for finding out, at one door, whether an opener takes these messages from a
// number it has learned, and how it learns one; nothing about it is for a house.
//
// SPEAKING IS PULLING THE WIRE LOW. The opener holds the wire up and a speaker pulls it down, so
// TX_PIN drives an N-channel MOSFET's gate (drain on the red wire, source on the white, a 100 kΩ
// pull-down on the gate and about 1 kΩ in series with it). The UART's output is turned over so
// that resting, the pin is low and the transistor off. A message starts with a break, the wire
// held low for longer than a byte: that is done by un-turning the output for a moment, which makes
// the UART's resting level pull the wire down.
//
// Keys, in `idf.py monitor`: d the door button, l the light button, n "learn me". Every message
// heard is printed as listen.cpp prints it, with "ours" beside the ones this board sent.
#include "speak.h"

#include <stdio.h>

#include "driver/uart.h"
#include "esp_mac.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"

#ifndef RX_PIN
#define RX_PIN 4
#endif
#ifndef TX_PIN
#define TX_PIN 5
#endif
#ifndef RX_INVERT
#define RX_INVERT 0
#endif
#ifndef BAUD
#define BAUD 9600
#endif

static const uart_port_t PORT = UART_NUM_1;
static const uint32_t RX_FLAG = RX_INVERT ? UART_SIGNAL_RXD_INV : 0;

// The count, kept in flash before it is used: a count is never said twice, even across a restart.
static uint32_t next_count() {
    nvs_handle_t h;
    uint32_t count = 1;
    ESP_ERROR_CHECK(nvs_open("speak", NVS_READWRITE, &h));
    nvs_get_u32(h, "count", &count);
    ESP_ERROR_CHECK(nvs_set_u32(h, "count", count + 1));
    ESP_ERROR_CHECK(nvs_commit(h));
    nvs_close(h);
    return count;
}

static int64_t last_heard = 0;

// Nobody else is speaking: nothing heard for a while. Gives up after a second and speaks anyway.
static void wait_for_quiet() {
    const int64_t give_up = esp_timer_get_time() + 1000000;
    while (esp_timer_get_time() < give_up) {
        size_t waiting = 0;
        uart_get_buffered_data_len(PORT, &waiting);
        if (!waiting && esp_timer_get_time() - last_heard > 40000) return;
        vTaskDelay(pdMS_TO_TICKS(5));
    }
}

static void say_frame(const uint8_t *frame) {
    wait_for_quiet();
    ESP_ERROR_CHECK(uart_set_line_inverse(PORT, RX_FLAG));                          // resting high: the wire is pulled low
    esp_rom_delay_us(13 * 1000000 / BAUD + 300);
    ESP_ERROR_CHECK(uart_set_line_inverse(PORT, RX_FLAG | UART_SIGNAL_TXD_INV));    // let go
    esp_rom_delay_us(2 * 1000000 / BAUD);
    uart_write_bytes(PORT, frame, secplus2::FRAME);
    uart_wait_tx_done(PORT, pdMS_TO_TICKS(100));
}

static uint64_t who = 0;

static void say(speak::Say what) {
    speak::Message m[2];
    const int n = speak::messages(what, who, m);
    uint32_t count = 0;
    for (int i = 0; i < n; i++) {
        if (m[i].next_count) count = next_count();
        uint8_t frame[secplus2::FRAME];
        secplus2::encode({count, m[i].fixed, m[i].data}, frame);
        say_frame(frame);
        printf("said   rolling=%09lu fixed=%010llx data=%08lx  (%s)\n", (unsigned long)count, (unsigned long long)m[i].fixed,
               (unsigned long)m[i].data, speak::word(what));
        if (i + 1 < n) vTaskDelay(pdMS_TO_TICKS(250));
    }
}

extern "C" void app_main(void) {
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);

    uart_config_t config = {};
    config.baud_rate = BAUD;
    config.data_bits = UART_DATA_8_BITS;
    config.parity = UART_PARITY_DISABLE;
    config.stop_bits = UART_STOP_BITS_1;
    config.flow_ctrl = UART_HW_FLOWCTRL_DISABLE;
    ESP_ERROR_CHECK(uart_driver_install(PORT, 1024, 256, 0, nullptr, 0));
    ESP_ERROR_CHECK(uart_param_config(PORT, &config));
    // Turned over before the pin is given to the UART, so the transistor is never on at start.
    ESP_ERROR_CHECK(uart_set_line_inverse(PORT, RX_FLAG | UART_SIGNAL_TXD_INV));
    ESP_ERROR_CHECK(uart_set_pin(PORT, TX_PIN, RX_PIN, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE));

    uint8_t mac[6];
    esp_efuse_mac_get_default(mac);
    who = speak::own_number(mac);
    printf("garage: a wall button of its own, number %010llx. Listening on pin %d, speaking on pin %d.\n",
           (unsigned long long)who, RX_PIN, TX_PIN);
    printf("garage: d the door button, l the light button, n learn me. THIS MOVES A REAL DOOR.\n");

    secplus2::Framer framer;
    uint8_t heard[64];
    for (;;) {
        const int key = getchar();
        if (key == 'd') say(speak::DOOR);
        else if (key == 'l') say(speak::LIGHT);
        else if (key == 'n') say(speak::LEARN);

        const int n = uart_read_bytes(PORT, heard, sizeof(heard), pdMS_TO_TICKS(20));
        if (n <= 0) continue;
        last_heard = esp_timer_get_time();
        for (int i = 0; i < n; i++) {
            if (!framer.feed(heard[i])) continue;
            secplus2::Message m;
            const secplus2::Result r = secplus2::decode(framer.frame, m);
            if (r != secplus2::OK) { printf("%8.1f frame not read: %s\n", last_heard / 1e6, secplus2::word(r)); continue; }
            printf("%8.1f heard  rolling=%09lu fixed=%010llx data=%08lx%s\n", last_heard / 1e6, (unsigned long)m.rolling,
                   (unsigned long long)m.fixed, (unsigned long)m.data, (m.fixed & ~speak::WHAT_BITS) == who ? "  ours" : "");
        }
    }
}
