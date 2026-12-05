/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* Prints what the firmware would put on the air for the cases in advert-vectors.json; run.sh compares the two. */
#include "../src/wire.h"

#include <stdio.h>

static void hex(const char *name, const uint8_t *b, size_t n)
{
	printf("%s ", name);
	for (size_t i = 0; i < n; i++) {
		printf("%02x", b[i]);
	}
	printf("\n");
}

int main(void)
{
	static const uint8_t id[6] = {0xc4, 0x7e, 0x01, 0x9a, 0x22, 0x5b};
	uint8_t out[WIRE_LEN], uuid[16];

	wire_here(out, id, 0, 3000, 0);
	hex("new_shut", out, WIRE_LEN);
	wire_here(out, id, WIRE_OPEN | WIRE_JOINING, 2960, 7);
	hex("pressed_open", out, WIRE_LEN);
	wire_here(out, id, WIRE_JOINED, 1500, 255);
	hex("joined_flat_cell", out, WIRE_LEN);
	wire_here(out, id, WIRE_JOINED | WIRE_OPEN, 3700, 9);
	hex("joined_cell_off_the_scale", out, WIRE_LEN);
	wire_uuid(uuid, id);
	hex("uuid", uuid, 16);
	return 0;
}
