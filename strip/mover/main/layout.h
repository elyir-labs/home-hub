// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the mover believes about a WLED unit's flash, and the rules it will not bend, in one place.
//
// Every decision that could leave an SP803E unable to start is made here, from bytes, by functions that
// do not touch the flash: which partition table is on the unit, which slot WLED's bootloader will start
// for a given otadata, what otadata to write so it starts ours, and whether an image is one that
// bootloader can start at all. mover.cpp reads and writes; this decides. So it compiles on a Mac and
// test_layout_native.cpp holds it to the ESP-IDF 3.3 bootloader's source, which is what every SP803E
// will run for the rest of its life (README.md, "What the bootloader does").
//
// Free of ESP-IDF on purpose.
#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace layout {

constexpr uint32_t FLASH = 0x400000;            // 4 MB: the SP803E's, and the rehearsal board's
constexpr uint32_t BOOTLOADER = 0x1000;          // never written: everything below TABLE is refused
constexpr uint32_t TABLE = 0x8000;
constexpr uint32_t SECTOR = 0x1000;
constexpr uint32_t NVS = 0x9000, NVS_SIZE = 0x5000;
constexpr uint32_t OTADATA = 0xE000, OTADATA_SIZE = 0x2000;
constexpr uint32_t APP0 = 0x10000;               // WLED's app0 and our ota_0: where the mover runs
constexpr uint32_t WLED_APP1 = 0x190000;         // WLED's app1, where WLED's update page puts the mover
constexpr uint32_t OURS = 0x1D0000;              // our ota_1, where the first image is written
constexpr uint32_t OURS_SIZE = 0x1C0000;
constexpr uint32_t ABOVE = OURS + OURS_SIZE;     // our data partitions, over the end of WLED's file system

// ---- the partition table ----

constexpr uint16_t ENTRY_MAGIC = 0x50AA, MD5_MAGIC = 0xEBEB;
constexpr int MAX_ENTRIES = 95;                  // 0xC00 bytes of 32

struct Entry {
    uint8_t type, subtype;
    uint32_t offset, size;
    char label[17];
    uint32_t flags;
};

struct Table {
    Entry e[MAX_ENTRIES];
    int n = 0;
    bool md5 = false;                // an MD5 entry was there; the caller checks it (md5_covered)
    uint8_t digest[16] = {};
    const char *why = nullptr;       // why it is not a table, when it is not
};

inline uint32_t le32(const uint8_t *p) { return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24; }
inline void put32(uint8_t *p, uint32_t v) { p[0] = v; p[1] = v >> 8; p[2] = v >> 16; p[3] = v >> 24; }

// The table in the 0xC00 bytes at 0x8000, read the way ESP-IDF 3.3's esp_partition_table_verify reads
// it: entries until one that is all 0xFF, at most one MD5 entry, anything else a refusal.
inline Table parse(const uint8_t *b, size_t len) {
    Table t;
    for (int i = 0; i < MAX_ENTRIES && (size_t)(i + 1) * 32 <= len; i++) {
        const uint8_t *p = b + i * 32;
        const uint16_t magic = p[0] | p[1] << 8;
        if (magic == ENTRY_MAGIC) {
            if (t.md5) { t.why = "an entry after the MD5"; return t; }
            Entry &e = t.e[t.n++];
            e.type = p[2];
            e.subtype = p[3];
            e.offset = le32(p + 4);
            e.size = le32(p + 8);
            memcpy(e.label, p + 12, 16);
            e.label[16] = 0;
            e.flags = le32(p + 28);
        } else if (magic == MD5_MAGIC) {
            if (t.md5) { t.why = "two MD5 entries"; return t; }
            t.md5 = true;
            memcpy(t.digest, p + 16, 16);
        } else if (magic == 0xFFFF && p[2] == 0xFF && p[3] == 0xFF) {
            return t;
        } else {
            t.why = "an entry with a bad magic number";
            return t;
        }
    }
    t.why = "no end to the table";
    return t;
}

// How many bytes the MD5 covers: every entry before it, as gen_esp32part writes it.
inline size_t md5_covered(const Table &t) { return (size_t)t.n * 32; }

struct Want { uint8_t type, subtype; uint32_t offset, size; const char *label; };

// WLED's own 4 MB table (WLED_ESP32_4MB_1MB_FS.csv), as read off the SP803E's /json/info. The mover
// does nothing destructive on a unit whose table is not exactly this, labels included: everything it
// does is reasoned from these numbers, and a table that differs in any of them is a unit nobody has
// reasoned about.
constexpr Want WLED[] = {
    {0x01, 0x02, 0x9000, 0x5000, "nvs"},
    {0x01, 0x00, 0xE000, 0x2000, "otadata"},
    {0x00, 0x10, 0x10000, 0x180000, "app0"},
    {0x00, 0x11, 0x190000, 0x180000, "app1"},
    {0x01, 0x82, 0x310000, 0xF0000, "spiffs"},
};

// Ours (strip/firmware/partitions-sp803e.csv), which the mover also carries as bytes. These are the
// numbers its safety rests on; the embedded table has to say exactly this, or the mover will not write it.
constexpr Want SP803E[] = {
    {0x01, 0x02, 0x9000, 0x5000, "nvs"},
    {0x01, 0x00, 0xE000, 0x2000, "otadata"},
    {0x00, 0x10, 0x10000, 0x1C0000, "ota_0"},
    {0x00, 0x11, 0x1D0000, 0x1C0000, "ota_1"},
    {0x3F, 0x00, 0x390000, 0x2000, "esp_secure_cert"},
    {0x01, 0x02, 0x392000, 0x6000, "fctry"},
    {0x01, 0x03, 0x398000, 0x10000, "coredump"},
    {0x01, 0x82, 0x3A8000, 0x58000, "storage"},
};

template <size_t N>
inline const char *is(const Table &t, const Want (&w)[N]) {
    if (t.why) return t.why;
    if (t.n != (int)N) return "a different number of partitions";
    for (size_t i = 0; i < N; i++) {
        const Entry &e = t.e[i];
        if (e.type != w[i].type || e.subtype != w[i].subtype) return "a partition of another kind";
        if (e.offset != w[i].offset || e.size != w[i].size) return "a partition somewhere else";
        if (strcmp(e.label, w[i].label)) return "a partition by another name";
        if (e.flags) return "a partition with flags";
    }
    return nullptr;
}

// ---- otadata: which slot WLED's bootloader starts ----

constexpr uint32_t ST_NEW = 0, ST_PENDING = 1, ST_VALID = 2, ST_INVALID = 3, ST_ABORTED = 4, ST_UNDEFINED = 0xFFFFFFFF;

struct Ota {
    uint32_t seq;
    uint8_t label[20];
    uint32_t state;
    uint32_t crc;
};
static_assert(sizeof(Ota) == 32, "an otadata entry is 32 bytes");

// The ROM's crc32_le, which both bootloaders call as crc32_le(UINT32_MAX, &seq, 4).
inline uint32_t crc32_le(uint32_t crc, const uint8_t *b, size_t n) {
    crc = ~crc;
    for (size_t i = 0; i < n; i++) {
        crc ^= b[i];
        for (int k = 0; k < 8; k++) crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1)));
    }
    return ~crc;
}
inline uint32_t seq_crc(uint32_t seq) {
    uint8_t b[4];
    put32(b, seq);
    return crc32_le(UINT32_MAX, b, 4);
}

inline Ota ota_from(const uint8_t *b) {
    Ota o;
    o.seq = le32(b);
    memcpy(o.label, b + 4, 20);
    o.state = le32(b + 24);
    o.crc = le32(b + 28);
    return o;
}
inline void ota_bytes(const Ota &o, uint8_t *b) {
    put32(b, o.seq);
    memcpy(b + 4, o.label, 20);
    put32(b + 24, o.state);
    put32(b + 28, o.crc);
}

// bootloader_common_ota_select_valid in ESP-IDF 3.3: a sequence, an intact CRC, and not marked
// invalid or aborted. The 3.3 bootloader applies this whether or not it was built with rollback.
inline bool valid(const Ota &o) {
    return o.seq != UINT32_MAX && o.state != ST_INVALID && o.state != ST_ABORTED && o.crc == seq_crc(o.seq);
}

// bootloader_common_get_active_otadata: the valid entry with the higher sequence, or -1.
inline int active(const Ota two[2]) {
    const bool v0 = valid(two[0]), v1 = valid(two[1]);
    if (v0 && v1) return two[0].seq >= two[1].seq ? 0 : 1;
    if (v0) return 0;
    if (v1) return 1;
    return -1;
}

// The slot ESP-IDF 3.3's bootloader_utility_get_selected_boot_partition picks first, for a table of two
// OTA slots and no factory app: (seq - 1) % 2 of the active entry, or slot 0 when neither is valid. If
// the image there does not load, bootloader_utility_load_boot_image tries every slot below it, then
// every slot above it -- which is what makes the order in mover.cpp's switch safe.
inline int first_slot(const Ota two[2]) {
    const int a = active(two);
    if (a < 0) return 0;
    return (int)((two[a].seq - 1) % 2);
}

// The otadata to write so the bootloader picks `slot` first: a sequence above every valid one with the
// right remainder, written into the sector that does NOT hold the active entry, so a power cut while it
// is being written leaves the active one -- and the slot it picks -- exactly as before.
//
// Nothing, when the active entry already picks it in that state: a switch run a second time (after a
// power cut before the table) must not overwrite the other entry, which is the mover's, because that
// entry is how the first image goes back to the mover if it cannot stay up (firmware/main/trial.h).
struct Write { int sector; Ota entry; const char *why; bool already; };
inline Write to_start(const Ota two[2], int slot, uint32_t state) {
    Write w = {0, {}, nullptr, false};
    const int a = active(two);
    if (a >= 0 && first_slot(two) == slot && two[a].state == state) { w.already = true; w.sector = a; w.entry = two[a]; return w; }
    uint32_t top = 0;
    for (int i = 0; i < 2; i++)
        if (valid(two[i]) && two[i].seq > top) top = two[i].seq;
    if (top >= UINT32_MAX - 4) { w.why = "otadata's sequence is at its end"; return w; }
    uint32_t seq = top + 1;
    while ((int)((seq - 1) % 2) != slot) seq++;
    w.sector = a == 0 ? 1 : 0;
    w.entry.seq = seq;
    memset(w.entry.label, 0xFF, sizeof(w.entry.label));
    w.entry.state = state;
    w.entry.crc = seq_crc(seq);
    return w;
}

// ---- images: whether WLED's bootloader can start one ----

constexpr uint8_t IMAGE_MAGIC = 0xE9;
constexpr uint32_t DESC_MAGIC = 0xABCD5432;
constexpr int MAX_SEGMENTS = 16;                 // ESP_IMAGE_MAX_SEGMENTS in 3.3

struct Segment { uint32_t addr, len; };

struct Header {
    uint8_t magic, segments, spi_mode, spi_speed, spi_size;
    uint32_t entry;
    uint16_t chip_id;
    uint8_t min_rev;
    uint8_t hash_appended;
};

inline Header header_from(const uint8_t *b) {
    Header h;
    h.magic = b[0];
    h.segments = b[1];
    h.spi_mode = b[2];
    h.spi_speed = b[3] & 0x0F;
    h.spi_size = b[3] >> 4;
    h.entry = le32(b + 4);
    h.chip_id = b[12] | b[13] << 8;
    h.min_rev = b[14];
    h.hash_appended = b[23];
    return h;
}

constexpr uint8_t SIZE_4MB = 2;                  // esp_image_flash_size_t: 1MB 0, 2MB 1, 4MB 2

// What ESP-IDF 3.3's bootloader asks of an image before it will start it on an original ESP32, as far
// as it can be told from the header and the segment list (the checksum and the SHA-256 are ESP-IDF's
// own esp_image_verify, in mover.cpp):
//   verify_image_header      the magic, chip id 0 (ESP32), and a minimum revision the chip meets
//   process_segment          no more than 16 segments
//   unpack_load_app          exactly ONE segment mapped as DROM and ONE as IROM -- it maps only the
//                            last of each, so an image with two runs half its code from nowhere
//   verify_load_addresses    nothing loaded over the bootloader: its loader code at 0x40078000-0x40080000,
//                            its stack, which runs down from 0x3FFE3F20 with 32 KB of headroom, and its
//                            data at 0x3FFF0000 and up. ESP-IDF 5.1+'s SRAM1-as-IRAM option is exactly
//                            an image that does this.
// And the size in the header is 4 MB: the app sets its flash up from its own header as it starts.
inline const char *startable(const Header &h, const Segment *s, int n, uint8_t chip_rev) {
    if (h.magic != IMAGE_MAGIC) return "not an app image";
    if (h.chip_id != 0) return "built for another chip than the ESP32";
    if (h.min_rev > chip_rev) return "built for a newer ESP32 than this one";
    if (h.spi_size != SIZE_4MB) return "its header does not say 4 MB";
    if (n != h.segments || n < 1 || n > MAX_SEGMENTS) return "a segment count the bootloader cannot load";
    int drom = 0, irom = 0;
    for (int i = 0; i < n; i++) {
        const uint32_t a = s[i].addr, end = s[i].addr + s[i].len;
        if (end < a) return "a segment that wraps";
        if (a >= 0x3F400000 && a < 0x3F800000) { drom++; continue; }
        if (a >= 0x400D0000 && a < 0x40400000) { irom++; continue; }
        if (a < 0x10000000) continue;                                         // padding, never loaded
        if (a >= 0x40080000 && end <= 0x400A0000) continue;                   // IRAM, SRAM0
        if (a >= 0x3FFAE000 && end <= 0x3FFD8000) continue;                   // DRAM, clear of the stack
        if (a >= 0x50000000 && end <= 0x50002000) continue;                   // RTC slow
        if (a >= 0x3FF80000 && end <= 0x3FF82000) continue;                   // RTC fast, as data
        if (a >= 0x400C0000 && end <= 0x400C2000) continue;                   // RTC fast, as code
        return "a segment over memory WLED's bootloader is using";
    }
    if (drom != 1 || irom != 1) return "not exactly one flash data and one flash code segment";
    return nullptr;
}

inline bool hex_sha(const char *s, uint8_t out[32]) {
    if (!s || strlen(s) != 64) return false;
    for (int i = 0; i < 32; i++) {
        uint8_t v = 0;
        for (int k = 0; k < 2; k++) {
            const char c = s[i * 2 + k];
            v <<= 4;
            if (c >= '0' && c <= '9') v |= c - '0';
            else if (c >= 'a' && c <= 'f') v |= c - 'a' + 10;
            else if (c >= 'A' && c <= 'F') v |= c - 'A' + 10;
            else return false;
        }
        out[i] = v;
    }
    return true;
}

// The one place a write is allowed or not. Nothing below the table, nothing past the end, nothing over
// the mover's own image, and the table's sector only when the caller says this is the table write.
inline const char *may_write(uint32_t at, uint32_t len, uint32_t own_from, uint32_t own_to, bool table) {
    if (len == 0) return "nothing to write";
    if (at + len < at || at + len > FLASH) return "past the end of the flash";
    if (at < TABLE) return "the bootloader's region";
    if (at < TABLE + SECTOR && !(table && at == TABLE && len <= SECTOR)) return "the partition table, outside the switch";
    if (at < own_to && at + len > own_from) return "the mover's own image";
    return nullptr;
}

}  // namespace layout
