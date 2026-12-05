// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/layout.h on the Mac.
//
//     c++ -std=c++17 -O1 -o /tmp/layout test_layout_native.cpp && /tmp/layout
//
// This exists because the mover runs once per unit, on a unit with no serial console, and every rule in
// layout.h is a way to leave one unable to start. The otadata numbers are ESP-IDF's own (otatool.py's
// CRC, ota_data_initial.bin); the bootloader's choices are ESP-IDF 3.3's bootloader_utility.c, quoted in
// README.md; and the table is checked against strip/firmware/partitions-sp803e.csv itself, so the two
// cannot drift.
#include "main/layout.h"

#include <stdio.h>
#include <stdlib.h>
#include <string>

using namespace layout;

static int failures = 0;

#define CHECK(cond, ...)                                                  \
    do {                                                                  \
        if (!(cond)) {                                                    \
            printf("  FAIL: ");                                           \
            printf(__VA_ARGS__);                                          \
            printf("   (%s:%d)\n", __FILE__, __LINE__);                   \
            failures++;                                                   \
        }                                                                 \
    } while (0)

static void entry(uint8_t *p, uint8_t type, uint8_t sub, uint32_t at, uint32_t size, const char *label) {
    memset(p, 0, 32);
    p[0] = 0xAA; p[1] = 0x50; p[2] = type; p[3] = sub;
    put32(p + 4, at); put32(p + 8, size);
    strncpy((char *)p + 12, label, 16);
}

template <size_t N>
static void build(uint8_t *b, const Want (&w)[N], bool md5) {
    memset(b, 0xFF, 0xC00);
    for (size_t i = 0; i < N; i++) entry(b + i * 32, w[i].type, w[i].subtype, w[i].offset, w[i].size, w[i].label);
    if (md5) { uint8_t *p = b + N * 32; memset(p, 0xFF, 32); p[0] = 0xEB; p[1] = 0xEB; memset(p + 16, 0x11, 16); }
}

static Ota ota(uint32_t seq, uint32_t state) {
    Ota o;
    o.seq = seq;
    memset(o.label, 0xFF, 20);
    o.state = state;
    o.crc = seq_crc(seq);
    return o;
}

static const Ota BLANK = {UINT32_MAX, {0}, UINT32_MAX, UINT32_MAX};

static void the_crc_is_esp_idfs() {
    printf("otadata's CRC is ESP-IDF's: otatool.py and ota_data_initial.bin agree\n");
    CHECK(seq_crc(1) == 0x4743989a, "seq 1: %08x", seq_crc(1));
    CHECK(seq_crc(2) == 0x55f63774, "seq 2: %08x", seq_crc(2));
    CHECK(seq_crc(8) == 0x3a4bd710, "seq 8: %08x", seq_crc(8));
}

static void the_tables_are_told_apart() {
    printf("WLED's table and ours are recognized, and nothing else is\n");
    uint8_t b[0xC00];
    build(b, WLED, true);
    Table t = parse(b, sizeof(b));
    CHECK(!is(t, WLED), "WLED's own table refused: %s", is(t, WLED));
    CHECK(t.md5 && md5_covered(t) == 5 * 32, "WLED's MD5 should cover its five entries");
    CHECK(is(t, SP803E), "WLED's table taken for ours");
    build(b, WLED, false);
    CHECK(!is(parse(b, sizeof(b)), WLED), "a table without an MD5 is still WLED's: 3.3 accepts one");
    build(b, SP803E, true);
    t = parse(b, sizeof(b));
    CHECK(!is(t, SP803E), "our own table refused: %s", is(t, SP803E));
    CHECK(is(t, WLED), "our table taken for WLED's");

    build(b, WLED, true);
    put32(b + 3 * 32 + 8, 0x170000);
    CHECK(is(parse(b, sizeof(b)), WLED), "an app1 of another size is not WLED's table");
    build(b, WLED, true);
    memcpy(b + 2 * 32 + 12, "factory\0", 8);
    CHECK(is(parse(b, sizeof(b)), WLED), "an app0 by another name is refused: nobody reasoned about it");
    build(b, WLED, true);
    b[4 * 32 + 28] = 1;
    CHECK(is(parse(b, sizeof(b)), WLED), "an encrypted spiffs is refused");
    build(b, WLED, true);
    b[5 * 32 + 32] = 0x12;
    CHECK(parse(b, sizeof(b)).why, "an entry after the MD5 is not a table");
    uint8_t blank[0xC00];
    memset(blank, 0xFF, sizeof(blank));
    t = parse(blank, sizeof(blank));
    CHECK(!t.why && t.n == 0 && is(t, WLED), "an erased sector is an empty table, and not WLED's");
    memset(blank, 0x00, sizeof(blank));
    CHECK(parse(blank, sizeof(blank)).why, "a sector of zeros is not a table");
}

static void the_csv_says_what_the_mover_writes() {
    printf("partitions-sp803e.csv is exactly layout::SP803E\n");
    std::string path = __FILE__;
    path = path.substr(0, path.rfind('/') + 1) + "../firmware/partitions-sp803e.csv";
    FILE *f = fopen(path.c_str(), "r");
    CHECK(f, "cannot open %s", path.c_str());
    if (!f) return;
    char line[256];
    size_t i = 0;
    const size_t n = sizeof(SP803E) / sizeof(SP803E[0]);
    while (fgets(line, sizeof(line), f)) {
        if (line[0] == '#' || line[0] == '\n') continue;
        char name[32], type[16], sub[16];
        unsigned long at = 0, size = 0;
        for (char *p = line; *p; p++) if (*p == ',') *p = ' ';
        if (sscanf(line, "%31s %15s %15s %lx %lx", name, type, sub, &at, &size) != 5) continue;
        CHECK(i < n, "the CSV has more partitions than layout::SP803E");
        if (i >= n) break;
        CHECK(!strcmp(name, SP803E[i].label), "partition %zu is %s in the CSV and %s here", i, name, SP803E[i].label);
        CHECK(at == SP803E[i].offset && size == SP803E[i].size, "%s is at %lx+%lx in the CSV", name, at, size);
        i++;
    }
    fclose(f);
    CHECK(i == n, "the CSV has %zu partitions, layout::SP803E %zu", i, n);
    uint32_t end = 0;
    for (size_t k = 0; k < n; k++) {
        if (k) CHECK(SP803E[k].offset == end, "a gap or an overlap before %s", SP803E[k].label);
        end = SP803E[k].offset + SP803E[k].size;
    }
    CHECK(end == FLASH, "our table ends at %x, not the end of 4 MB", end);
    CHECK(SP803E[0].offset == WLED[0].offset && SP803E[0].size == WLED[0].size, "nvs is not where WLED's is");
    CHECK(SP803E[1].offset == WLED[1].offset && SP803E[1].size == WLED[1].size, "otadata is not where WLED's is");
    CHECK(SP803E[2].offset == WLED[2].offset, "ota_0 does not start where app0 does, where the mover runs");
    CHECK(SP803E[3].offset == OURS && SP803E[3].size == OURS_SIZE, "ota_1 is not where the mover writes the image");
    CHECK(SP803E[2].offset % 0x10000 == 0 && SP803E[3].offset % 0x10000 == 0, "app slots start on 64 KB");
}

static void the_bootloader_picks_what_3_3_picks() {
    printf("the slot chosen is the 3.3 bootloader's, invalid and aborted entries included\n");
    Ota two[2] = {BLANK, BLANK};
    CHECK(active(two) == -1 && first_slot(two) == 0, "nothing valid: slot 0");
    two[0] = ota(1, ST_UNDEFINED);
    CHECK(first_slot(two) == 0, "seq 1 is slot 0");
    two[1] = ota(2, ST_NEW);
    CHECK(active(two) == 1 && first_slot(two) == 1, "seq 2 is slot 1, and the higher wins");
    two[1].state = ST_INVALID;
    CHECK(first_slot(two) == 0, "an invalid entry is passed over, rollback or not");
    two[1].state = ST_ABORTED;
    CHECK(first_slot(two) == 0, "an aborted entry is passed over");
    two[1] = ota(2, ST_VALID);
    two[1].crc ^= 1;
    CHECK(first_slot(two) == 0, "a broken CRC is passed over: a write a power cut interrupted");
    two[0] = ota(7, ST_VALID); two[1] = ota(8, ST_VALID);
    CHECK(first_slot(two) == 1, "seq 8 is slot 1");
}

static void the_switch_writes_the_other_sector_and_picks_ota_1() {
    printf("the switch's otadata picks slot 1 and never overwrites the entry in use\n");
    struct { Ota a, b; } cases[] = {
        {ota(1, ST_UNDEFINED), BLANK},
        {BLANK, ota(1, ST_UNDEFINED)},
        {ota(5, ST_VALID), ota(6, ST_INVALID)},
        {ota(3, ST_VALID), ota(4, ST_VALID)},
        {BLANK, BLANK},
    };
    for (auto &c : cases) {
        Ota two[2] = {c.a, c.b};
        const int was = active(two);
        const Write w = to_start(two, 1, ST_UNDEFINED);
        CHECK(!w.why, "%s", w.why);
        CHECK(was < 0 || w.sector != was, "the write would overwrite the active entry (%d)", was);
        Ota after[2] = {two[0], two[1]};
        after[w.sector] = w.entry;
        CHECK(first_slot(after) == 1, "after the write the bootloader picks slot %d", first_slot(after));
        CHECK(w.entry.state == ST_UNDEFINED, "the first image is written undefined, which no bootloader touches");
        uint8_t raw[32];
        ota_bytes(w.entry, raw);
        const Ota back = ota_from(raw);
        CHECK(valid(back) && back.seq == w.entry.seq, "the entry does not survive its own bytes");
        Ota torn[2] = {two[0], two[1]};
        torn[w.sector] = BLANK;
        CHECK(was < 0 || first_slot(torn) == first_slot(two), "a power cut in the write changes the slot");
    }
    {
        // A switch run twice (a power cut before the table): the second leaves the mover's entry alone.
        Ota two[2] = {ota(1, ST_UNDEFINED), BLANK};
        const Write first = to_start(two, 1, ST_UNDEFINED);
        two[first.sector] = first.entry;
        const Write again = to_start(two, 1, ST_UNDEFINED);
        CHECK(again.already && !again.why, "a second switch would write otadata again");
        CHECK(two[0].seq == 1 && first_slot(two) == 1, "the mover's entry is gone or the slot moved");
        Ota bad[2] = {ota(1, ST_UNDEFINED), ota(2, ST_INVALID)};
        const Write back = to_start(bad, 1, ST_UNDEFINED);
        CHECK(!back.already && back.sector == 1 && back.entry.seq == 2, "after the first image gave up, the switch reuses its sector");
    }
    CHECK(!may_write(ABOVE, FLASH - ABOVE, APP0, APP0 + 0xE0000, false), "our data partitions may be erased");
    Ota end[2] = {ota(UINT32_MAX - 2, ST_VALID), BLANK};
    CHECK(to_start(end, 1, ST_UNDEFINED).why, "a sequence at its end is refused, not wrapped");
}

static Header good_header() {
    uint8_t b[24] = {0xE9, 6, 2, 0x20, 0x50, 0x16, 0x08, 0x40};
    b[12] = 0; b[14] = 0; b[23] = 1;
    return header_from(b);
}

static void only_an_image_3_3_can_start_is_taken() {
    printf("an image is taken only if WLED's bootloader can start it\n");
    // strip-sp803e.bin's own segments, from esptool image-info.
    Segment s[] = {{0x3f400020, 0x4659c}, {0x3ffbdb60, 0x07078}, {0x40080000, 0x029d4},
                   {0x400d0020, 0x13b230}, {0x400829d4, 0x19f50}, {0x50000000, 0x28}};
    Header h = good_header();
    CHECK(h.spi_size == SIZE_4MB && h.spi_speed == 0 && h.spi_mode == 2, "the header fields are read wrong");
    CHECK(!startable(h, s, 6, 3), "our own image refused: %s", startable(h, s, 6, 3));
    Header other = h; other.chip_id = 9;
    CHECK(startable(other, s, 6, 3), "an S3 image taken");
    Header newer = h; newer.min_rev = 3;
    CHECK(startable(newer, s, 6, 1), "an image for a newer chip taken");
    Header big = h; big.spi_size = 3;
    CHECK(startable(big, s, 6, 3), "an 8 MB image taken");
    Segment sram1[6]; memcpy(sram1, s, sizeof(s));
    sram1[4] = {0x400829d4, 0x20000};
    CHECK(startable(h, sram1, 6, 3), "IRAM into SRAM1 taken: 3.3 refuses it");
    Segment loader[6]; memcpy(loader, s, sizeof(s));
    loader[2] = {0x4007F000, 0x2000};
    CHECK(startable(h, loader, 6, 3), "an image over the bootloader's loader taken");
    Segment stack[6]; memcpy(stack, s, sizeof(s));
    stack[1] = {0x3ffd0000, 0x10000};
    CHECK(startable(h, stack, 6, 3), "data over the bootloader's stack taken");
    Segment two_drom[7]; memcpy(two_drom, s, sizeof(s));
    two_drom[6] = {0x3f600000, 0x100};
    Header h7 = h; h7.segments = 7;
    CHECK(startable(h7, two_drom, 7, 3), "two flash data segments taken: 3.3 maps only one");
    CHECK(startable(h, s, 5, 3), "a segment count that disagrees with the header taken");
}

static void writes_stay_where_they_belong() {
    printf("nothing is written below the table, over the mover, or to the table outside the switch\n");
    const uint32_t from = APP0, to = APP0 + 0xE0000;
    CHECK(may_write(0x0, 0x1000, from, to, false), "the bootloader region");
    CHECK(may_write(0x7000, 0x2000, from, to, false), "straddling into the bootloader region");
    CHECK(may_write(TABLE, SECTOR, from, to, false), "the table outside the switch");
    CHECK(!may_write(TABLE, SECTOR, from, to, true), "the table in the switch");
    CHECK(may_write(TABLE, 2 * SECTOR, from, to, true), "more than the table's sector");
    CHECK(!may_write(NVS, NVS_SIZE, from, to, false), "nvs");
    CHECK(!may_write(OTADATA, SECTOR, from, to, false), "otadata");
    CHECK(may_write(APP0, SECTOR, from, to, false), "the mover's own first sector");
    CHECK(may_write(to - 1, 2, from, to, false), "the mover's last byte");
    CHECK(!may_write(OURS, OURS_SIZE, from, to, false), "our slot");
    CHECK(!may_write(WLED_APP1, SECTOR, from, to, false), "WLED's app1 header");
    CHECK(may_write(OURS, OURS_SIZE, from, OURS + 1, false), "a mover that reaches our slot");
    CHECK(may_write(FLASH - SECTOR, 2 * SECTOR, from, to, false), "past 4 MB");
}

static void a_sha_is_64_hex_digits() {
    uint8_t d[32];
    CHECK(hex_sha("870b93bc5ad15ade4654a65a24a37108a19861b7b6b9427471d227a9d5dbe388", d) && d[0] == 0x87 && d[31] == 0x88,
          "a SHA-256 in lower case");
    CHECK(hex_sha("870B93BC5AD15ADE4654A65A24A37108A19861B7B6B9427471D227A9D5DBE388", d), "in upper case");
    CHECK(!hex_sha("870b93", d) && !hex_sha(nullptr, d), "too short");
    CHECK(!hex_sha("zz0b93bc5ad15ade4654a65a24a37108a19861b7b6b9427471d227a9d5dbe388", d), "not hex");
}

int main() {
    the_crc_is_esp_idfs();
    the_tables_are_told_apart();
    the_csv_says_what_the_mover_writes();
    the_bootloader_picks_what_3_3_picks();
    the_switch_writes_the_other_sector_and_picks_ota_1();
    only_an_image_3_3_can_start_is_taken();
    writes_stay_where_they_belong();
    a_sha_is_64_hex_digits();
    printf(failures ? "\n%d failed\n" : "\nall good\n", failures);
    return failures ? 1 : 0;
}
