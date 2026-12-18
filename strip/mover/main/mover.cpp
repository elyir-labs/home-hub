// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The mover: turns a WLED controller into one of our strips, over its own Wi-Fi, once.
//
// An SP803E's USB port cannot program it, so the only way in is WLED's own update page, which writes an
// app into WLED's spare slot and nothing else. This is that app. When asked, it moves itself to the
// bottom slot over WLED, takes our firmware over HTTP into the slot above, and then -- only when asked,
// and only if everything it checked is exactly what it expects -- rewrites otadata and the partition
// table so the unit starts ours. README.md is the procedure and the reasoning; layout.h is every rule it will not bend.
//
// There is no serial console on the unit, so this page is the console. GET / says every check, every
// step and the last thing that went wrong, from the first second after it starts and after anything
// fails. The log survives a restart (RTC memory), so the step before one is still on the page after it.
//
// It never writes below 0x8000. It never writes over its own image. It writes the table's sector once,
// last. It keeps the house's Wi-Fi password in RAM and never prints it.
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

#include <string>

#include "cJSON.h"
#include "esp_app_desc.h"
#include "esp_chip_info.h"
#include "esp_event.h"
#include "esp_flash.h"
#include "esp_flash_partitions.h"
#include "esp_http_server.h"
#include "esp_image_format.h"
#include "esp_littlefs.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "esp_rom_md5.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "hal/efuse_hal.h"
#include "mdns.h"
#include "psa/crypto.h"

#include "layout.h"

using namespace layout;

static const char *TAG = "mover";
static const char *HOST = "elyir-mover";          // http://elyir-mover.local/
static const char *AP_SSID = "elyir-mover";
static const char *AP_PASS = "elyir-mover";       // printed in README.md; the network exists for minutes
static const char *OUR_PROJECT = "strip-sp803e";

extern const uint8_t table_start[] asm("_binary_sp803e_table_bin_start");
extern const uint8_t table_end[] asm("_binary_sp803e_table_bin_end");

// ---- the log, which outlives a restart ----

struct RtcLog {
    uint32_t magic, boot, n;
    char line[32][136];
};
RTC_NOINIT_ATTR static RtcLog rlog;
static constexpr uint32_t RLOG_MAGIC = 0x4D4F5645;   // "MOVE"

static void note(const char *fmt, ...) {
    char msg[96];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(msg, sizeof(msg), fmt, ap);
    va_end(ap);
    ESP_LOGI(TAG, "%s", msg);
    char *l = rlog.line[rlog.n % 32];
    snprintf(l, sizeof(rlog.line[0]), "start %u, %llds: %.90s", (unsigned)rlog.boot,
             (long long)(esp_timer_get_time() / 1000000), msg);
    rlog.n++;
}

// ---- what is known, all of it shown on the page ----

enum class Mode { checking, wled, ours, refused };
static const char *mode_name(Mode m) {
    switch (m) {
    case Mode::checking: return "checking";
    case Mode::wled: return "WLED's table: ready to convert";
    case Mode::ours: return "our table: the mover is back (the strip firmware did not stay up)";
    default: return "REFUSED: nothing will be written";
    }
}

struct Check { const char *name; int ok; std::string text; };   // ok: 1 yes, 0 no, -1 not yet
static Check checks[] = {
    {"chip", -1, ""}, {"flash", -1, ""}, {"bootloader", -1, ""}, {"own image", -1, ""},
    {"table at 0x8000", -1, ""}, {"table to write", -1, ""}, {"otadata", -1, ""},
    {"wifi settings", -1, ""}, {"wifi", -1, ""},
};
enum { C_CHIP, C_FLASH, C_BOOT, C_OWN, C_TABLE, C_NEW, C_OTA, C_CREDS, C_WIFI };

static void check(int i, bool ok, const char *fmt, ...) {
    char b[200];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(b, sizeof(b), fmt, ap);
    va_end(ap);
    checks[i].ok = ok;
    checks[i].text = b;
    note("%s %s: %.60s", ok ? "ok" : "NO", checks[i].name, b);
}

static Mode g_mode = Mode::checking;
static std::string g_step = "starting";
static std::string g_error = "none";
static std::string g_table_text, g_new_text, g_images_text, g_switch_text;
static uint8_t g_chip_rev = 0;
static uint32_t g_own_from = 0, g_own_to = 0;
static Table g_live;
static bool g_new_ok = false;
static char g_ssid[33] = "";
static char g_psk[65] = "";
static bool g_have_creds = false, g_ip = false, g_ap = false;
static char g_ipstr[20] = "";
static bool g_verified = false;                  // an image at OURS, checked in this start
static uint8_t g_sha[32];
static uint32_t g_len = 0;
static bool g_touched = false;                   // OURS was written in this start: WLED's app1 is gone
static bool g_switched = false;
static volatile bool g_move = false;                     // POST /move: WLED may be replaced

static void fail(const char *fmt, ...) {
    char b[200];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(b, sizeof(b), fmt, ap);
    va_end(ap);
    g_error = b;
    note("ERROR %.80s", b);
}

static std::string hex(const uint8_t *d, size_t n) {
    std::string s;
    char b[3];
    for (size_t i = 0; i < n; i++) { snprintf(b, sizeof(b), "%02x", d[i]); s += b; }
    return s;
}

// ---- the flash, through the one gate ----

static bool fwrite_ok(uint32_t at, const void *buf, uint32_t len, bool table = false) {
    if (const char *why = may_write(at, len, g_own_from, g_own_to, table)) {
        fail("refused to write 0x%lx+0x%lx: %s", (unsigned long)at, (unsigned long)len, why);
        return false;
    }
    return esp_flash_write(nullptr, buf, at, len) == ESP_OK;
}

static bool ferase_ok(uint32_t at, uint32_t len, bool table = false) {
    if (const char *why = may_write(at, len, g_own_from, g_own_to, table)) {
        fail("refused to erase 0x%lx+0x%lx: %s", (unsigned long)at, (unsigned long)len, why);
        return false;
    }
    if (at % SECTOR || len % SECTOR) { fail("an erase off a sector boundary"); return false; }
    return esp_flash_erase_region(nullptr, at, len) == ESP_OK;
}

static bool fread_ok(uint32_t at, void *buf, uint32_t len) { return esp_flash_read(nullptr, buf, at, len) == ESP_OK; }

static bool erased(uint32_t at, uint32_t len) {
    static uint8_t b[512];
    for (uint32_t o = 0; o < len; o += sizeof(b)) {
        const uint32_t n = len - o < sizeof(b) ? len - o : sizeof(b);
        if (!fread_ok(at + o, b, n)) return false;
        for (uint32_t i = 0; i < n; i++) if (b[i] != 0xFF) return false;
    }
    return true;
}

static bool sha_of(uint32_t at, uint32_t len, uint8_t out[32]) {
    static uint8_t b[4096];
    psa_hash_operation_t h = PSA_HASH_OPERATION_INIT;
    if (psa_crypto_init() != PSA_SUCCESS || psa_hash_setup(&h, PSA_ALG_SHA_256) != PSA_SUCCESS) return false;
    for (uint32_t o = 0; o < len; o += sizeof(b)) {
        const uint32_t n = len - o < sizeof(b) ? len - o : sizeof(b);
        if (!fread_ok(at + o, b, n) || psa_hash_update(&h, b, n) != PSA_SUCCESS) { psa_hash_abort(&h); return false; }
    }
    size_t dl = 0;
    return psa_hash_finish(&h, out, 32, &dl) == PSA_SUCCESS && dl == 32;
}

// ---- images ----

struct Image {
    bool ok = false;
    uint32_t len = 0;
    char project[33] = "";
    char version[33] = "";
    std::string why;
};

// An image at `at`, checked the way WLED's bootloader will: ESP-IDF's own checksum and SHA-256, then
// layout::startable on its header and segments.
static Image image_at(uint32_t at, uint32_t room) {
    Image im;
    esp_partition_pos_t pos = {at, room};
    esp_image_metadata_t m = {};
    if (esp_image_verify(ESP_IMAGE_VERIFY_SILENT, &pos, &m) != ESP_OK) { im.why = "not a complete, intact image"; return im; }
    im.len = m.image_len;
    uint8_t raw[24];
    if (!fread_ok(at, raw, sizeof(raw))) { im.why = "unreadable"; return im; }
    Segment s[MAX_SEGMENTS];
    const int n = m.image.segment_count <= MAX_SEGMENTS ? m.image.segment_count : MAX_SEGMENTS;
    for (int i = 0; i < n; i++) s[i] = {m.segments[i].load_addr, m.segments[i].data_len};
    esp_app_desc_t d = {};
    if (fread_ok(at + 0x20, &d, sizeof(d)) && d.magic_word == ESP_APP_DESC_MAGIC_WORD) {
        strlcpy(im.project, d.project_name, sizeof(im.project));
        strlcpy(im.version, d.version, sizeof(im.version));
    }
    if (const char *why = startable(header_from(raw), s, n, g_chip_rev)) { im.why = why; return im; }
    im.ok = true;
    return im;
}

static std::string describe(uint32_t at, uint32_t room) {
    const Image im = image_at(at, room);
    char b[200];
    if (im.ok) snprintf(b, sizeof(b), "0x%06lx: %s %s, %lu bytes, startable\n", (unsigned long)at, im.project, im.version, (unsigned long)im.len);
    else snprintf(b, sizeof(b), "0x%06lx: %s%s%s\n", (unsigned long)at, im.why.c_str(), im.project[0] ? ", says it is " : "", im.project);
    return b;
}

static void refresh_images() {
    g_images_text = describe(APP0, OURS - APP0);
    if (g_mode == Mode::wled) g_images_text += describe(WLED_APP1, 0x180000);
    g_images_text += describe(OURS, OURS_SIZE);
}

// ---- otadata ----

static bool read_ota(Ota two[2]) {
    uint8_t b[32];
    for (int i = 0; i < 2; i++) {
        if (!fread_ok(OTADATA + i * SECTOR, b, sizeof(b))) return false;
        two[i] = ota_from(b);
    }
    return true;
}

static const char *state_name(uint32_t s) {
    switch (s) {
    case ST_NEW: return "new";
    case ST_PENDING: return "pending";
    case ST_VALID: return "valid";
    case ST_INVALID: return "invalid";
    case ST_ABORTED: return "aborted";
    case ST_UNDEFINED: return "undefined";
    default: return "?";
    }
}

static void show_ota() {
    Ota two[2];
    if (!read_ota(two)) { check(C_OTA, false, "unreadable"); return; }
    char b[240];
    const int slot = first_slot(two);
    snprintf(b, sizeof(b), "[0] seq %lu %s%s  [1] seq %lu %s%s  -> the bootloader tries slot %d (0x%06lx) first",
             (unsigned long)two[0].seq, state_name(two[0].state), valid(two[0]) ? "" : " (not valid)",
             (unsigned long)two[1].seq, state_name(two[1].state), valid(two[1]) ? "" : " (not valid)", slot,
             (unsigned long)(slot == 0 ? APP0 : g_mode == Mode::ours ? OURS : WLED_APP1));
    check(C_OTA, true, "%s", b);
}

// ---- the checks, at every start ----

static std::string table_text(const Table &t) {
    std::string s;
    char b[120];
    for (int i = 0; i < t.n; i++) {
        const Entry &e = t.e[i];
        snprintf(b, sizeof(b), "  %-16s type %02x sub %02x  0x%06lx  0x%06lx%s\n", e.label, e.type, e.subtype,
                 (unsigned long)e.offset, (unsigned long)e.size, e.flags ? "  flags!" : "");
        s += b;
    }
    if (t.why) s += std::string("  (") + t.why + ")\n";
    return s;
}

static bool md5_good(const uint8_t *raw, const Table &t) {
    if (!t.md5) return true;
    md5_context_t c;
    uint8_t d[16];
    esp_rom_md5_init(&c);
    esp_rom_md5_update(&c, raw, md5_covered(t));
    esp_rom_md5_final(d, &c);
    return !memcmp(d, t.digest, 16);
}

static void bootloader_version(char *out, size_t n) {
    static uint8_t b[TABLE - BOOTLOADER];
    out[0] = 0;
    if (!fread_ok(BOOTLOADER, b, sizeof(b))) return;
    for (size_t i = 0; i + 4 < sizeof(b); i++) {
        if (b[i] == 'v' && b[i + 1] >= '1' && b[i + 1] <= '9' && b[i + 2] == '.' && b[i + 3] >= '0' && b[i + 3] <= '9' &&
            (i == 0 || b[i - 1] == 0)) {
            size_t k = 0;
            while (i + k < sizeof(b) && k + 1 < n && b[i + k] >= 0x20 && b[i + k] < 0x7F) { out[k] = b[i + k]; k++; }
            out[k] = 0;
            return;
        }
    }
}

static void run_checks() {
    esp_chip_info_t ci;
    esp_chip_info(&ci);
    const unsigned rev = efuse_hal_chip_revision();
    g_chip_rev = rev / 100;
    check(C_CHIP, ci.model == CHIP_ESP32, "%s, revision v%u.%u, %d cores",
          ci.model == CHIP_ESP32 ? "an original ESP32" : "NOT an original ESP32", rev / 100, rev % 100, ci.cores);

    uint32_t phys = 0;
    esp_flash_get_physical_size(nullptr, &phys);
    check(C_FLASH, phys == FLASH, "%lu KB of flash%s", (unsigned long)(phys / 1024), phys == FLASH ? "" : ", not 4 MB");

    uint8_t bh[24] = {};
    char ver[40];
    fread_ok(BOOTLOADER, bh, sizeof(bh));
    bootloader_version(ver, sizeof(ver));
    const Header h = header_from(bh);
    static const char *MODES[] = {"QIO", "QOUT", "DIO", "DOUT"};
    static const char *SPEEDS[] = {"40m", "26m", "20m", "?", "?", "?", "?", "?", "?", "?", "?", "?", "?", "?", "?", "80m"};
    check(C_BOOT, h.magic == IMAGE_MAGIC && h.spi_size == SIZE_4MB,
          "at 0x1000: %s, header says %s %s %s; the version it names: %s (never written: GET /bootloader for the bytes)",
          h.magic == IMAGE_MAGIC ? "present" : "NO BOOTLOADER MAGIC", h.spi_mode < 4 ? MODES[h.spi_mode] : "?",
          SPEEDS[h.spi_speed & 15], h.spi_size == SIZE_4MB ? "4 MB" : "NOT 4 MB", ver[0] ? ver : "(none found)");

    const esp_partition_t *run = esp_ota_get_running_partition();
    g_own_from = run ? run->address : 0;
    const Image own = run ? image_at(run->address, run->size) : Image();
    g_own_to = g_own_from + own.len;
    check(C_OWN, run && own.ok && (g_own_from == APP0 || g_own_from == WLED_APP1),
          "running at 0x%06lx, %lu bytes, ends 0x%06lx; %s", (unsigned long)g_own_from, (unsigned long)own.len,
          (unsigned long)g_own_to, own.ok ? "startable by WLED's bootloader" : own.why.c_str());

    static uint8_t raw[0xC00];
    fread_ok(TABLE, raw, sizeof(raw));
    g_live = parse(raw, sizeof(raw));
    const bool md5 = md5_good(raw, g_live);
    const char *not_wled = is(g_live, WLED), *not_ours = is(g_live, SP803E);
    g_table_text = table_text(g_live);
    check(C_TABLE, md5 && (!not_wled || !not_ours), "%s, %d entries, %s",
          !md5 ? "its MD5 does not match" : !not_wled ? "WLED's" : !not_ours ? "ours (partitions-sp803e.csv)" : "NEITHER WLED's nor ours",
          g_live.n, g_live.md5 ? "with an MD5" : "no MD5");

    const size_t tn = table_end - table_start;
    const Table mine = parse(table_start, tn);
    g_new_ok = tn == 0xC00 && mine.md5 && md5_good(table_start, mine) && !is(mine, SP803E);
    g_new_text = table_text(mine);
    check(C_NEW, g_new_ok, "%s (%u bytes, %s)", g_new_ok ? "partitions-sp803e.csv, as layout.h says" : "NOT what layout.h says",
          (unsigned)tn, mine.md5 ? "with an MD5" : "no MD5");

    const bool base = checks[C_CHIP].ok == 1 && checks[C_FLASH].ok == 1 && checks[C_BOOT].ok == 1 &&
                      checks[C_OWN].ok == 1 && checks[C_NEW].ok == 1 && md5;
    g_mode = !base ? Mode::refused : !not_wled ? Mode::wled : !not_ours ? Mode::ours : Mode::refused;
    if (g_mode == Mode::ours && g_own_from != APP0) g_mode = Mode::refused;
    show_ota();
    refresh_images();
    note("mode: %s", mode_name(g_mode));
}

// ---- the house's Wi-Fi, out of WLED's own files ----

static bool json_ins(const char *path, const char *key, char *out, size_t n) {
    FILE *f = fopen(path, "r");
    if (!f) return false;
    std::string s;
    char b[256];
    size_t got;
    while ((got = fread(b, 1, sizeof(b), f)) > 0 && s.size() < 16384) s.append(b, got);
    fclose(f);
    cJSON *j = cJSON_Parse(s.c_str());
    if (!j) return false;
    const cJSON *ins = cJSON_GetObjectItem(cJSON_GetObjectItem(j, "nw"), "ins");
    const cJSON *v = cJSON_GetObjectItem(cJSON_GetArrayItem(ins, 0), key);
    const bool ok = cJSON_IsString(v) && strlen(v->valuestring) < n;
    if (ok) strlcpy(out, v->valuestring, n);
    cJSON_Delete(j);
    return ok;
}

static void read_wled_wifi() {
    const Entry *fs = nullptr;
    for (int i = 0; i < g_live.n; i++) if (g_live.e[i].type == 0x01 && g_live.e[i].subtype == 0x82) fs = &g_live.e[i];
    if (!fs) { check(C_CREDS, false, "no WLED file system in the table"); return; }
    esp_vfs_littlefs_conf_t c = {};
    c.base_path = "/wled";
    c.partition_label = fs->label;
    c.format_if_mount_failed = false;
    c.read_only = true;
    c.dont_mount = false;
    if (esp_vfs_littlefs_register(&c) != ESP_OK) {
        check(C_CREDS, false, "WLED's file system would not open (read-only); use the mover's own network");
        return;
    }
    const bool s = json_ins("/wled/cfg.json", "ssid", g_ssid, sizeof(g_ssid)) && g_ssid[0];
    const bool p = json_ins("/wled/wsec.json", "psk", g_psk, sizeof(g_psk));
    esp_vfs_littlefs_unregister(fs->label);
    g_have_creds = s;
    if (!s) check(C_CREDS, false, "WLED's cfg.json has no network name; use the mover's own network");
    else check(C_CREDS, true, "\"%s\" from WLED's cfg.json, %s", g_ssid, p && g_psk[0] ? "its password from wsec.json" : "no password");
}

// ---- the network ----

static esp_netif_t *g_sta = nullptr, *g_apif = nullptr;
static int64_t g_wifi_from = 0;

static void start_ap() {
    if (g_ap) return;
    wifi_config_t ap = {};
    strlcpy((char *)ap.ap.ssid, AP_SSID, sizeof(ap.ap.ssid));
    strlcpy((char *)ap.ap.password, AP_PASS, sizeof(ap.ap.password));
    ap.ap.ssid_len = strlen(AP_SSID);
    ap.ap.authmode = WIFI_AUTH_WPA2_PSK;
    ap.ap.max_connection = 2;
    ap.ap.channel = 1;
    esp_wifi_set_mode(WIFI_MODE_APSTA);
    esp_wifi_set_config(WIFI_IF_AP, &ap);
    g_ap = true;
    note("its own network is up: \"%s\", http://192.168.4.1/", AP_SSID);
}

static void join() {
    if (!g_have_creds) return;
    wifi_config_t sta = {};
    strlcpy((char *)sta.sta.ssid, g_ssid, sizeof(sta.sta.ssid));
    strlcpy((char *)sta.sta.password, g_psk, sizeof(sta.sta.password));
    sta.sta.threshold.authmode = g_psk[0] ? WIFI_AUTH_WEP : WIFI_AUTH_OPEN;
    esp_wifi_set_config(WIFI_IF_STA, &sta);
    esp_wifi_connect();
    g_wifi_from = esp_timer_get_time() / 1000;
}

static void on_event(void *, esp_event_base_t base, int32_t id, void *data) {
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) join();
    else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        if (g_ip) note("left \"%s\"", g_ssid);
        g_ip = false;
        vTaskDelay(pdMS_TO_TICKS(2000));
        if (g_have_creds) esp_wifi_connect();
    } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        const ip_event_got_ip_t *e = (const ip_event_got_ip_t *)data;
        snprintf(g_ipstr, sizeof(g_ipstr), IPSTR, IP2STR(&e->ip_info.ip));
        g_ip = true;
        check(C_WIFI, true, "on \"%s\" as %s, http://%s.local/", g_ssid, g_ipstr, HOST);
    }
}

static void start_network() {
    esp_netif_init();
    esp_event_loop_create_default();
    g_sta = esp_netif_create_default_wifi_sta();
    g_apif = esp_netif_create_default_wifi_ap();
    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    cfg.nvs_enable = 0;                          // nothing of the house's is ever written to flash
    esp_wifi_init(&cfg);
    esp_wifi_set_storage(WIFI_STORAGE_RAM);
    esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, nullptr);
    esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, nullptr);
    esp_wifi_set_mode(WIFI_MODE_STA);
    if (!g_have_creds) start_ap();
    esp_wifi_start();
    if (mdns_init() == ESP_OK) {
        mdns_hostname_set(HOST);
        mdns_instance_name_set("Elyir strip mover");
        mdns_service_add(nullptr, "_http", "_tcp", 80, nullptr, 0);
    }
}

// ---- the page ----

static std::string next_step() {
    if (g_mode == Mode::refused)
        return "Nothing will be written. Read the checks above. If WLED is still in the other slot:\n"
               "  curl -X POST http://" + std::string(HOST) + ".local/back\n";
    if (g_switched) return "Restarting into the strip firmware.\n";
    if (g_mode == Mode::wled && g_own_from == WLED_APP1)
        return g_move ? "Copying the mover to 0x10000, then restarting.\n"
                      : "Every check passed and WLED is still whole at 0x10000. This is the last moment WLED can come back\n"
                        "(POST /back). To replace it with the mover and go on:\n  curl -X POST http://" + std::string(HOST) + ".local/move\n";
    if (!g_verified)
        return "Send the strip firmware:\n  curl --data-binary @strip-sp803e.bin -H 'Content-Type: application/octet-stream' "
               "'http://" + std::string(HOST) + ".local/app?sha=<sha256 of the file>'\n"
               "  (or POST /check?sha=... to check one already written)\n";
    return "Switch to it (rewrites otadata, then the table, then restarts):\n  curl -X POST http://" + std::string(HOST) + ".local/switch\n";
}

static std::string status() {
    std::string s;
    char b[256];
    uint8_t mac[6] = {};
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    snprintf(b, sizeof(b), "strip mover %s   up %llds   heap %lu free, %lu least   MAC %02x:%02x:%02x:%02x:%02x:%02x\n\n",
             esp_app_get_description()->version, (long long)(esp_timer_get_time() / 1000000),
             (unsigned long)esp_get_free_heap_size(), (unsigned long)esp_get_minimum_free_heap_size(),
             mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    s += b;
    s += "MODE        " + std::string(mode_name(g_mode)) + "\n";
    s += "STEP        " + g_step + "\n";
    s += "LAST ERROR  " + g_error + "\n\n";
    s += "== checks ==\n";
    for (const Check &c : checks) {
        snprintf(b, sizeof(b), "[%s] %-16s ", c.ok == 1 ? " ok " : c.ok == 0 ? " NO " : " .. ", c.name);
        s += b + c.text + "\n";
    }
    s += "\n== the table at 0x8000, as it is ==\n" + g_table_text;
    s += "\n== the table the switch writes ==\n" + g_new_text;
    s += "\n== images ==\n" + g_images_text;
    snprintf(b, sizeof(b), "the image the switch would start: %s\n",
             g_verified ? ("checked in this start, " + std::to_string(g_len) + " bytes, sha256 " + hex(g_sha, 32)).c_str() : "none checked in this start");
    s += b;
    if (!g_switch_text.empty()) s += "\n== the switch ==\n" + g_switch_text;
    s += "\n== what to do now ==\n" + next_step();
    s += "\n== log (kept across restarts) ==\n";
    const uint32_t from = rlog.n > 32 ? rlog.n - 32 : 0;
    for (uint32_t i = from; i < rlog.n; i++) s += std::string(rlog.line[i % 32]) + "\n";
    return s;
}

static std::string escape(const std::string &in) {
    std::string o;
    for (char c : in) {
        if (c == '<') o += "&lt;";
        else if (c == '>') o += "&gt;";
        else if (c == '&') o += "&amp;";
        else o += c;
    }
    return o;
}

static esp_err_t get_root(httpd_req_t *r) {
    httpd_resp_set_type(r, "text/html; charset=utf-8");
    std::string page = "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                       "<meta http-equiv=refresh content=5><title>Strip mover</title>"
                       "<style>body{background:#111;color:#ddd;margin:16px}pre{white-space:pre-wrap;font:13px/1.4 ui-monospace,monospace}</style><pre>";
    page += escape(status()) + "</pre>";
    return httpd_resp_send(r, page.c_str(), page.size());
}

static esp_err_t get_status(httpd_req_t *r) {
    httpd_resp_set_type(r, "text/plain; charset=utf-8");
    const std::string s = status();
    return httpd_resp_send(r, s.c_str(), s.size());
}

static esp_err_t send_flash(httpd_req_t *r, uint32_t at, uint32_t len) {
    httpd_resp_set_type(r, "application/octet-stream");
    static uint8_t b[4096];
    for (uint32_t o = 0; o < len; o += sizeof(b)) {
        const uint32_t n = len - o < sizeof(b) ? len - o : sizeof(b);
        if (!fread_ok(at + o, b, n) || httpd_resp_send_chunk(r, (const char *)b, n) != ESP_OK) return ESP_FAIL;
    }
    return httpd_resp_send_chunk(r, nullptr, 0);
}

static esp_err_t get_bootloader(httpd_req_t *r) { return send_flash(r, BOOTLOADER, TABLE - BOOTLOADER); }
static esp_err_t get_table(httpd_req_t *r) { return send_flash(r, TABLE, SECTOR); }

static esp_err_t get_coredump(httpd_req_t *r) {
    for (int i = 0; g_mode == Mode::ours && i < g_live.n; i++)
        if (g_live.e[i].type == 0x01 && g_live.e[i].subtype == 0x03) return send_flash(r, g_live.e[i].offset, g_live.e[i].size);
    httpd_resp_send_err(r, HTTPD_404_NOT_FOUND, "there is a core dump only once the table is ours");
    return ESP_FAIL;
}

static esp_err_t say(httpd_req_t *r, bool ok, const std::string &text) {
    if (!ok) httpd_resp_set_status(r, "409 Conflict");
    httpd_resp_set_type(r, "text/plain; charset=utf-8");
    const std::string s = text + "\n";
    return httpd_resp_send(r, s.c_str(), s.size());
}

static void restart_soon(void *) {
    vTaskDelay(pdMS_TO_TICKS(1500));
    esp_restart();
}

static esp_err_t post_restart(httpd_req_t *r) {
    note("restart asked for");
    say(r, true, "restarting");
    xTaskCreate(restart_soon, "restart", 2048, nullptr, 5, nullptr);
    return ESP_OK;
}

static bool query(httpd_req_t *r, const char *key, char *out, size_t n) {
    char q[200];
    return httpd_req_get_url_query_str(r, q, sizeof(q)) == ESP_OK && httpd_query_key_value(q, key, out, n) == ESP_OK;
}

static void url_decode(char *s) {
    char *o = s;
    for (char *p = s; *p; p++) {
        if (*p == '+') *o++ = ' ';
        else if (*p == '%' && p[1] && p[2]) {
            char h[3] = {p[1], p[2], 0};
            *o++ = (char)strtol(h, nullptr, 16);
            p += 2;
        } else *o++ = *p;
    }
    *o = 0;
}

static esp_err_t post_wifi(httpd_req_t *r) {
    char body[256] = "", ssid[33] = "", psk[65] = "";
    const int n = r->content_len < sizeof(body) - 1 ? httpd_req_recv(r, body, r->content_len) : -1;
    if (n <= 0) return say(r, false, "send ssid=...&psk=... as the body");
    body[n] = 0;
    if (httpd_query_key_value(body, "ssid", ssid, sizeof(ssid)) != ESP_OK) return say(r, false, "no ssid");
    httpd_query_key_value(body, "psk", psk, sizeof(psk));
    url_decode(ssid);
    url_decode(psk);
    strlcpy(g_ssid, ssid, sizeof(g_ssid));
    strlcpy(g_psk, psk, sizeof(g_psk));
    memset(psk, 0, sizeof(psk));
    g_have_creds = true;
    check(C_CREDS, true, "\"%s\", given on this page (kept in memory only)", g_ssid);
    esp_wifi_disconnect();
    join();
    return say(r, true, "joining \"" + std::string(g_ssid) + "\"; this page will be at http://" + HOST + ".local/");
}

// WLED back, while it is still whole in the other slot: the way out of a refusal without a cable.
static esp_err_t post_back(httpd_req_t *r) {
    const uint32_t other = g_own_from == APP0 ? WLED_APP1 : APP0;
    if (g_touched) return say(r, false, "WLED's slot has been written over in this start; there is nothing to go back to");
    if (g_mode == Mode::ours) return say(r, false, "the table is already ours; WLED is gone");
    const esp_partition_t *p = esp_partition_find_first(ESP_PARTITION_TYPE_APP,
                                                        other == APP0 ? ESP_PARTITION_SUBTYPE_APP_OTA_0 : ESP_PARTITION_SUBTYPE_APP_OTA_1, nullptr);
    esp_partition_pos_t pos = {other, 0x180000};
    esp_image_metadata_t m = {};
    esp_app_desc_t d = {};
    if (!p || p->address != other || esp_image_verify(ESP_IMAGE_VERIFY_SILENT, &pos, &m) != ESP_OK)
        return say(r, false, "there is no intact image in the other slot");
    if (esp_ota_get_partition_description(p, &d) == ESP_OK && !strncmp(d.project_name, "strip-mover", sizeof(d.project_name)))
        return say(r, false, "the other slot holds the mover, not WLED");
    if (esp_ota_set_boot_partition(p) != ESP_OK) return say(r, false, "otadata would not take it");
    note("going back to %.32s at 0x%06lx", d.project_name, (unsigned long)other);
    say(r, true, "going back to " + std::string(d.project_name) + "; it will be at its old address in a few seconds");
    xTaskCreate(restart_soon, "restart", 2048, nullptr, 5, nullptr);
    return ESP_OK;
}

// The first step that cannot be undone without a cable: WLED's own slot is written over. Asked for, never
// assumed, so the page -- the checks, the bootloader, the table -- can be read while WLED is still whole.
static esp_err_t post_move(httpd_req_t *r) {
    if (g_mode != Mode::wled) return say(r, false, "the checks did not pass, or the table is not WLED's");
    if (g_own_from != WLED_APP1) return say(r, false, "the mover is already at 0x10000");
    g_move = true;
    note("asked to move down");
    return say(r, true, "copying the mover to 0x10000 and restarting; this page is back in about half a minute");
}

static bool may_take_image(std::string &why) {
    if (g_mode != Mode::wled && g_mode != Mode::ours) { why = "the checks did not pass"; return false; }
    if (g_own_from != APP0) { why = "the mover is not yet at 0x10000"; return false; }
    if (g_own_to > OURS) { why = "the mover's own image reaches 0x1D0000"; return false; }
    if (g_switched) { why = "the switch has already run"; return false; }
    return true;
}

// Everything about the image at OURS, against the SHA-256 the person sent with it.
static bool check_image(const uint8_t want[32], uint32_t len_sent, std::string &out) {
    char b[200];
    const Image im = image_at(OURS, OURS_SIZE);
    g_verified = false;
    if (!im.ok) { out = "the image at 0x1D0000 is not one WLED's bootloader can start: " + im.why; return false; }
    if (len_sent && im.len != len_sent) {
        snprintf(b, sizeof(b), "the image says it is %lu bytes and %lu were sent", (unsigned long)im.len, (unsigned long)len_sent);
        out = b;
        return false;
    }
    if (strncmp(im.project, OUR_PROJECT, sizeof(im.project))) { out = "the image is for " + std::string(im.project) + ", not " + OUR_PROJECT; return false; }
    uint8_t got[32];
    if (!sha_of(OURS, im.len, got)) { out = "the image could not be read back"; return false; }
    if (memcmp(got, want, 32)) { out = "read back, its SHA-256 is " + hex(got, 32) + ", not the one sent"; return false; }
    memcpy(g_sha, want, 32);
    g_len = im.len;
    g_verified = true;
    snprintf(b, sizeof(b), "%s %s, %lu bytes, read back and matched, startable by WLED's bootloader", im.project, im.version, (unsigned long)im.len);
    out = b;
    return true;
}

static bool sha_param(httpd_req_t *r, uint8_t out[32]) {
    char s[80] = "";
    if (!query(r, "sha", s, sizeof(s)) && httpd_req_get_hdr_value_str(r, "X-SHA256", s, sizeof(s)) != ESP_OK) return false;
    return hex_sha(s, out);
}

static esp_err_t post_app(httpd_req_t *r) {
    std::string why;
    uint8_t want[32];
    if (!may_take_image(why)) return say(r, false, why);
    if (!sha_param(r, want)) return say(r, false, "give the file's SHA-256 as ?sha=<64 hex digits> or an X-SHA256 header");
    const uint32_t len = r->content_len;
    if (len < 0x1000 || len > OURS_SIZE) return say(r, false, "the body is not the size of an app (at most 0x1C0000 bytes)");
    const uint32_t room = (len + SECTOR - 1) / SECTOR * SECTOR;
    g_step = "writing the image at 0x1D0000";
    note("taking %lu bytes at 0x1D0000", (unsigned long)len);
    g_touched = true;
    g_verified = false;
    if (!ferase_ok(OURS, room)) { fail("could not erase 0x1D0000+0x%lx", (unsigned long)room); g_step = "the image write failed"; return say(r, false, g_error); }
    static uint8_t b[4096];
    uint32_t got = 0;
    int timeouts = 0;
    while (got < len) {
        const int n = httpd_req_recv(r, (char *)b, len - got < sizeof(b) ? len - got : sizeof(b));
        if (n == HTTPD_SOCK_ERR_TIMEOUT && ++timeouts < 5) continue;
        if (n <= 0) { fail("the upload stopped at %lu of %lu bytes", (unsigned long)got, (unsigned long)len); g_step = "the image write failed"; return ESP_FAIL; }
        if (!fwrite_ok(OURS + got, b, n)) { fail("the flash refused a write at 0x%lx", (unsigned long)(OURS + got)); g_step = "the image write failed"; return say(r, false, g_error); }
        got += n;
    }
    std::string out;
    const bool ok = check_image(want, len, out);
    refresh_images();
    if (!ok) { fail("%s", out.c_str()); g_step = "the image was refused"; return say(r, false, out); }
    note("image ok: %.70s", out.c_str());
    g_step = "an image is checked; ready to switch";
    return say(r, true, out + "\nnext: curl -X POST http://" + HOST + ".local/switch");
}

static esp_err_t post_check(httpd_req_t *r) {
    std::string why, out;
    uint8_t want[32];
    if (!may_take_image(why)) return say(r, false, why);
    if (!sha_param(r, want)) return say(r, false, "give the file's SHA-256 as ?sha=<64 hex digits>");
    const bool ok = check_image(want, 0, out);
    refresh_images();
    if (!ok) { fail("%s", out.c_str()); return say(r, false, out); }
    g_step = "an image is checked; ready to switch";
    note("image ok: %.70s", out.c_str());
    return say(r, true, out);
}

// THE SWITCH, in the only order that leaves one window (README.md, "Why this order"):
//   1 nvs erased          WLED's settings; nothing reads them now. Harmless if cut. And 0x390000 up,
//                         the end of WLED's file system and the start of our data partitions.
//   2 WLED's app1 header  erased, so the slot the old table calls app1 can never be started by mistake.
//   3 otadata             a new entry, in the sector the active one is NOT in, picking slot 1. Cut while
//                         writing: the old entry still stands and picks the mover. Cut after: the old
//                         table's slot 1 (0x190000) is not an image, and the 3.3 bootloader falls back
//                         to slot 0 -- the mover, which says so on this page.
//   4 the table           the one sector whose loss leaves nothing to start. About a sector's erase and
//                         three kilobytes' write. Read back before anything restarts.
static esp_err_t post_switch(httpd_req_t *r) {
    std::string why, out;
    if (!may_take_image(why)) return say(r, false, why);
    if (!g_verified) return say(r, false, "no image has been checked in this start: POST /app or /check first");
    uint8_t want[32];
    memcpy(want, g_sha, 32);
    if (!check_image(want, g_len, out)) { fail("before the switch: %s", out.c_str()); return say(r, false, out); }
    g_step = "switching";
    g_switch_text.clear();
    auto step = [&](const char *what) { g_switch_text += std::string(what) + "\n"; note("switch: %s", what); };
    // For the rehearsal (README.md): ?stop=N ends the switch after step N, without restarting, so the
    // power can be cut in exactly that state. Every stop before 4 is one the unit survives.
    char sv[4] = "";
    const int stop = query(r, "stop", sv, sizeof(sv)) ? atoi(sv) : 0;
    auto stopped = [&](int n) {
        if (stop != n) return false;
        g_step = "the switch stopped after step " + std::to_string(n) + ", as asked (?stop=" + std::to_string(n) + ")";
        step("stopped here, as asked: cut the power now to rehearse this moment, or POST /switch to go on");
        refresh_images();
        say(r, true, g_switch_text);
        return true;
    };

    if (!ferase_ok(NVS, NVS_SIZE) || !erased(NVS, NVS_SIZE)) { fail("nvs would not erase"); step("1 nvs: FAILED, nothing else touched"); g_step = "the switch stopped at 1"; return say(r, false, g_switch_text); }
    step("1 nvs erased");

    // What the new table calls esp_secure_cert, fctry, coredump and storage is the tail of WLED's file
    // system. Erased, so the strip firmware finds them as a factory-fresh unit would, not as WLED's files.
    if (g_mode == Mode::wled) {
        if (!ferase_ok(ABOVE, FLASH - ABOVE) || !erased(ABOVE, FLASH - ABOVE)) {
            fail("0x390000-0x400000 would not erase");
            step("1 the data partitions: FAILED, otadata and the table untouched");
            g_step = "the switch stopped at 1";
            return say(r, false, g_switch_text);
        }
        step("1 0x390000-0x400000 erased: our data partitions start empty");
    }
    if (stopped(1)) return ESP_OK;

    if (g_mode == Mode::wled) {
        if (!ferase_ok(WLED_APP1, SECTOR) || image_at(WLED_APP1, 0x180000).ok) {
            fail("WLED's app1 header would not erase");
            step("2 WLED's app1: FAILED, otadata and the table untouched");
            g_step = "the switch stopped at 2";
            return say(r, false, g_switch_text);
        }
        step("2 WLED's app1 header erased: the old table's slot 1 cannot start");
    } else {
        step("2 skipped: the table is already ours");
    }
    if (stopped(2)) return ESP_OK;

    Ota two[2];
    if (!read_ota(two)) { fail("otadata unreadable"); step("3 otadata: FAILED to read; the table untouched"); g_step = "the switch stopped at 3"; return say(r, false, g_switch_text); }
    const Write w = to_start(two, 1, ST_UNDEFINED);
    uint8_t ob[32], back[32];
    ota_bytes(w.entry, ob);
    const uint32_t at = OTADATA + w.sector * SECTOR;
    bool ota_ok = !w.why && (w.already || (ferase_ok(at, SECTOR) && fwrite_ok(at, ob, sizeof(ob)) &&
                                           fread_ok(at, back, sizeof(back)) && !memcmp(ob, back, 32)));
    Ota after[2];
    ota_ok = ota_ok && read_ota(after) && first_slot(after) == 1;
    if (!ota_ok) {
        fail("otadata: %s", w.why ? w.why : "the write did not read back as slot 1");
        step("3 otadata: FAILED; the table untouched. The bootloader still starts the mover.");
        g_step = "the switch stopped at 3";
        show_ota();
        return say(r, false, g_switch_text);
    }
    char b[160];
    snprintf(b, sizeof(b), "3 otadata: seq %lu in sector %d picks slot 1 (state undefined)%s", (unsigned long)w.entry.seq, w.sector,
             w.already ? ", already written by an earlier switch" : "");
    step(b);
    show_ota();
    if (stopped(3)) return ESP_OK;

    if (g_mode == Mode::wled) {
        static uint8_t rb[0xC00];
        bool tok = false;
        for (int attempt = 0; attempt < 3 && !tok; attempt++) {
            tok = ferase_ok(TABLE, SECTOR, true) && fwrite_ok(TABLE, table_start, 0xC00, true) && fread_ok(TABLE, rb, sizeof(rb)) &&
                  !memcmp(rb, table_start, sizeof(rb));
            if (!tok) note("switch: the table did not read back (try %d)", attempt + 1);
        }
        if (!tok) {
            fail("THE TABLE DID NOT READ BACK. Do not cut the power. POST /switch again.");
            step("4 the table: FAILED to read back three times. NOT restarting: a restart now may not start anything.");
            g_step = "the switch stopped at 4: do not cut the power";
            return say(r, false, g_switch_text);
        }
        step("4 the table at 0x8000 is ours, read back");
    } else {
        step("4 skipped: the table is already ours");
    }
    g_switched = true;
    g_step = "switched: restarting into the strip firmware";
    step("restarting");
    say(r, true, g_switch_text + "\nThe strip firmware starts in a few seconds. It will look for a home over Bluetooth;"
                                 " this page goes away. If it comes back, the strip firmware did not stay up.");
    xTaskCreate(restart_soon, "restart", 2048, nullptr, 5, nullptr);
    return ESP_OK;
}

static void start_http() {
    httpd_config_t c = HTTPD_DEFAULT_CONFIG();
    c.stack_size = 10240;
    c.max_uri_handlers = 16;
    c.recv_wait_timeout = 20;
    c.send_wait_timeout = 20;
    c.lru_purge_enable = true;
    httpd_handle_t h = nullptr;
    if (httpd_start(&h, &c) != ESP_OK) { fail("the web server did not start"); return; }
    const httpd_uri_t uris[] = {
        {"/", HTTP_GET, get_root, nullptr},
        {"/status", HTTP_GET, get_status, nullptr},
        {"/bootloader", HTTP_GET, get_bootloader, nullptr},
        {"/table", HTTP_GET, get_table, nullptr},
        {"/coredump", HTTP_GET, get_coredump, nullptr},
        {"/wifi", HTTP_POST, post_wifi, nullptr},
        {"/back", HTTP_POST, post_back, nullptr},
        {"/move", HTTP_POST, post_move, nullptr},
        {"/app", HTTP_POST, post_app, nullptr},
        {"/check", HTTP_POST, post_check, nullptr},
        {"/switch", HTTP_POST, post_switch, nullptr},
        {"/restart", HTTP_POST, post_restart, nullptr},
    };
    for (const httpd_uri_t &u : uris) httpd_register_uri_handler(h, &u);
}

// From WLED's app1 to app0, with ESP-IDF's own OTA calls under WLED's own table. Safe at every moment:
// until otadata changes, the bootloader starts this copy at 0x190000 again and it starts over.
static void move_down() {
    const esp_partition_t *app0 = esp_partition_find_first(ESP_PARTITION_TYPE_APP, ESP_PARTITION_SUBTYPE_APP_OTA_0, nullptr);
    const esp_partition_t *self = esp_ota_get_running_partition();
    const uint32_t len = g_own_to - g_own_from;
    if (!app0 || app0->address != APP0 || len > app0->size || may_write(APP0, len, g_own_from, g_own_to, false)) {
        fail("app0 is not where it should be, or the mover does not fit it");
        return;
    }
    g_touched = true;
    g_step = "copying the mover to 0x10000 (WLED is being replaced)";
    note("copying %lu bytes to 0x10000", (unsigned long)len);
    esp_ota_handle_t h = 0;
    if (esp_ota_begin(app0, len, &h) != ESP_OK) { fail("app0 would not open for writing"); return; }
    static uint8_t b[4096];
    for (uint32_t o = 0; o < len; o += sizeof(b)) {
        const uint32_t n = len - o < sizeof(b) ? len - o : sizeof(b);
        if (esp_partition_read(self, o, b, n) != ESP_OK || esp_ota_write(h, b, n) != ESP_OK) {
            esp_ota_abort(h);
            fail("the copy failed at 0x%lx; still running at 0x190000", (unsigned long)o);
            return;
        }
    }
    uint8_t a[32], c[32];
    if (esp_ota_end(h) != ESP_OK || !sha_of(APP0, len, a) || !sha_of(g_own_from, len, c) || memcmp(a, c, 32)) {
        fail("the copy at 0x10000 does not match the mover; still running at 0x190000");
        return;
    }
    if (esp_ota_set_boot_partition(app0) != ESP_OK) { fail("otadata would not take 0x10000"); return; }
    note("copied and checked; restarting at 0x10000");
    g_step = "restarting at 0x10000";
    vTaskDelay(pdMS_TO_TICKS(1000));
    esp_restart();
}

extern "C" void app_main(void) {
    if (rlog.magic != RLOG_MAGIC || rlog.n > 1000000) { memset(&rlog, 0, sizeof(rlog)); rlog.magic = RLOG_MAGIC; }
    rlog.boot++;
    note("the mover starts (reset reason %d)", (int)esp_reset_reason());

    // WLED's updater may have left this image on trial under a bootloader that takes images back; it
    // is confirmed at once, so a restart of the mover is never taken for a failure and undone.
    esp_ota_img_states_t st;
    const esp_partition_t *run = esp_ota_get_running_partition();
    if (run && esp_ota_get_state_partition(run, &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY) {
        esp_ota_mark_app_valid_cancel_rollback();
        note("confirmed this image with the bootloader");
    }

    run_checks();
    if (g_mode == Mode::wled) read_wled_wifi();
    else check(C_CREDS, false, "%s", g_mode == Mode::ours ? "WLED's files are gone; join the mover's own network" : "not read: the checks did not pass");
    if (!g_have_creds) check(C_WIFI, false, "on its own network \"%s\" (password \"%s\"), http://192.168.4.1/", AP_SSID, AP_PASS);
    start_network();
    start_http();
    g_step = g_mode == Mode::refused ? "refused" : g_own_from == WLED_APP1 ? "checked; waiting for POST /move" : "waiting for the image";

    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(500));
        const int64_t now = esp_timer_get_time() / 1000;
        // No house Wi-Fi within half a minute: the mover's own network as well, so this page is never lost.
        if (!g_ip && !g_ap && now - g_wifi_from > 30000) {
            check(C_WIFI, false, "could not join \"%s\"; also on its own network \"%s\" (password \"%s\"), http://192.168.4.1/",
                  g_ssid, AP_SSID, AP_PASS);
            start_ap();
        }
        if (g_mode == Mode::wled && g_own_from == WLED_APP1 && g_move) {
            move_down();
            g_mode = Mode::refused;            // it returned: something failed, and the page says what
            g_step = "the copy failed: nothing more will be done in this start";
        }
    }
}
