/* SPDX-FileCopyrightText: 2026 Temitope Adeyeri */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/* Bluetooth Mesh as the standard defines it, through Zephyr's own stack: nothing here belongs to any one maker's
   devices. The door is a Generic OnOff Server whose "on" is open, which it publishes without being asked.

   A mesh node listens all the time, and this one cannot afford to. So the mesh is suspended whenever the sensor
   has nothing to say: mesh_say() wakes it, sends, and it rests again a moment later. While it rests nothing can
   reach it. main.c wakes it once a day for a short listen so it keeps in step with the network's keys. */
#include "mesh.h"
#include "wire.h"

#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/mesh.h>
#include <zephyr/kernel.h>
#include <zephyr/settings/settings.h>

#define OP_ONOFF_GET BT_MESH_MODEL_OP_2(0x82, 0x01)
#define OP_ONOFF_STATUS BT_MESH_MODEL_OP_2(0x82, 0x04)
#define SEND_WINDOW K_MSEC(400)
#define LISTEN_WINDOW K_SECONDS(2)

static uint8_t uuid[16];
static const struct mesh_events *told;
static bool door_open;
static bool resting;
static struct k_work_delayable rest_work;

static struct bt_mesh_health_srv health_srv;
BT_MESH_HEALTH_PUB_DEFINE(health_pub, 0);
BT_MESH_MODEL_PUB_DEFINE(onoff_pub, NULL, 2 + 1);

static int onoff_get(const struct bt_mesh_model *model, struct bt_mesh_msg_ctx *ctx, struct net_buf_simple *buf)
{
	ARG_UNUSED(buf);
	BT_MESH_MODEL_BUF_DEFINE(msg, OP_ONOFF_STATUS, 1);

	bt_mesh_model_msg_init(&msg, OP_ONOFF_STATUS);
	net_buf_simple_add_u8(&msg, door_open ? 1 : 0);
	return bt_mesh_model_send(model, ctx, &msg, NULL, NULL);
}

static const struct bt_mesh_model_op onoff_ops[] = {
	{OP_ONOFF_GET, BT_MESH_LEN_EXACT(0), onoff_get},
	BT_MESH_MODEL_OP_END,
};

static const struct bt_mesh_model models[] = {
	BT_MESH_MODEL_CFG_SRV,
	BT_MESH_MODEL_HEALTH_SRV(&health_srv, &health_pub),
	BT_MESH_MODEL(BT_MESH_MODEL_ID_GEN_ONOFF_SRV, onoff_ops, &onoff_pub, NULL),
};
#define DOOR_MODEL (&models[2])

static const struct bt_mesh_elem elements[] = {
	BT_MESH_ELEM(0, models, BT_MESH_MODEL_NONE),
};

static const struct bt_mesh_comp comp = {
	.cid = WIRE_COMPANY,
	.elem = elements,
	.elem_count = ARRAY_SIZE(elements),
};

static void prov_complete(uint16_t net_idx, uint16_t addr)
{
	ARG_UNUSED(net_idx);
	ARG_UNUSED(addr);
	if (told && told->joined) {
		told->joined();
	}
}

static void prov_reset(void)
{
	if (told && told->left) {
		told->left();
	}
}

static const struct bt_mesh_prov prov = {
	.uuid = uuid,
	.complete = prov_complete,
	.reset = prov_reset,
};

static void wake(void)
{
	if (resting) {
		bt_mesh_resume();
		resting = false;
	}
}

static void rest_now(struct k_work *work)
{
	ARG_UNUSED(work);
	if (!resting && bt_mesh_is_provisioned()) {
		bt_mesh_suspend();
		resting = true;
	}
}

int mesh_begin(const uint8_t id[6], const struct mesh_events *events)
{
	told = events;
	wire_uuid(uuid, id);
	k_work_init_delayable(&rest_work, rest_now);

	int err = bt_mesh_init(&prov, &comp);
	if (err) {
		return err;
	}
	settings_load();
	return 0;
}

bool mesh_is_joined(void)
{
	return bt_mesh_is_provisioned();
}

/* The gate is here, on the sensor: no hub can come in until somebody has pressed its button. */
int mesh_open_joining(void)
{
	return bt_mesh_prov_enable(BT_MESH_PROV_ADV | BT_MESH_PROV_GATT);
}

void mesh_close_joining(void)
{
	if (!bt_mesh_is_provisioned()) {
		bt_mesh_prov_disable(BT_MESH_PROV_ADV | BT_MESH_PROV_GATT);
	}
}

void mesh_leave(void)
{
	wake();
	bt_mesh_reset();
}

void mesh_say(bool open)
{
	door_open = open;
	if (!bt_mesh_is_provisioned()) {
		return;
	}
	wake();
	/* Until the hub has given this model somewhere to publish, this fails quietly and nothing is sent. */
	struct net_buf_simple *msg = onoff_pub.msg;

	bt_mesh_model_msg_init(msg, OP_ONOFF_STATUS);
	net_buf_simple_add_u8(msg, open ? 1 : 0);
	bt_mesh_model_publish(DOOR_MODEL);
	k_work_reschedule(&rest_work, SEND_WINDOW);
}

/* Awake for a moment with nothing to say, to hear whether the network's keys have moved on. */
void mesh_listen(void)
{
	if (!bt_mesh_is_provisioned()) {
		return;
	}
	wake();
	k_work_reschedule(&rest_work, LISTEN_WINDOW);
}
