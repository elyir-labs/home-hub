/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "door.h"

static uint32_t left(uint32_t since, uint32_t span, uint32_t now)
{
	uint32_t gone = now - since;
	return gone >= span ? 1u : span - gone;
}

static void sooner(struct door_do *o, uint32_t ms)
{
	if (o->wake_in_ms == 0 || ms < o->wake_in_ms) {
		o->wake_in_ms = ms;
	}
}

static void said(struct door *d, struct door_do *o, uint32_t now)
{
	o->send = true;
	d->seq++;
	d->beat_since = now;
}

/* Everything that is waiting on the clock, looked at in one place, so every entry point answers the same way. */
static struct door_do settle(struct door *d, struct door_do o, uint32_t now)
{
	if (d->settling && now - d->raw_since >= DOOR_SETTLE_MS) {
		d->settling = false;
		if (d->raw != d->open) {
			d->open = d->raw;
			if (d->phase == DOOR_IN) {
				said(d, &o, now);
				o.blink = o.blink || d->in_setup;
			}
		}
	}
	if (d->held && !d->forgot && now - d->held_since >= DOOR_FORGET_MS) {
		d->forgot = true;
		d->phase = DOOR_NEW;
		d->in_setup = false;
		o.forget = true;
		o.close_joining = true;
		o.blink = true;
	}
	if (d->phase == DOOR_JOINING && now - d->joining_since >= DOOR_JOINING_MS) {
		d->phase = DOOR_NEW;
		o.close_joining = true;
	}
	if (d->in_setup && now - d->setup_since >= DOOR_SETUP_MS) {
		d->in_setup = false;
	}
	if (d->phase == DOOR_IN && now - d->beat_since >= DOOR_BEAT_MS) {
		said(d, &o, now);
	}

	if (d->settling) {
		sooner(&o, left(d->raw_since, DOOR_SETTLE_MS, now));
	}
	if (d->held && !d->forgot) {
		sooner(&o, left(d->held_since, DOOR_FORGET_MS, now));
	}
	if (d->phase == DOOR_JOINING) {
		sooner(&o, left(d->joining_since, DOOR_JOINING_MS, now));
	}
	if (d->in_setup) {
		sooner(&o, left(d->setup_since, DOOR_SETUP_MS, now));
	}
	if (d->phase == DOOR_IN) {
		sooner(&o, left(d->beat_since, DOOR_BEAT_MS, now));
	}
	return o;
}

void door_init(struct door *d, bool joined, bool magnet_away, uint32_t now)
{
	*d = (struct door){.phase = joined ? DOOR_IN : DOOR_NEW, .open = magnet_away, .raw = magnet_away,
			   .beat_since = now - DOOR_BEAT_MS};
}

struct door_do door_magnet(struct door *d, bool magnet_away, uint32_t now)
{
	struct door_do o = {0};

	if (magnet_away != d->raw) {
		d->raw = magnet_away;
		d->raw_since = now;
		d->settling = true;
	}
	return settle(d, o, now);
}

struct door_do door_button(struct door *d, bool down, uint32_t now)
{
	struct door_do o = {0};

	if (down && !d->held) {
		d->held = true;
		d->forgot = false;
		d->held_since = now;
	} else if (!down && d->held) {
		d->held = false;
		if (!d->forgot) {
			o.blink = true;
			if (d->phase == DOOR_IN) {
				said(d, &o, now);
			} else {
				d->phase = DOOR_JOINING;
				d->joining_since = now;
				o.open_joining = true;
			}
		}
	}
	return settle(d, o, now);
}

struct door_do door_joined(struct door *d, uint32_t now)
{
	struct door_do o = {.close_joining = true, .blink = true};

	d->phase = DOOR_IN;
	d->in_setup = true;
	d->setup_since = now;
	said(d, &o, now);
	return settle(d, o, now);
}

struct door_do door_tick(struct door *d, uint32_t now)
{
	struct door_do o = {0};

	return settle(d, o, now);
}
