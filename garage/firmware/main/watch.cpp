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
// Built with a Wi-Fi and a hub, as door.cpp is (link.cpp has the line). Without them it prints
// what it would have said. With them it also takes its fixes from the hub, so it is flashed by
// cable once and never again (README.md, "Fixes without the cable").
#include "heard.h"
#include "link.h"
#include "said.h"
#include "secplus2.h"

#include <stdio.h>
#include <string.h>

#include "driver/uart.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#ifndef RX_PIN
#define RX_PIN 4
#endif
#ifndef RX_INVERT
#define RX_INVERT 0
#endif
#ifndef BAUD
#define BAUD 9600
#endif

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

    printf("garage: watching a door on pin %d. This build cannot transmit, and cannot move a door.\n", RX_PIN);
    printf("garage: where the door is will not be known until it next moves.\n");
    hub::start();

    secplus2::Framer framer;
    contact::State door = contact::STARTING;
    const char *told_state = "";
    char told[64] = "";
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
        if (hub::arrived()) { told[0] = 0; told_state = ""; }
        if (said::state(door) != told_state) hub::say("door", told_state = said::state(door));
        char now_told[sizeof(told)];
        said::watching(now_told, sizeof(now_told), door);
        if (strcmp(now_told, told)) { strcpy(told, now_told); hub::say("door/said", told); }
    }
}
