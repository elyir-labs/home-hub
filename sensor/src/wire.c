/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "wire.h"

#include <string.h>

size_t wire_here(uint8_t out[WIRE_LEN], const uint8_t id[6], uint8_t flags, uint16_t millivolts, uint8_t seq)
{
	uint16_t above = millivolts > 1600u ? millivolts - 1600u : 0u;

	out[0] = WIRE_COMPANY & 0xffu;
	out[1] = WIRE_COMPANY >> 8;
	out[2] = WIRE_MARK;
	out[3] = WIRE_DOOR_SENSOR;
	out[4] = flags;
	out[5] = above / 8u > 255u ? 255u : (uint8_t)(above / 8u);
	out[6] = seq;
	memcpy(&out[7], id, 6);
	return WIRE_LEN;
}

void wire_uuid(uint8_t out[16], const uint8_t id[6])
{
	memset(out, 0, 16);
	memcpy(out, "elyir", 5);
	out[5] = WIRE_DOOR_SENSOR;
	out[6] = 1;
	memcpy(&out[7], id, 6);
}
