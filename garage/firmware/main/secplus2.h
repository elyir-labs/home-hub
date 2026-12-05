// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What a garage door opener and its wall button say to each other, read and written.
//
// A LiftMaster or Chamberlain opener with a yellow learn button talks to its wall button over the
// two bell wires in the maker's "Security+ 2.0". Every message carries a counter that goes up by
// one (the rolling code), a number that says who is speaking (the fixed code) and 32 bits of what
// is being said (the data), scrambled together so that no two messages look alike.
//
// WHERE THIS COMES FROM, AND WHERE IT DOES NOT. It is written from one public document, the
// maker's own US patent application 2011/0317835 A1, and from nobody's code. The paragraph and
// figure each rule comes from is beside it. Other implementations exist under the GPL; none was
// read for this, so that this file is ours to license.
//
// THE PATENT DOES NOT SETTLE EVERYTHING, AND ONE DOOR HAS NOW BEEN HEARD (2 December 2026, a wall
// button and its opener, 35 frames). What the door confirmed as the patent draws it: the header,
// the trit-to-bits map, the two halves, the pad bits, the triplets, and where each half repeats its
// first byte. What the door does differently: BOTH LOOKUP TABLES. The patent calls its own an
// example (paragraph 70), and the ones below are worked out from the capture instead: every half
// has exactly one stream that ends in its first byte and has no 11 pair, which gives the rolling
// stream's place and whether it was flipped, and the speaker's own number, the same in every frame
// it sends, gives the rest. All nine rows of each table came up.
//
// THE ROLLING CODE IS A COUNTER, as paragraph 53 says: 28 bits, mirrored, then written as 18 trits.
// What the patent does not say is which trit goes where, and that was found from the door (2
// December 2026): twenty presses of one button in a row, one digit that is almost never 2 (the
// top digit of a 28 bit number) and alternates press by press (the counter's lowest bit, mirrored),
// then the one order of the other seventeen that makes every step +1. Checked against every frame
// heard: the wall button's counter and the opener's each only go up. SIGNIFICANCE below.
//
// STILL NOT KNOWN: which bits of the other two streams are the speaker's number and which are what
// it says. The patent's split (ten and eight) is kept, and bits of its "fixed" part were heard to
// change. Reading and writing agree whatever the split is, so a frame is still written exactly.
//
// Free of ESP-IDF, so test_secplus2_native.cpp holds it on the Mac.
#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace secplus2 {

// FIG. 11: after a break (the line held at 0 for 13 bits, which a UART hears as a framing error),
// a sync byte for the receiver's clock, a byte naming the lookup table (high nibble, 0) and the
// kind of payload (low nibble, 1: it carries data), and an info byte. Then two halves of 8 bytes.
constexpr uint8_t HEADER[3] = {0x55, 0x01, 0x00};
constexpr size_t HALF = 8;
constexpr size_t FRAME = sizeof(HEADER) + 2 * HALF;

constexpr uint32_t ROLLING_MAX = (1u << 28) - 1;
constexpr uint64_t FIXED_MAX = (1ull << 40) - 1;

struct Message {
    uint32_t rolling;  // 18 trits, as a number
    uint64_t fixed;    // 40 bits
    uint32_t data;     // 32 bits
};

enum Result : uint8_t {
    OK = 0,
    BAD_HEADER,   // not 55 01 00
    BAD_PAIR,     // a bit pair of the rolling code is 11, which no trit maps to (FIG. 6)
    BAD_REPEAT,   // a half's first byte and its copy inside the scrambled part disagree (FIG. 13)
    BAD_ROLLING,  // the trits spell a number past 28 bits, which no counter makes
};

static inline const char *word(Result r) {
    switch (r) {
        case OK: return "ok";
        case BAD_HEADER: return "header is not 55 01 00";
        case BAD_PAIR: return "a rolling code bit pair is 11";
        case BAD_REPEAT: return "a half's first byte does not match its repeat";
        case BAD_ROLLING: return "rolling code does not fit 28 bits";
    }
    return "?";
}

namespace detail {

// The three streams a triplet is cut from: the rolling code's, and the two that carry the
// speaker's number and what it says. Which of those two the patent would call the first is not
// something a capture can say; the names are ours and only have to be the same both ways.
enum Stream : uint8_t { ROLL = 0, SECOND = 1, FIRST = 2 };
constexpr int TRIPLETS = 18;
constexpr int PAD_BITS = 2;

// Both tables are the door's, not FIG. 10's (see the top of the file). The index is the indicator's
// two trits read as a base 3 number. ORDER[i][p] is the stream sent at position p.
constexpr uint8_t ORDER[9][3] = {
    {SECOND, ROLL, FIRST}, {ROLL, SECOND, FIRST}, {SECOND, FIRST, ROLL},
    {FIRST, ROLL, SECOND}, {FIRST, SECOND, ROLL}, {ROLL, FIRST, SECOND},
    {FIRST, ROLL, SECOND}, {ROLL, FIRST, SECOND}, {SECOND, FIRST, ROLL},
};
// INVERT[i][p]: whether the bit at position p is sent flipped. By position in the triplet as sent,
// not by stream: the rolling stream was heard flipped or not by where it sat.
constexpr bool INVERT[9][3] = {
    {1, 1, 0}, {0, 1, 0}, {0, 0, 1},
    {1, 1, 1}, {1, 0, 1}, {0, 1, 1},
    {1, 0, 0}, {0, 0, 0}, {1, 0, 1},
};

// FIG. 6: trit 0 is 00, 1 is 01, 2 is 10. Returns -1 for 11.
static inline int trit_of(unsigned pair) { return pair == 3 ? -1 : (int)pair; }

// A nibble holding two trits, as the index into the tables above. -1 if either pair is 11.
static inline int row_of(unsigned nibble) {
    int hi = trit_of((nibble >> 2) & 3), lo = trit_of(nibble & 3);
    return hi < 0 || lo < 0 ? -1 : hi * 3 + lo;
}

static inline bool bit_at(const uint8_t *half, int i) { return (half[i / 8] >> (7 - i % 8)) & 1; }
static inline void set_bit(uint8_t *half, int i) { half[i / 8] |= (uint8_t)(1u << (7 - i % 8)); }

// One half as FIG. 13 lays it out: the recovery identifier byte (roll group E or G, four trits as
// four bit pairs) sent as it is, then 2 pad bits, then 18 triplets. The streams are 18 bits each:
// ten of their first group, then eight of their second.
struct Half {
    uint8_t id;
    uint32_t stream[3];
};

static inline void pack(const Half &h, uint8_t *out) {
    memset(out, 0, HALF);
    out[0] = h.id;
    // The identifier's first four bits choose the order, its last four the inversion (paragraph 63,
    // and the door agrees).
    const uint8_t *order = ORDER[row_of(h.id >> 4)];
    const bool *invert = INVERT[row_of(h.id & 0x0f)];
    for (int t = 0; t < TRIPLETS; t++)
        for (int p = 0; p < 3; p++) {
            bool bit = (h.stream[order[p]] >> (TRIPLETS - 1 - t)) & 1;
            if (bit != invert[p]) set_bit(out, 8 + PAD_BITS + 3 * t + p);
        }
}

static inline Result unpack(const uint8_t *in, Half &h) {
    h.id = in[0];
    h.stream[0] = h.stream[1] = h.stream[2] = 0;
    int order_row = row_of(h.id >> 4), inv_row = row_of(h.id & 0x0f);
    if (inv_row < 0 || order_row < 0) return BAD_PAIR;
    const bool *invert = INVERT[inv_row];
    const uint8_t *order = ORDER[order_row];
    for (int t = 0; t < TRIPLETS; t++)
        for (int p = 0; p < 3; p++) {
            bool bit = bit_at(in, 8 + PAD_BITS + 3 * t + p) != invert[p];
            if (bit) h.stream[order[p]] |= 1u << (TRIPLETS - 1 - t);
        }
    if ((h.stream[ROLL] & 0xff) != h.id) return BAD_REPEAT;
    for (int pair = 0; pair < 5; pair++)
        if (trit_of((h.stream[ROLL] >> (8 + 2 * pair)) & 3) < 0) return BAD_PAIR;
    return OK;
}

// Trits as bit pairs, most significant first.
// Where each trit of the counter sits in the frame, most significant first. A frame's trits are
// numbered as they are carried: the first half's identifier (0-3), its rolling stream's top five
// (4-8), then the same for the second half (9-12, 13-17).
constexpr uint8_t SIGNIFICANCE[18] = {17, 8, 13, 14, 15, 16, 4, 5, 6, 7, 9, 10, 11, 12, 0, 1, 2, 3};

static inline uint32_t mirror28(uint32_t v) {
    uint32_t out = 0;
    for (int i = 0; i < 28; i++)
        if (v & (1u << i)) out |= 1u << (27 - i);
    return out;
}

static inline uint32_t pairs_of(const uint8_t *trits, int n) {
    uint32_t out = 0;
    for (int i = 0; i < n; i++) out = (out << 2) | trits[i];
    return out;
}

}  // namespace detail

// UNCONFIRMED: FIG. 7 cuts the fixed code into A, B, C and D of ten bits and FIG. 12 cuts the data
// into I, J, K and L of eight, and neither says which end comes first. Read here: the most
// significant bit is the first, and the groups follow in their letters' order.
static inline void encode(const Message &m, uint8_t *frame) {
    using namespace detail;
    uint8_t trits[18];
    uint32_t spelled = mirror28(m.rolling & ROLLING_MAX);
    for (int n = 17; n >= 0; n--) {
        trits[SIGNIFICANCE[n]] = (uint8_t)(spelled % 3);
        spelled /= 3;
    }
    uint64_t fixed = m.fixed & FIXED_MAX;
    uint32_t a = (uint32_t)(fixed >> 30) & 0x3ff, b = (uint32_t)(fixed >> 20) & 0x3ff;
    uint32_t c = (uint32_t)(fixed >> 10) & 0x3ff, d = (uint32_t)fixed & 0x3ff;
    uint32_t i = m.data >> 24, j = (m.data >> 16) & 0xff, k = (m.data >> 8) & 0xff, l = m.data & 0xff;

    Half first, second;
    first.id = (uint8_t)pairs_of(trits, 4);
    first.stream[ROLL] = (pairs_of(trits + 4, 5) << 8) | first.id;
    first.stream[FIRST] = (a << 8) | i;
    first.stream[SECOND] = (b << 8) | j;
    second.id = (uint8_t)pairs_of(trits + 9, 4);
    second.stream[ROLL] = (pairs_of(trits + 13, 5) << 8) | second.id;
    second.stream[FIRST] = (c << 8) | k;
    second.stream[SECOND] = (d << 8) | l;

    memcpy(frame, HEADER, sizeof(HEADER));
    pack(first, frame + sizeof(HEADER));
    pack(second, frame + sizeof(HEADER) + HALF);
}

static inline Result decode(const uint8_t *frame, Message &m) {
    using namespace detail;
    if (memcmp(frame, HEADER, sizeof(HEADER)) != 0) return BAD_HEADER;
    Half first, second;
    Result r = unpack(frame + sizeof(HEADER), first);
    if (r != OK) return r;
    r = unpack(frame + sizeof(HEADER) + HALF, second);
    if (r != OK) return r;

    // The 18 trits as they are carried, then read in the order of their significance.
    uint64_t pairs = ((uint64_t)first.id << 28) | ((uint64_t)(first.stream[ROLL] >> 8) << 18) |
                     ((uint64_t)second.id << 10) | (second.stream[ROLL] >> 8);
    uint64_t spelled = 0;
    for (int n = 0; n < 18; n++) spelled = spelled * 3 + ((pairs >> (2 * (17 - SIGNIFICANCE[n]))) & 3);
    if (spelled > ROLLING_MAX) return BAD_ROLLING;
    m.rolling = mirror28((uint32_t)spelled);
    m.fixed = ((uint64_t)(first.stream[FIRST] >> 8) << 30) | ((uint64_t)(first.stream[SECOND] >> 8) << 20) |
              ((uint64_t)(second.stream[FIRST] >> 8) << 10) | (second.stream[SECOND] >> 8);
    m.data = ((first.stream[FIRST] & 0xff) << 24) | ((first.stream[SECOND] & 0xff) << 16) |
             ((second.stream[FIRST] & 0xff) << 8) | (second.stream[SECOND] & 0xff);
    return OK;
}

// Bytes off the wire in, whole frames out. It looks for the header and takes the 16 bytes after
// it, so the break before a frame (a zero byte, or nothing, depending on the UART) and anything
// else on the line are passed over. A frame is not judged here: decode() does that.
struct Framer {
    uint8_t frame[FRAME];
    size_t have = 0;

    // True when `frame` has just been filled.
    bool feed(uint8_t byte) {
        if (have < sizeof(HEADER)) {
            if (byte == HEADER[have]) {
                frame[have++] = byte;
            } else {
                have = byte == HEADER[0] ? 1 : 0;
                frame[0] = HEADER[0];
            }
            return false;
        }
        frame[have++] = byte;
        if (have < FRAME) return false;
        have = 0;
        return true;
    }
};

}  // namespace secplus2
