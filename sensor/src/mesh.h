/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* The sensor on the house's Bluetooth mesh: joining, leaving, and saying where the door is. */
#ifndef MESH_H
#define MESH_H

#include <stdbool.h>
#include <stdint.h>

/* Called from the radio's own thread: when a hub has let the sensor in, and when the house has told it to leave. */
struct mesh_events {
	void (*joined)(void);
	void (*left)(void);
};

int mesh_begin(const uint8_t id[6], const struct mesh_events *events);
bool mesh_is_joined(void);
int mesh_open_joining(void);
void mesh_close_joining(void);
void mesh_leave(void);
void mesh_say(bool open);
void mesh_listen(void);

#endif
