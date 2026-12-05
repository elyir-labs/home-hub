// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board's way to the hub: the house's Wi-Fi, then the hub's broker. It learns both one of two
// ways, decided when it is built.
//
// A BOARD IN A BOX is let into a house by a press on it and told the Wi-Fi and the hub then, as the
// light strip is (way_in.h). It keeps them: the Wi-Fi where the Wi-Fi keeps its own, and the hub in
// `garage` beside whether it is in a house at all. After that it joins by itself at every start,
// with no Bluetooth, until the button is held to make it forget (watch.cpp).
//
// A DESK BUILD is handed all of it on the command line and keeps it in the program, so a build
// made this way is not given away. It asks nobody and has nothing to forget:
//
//     idf.py -B build-door -DAPP=door -DWIFI_NAME=... -DWIFI_PASSWORD=...
//            -DHUB=hub -DHUB_USER=... -DHUB_PASSWORD=... build      (one line)
//
// TWO RULES ABOUT ASKS, both so that a door is only ever moved by somebody asking now:
//   A RETAINED ASK IS NOT AN ASK. It is what somebody wanted at some other time, replayed by the
//   broker to whoever arrives. It is dropped.
//   AN ASK IS HANDED OVER, NOT CARRIED OUT. The broker's task puts it in a short queue and the loop
//   that owns the door takes it from there, so contact.h is only ever asked from one place. The
//   queue is in memory and a restart empties it.
#include "link.h"

#include "said.h"

#include <atomic>
#include <initializer_list>
#include <string>

#include "esp_event.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "mqtt_client.h"
#include "esp_system.h"
#include "nvs.h"
#include "nvs_flash.h"

#ifndef WIFI_NAME
#include "way_in.h"
#endif

#include "../../../strip/firmware/main/fwupdate.h"
#include "../../../strip/firmware/main/hub_uri.h"

#ifndef MOVES
#define MOVES 1
#endif
// How many doors this board works: two for the shop's pair of roller doors (garage-board.md).
#ifndef DOORS
#define DOORS 1
#endif
static_assert(DOORS >= 1 && DOORS <= said::DOORS_MAX, "a board works one door or two");
#ifdef WIFI_NAME
#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD ""
#endif
#ifndef HUB
#define HUB "hub"
#endif
#ifndef HUB_USER
#define HUB_USER ""
#endif
#ifndef HUB_PASSWORD
#define HUB_PASSWORD ""
#endif
#endif
#ifndef GARAGE_FW
#define GARAGE_FW "0.0.0-desk"
#endif

namespace hub {

static const char *TAG = "link";
static char chip[13];
static char will_topic[64], set_topic[DOORS][64], setup_topic[DOORS][64], offer_topic[64], find_topic[64];
struct Asked { int door; contact::Ask what; };
struct Told { int door; said::Setup what; };
static std::atomic<int> found{-1};   // the house's word for the light to find it by, until the loop takes it
static std::string uri;
static bool started = false;

#ifdef WIFI_NAME
static const std::string host = HUB, user = HUB_USER, password = HUB_PASSWORD;
#else
// Where the hub is, as it said (way_in_rules.h), and whether this board is in a house: `ours`.
static const char *KEPT = "garage";
static std::string host, user, password;
static std::atomic<bool> ours{false}, have_ip{false}, keep_ours{false};
static QueueHandle_t details = nullptr;

static std::string kept(nvs_handle_t h, const char *key) {
    char value[128] = "";
    size_t n = sizeof(value);
    return nvs_get_str(h, key, value, &n) == ESP_OK ? value : "";
}

static void read_kept() {
    nvs_handle_t h;
    if (nvs_open(KEPT, NVS_READONLY, &h) != ESP_OK) return;
    uint8_t yes = 0;
    nvs_get_u8(h, "ours", &yes);
    ours = yes != 0;
    host = kept(h, "mhost");
    user = kept(h, "muser");
    password = kept(h, "mpass");
    // THE HUB SAYS WHERE A DEVICE SPEAKS, AND THIS BOARD DOES NOT YET LISTEN. `base` is the start
    // of a light strip's topics. A garage door board's are under `garage` whatever it is told
    // (said.h), and the hub will send `garage` once it knows this kind of device. What it sent is
    // kept so that day needs no new setup; anything but `garage` is ignored, and said so here.
    const std::string base = kept(h, "base");
    if (!base.empty() && base != said::BASE)
        ESP_LOGW(TAG, "the hub said to speak under '%s'. This board speaks under '%s'", base.c_str(), said::BASE);
    nvs_close(h);
}
#endif
static esp_mqtt_client_handle_t mqtt = nullptr;
static std::atomic<bool> up{false}, fresh{false};
static QueueHandle_t asks = nullptr, tolds = nullptr;

static void update_say(const char *leaf, const char *payload, int retain) {
    if (!mqtt) return;
    char topic[64];
    said::topic(topic, sizeof(topic), chip, leaf);
    esp_mqtt_client_publish(mqtt, topic, payload, 0, 1, retain);
}

static void on_broker(void *, esp_event_base_t, int32_t id, void *data) {
    auto *e = (esp_mqtt_event_handle_t)data;
    switch ((esp_mqtt_event_id_t)id) {
        case MQTT_EVENT_CONNECTED: {
            // A board that only watches listens for no asks at all, so none can ever reach it.
            if (MOVES) {
                for (int d = 0; d < DOORS; d++) {
                    esp_mqtt_client_subscribe(mqtt, set_topic[d], 0);
                    esp_mqtt_client_subscribe(mqtt, setup_topic[d], 0);
                }
            }
            // A fix is offered here, retained, and what this board runs is said back (fwupdate.h).
            esp_mqtt_client_subscribe(mqtt, offer_topic, 1);
            esp_mqtt_client_subscribe(mqtt, find_topic, 1);
            update_say("fw", STRIP_FW, 1);
            update_say("board", PROGRAM, 1);   // which program this is: the hub offers a board only its own
            update_say("doors", DOORS == 2 ? "2" : "1", 1);   // how many doors it works: the shop's board works two
            char topic[96], body[768];
            for (int d = 0; d < DOORS; d++) {
                said::config_topic(topic, sizeof(topic), chip, d);
                if (said::announce(body, sizeof(body), chip, GARAGE_FW, MOVES, d) < (int)sizeof(body))
                    esp_mqtt_client_publish(mqtt, topic, body, 0, 1, 1);
            }
            esp_mqtt_client_publish(mqtt, will_topic, "online", 0, 1, 1);
            up = true;
            fresh = true;
            ESP_LOGI(TAG, "at the hub, announced as a garage door");
            break;
        }
        case MQTT_EVENT_DISCONNECTED:
            up = false;
            break;
        case MQTT_EVENT_DATA: {
            // The one thing that is meant to be found waiting: an offer of a newer image.
            if ((size_t)e->topic_len == strlen(offer_topic) && !memcmp(e->topic, offer_topic, e->topic_len)) {
                fwupdate::offer(std::string(e->data, (size_t)e->data_len), broker_host(host));
                break;
            }
            // A setting, so it is meant to be found waiting too: ON or OFF, and nothing else is one.
            if ((size_t)e->topic_len == strlen(find_topic) && !memcmp(e->topic, find_topic, e->topic_len)) {
                if (e->data_len == 2 && !memcmp(e->data, "ON", 2)) found = 1;
                else if (e->data_len == 3 && !memcmp(e->data, "OFF", 3)) found = 0;
                break;
            }
            if (e->retain) { ESP_LOGW(TAG, "a retained ask was dropped"); break; }
            for (int d = 0; d < DOORS; d++) {
                const size_t at = strlen(setup_topic[d]);
                if ((size_t)e->topic_len == at && !memcmp(e->topic, setup_topic[d], at)) {
                    Told t = {d, said::CLOSES};
                    if (said::setup(e->data, (size_t)e->data_len, t.what)) xQueueSend(tolds, &t, 0);
                    else ESP_LOGW(TAG, "not a setup word: %.*s", e->data_len, e->data);
                    return;
                }
                const size_t set = strlen(set_topic[d]);
                if ((size_t)e->topic_len == set && !memcmp(e->topic, set_topic[d], set)) {
                    Asked a = {d, contact::ASK_STOP};
                    if (!said::ask(e->data, (size_t)e->data_len, a.what)) { ESP_LOGW(TAG, "not an ask: %.*s", e->data_len, e->data); return; }
                    if (xQueueSend(asks, &a, 0) != pdTRUE) ESP_LOGW(TAG, "an ask was dropped: three are waiting");
                    return;
                }
            }
            break;
        }
        default: break;
    }
}

static void find_hub() {
    if (mqtt) return;
    uri = broker_uri(host);
    ESP_LOGI(TAG, "looking for the hub at %s", uri.c_str());
    esp_mqtt_client_config_t config = {};
    config.broker.address.uri = uri.c_str();
    config.credentials.username = user.c_str();
    config.credentials.authentication.password = password.c_str();
    config.session.last_will.topic = will_topic;
    config.session.last_will.msg = "offline";
    config.session.last_will.qos = 1;
    config.session.last_will.retain = 1;
    mqtt = esp_mqtt_client_init(&config);
    if (!mqtt) return;
    esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, on_broker, nullptr);
    esp_mqtt_client_start(mqtt);
}

#ifdef WIFI_NAME
static void on_wifi(void *, esp_event_base_t base, int32_t id, void *) {
    if (base == WIFI_EVENT && (id == WIFI_EVENT_STA_START || id == WIFI_EVENT_STA_DISCONNECTED)) esp_wifi_connect();
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) find_hub();
}
#else
// Until the board is in a house the Wi-Fi is the way in's to work, and joining is its doing. The
// hub is looked for from tick(), because where it is and an address arrive in either order.
static void on_wifi(void *, esp_event_base_t base, int32_t id, void *) {
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) have_ip = false;
    if (base == WIFI_EVENT && (id == WIFI_EVENT_STA_START || id == WIFI_EVENT_STA_DISCONNECTED) && ours) esp_wifi_connect();
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) have_ip = true;
}

// Both are called from the way in's own tasks, so they only leave word for tick().
static void got_hub(const way_in::Details &d) { xQueueOverwrite(details, &d); }
static void got_wifi() { ours = true; keep_ours = true; }

static void keep(nvs_handle_t h, const char *key, const char *value, std::string *into) {
    nvs_set_str(h, key, value);
    if (into) *into = value;
}

static void take_what_arrived() {
    static way_in::Details d;
    const bool said = xQueueReceive(details, &d, 0) == pdTRUE;
    const bool joined = keep_ours.exchange(false);
    if (!said && !joined) return;
    nvs_handle_t h;
    if (nvs_open(KEPT, NVS_READWRITE, &h) != ESP_OK) return;
    if (joined) nvs_set_u8(h, "ours", 1);
    // Not once the board is on its way to a hub: the one it is talking to is the one it was told.
    if (said && !mqtt) {
        if (d.got & way_in::Details::MHOST) keep(h, "mhost", d.mhost, &host);
        if (d.got & way_in::Details::MUSER) keep(h, "muser", d.muser, &user);
        if (d.got & way_in::Details::MPASS) keep(h, "mpass", d.mpass, &password);
        if (d.got & way_in::Details::BASE) keep(h, "base", d.base, nullptr);   // read_kept() has why
    }
    nvs_commit(h);
    nvs_close(h);
}
#endif

void start(bool button) {
    (void)button;
    uint8_t mac[6];
    esp_efuse_mac_get_default(mac);
    snprintf(chip, sizeof(chip), "%02x%02x%02x%02x%02x%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    said::topic(will_topic, sizeof(will_topic), chip, "status");
    for (int d = 0; d < DOORS; d++) {
        char leaf[24];
        said::leaf(leaf, sizeof(leaf), "door", d, "set");
        said::topic(set_topic[d], sizeof(set_topic[d]), chip, leaf);
        said::leaf(leaf, sizeof(leaf), "setup", d, "set");
        said::topic(setup_topic[d], sizeof(setup_topic[d]), chip, leaf);
    }
    said::topic(offer_topic, sizeof(offer_topic), chip, "offer");
    said::topic(find_topic, sizeof(find_topic), chip, "find/set");
    asks = xQueueCreate(3, sizeof(Asked));
    tolds = xQueueCreate(2, sizeof(Told));

    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
#ifndef WIFI_NAME
    read_kept();
    // A board nobody can press cannot be let in, and one that is in no house has nowhere to go:
    // it is worked from the keyboard alone, as it was before there was a way in.
    if (!ours && !button) return;
    details = xQueueCreate(1, sizeof(way_in::Details));
#endif
    started = true;
    fwupdate::begin(update_say);   // before anything can restart us: it notices an image that came back
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_create_default_wifi_sta();
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_wifi, nullptr));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_wifi, nullptr));
#ifdef WIFI_NAME
    wifi_config_t wifi = {};
    snprintf((char *)wifi.sta.ssid, sizeof(wifi.sta.ssid), "%s", WIFI_NAME);
    snprintf((char *)wifi.sta.password, sizeof(wifi.sta.password), "%s", WIFI_PASSWORD);
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &wifi));
    ESP_ERROR_CHECK(esp_wifi_start());
    ESP_LOGI(TAG, "this board is garage_%s; joining the Wi-Fi it was built with", chip);
#else
    if (ours) {
        ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
        ESP_ERROR_CHECK(esp_wifi_start());
        ESP_LOGI(TAG, "this board is garage_%s; joining the Wi-Fi of the house it is in", chip);
    } else {
        way_in::start({got_hub, got_wifi});
        ESP_LOGI(TAG, "this board is garage_%s and in no house; asking to be let in", chip);
    }
#endif
}

bool arrived() { return fresh.exchange(false); }

void say(const char *leaf, const char *payload) {
    if (!mqtt || !up) return;
    char topic[96];
    said::topic(topic, sizeof(topic), chip, leaf);
    esp_mqtt_client_publish(mqtt, topic, payload, 0, 1, 1);
}

bool asked(int &door, contact::Ask &what) {
    Asked a;
    if (!asks || xQueueReceive(asks, &a, 0) != pdTRUE) return false;
    door = a.door; what = a.what;
    return true;
}
bool told(int &door, said::Setup &what) {
    Told t;
    if (!tolds || xQueueReceive(tolds, &t, 0) != pdTRUE) return false;
    door = t.door; what = t.what;
    return true;
}

const char *chip_id() { return chip; }
bool at_hub() { return up; }
#ifdef WIFI_NAME
bool let_in() { return true; }
bool forgets() { return false; }
bool pressed() { return false; }
void forget() {}
#else
bool let_in() { return ours; }
bool forgets() { return started; }
bool pressed() { return way_in::press(); }

void forget() {
    if (!started) return;
    ESP_LOGW(TAG, "forgetting the house: its Wi-Fi and its hub. The board starts again as new");
    esp_wifi_restore();
    nvs_handle_t h;
    if (nvs_open(KEPT, NVS_READWRITE, &h) == ESP_OK) {
        for (const char *key : {"ours", "mhost", "muser", "mpass", "base"}) nvs_erase_key(h, key);
        nvs_commit(h);
        nvs_close(h);
    }
    esp_restart();
}
#endif
bool find(bool &on) {
    const int f = found.exchange(-1);
    if (f < 0) return false;
    on = f == 1;
    return true;
}
void shown(bool on) { say("find", on ? "ON" : "OFF"); }

// A new image has proved itself when the board is doing its job and has reached the hub with it.
void tick(bool whole) {
    if (!started) return;
#ifndef WIFI_NAME
    take_what_arrived();
    if (!mqtt && ours && have_ip && !host.empty()) find_hub();
#endif
    fwupdate::tick(whole && up, up);
}

}  // namespace hub
