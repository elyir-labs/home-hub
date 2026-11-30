// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/secplus2.h on the Mac: the opener's wire messages, written and read back.
//
//     c++ -std=c++17 -O1 -o /tmp/secplus2 test_secplus2_native.cpp && /tmp/secplus2
//
// What this can hold is that the code does what the patent's figures draw, and that reading undoes
// writing. What it cannot hold is that a real opener agrees with the patent: there is no captured
// frame here yet, and the first one from a door belongs in this file as a test of its own.
#include "main/secplus2.h"

#include <stdio.h>
#include <string.h>

static int failures = 0;

#define CHECK(cond, ...)                                    \
    do {                                                    \
        if (!(cond)) {                                      \
            printf("  FAIL: ");                             \
            printf(__VA_ARGS__);                            \
            printf("   (%s:%d)\n", __FILE__, __LINE__);     \
            failures++;                                     \
        }                                                   \
    } while (0)

using secplus2::Message;

static void the_tables_are_the_figures() {
    printf("the lookup tables are FIG. 10's rows\n");
    using namespace secplus2::detail;
    // Paragraph 66: order indicator 0000 is "F/H, B/D, A/C".
    CHECK(ORDER[0][0] == ROLL && ORDER[0][1] == SECOND && ORDER[0][2] == FIRST, "order row 0000");
    // Paragraph 69: inversion indicator 0100 is "normal invert invert", so 110 is sent as 101.
    int row = row_of(0x4);
    CHECK(row == 3, "0100 is row %d, want 3", row);
    bool sent[3], plain[3] = {1, 1, 0};
    for (int p = 0; p < 3; p++) sent[p] = plain[p] != INVERT[row][p];
    CHECK(sent[0] == 1 && sent[1] == 0 && sent[2] == 1, "110 under 0100 is %d%d%d, want 101", sent[0], sent[1], sent[2]);
    // Paragraph 68: 0000 inverts nothing and 1010 inverts every bit.
    CHECK(!INVERT[row_of(0x0)][0] && !INVERT[row_of(0x0)][1] && !INVERT[row_of(0x0)][2], "0000 inverts");
    CHECK(INVERT[row_of(0xa)][0] && INVERT[row_of(0xa)][1] && INVERT[row_of(0xa)][2], "1010 leaves a bit");
    // Paragraph 67: no row for a nibble with a 11 pair.
    CHECK(row_of(0x3) < 0 && row_of(0xc) < 0 && row_of(0xf) < 0, "a 11 pair has a row");
    // Six orders among the nine rows, each a real permutation.
    for (int r = 0; r < 9; r++)
        CHECK((1 << ORDER[r][0] | 1 << ORDER[r][1] | 1 << ORDER[r][2]) == 7, "order row %d repeats a stream", r);
}

static void a_frame_worked_by_hand() {
    printf("a frame laid out by hand from FIG. 11 and FIG. 13\n");
    // A rolling code of 0 is all trits 0: both identifiers are 00, so nothing is reordered or
    // inverted and every triplet is (roll, second, first) as drawn. Fixed groups A and D all ones,
    // B and C all zeros; data groups I and L all ones, J and K zeros. So the first half's triplets
    // are all 001 and the second's all 010, each after its identifier byte and two pad bits.
    Message m = {0, 0xffc00003ffull, 0xff0000ffu};
    const uint8_t want[secplus2::FRAME] = {
        0x55, 0x01, 0x00,
        0x00, 0x09, 0x24, 0x92, 0x49, 0x24, 0x92, 0x49,
        0x00, 0x12, 0x49, 0x24, 0x92, 0x49, 0x24, 0x92,
    };
    uint8_t got[secplus2::FRAME];
    secplus2::encode(m, got);
    for (size_t i = 0; i < secplus2::FRAME; i++)
        CHECK(got[i] == want[i], "byte %zu is %02x, want %02x", i, got[i], want[i]);
    Message back = {1, 1, 1};
    secplus2::Result r = secplus2::decode(want, back);
    CHECK(r == secplus2::OK, "reading it: %s", secplus2::word(r));
    CHECK(back.rolling == m.rolling && back.fixed == m.fixed && back.data == m.data, "read back differently");
}

static void reading_undoes_writing() {
    printf("every message reads back as it was written, under every row of both tables\n");
    bool seen_inversion[2][9] = {}, seen_order[2][9] = {};
    uint64_t x = 0x9e3779b97f4a7c15ull;
    auto next = [&x]() {
        x ^= x << 13; x ^= x >> 7; x ^= x << 17;
        return x;
    };
    for (int n = 0; n < 20000; n++) {
        Message m = {(uint32_t)next() & secplus2::ROLLING_MAX, next() & secplus2::FIXED_MAX, (uint32_t)next()};
        if (n == 0) m = {secplus2::ROLLING_MAX, secplus2::FIXED_MAX, 0xffffffffu};
        if (n == 1) m = {1, 0, 0};
        uint8_t frame[secplus2::FRAME];
        secplus2::encode(m, frame);
        Message back = {};
        secplus2::Result r = secplus2::decode(frame, back);
        if (r != secplus2::OK || back.rolling != m.rolling || back.fixed != m.fixed || back.data != m.data) {
            CHECK(false, "rolling %07x fixed %010llx data %08x: %s", m.rolling, (unsigned long long)m.fixed, m.data,
                  secplus2::word(r));
            return;
        }
        for (int half = 0; half < 2; half++) {
            uint8_t id = frame[3 + half * secplus2::HALF];
            seen_inversion[half][secplus2::detail::row_of(id >> 4)] = true;
            seen_order[half][secplus2::detail::row_of(id & 0x0f)] = true;
        }
    }
    for (int half = 0; half < 2; half++)
        for (int row = 0; row < 9; row++) {
            // The first half's first two trits are the top of a 28 bit number, which stops just
            // past 2 x 3^17: they reach 2,0 and never 2,1 or 2,2, the inversion table's last rows.
            bool reachable = !(half == 0 && row >= 7);
            CHECK(seen_inversion[half][row] == reachable, "half %d inversion row %d: seen %d", half, row, seen_inversion[half][row]);
            CHECK(seen_order[half][row], "half %d order row %d never came up", half, row);
        }
}

static void a_damaged_frame_says_how() {
    printf("a damaged frame is refused, and says which check caught it\n");
    Message m = {0x0abcdef, 0x123456789aull, 0xdeadbeefu}, back;
    uint8_t good[secplus2::FRAME], frame[secplus2::FRAME];
    secplus2::encode(m, good);

    memcpy(frame, good, sizeof(frame));
    frame[1] = 0x00;
    CHECK(secplus2::decode(frame, back) == secplus2::BAD_HEADER, "a wrong header was read");

    memcpy(frame, good, sizeof(frame));
    frame[3] |= 0xc0;
    CHECK(secplus2::decode(frame, back) == secplus2::BAD_PAIR, "an identifier with a 11 pair was read");

    // Any one flipped bit after an identifier lands in one stream of one triplet. A third of them
    // are the rolling stream's, where the repeat or a 11 pair catches most; the rest change the
    // fixed code or the data and nothing in the format can know. So: never the same message.
    int caught = 0, changed = 0;
    for (int bit = 10; bit < 64; bit++) {
        memcpy(frame, good, sizeof(frame));
        frame[3 + bit / 8] ^= (uint8_t)(1u << (7 - bit % 8));
        secplus2::Result r = secplus2::decode(frame, back);
        if (r != secplus2::OK) caught++;
        else if (back.rolling != m.rolling || back.fixed != m.fixed || back.data != m.data) changed++;
        else CHECK(false, "flipping bit %d of the first half changed nothing", bit);
    }
    CHECK(caught >= 8, "only %d of 54 flipped bits were caught; the repeat alone is 8", caught);
    printf("  (of 54 flipped bits: %d refused, %d read as another message)\n", caught, changed);

    // Eighteen trits can spell more than 28 bits can hold. All twos is the largest.
    secplus2::detail::Half h;
    h.id = 0xaa;
    h.stream[secplus2::detail::ROLL] = (0x2aau << 8) | h.id;
    h.stream[secplus2::detail::FIRST] = h.stream[secplus2::detail::SECOND] = 0;
    memcpy(frame, secplus2::HEADER, 3);
    secplus2::detail::pack(h, frame + 3);
    secplus2::detail::pack(h, frame + 3 + secplus2::HALF);
    CHECK(secplus2::decode(frame, back) == secplus2::BAD_ROLLING, "a rolling code past 28 bits was read");
}

static void frames_are_found_in_a_stream() {
    printf("frames are picked out of whatever else is on the wire\n");
    Message a = {100, 0x1122334455ull, 0x01020304u}, b = {101, 0x1122334455ull, 0x05060708u};
    uint8_t stream[80];
    size_t n = 0;
    const uint8_t noise[] = {0xff, 0x00, 0x55, 0x55, 0x01, 0x07, 0x00};
    memcpy(stream + n, noise, sizeof(noise)); n += sizeof(noise);
    secplus2::encode(a, stream + n); n += secplus2::FRAME;
    stream[n++] = 0x00;  // the break before the next frame, as a UART may hand it over
    secplus2::encode(b, stream + n); n += secplus2::FRAME;

    secplus2::Framer framer;
    Message got[4];
    int found = 0;
    for (size_t i = 0; i < n; i++)
        if (framer.feed(stream[i]) && found < 4) {
            secplus2::Result r = secplus2::decode(framer.frame, got[found]);
            CHECK(r == secplus2::OK, "frame %d: %s", found, secplus2::word(r));
            found++;
        }
    CHECK(found == 2, "found %d frames, want 2", found);
    CHECK(got[0].rolling == 100 && got[0].data == a.data, "the first frame is not the first sent");
    CHECK(got[1].rolling == 101 && got[1].data == b.data, "the second frame is not the second sent");
}

int main() {
    the_tables_are_the_figures();
    a_frame_worked_by_hand();
    reading_undoes_writing();
    a_damaged_frame_says_how();
    frames_are_found_in_a_stream();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
