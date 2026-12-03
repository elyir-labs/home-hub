// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board's way to the hub, for a breadboard: Wi-Fi and the broker, both given when it is built.
//
// A board we ship is let into a house by a press on it and told the Wi-Fi and the hub then, as the
// light strip is (strip/firmware/main/prov.cpp). That is a screen before it is firmware, and it is
// not drawn. Until it is, a desk build is handed all four on the command line and keeps them in the
// program, so THIS IS NOT HOW A BOARD IN A BOX WORKS and a build made this way is not given away:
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

#ifndef WIFI_NAME

namespace hub {
void start() {}
bool arrived() { return false; }
void say(const char *, const char *) {}
bool asked(contact::Ask &) { return false; }
bool told(said::Setup &) { return false; }
void tick(bool) {}
const char *chip_id() { return ""; }
bool at_hub() { return false; }
bool let_in() { return false; }
bool find(bool &) { return false; }
void shown(bool) {}
}  // namespace hub

#else

#include <atomic>
#include <string>

#include "esp_event.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "mqtt_client.h"
#include "nvs_flash.h"

#include "../../../strip/firmware/main/fwupdate.h"
#include "../../../strip/firmware/main/hub_uri.h"

#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD ""
#endif
#ifndef MOVES
#define MOVES 1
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
#ifndef GARAGE_FW
#define GARAGE_FW "0.0.0-desk"
#endif

namespace hub {

static const char *TAG = "link";
static char chip[13];
static char will_topic[64], set_topic[64], setup_topic[64], offer_topic[64], find_topic[64];
static std::atomic<int> found{-1};   // the house's word for the light to find it by, until the loop takes it
static std::string uri;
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
                esp_mqtt_client_subscribe(mqtt, set_topic, 0);
                esp_mqtt_client_subscribe(mqtt, setup_topic, 0);
            }
            // A fix is offered here, retained, and what this board runs is said back (fwupdate.h).
            esp_mqtt_client_subscribe(mqtt, offer_topic, 1);
            esp_mqtt_client_subscribe(mqtt, find_topic, 1);
            update_say("fw", STRIP_FW, 1);
            update_say("board", PROGRAM, 1);   // which program this is: the hub offers a board only its own
            char topic[96], body[768];
            said::config_topic(topic, sizeof(topic), chip);
            if (said::announce(body, sizeof(body), chip, GARAGE_FW, MOVES) < (int)sizeof(body))
                esp_mqtt_client_publish(mqtt, topic, body, 0, 1, 1);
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
                fwupdate::offer(std::string(e->data, (size_t)e->data_len), broker_host(HUB));
                break;
            }
            // A setting, so it is meant to be found waiting too: ON or OFF, and nothing else is one.
            if ((size_t)e->topic_len == strlen(find_topic) && !memcmp(e->topic, find_topic, e->topic_len)) {
                if (e->data_len == 2 && !memcmp(e->data, "ON", 2)) found = 1;
                else if (e->data_len == 3 && !memcmp(e->data, "OFF", 3)) found = 0;
                break;
            }
            if (e->retain) { ESP_LOGW(TAG, "a retained ask was dropped"); break; }
            const size_t at = strlen(setup_topic);
            if ((size_t)e->topic_len == at && !memcmp(e->topic, setup_topic, at)) {
                said::Setup word;
                if (said::setup(e->data, (size_t)e->data_len, word)) xQueueSend(tolds, &word, 0);
                else ESP_LOGW(TAG, "not a setup word: %.*s", e->data_len, e->data);
                break;
            }
            contact::Ask what;
            if (!said::ask(e->data, (size_t)e->data_len, what)) { ESP_LOGW(TAG, "not an ask: %.*s", e->data_len, e->data); break; }
            if (xQueueSend(asks, &what, 0) != pdTRUE) ESP_LOGW(TAG, "an ask was dropped: three are waiting");
            break;
        }
        default: break;
    }
}

static void find_hub() {
    if (mqtt) return;
    uri = broker_uri(HUB);
    ESP_LOGI(TAG, "looking for the hub at %s", uri.c_str());
    esp_mqtt_client_config_t config = {};
    config.broker.address.uri = uri.c_str();
    config.credentials.username = HUB_USER;
    config.credentials.authentication.password = HUB_PASSWORD;
    config.session.last_will.topic = will_topic;
    config.session.last_will.msg = "offline";
    config.session.last_will.qos = 1;
    config.session.last_will.retain = 1;
    mqtt = esp_mqtt_client_init(&config);
    if (!mqtt) return;
    esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, on_broker, nullptr);
    esp_mqtt_client_start(mqtt);
}

static void on_wifi(void *, esp_event_base_t base, int32_t id, void *) {
    if (base == WIFI_EVENT && (id == WIFI_EVENT_STA_START || id == WIFI_EVENT_STA_DISCONNECTED)) esp_wifi_connect();
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) find_hub();
}

void start() {
    uint8_t mac[6];
    esp_efuse_mac_get_default(mac);
    snprintf(chip, sizeof(chip), "%02x%02x%02x%02x%02x%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    said::topic(will_topic, sizeof(will_topic), chip, "status");
    said::topic(set_topic, sizeof(set_topic), chip, "door/set");
    said::topic(setup_topic, sizeof(setup_topic), chip, "setup/set");
    said::topic(offer_topic, sizeof(offer_topic), chip, "offer");
    said::topic(find_topic, sizeof(find_topic), chip, "find/set");
    asks = xQueueCreate(3, sizeof(contact::Ask));
    tolds = xQueueCreate(2, sizeof(said::Setup));

    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
    fwupdate::begin(update_say);   // before anything can restart us: it notices an image that came back
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_create_default_wifi_sta();
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_wifi, nullptr));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_wifi, nullptr));
    wifi_config_t wifi = {};
    snprintf((char *)wifi.sta.ssid, sizeof(wifi.sta.ssid), "%s", WIFI_NAME);
    snprintf((char *)wifi.sta.password, sizeof(wifi.sta.password), "%s", WIFI_PASSWORD);
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &wifi));
    ESP_ERROR_CHECK(esp_wifi_start());
    ESP_LOGI(TAG, "this board is garage_%s; joining the Wi-Fi it was built with", chip);
}

bool arrived() { return fresh.exchange(false); }

void say(const char *leaf, const char *payload) {
    if (!mqtt || !up) return;
    char topic[96];
    said::topic(topic, sizeof(topic), chip, leaf);
    esp_mqtt_client_publish(mqtt, topic, payload, 0, 1, 1);
}

bool asked(contact::Ask &what) { return asks && xQueueReceive(asks, &what, 0) == pdTRUE; }
bool told(said::Setup &what) { return tolds && xQueueReceive(tolds, &what, 0) == pdTRUE; }

const char *chip_id() { return chip; }
bool at_hub() { return up; }
bool let_in() { return true; }
bool find(bool &on) {
    const int f = found.exchange(-1);
    if (f < 0) return false;
    on = f == 1;
    return true;
}
void shown(bool on) { say("find", on ? "ON" : "OFF"); }

// A new image has proved itself when the board is doing its job and has reached the hub with it.
void tick(bool whole) { fwupdate::tick(whole && up, up); }

}  // namespace hub

#endif
