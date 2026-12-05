/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* The door sensor's rules, with no radio and no pins in them, so they are tested on a computer (tests/door_test.c).
   main.c feeds in what happened and when; what comes back says what to do and when to be woken next. Times are
   milliseconds since start and may wrap, so they are only ever compared by subtraction. */
#ifndef DOOR_H
#define DOOR_H

#include <stdbool.h>
#include <stdint.h>

#define DOOR_SETTLE_MS 60u            /* a slammed door bounces; the magnet has to hold still this long */
#define DOOR_JOINING_MS 120000u       /* how long one press leaves the sensor open to a hub */
#define DOOR_SETUP_MS 600000u         /* after joining, the light answers every movement: the Add page's last step */
#define DOOR_BEAT_MS 1800000u         /* says where the door is this often, so one lost message heals */
#define DOOR_FORGET_MS 10000u         /* the button held this long leaves the house */

enum door_phase { DOOR_NEW, DOOR_JOINING, DOOR_IN };

struct door {
	enum door_phase phase;
	bool open;                    /* what the house has been told */
	bool raw;                     /* what the magnet switch says now: true when the magnet is away */
	bool settling;
	bool held;
	bool forgot;                  /* this hold already left the house; letting go is not also a press */
	uint32_t raw_since;
	uint32_t held_since;
	uint32_t joining_since;
	uint32_t setup_since;
	bool in_setup;
	uint32_t beat_since;
	uint8_t seq;
};

struct door_do {
	bool send;                    /* tell the house where the door is */
	bool open_joining;            /* let a hub in, starting now */
	bool close_joining;           /* the press ran out, or a hub came in */
	bool forget;                  /* leave the house and start asking again */
	bool blink;                   /* one short blink of the light */
	uint32_t wake_in_ms;          /* call door_tick() after this long; 0 when only a pin can wake it */
};

void door_init(struct door *d, bool joined, bool magnet_away, uint32_t now);
struct door_do door_magnet(struct door *d, bool magnet_away, uint32_t now);
struct door_do door_button(struct door *d, bool down, uint32_t now);
struct door_do door_joined(struct door *d, uint32_t now);
struct door_do door_tick(struct door *d, uint32_t now);

#endif
