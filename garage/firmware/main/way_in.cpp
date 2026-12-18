// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The radio half of being let in (way_in.h): one Bluetooth service the hub talks to.
//
// Everything said over it is Espressif's: the session, the Wi-Fi question and its answer are
// network_provisioning's, so the hub's client needs no teaching. This file is only what carries
// them, written here and not taken from Espressif's own for one reason: theirs cannot refuse a
// question, and refusing the Wi-Fi until the button is pressed is the whole of what a press buys.
//
// A write to a characteristic is a question and the next read of it is the answer, which is why
// each answer is kept until the next question replaces it.
//
// NOT YET RUN ON A BOARD OR AGAINST A HUB (README.md).
#include "way_in.h"

#include <atomic>
#include <initializer_list>
#include <stdlib.h>

#include "esp_log.h"
#include "esp_mac.h"
#include "esp_srp.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "host/ble_hs.h"
#include "host/util/util.h"
#include "network_provisioning/manager.h"
#include "nimble/nimble_port.h"
#include "nimble/nimble_port_freertos.h"
#include "protocomm.h"
#include "services/gap/ble_svc_gap.h"
#include "services/gatt/ble_svc_gatt.h"

namespace way_in {
namespace {

const char *TAG = "way in";

// What every client of this protocol says unless told otherwise, and a password that is public
// on purpose: there is no secret here. What stops a stranger is the gate.
constexpr char USER[] = "wifiprov";
constexpr char PASSWORD[] = "press";

Got got = {};
char found_as[16] = "";
char *salt = nullptr, *verifier = nullptr;
int verifier_len = 0;

protocomm_t *pc = nullptr;
std::atomic<bool> asking{false};
// Held by whoever is using the radio from outside its own task: a press that rings, and the
// shutting of the door. A press never waits for it.
SemaphoreHandle_t radio = nullptr;

Gate gate;
portMUX_TYPE gate_lock = portMUX_INITIALIZER_UNLOCKED;

uint64_t now_ms() { return (uint64_t)(esp_timer_get_time() / 1000); }

// Shut for good once the board is in a house: the press let one Wi-Fi in, not the next one too.
std::atomic<bool> taken{false};

bool gate_open() {
    if (taken) return false;
    portENTER_CRITICAL(&gate_lock);
    const bool yes = gate.open(now_ms());
    portEXIT_CRITICAL(&gate_lock);
    return yes;
}

// ---- the service ---------------------------------------------------------------------------------

ble_uuid128_t service_uuid, chr_uuid[ENDPOINT_COUNT];
const ble_uuid16_t described = BLE_UUID16_INIT(0x2901);
ble_gatt_dsc_def dscs[ENDPOINT_COUNT][2];
ble_gatt_chr_def chrs[ENDPOINT_COUNT + 1];
ble_gatt_svc_def svcs[2];
uint16_t press_handle = 0;
uint8_t own_addr_type = 0;

constexpr uint16_t NOBODY = 0xFFFF;
uint16_t session = NOBODY;
bool listening = false;   // whoever is connected asked to be told of a press

struct Kept {
    uint8_t *buf = nullptr;
    ssize_t len = 0;
};
Kept answers[ENDPOINT_COUNT];

void drop(Kept &k) {
    free(k.buf);
    k.buf = nullptr;
    k.len = 0;
}

void end_session() {
    if (pc && session != NOBODY) protocomm_close_session(pc, session);
    session = NOBODY;
    listening = false;
    for (Kept &k : answers) drop(k);
}

int on_chr(uint16_t conn, uint16_t, struct ble_gatt_access_ctxt *ctxt, void *arg) {
    const int slot = (int)(intptr_t)arg;
    const Endpoint &ep = ENDPOINTS[slot];
    Kept &kept = answers[slot];

    if (ctxt->op == BLE_GATT_ACCESS_OP_READ_CHR) {
        // The whole answer every time: a long one is read in pieces, and the host cuts each piece
        // from what is handed to it here.
        if (!kept.buf || kept.len <= 0) return 0;
        return os_mbuf_append(ctxt->om, kept.buf, (uint16_t)kept.len) == 0 ? 0 : BLE_ATT_ERR_INSUFFICIENT_RES;
    }
    if (ctxt->op != BLE_GATT_ACCESS_OP_WRITE_CHR || !pc) return BLE_ATT_ERR_UNLIKELY;

    if (session != conn) {
        end_session();
        if (protocomm_open_session(pc, conn) != ESP_OK) return BLE_ATT_ERR_UNLIKELY;
        session = conn;
    }

    // THE GATE. Not authentication (0x05), which a phone or a computer takes as an invitation to
    // pair: there is nothing to pair, the answer is no (strip/firmware/main/prov.cpp).
    if (!strcmp(ep.name, "prov-config") && !gate_open()) {
        ESP_LOGW(TAG, "asked for the Wi-Fi before the button was pressed: refused");
        return BLE_ATT_ERR_INSUFFICIENT_AUTHOR;
    }

    const uint16_t room = OS_MBUF_PKTLEN(ctxt->om);
    uint16_t len = 0;
    uint8_t *asked = (uint8_t *)malloc(room ? room : 1);
    if (!asked) return BLE_ATT_ERR_INSUFFICIENT_RES;
    if (ble_hs_mbuf_to_flat(ctxt->om, asked, room, &len) != 0) {
        free(asked);
        return BLE_ATT_ERR_UNLIKELY;
    }
    drop(kept);
    const esp_err_t err = protocomm_req_handle(pc, ep.name, conn, asked, len, &kept.buf, &kept.len);
    free(asked);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "%s refused what it was asked: %s", ep.name, esp_err_to_name(err));
        drop(kept);
        return BLE_ATT_ERR_UNLIKELY;
    }
    return 0;
}

// The name of what is asked here, which is how a client tells the characteristics apart.
int on_dsc(uint16_t, uint16_t, struct ble_gatt_access_ctxt *ctxt, void *arg) {
    const char *name = ENDPOINTS[(int)(intptr_t)arg].name;
    return os_mbuf_append(ctxt->om, name, strlen(name)) == 0 ? 0 : BLE_ATT_ERR_INSUFFICIENT_RES;
}

void build_service() {
    memcpy(service_uuid.value, SERVICE, sizeof(SERVICE));
    service_uuid.u.type = BLE_UUID_TYPE_128;
    for (int i = 0; i < ENDPOINT_COUNT; i++) {
        chr_uuid[i].u.type = BLE_UUID_TYPE_128;
        characteristic(chr_uuid[i].value, ENDPOINTS[i].id);

        dscs[i][0] = {};
        dscs[i][0].uuid = &described.u;
        dscs[i][0].att_flags = BLE_ATT_F_READ;
        dscs[i][0].access_cb = on_dsc;
        dscs[i][0].arg = (void *)(intptr_t)i;
        dscs[i][1] = {};

        chrs[i] = {};
        chrs[i].uuid = &chr_uuid[i].u;
        chrs[i].access_cb = on_chr;
        chrs[i].arg = (void *)(intptr_t)i;
        chrs[i].descriptors = dscs[i];
        chrs[i].flags = BLE_GATT_CHR_F_READ | BLE_GATT_CHR_F_WRITE;
        if (ENDPOINTS[i].id == PRESS_ID) {
            chrs[i].flags |= BLE_GATT_CHR_F_NOTIFY;
            chrs[i].val_handle = &press_handle;
        }
    }
    chrs[ENDPOINT_COUNT] = {};
    svcs[0] = {};
    svcs[0].type = BLE_GATT_SVC_TYPE_PRIMARY;
    svcs[0].uuid = &service_uuid.u;
    svcs[0].characteristics = chrs;
    svcs[1] = {};
}

// ---- being found ---------------------------------------------------------------------------------

int on_gap(struct ble_gap_event *event, void *);

// The service in the advertisement, which is what the hub looks for, and the name in the scan
// response: the two do not fit in one.
void advertise() {
    // Not once it has a Wi-Fi: the hub hangs up as soon as it has said where it is, and a board
    // that went back to asking then was heard knocking again by the same hub and offered to the
    // household a second time, seconds after it was added (2 December 2026, on the first real board).
    if (!asking || taken) return;
    struct ble_hs_adv_fields adv = {};
    adv.flags = BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP;
    adv.uuids128 = &service_uuid;
    adv.num_uuids128 = 1;
    adv.uuids128_is_complete = 1;
    struct ble_hs_adv_fields rsp = {};
    rsp.name = (const uint8_t *)found_as;
    rsp.name_len = (uint8_t)strlen(found_as);
    rsp.name_is_complete = 1;
    int rc = ble_gap_adv_set_fields(&adv);
    if (!rc) rc = ble_gap_adv_rsp_set_fields(&rsp);
    // Often, because a board on the mains that nobody has taken has nothing better to do, and the
    // strip was not found from across a room when it advertised twice a second.
    struct ble_gap_adv_params params = {};
    params.conn_mode = BLE_GAP_CONN_MODE_UND;
    params.disc_mode = BLE_GAP_DISC_MODE_GEN;
    params.itvl_min = 0x60;   // 60 ms, in 0.625 ms units
    params.itvl_max = 0xA0;   // 100 ms
    if (!rc) rc = ble_gap_adv_start(own_addr_type, nullptr, BLE_HS_FOREVER, &params, on_gap, nullptr);
    if (rc && rc != BLE_HS_EALREADY) ESP_LOGE(TAG, "cannot be found: advertising did not start (%d)", rc);
}

int on_gap(struct ble_gap_event *event, void *) {
    switch (event->type) {
        case BLE_GAP_EVENT_CONNECT: {
            if (event->connect.status != 0) { advertise(); break; }
            const uint16_t conn = event->connect.conn_handle;
            end_session();
            if (pc && protocomm_open_session(pc, conn) == ESP_OK) session = conn;
            // The Wi-Fi is joined on this same radio while the hub is still talking, so ask for a
            // link that forgives a pause. A request: nothing depends on it being granted.
            struct ble_gap_upd_params patient = {};
            patient.itvl_min = 24;                // 30 ms, in 1.25 ms units
            patient.itvl_max = 40;                // 50 ms
            patient.supervision_timeout = 1000;   // 10 s, in 10 ms units
            ble_gap_update_params(conn, &patient);
            ESP_LOGI(TAG, "somebody is at the door");
            break;
        }
        case BLE_GAP_EVENT_DISCONNECT:
            end_session();
            advertise();
            break;
        case BLE_GAP_EVENT_ADV_COMPLETE:
            advertise();
            break;
        case BLE_GAP_EVENT_SUBSCRIBE:
            if (event->subscribe.attr_handle == press_handle) listening = event->subscribe.cur_notify;
            break;
        default:
            break;
    }
    return 0;
}

void on_sync() {
    if (ble_hs_util_ensure_addr(0) != 0 || ble_hs_id_infer_auto(0, &own_addr_type) != 0) {
        ESP_LOGE(TAG, "cannot be found: the radio has no address");
        return;
    }
    advertise();
}

void host_task(void *) {
    nimble_port_run();
    nimble_port_freertos_deinit();
}

// ---- what network_provisioning drives us through --------------------------------------------------

void *new_config() { return found_as; }   // nothing of ours to keep for it, and it wants something
void delete_config(void *) {}
esp_err_t set_config_service(void *, const char *, const char *) { return ESP_OK; }

// The table is ours and fixed (way_in_rules.h). The manager hands out its own numbers, so a
// version of it that numbered differently is refused here, loudly, and not found out at a wall.
esp_err_t set_config_endpoint(void *, const char *name, uint16_t id) {
    const char *ours = endpoint_name(id);
    if (ours && name && !strcmp(ours, name)) return ESP_OK;
    ESP_LOGE(TAG, "'%s' wants 0x%04x, which is not where the hub asks for it", name ? name : "", id);
    return ESP_ERR_NOT_FOUND;
}

esp_err_t prov_start(protocomm_t *with, void *) {
    if (!with) return ESP_ERR_INVALID_ARG;
    esp_err_t err = nimble_port_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "no Bluetooth: %s", esp_err_to_name(err));
        return err;
    }
    ble_hs_cfg.sync_cb = on_sync;
    ble_svc_gap_init();
    ble_svc_gatt_init();
    build_service();
    if (ble_gatts_count_cfg(svcs) != 0 || ble_gatts_add_svcs(svcs) != 0 || ble_svc_gap_device_name_set(found_as) != 0) {
        ESP_LOGE(TAG, "the service would not be made");
        nimble_port_deinit();
        return ESP_FAIL;
    }
    pc = with;
    asking = true;
    nimble_port_freertos_init(host_task);
    ESP_LOGI(TAG, "asking to be let in as %s. Press the button when the house asks for it", found_as);
    return ESP_OK;
}

esp_err_t prov_stop(protocomm_t *) {
    asking = false;
    xSemaphoreTake(radio, portMAX_DELAY);
    ble_gap_adv_stop();
    if (nimble_port_stop() == 0) nimble_port_deinit();
    end_session();
    pc = nullptr;
    xSemaphoreGive(radio);
    ESP_LOGI(TAG, "no longer asking to be let in, and Bluetooth is off");
    return ESP_OK;
}

// ---- the two things only this door is asked ------------------------------------------------------

esp_err_t answer_with(const char *word, uint8_t **out, ssize_t *outlen) {
    *outlen = (ssize_t)strlen(word);
    *out = (uint8_t *)malloc((size_t)*outlen);
    if (!*out) { *outlen = 0; return ESP_ERR_NO_MEM; }
    memcpy(*out, word, (size_t)*outlen);
    return ESP_OK;
}

esp_err_t on_hub(uint32_t, const uint8_t *in, ssize_t inlen, uint8_t **out, ssize_t *outlen, void *) {
    const Details d = details((const char *)in, inlen > 0 ? (size_t)inlen : 0);
    ESP_LOGI(TAG, "the hub said where it is: %d kept, %d refused", d.taken, d.refused);
    if (d.taken && got.hub) got.hub(d);
    return answer_with(d.answer(), out, outlen);
}

esp_err_t on_press(uint32_t, const uint8_t *in, ssize_t inlen, uint8_t **out, ssize_t *outlen, void *) {
    return answer_with(press_answer((const char *)in, inlen > 0 ? (size_t)inlen : 0, gate_open()), out, outlen);
}

void on_event(void *, network_prov_cb_event_t event, void *data) {
    switch (event) {
        case NETWORK_PROV_START:
            if (network_prov_mgr_endpoint_register("hub", on_hub, nullptr) != ESP_OK ||
                network_prov_mgr_endpoint_register("press", on_press, nullptr) != ESP_OK)
                ESP_LOGE(TAG, "the hub's own two questions have nowhere to be asked: this board cannot be let in");
            break;
        case NETWORK_PROV_WIFI_CRED_RECV:
            ESP_LOGI(TAG, "handed a Wi-Fi, '%s'. Joining it", (const char *)((wifi_sta_config_t *)data)->ssid);
            break;
        case NETWORK_PROV_WIFI_CRED_FAIL:
            // What was handed over did not work, so it is dropped and the board goes back to
            // asking: left as it is, the next thing it was handed would be refused unread.
            ESP_LOGW(TAG, "the Wi-Fi did not take what the board was handed. Asking again");
            network_prov_mgr_reset_wifi_sm_state_on_failure();
            break;
        case NETWORK_PROV_WIFI_CRED_SUCCESS:
            ESP_LOGI(TAG, "on the house's Wi-Fi");
            taken = true;
            ble_gap_adv_stop();
            if (got.wifi) got.wifi();
            break;
        case NETWORK_PROV_END:
            // The manager is giving this news with its own lock held, and giving its memory back
            // needs that lock: so that is done from a task of its own, which waits its turn.
            xTaskCreate([](void *) {
                network_prov_mgr_deinit();
                vTaskDelete(nullptr);
            }, "way in shut", 4096, nullptr, 4, nullptr);
            break;
        default:
            break;
    }
}

// On a task of its own because the sums behind the password are deep, and the caller's stack is
// the main one.
void open_the_door(void *) {
    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    name(found_as, sizeof(found_as), mac);

    static protocomm_security2_params_t sec2 = {};
    network_prov_mgr_config_t cfg = {};
    cfg.scheme.prov_start = prov_start;
    cfg.scheme.prov_stop = prov_stop;
    cfg.scheme.new_config = new_config;
    cfg.scheme.delete_config = delete_config;
    cfg.scheme.set_config_service = set_config_service;
    cfg.scheme.set_config_endpoint = set_config_endpoint;
    cfg.scheme.wifi_mode = WIFI_MODE_STA;
    cfg.scheme_event_handler = NETWORK_PROV_EVENT_HANDLER_NONE;
    cfg.app_event_handler.event_cb = on_event;

    esp_err_t err = esp_srp_gen_salt_verifier(USER, sizeof(USER) - 1, PASSWORD, sizeof(PASSWORD) - 1, &salt, 16,
                                              &verifier, &verifier_len);
    if (err == ESP_OK) err = network_prov_mgr_init(cfg);
    if (err == ESP_OK) {
        // Before it starts: the manager hands the whole table over in one go when it does.
        for (const char *ep : {"hub", "press"})
            if (err == ESP_OK) err = network_prov_mgr_endpoint_create(ep);
        sec2.salt = salt;
        sec2.salt_len = 16;
        sec2.verifier = verifier;
        sec2.verifier_len = (uint16_t)verifier_len;
        if (err == ESP_OK) err = network_prov_mgr_start_provisioning(NETWORK_PROV_SECURITY_2, &sec2, found_as, nullptr);
        if (err != ESP_OK) network_prov_mgr_deinit();
    }
    if (err != ESP_OK) ESP_LOGE(TAG, "this board cannot be let in: %s", esp_err_to_name(err));
    vTaskDelete(nullptr);
}

}  // namespace

void start(Got with) {
    if (radio) return;
    got = with;
    radio = xSemaphoreCreateMutex();
    xTaskCreate(open_the_door, "way in", 8192, nullptr, 5, nullptr);
}

bool press() {
    if (!asking) return false;
    portENTER_CRITICAL(&gate_lock);
    gate.press(true, now_ms());
    portEXIT_CRITICAL(&gate_lock);
    ESP_LOGI(TAG, "pressed. Whoever is at the door has %d seconds", (int)(OPEN_FOR_MS / 1000));
    // The ring is one byte that says "ask now" and nothing else: the answer goes back inside the
    // session, the ordinary way. A ring that cannot go is no loss, the hub asks again by itself.
    if (xSemaphoreTake(radio, 0) == pdTRUE) {
        static const uint8_t RING = 0x01;
        if (asking && session != NOBODY && listening && press_handle) {
            struct os_mbuf *om = ble_hs_mbuf_from_flat(&RING, sizeof(RING));
            if (om) ble_gatts_notify_custom(session, press_handle, om);
        }
        xSemaphoreGive(radio);
    }
    return true;
}

bool open() { return asking; }

}  // namespace way_in
