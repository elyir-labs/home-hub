/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* The house's own door sensor (design/door-sensor/, and door/door-sensor.md in the hardware repository). A magnet
   switch, a button and a light. Everything that happens goes through one queue to one thread, which asks the
   rules in door.c what to do and does it.

   Before a hub has let it in, it says it is here every two seconds over plain Bluetooth (wire.h). One press opens
   it to a hub for two minutes: the press on the thing itself that everything we make asks for. Once in, it speaks
   only on the mesh, and only when the door moves or half an hour has passed. */
#include "door.h"
#include "mesh.h"
#include "wire.h"

#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/kernel.h>

#define USER DT_PATH(zephyr_user)
#define BLINK K_MSEC(30)
#define LISTEN_EVERY K_HOURS(24)
/* 2 s between adverts, in the radio's units of 0.625 ms */
#define HERE_INTERVAL 3200

enum { EV_MAGNET, EV_BUTTON, EV_JOINED, EV_LEFT, EV_LISTEN };

static const struct gpio_dt_spec magnet = GPIO_DT_SPEC_GET(USER, magnet_gpios);
static const struct gpio_dt_spec button = GPIO_DT_SPEC_GET(USER, button_gpios);
static const struct gpio_dt_spec light = GPIO_DT_SPEC_GET(USER, light_gpios);

K_MSGQ_DEFINE(events, sizeof(uint8_t), 16, 1);

static struct door door;
static uint8_t id[6];
static uint8_t here[WIRE_LEN];
static bool saying_here;
static struct gpio_callback magnet_cb, button_cb;
static struct k_work_delayable light_off_work, listen_work;

static void post(uint8_t what)
{
	k_msgq_put(&events, &what, K_NO_WAIT);
}

static void on_magnet(const struct device *dev, struct gpio_callback *cb, uint32_t pins)
{
	post(EV_MAGNET);
}

static void on_button(const struct device *dev, struct gpio_callback *cb, uint32_t pins)
{
	post(EV_BUTTON);
}

static void on_joined(void)
{
	post(EV_JOINED);
}

static void on_left(void)
{
	post(EV_LEFT);
}

static const struct mesh_events mesh_told = {.joined = on_joined, .left = on_left};

static void light_off(struct k_work *work)
{
	gpio_pin_set_dt(&light, 0);
}

static void on_listen(struct k_work *work)
{
	post(EV_LISTEN);
	k_work_reschedule(&listen_work, LISTEN_EVERY);
}

/* Not measured yet: the cell's voltage comes from the chip's own converter, and until that is wired in the sensor
   reports a full cell. */
static uint16_t cell_millivolts(void)
{
	return 3000;
}

static void say_here(bool on)
{
	uint8_t flags = door.open ? WIRE_OPEN : 0;
	struct bt_data ad[] = {
		BT_DATA_BYTES(BT_DATA_FLAGS, BT_LE_AD_NO_BREDR),
		BT_DATA(BT_DATA_MANUFACTURER_DATA, here, WIRE_LEN),
	};

	if (!on) {
		if (saying_here) {
			bt_le_adv_stop();
			saying_here = false;
		}
		return;
	}
	wire_here(here, id, flags, cell_millivolts(), door.seq);
	if (saying_here) {
		bt_le_adv_update_data(ad, ARRAY_SIZE(ad), NULL, 0);
		return;
	}
	saying_here = bt_le_adv_start(BT_LE_ADV_PARAM(BT_LE_ADV_OPT_USE_IDENTITY, HERE_INTERVAL, HERE_INTERVAL, NULL),
				      ad, ARRAY_SIZE(ad), NULL, 0) == 0;
}

static void act(struct door_do o)
{
	if (o.forget) {
		mesh_leave();
	}
	if (o.open_joining) {
		/* The mesh's own beacon, under the name wire_uuid() gives it, takes over from the plain advert. */
		say_here(false);
		mesh_open_joining();
	}
	if (o.close_joining) {
		mesh_close_joining();
	}
	if (o.send) {
		mesh_say(door.open);
	}
	if (o.blink) {
		gpio_pin_set_dt(&light, 1);
		k_work_reschedule(&light_off_work, BLINK);
	}
	if (door.phase == DOOR_NEW) {
		say_here(true);
	} else if (door.phase == DOOR_IN) {
		say_here(false);
	}
}

int main(void)
{
	if (!gpio_is_ready_dt(&magnet) || !gpio_is_ready_dt(&button) || !gpio_is_ready_dt(&light)) {
		return 0;
	}
	gpio_pin_configure_dt(&magnet, GPIO_INPUT);
	gpio_pin_configure_dt(&button, GPIO_INPUT);
	gpio_pin_configure_dt(&light, GPIO_OUTPUT_INACTIVE);
	k_work_init_delayable(&light_off_work, light_off);
	k_work_init_delayable(&listen_work, on_listen);

	if (bt_enable(NULL)) {
		return 0;
	}
	bt_addr_le_t addr;
	size_t count = 1;

	bt_id_get(&addr, &count);
	for (int i = 0; i < 6; i++) {
		id[i] = addr.a.val[5 - i];
	}
	if (mesh_begin(id, &mesh_told)) {
		return 0;
	}

	/* The switch reads active while the magnet is beside it, so "away" is the line at rest. */
	door_init(&door, mesh_is_joined(), gpio_pin_get_dt(&magnet) == 0, k_uptime_get_32());

	gpio_init_callback(&magnet_cb, on_magnet, BIT(magnet.pin));
	gpio_add_callback(magnet.port, &magnet_cb);
	gpio_pin_interrupt_configure_dt(&magnet, GPIO_INT_EDGE_BOTH);
	gpio_init_callback(&button_cb, on_button, BIT(button.pin));
	gpio_add_callback(button.port, &button_cb);
	gpio_pin_interrupt_configure_dt(&button, GPIO_INT_EDGE_BOTH);
	k_work_reschedule(&listen_work, LISTEN_EVERY);

	struct door_do o = door_tick(&door, k_uptime_get_32());

	for (;;) {
		act(o);

		uint8_t what;
		int got = k_msgq_get(&events, &what, o.wake_in_ms ? K_MSEC(o.wake_in_ms) : K_FOREVER);
		uint32_t now = k_uptime_get_32();

		if (got != 0) {
			o = door_tick(&door, now);
		} else if (what == EV_MAGNET) {
			o = door_magnet(&door, gpio_pin_get_dt(&magnet) == 0, now);
		} else if (what == EV_BUTTON) {
			o = door_button(&door, gpio_pin_get_dt(&button) == 1, now);
		} else if (what == EV_JOINED) {
			o = door_joined(&door, now);
		} else if (what == EV_LEFT) {
			door_init(&door, false, door.raw, now);
			o = door_tick(&door, now);
		} else {
			o = door_tick(&door, now);
			mesh_listen();
		}
	}
	return 0;
}
