// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The garage door board's first job: listen to an opener's wall-button wire and say what it heard.
//
// IT CANNOT MOVE A DOOR. The wire is read through one input pin and no pin is given to the UART's
// transmitter, so this can be left on a door while the house uses it. That is the point of the
// step: the wiring, the speed and secplus2.h's reading of the patent are all proven or corrected
// here, before anything is allowed to speak.
//
// Every byte is printed as it came, and then again as a message if it made one. The raw line is
// the one to keep: if secplus2.h reads the patent wrongly, the bytes are what it is put right from.
//
// Each line starts with the seconds since the board started, so a log can be laid beside a note of
// what was pressed when, and a quiet stretch shows as a jump.
//
// THREE BUILD OPTIONS, the first two as one door (2 December 2026) was heard to need them:
//   BAUD       9600.
//   RX_INVERT  0: the wire idles high, as a UART expects, through the README's divider.
//   RX_PIN     wherever the divider's middle is wired.
#include "secplus2.h"

#include <stdio.h>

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

    printf("garage: listening on pin %d at %d baud%s. This build cannot transmit.\n", RX_PIN, BAUD,
           RX_INVERT ? ", inverted" : "");

    secplus2::Framer framer;
    uint8_t heard[64];
    for (;;) {
        int n = uart_read_bytes(PORT, heard, sizeof(heard), pdMS_TO_TICKS(50));
        if (n <= 0) continue;
        printf("%8.1f heard", esp_timer_get_time() / 1e6);
        for (int i = 0; i < n; i++) printf(" %02x", heard[i]);
        printf("\n");
        for (int i = 0; i < n; i++) {
            if (!framer.feed(heard[i])) continue;
            secplus2::Message m;
            secplus2::Result r = secplus2::decode(framer.frame, m);
            if (r == secplus2::OK)
                printf("         message rolling=%09lu fixed=%010llx data=%08lx\n", (unsigned long)m.rolling,
                       (unsigned long long)m.fixed, (unsigned long)m.data);
            else
                printf("         frame not read: %s\n", secplus2::word(r));
        }
    }
}
