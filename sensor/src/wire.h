/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* What the sensor puts on the air about itself before a hub has let it in, and the name it joins the mesh under.
   The hub reads the same bytes in brain/hub/door_sensor.py, and both ends are held to tests/advert-vectors.json. */
#ifndef WIRE_H
#define WIRE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* 0xFFFF is the identifier the Bluetooth standard sets aside for development. A real one is needed before anything
   ships, and it changes these two bytes and nothing else. */
#define WIRE_COMPANY 0xFFFFu
#define WIRE_MARK 0xE1u
#define WIRE_DOOR_SENSOR 0x01u
#define WIRE_LEN 13u

#define WIRE_OPEN 0x01u               /* the magnet is away */
#define WIRE_JOINING 0x02u            /* its button was just pressed: a hub may come in */
#define WIRE_JOINED 0x04u

/* Manufacturer data: company (2, low byte first), mark, product, flags, cell, count, id (6). The cell is in steps
   of 8 mV above 1.6 V. */
size_t wire_here(uint8_t out[WIRE_LEN], const uint8_t id[6], uint8_t flags, uint16_t millivolts, uint8_t seq);

/* The 16 bytes it is known by when it joins: "elyir", product, layout version, id, three zeros. */
void wire_uuid(uint8_t out[16], const uint8_t id[6]);

#endif
