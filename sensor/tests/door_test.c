/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* The door sensor's rules, run on a computer: tests/run.sh. */
#include "../src/door.h"

#include <stdio.h>

static int failed;

#define CHECK(what) do { if (!(what)) { printf("FAIL line %d: %s\n", __LINE__, #what); failed++; } } while (0)

static struct door joined_and_shut(uint32_t now)
{
	struct door d;

	door_init(&d, true, false, now);
	door_tick(&d, now);   /* the first beat goes out at start */
	return d;
}

static void a_new_sensor_waits_for_its_button(void)
{
	struct door d;

	door_init(&d, false, false, 0);
	struct door_do o = door_tick(&d, 0);
	CHECK(!o.send && !o.open_joining && o.wake_in_ms == 0);

	o = door_magnet(&d, true, 1000);
	o = door_tick(&d, 1000 + DOOR_SETTLE_MS);
	CHECK(!o.send);                       /* nobody to tell yet */
	CHECK(d.open);

	door_button(&d, true, 2000);
	o = door_button(&d, false, 2100);
	CHECK(o.open_joining && o.blink && d.phase == DOOR_JOINING);
	CHECK(o.wake_in_ms == DOOR_JOINING_MS);
}

static void the_press_runs_out(void)
{
	struct door d;

	door_init(&d, false, false, 0);
	door_button(&d, true, 0);
	door_button(&d, false, 50);
	struct door_do o = door_tick(&d, 50 + DOOR_JOINING_MS - 1);
	CHECK(!o.close_joining && d.phase == DOOR_JOINING);
	o = door_tick(&d, 50 + DOOR_JOINING_MS);
	CHECK(o.close_joining && d.phase == DOOR_NEW && o.wake_in_ms == 0);
}

static void joining_says_where_the_door_is(void)
{
	struct door d;

	door_init(&d, false, true, 0);
	door_button(&d, true, 0);
	door_button(&d, false, 50);
	struct door_do o = door_joined(&d, 5000);
	CHECK(o.send && o.close_joining && o.blink && d.phase == DOOR_IN && d.open);
}

static void a_slam_is_one_movement(void)
{
	struct door d = joined_and_shut(0);
	struct door_do o = door_magnet(&d, true, 1000);

	CHECK(!o.send && o.wake_in_ms == DOOR_SETTLE_MS);
	o = door_magnet(&d, false, 1010);     /* bounced back */
	o = door_magnet(&d, true, 1020);
	CHECK(!o.send && o.wake_in_ms == DOOR_SETTLE_MS);
	o = door_tick(&d, 1020 + DOOR_SETTLE_MS - 1);
	CHECK(!o.send);
	o = door_tick(&d, 1020 + DOOR_SETTLE_MS);
	CHECK(o.send && d.open);
	o = door_tick(&d, 1020 + DOOR_SETTLE_MS + 1);
	CHECK(!o.send);
}

static void a_flicker_that_ends_where_it_began_says_nothing(void)
{
	struct door d = joined_and_shut(0);
	uint8_t seq = d.seq;

	door_magnet(&d, true, 1000);
	door_magnet(&d, false, 1020);
	struct door_do o = door_tick(&d, 1020 + DOOR_SETTLE_MS);
	CHECK(!o.send && !d.open && d.seq == seq);
}

static void the_light_answers_the_door_only_during_setup(void)
{
	struct door d;

	door_init(&d, false, false, 0);
	door_button(&d, true, 0);
	door_button(&d, false, 50);
	door_joined(&d, 1000);

	door_magnet(&d, true, 2000);
	struct door_do o = door_tick(&d, 2000 + DOOR_SETTLE_MS);
	CHECK(o.send && o.blink);

	door_tick(&d, 1000 + DOOR_SETUP_MS);
	door_magnet(&d, false, 1000 + DOOR_SETUP_MS + 5000);
	o = door_tick(&d, 1000 + DOOR_SETUP_MS + 5000 + DOOR_SETTLE_MS);
	CHECK(o.send && !o.blink);
}

static void it_says_where_the_door_is_every_half_hour(void)
{
	struct door d;

	door_init(&d, true, false, 0);
	struct door_do o = door_tick(&d, 0);
	CHECK(o.send && o.wake_in_ms == DOOR_BEAT_MS);   /* at start, so a new cell is heard from at once */
	o = door_tick(&d, DOOR_BEAT_MS - 1);
	CHECK(!o.send && o.wake_in_ms == 1);
	o = door_tick(&d, DOOR_BEAT_MS);
	CHECK(o.send && o.wake_in_ms == DOOR_BEAT_MS);
}

static void a_press_on_a_joined_sensor_says_it_is_alive(void)
{
	struct door d = joined_and_shut(0);

	door_button(&d, true, 1000);
	struct door_do o = door_button(&d, false, 1200);
	CHECK(o.send && o.blink && !o.open_joining && d.phase == DOOR_IN);
}

static void held_ten_seconds_it_leaves_the_house(void)
{
	struct door d = joined_and_shut(0);
	struct door_do o = door_button(&d, true, 1000);

	CHECK(o.wake_in_ms == DOOR_FORGET_MS);
	o = door_tick(&d, 1000 + DOOR_FORGET_MS);
	CHECK(o.forget && o.blink && d.phase == DOOR_NEW);
	o = door_button(&d, false, 1000 + DOOR_FORGET_MS + 500);
	CHECK(!o.open_joining && !o.send && d.phase == DOOR_NEW);   /* letting go is not also a press */
}

static void the_clock_wrapping_changes_nothing(void)
{
	uint32_t near_the_end = 0xffffffffu - 20u;
	struct door d = joined_and_shut(near_the_end);

	door_magnet(&d, true, near_the_end + 10u);
	struct door_do o = door_tick(&d, near_the_end + 10u + DOOR_SETTLE_MS);   /* past zero */
	CHECK(o.send && d.open);
}

int main(void)
{
	a_new_sensor_waits_for_its_button();
	the_press_runs_out();
	joining_says_where_the_door_is();
	a_slam_is_one_movement();
	a_flicker_that_ends_where_it_began_says_nothing();
	the_light_answers_the_door_only_during_setup();
	it_says_where_the_door_is_every_half_hour();
	a_press_on_a_joined_sensor_says_it_is_alive();
	held_ten_seconds_it_leaves_the_house();
	the_clock_wrapping_changes_nothing();
	if (failed) {
		printf("%d failed\n", failed);
		return 1;
	}
	printf("door rules: all pass\n");
	return 0;
}
