// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/speak.h on the Mac: a wall button of ours has its own number, and says what one was heard to say.
//
//     c++ -std=c++17 -O1 -o /tmp/speak test_speak_native.cpp && /tmp/speak
#include "main/speak.h"

#include <stdio.h>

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

static void its_own_number() {
    printf("its number is its own, the same every time, and says nothing by itself\n");
    const uint8_t a[6] = {0x94, 0xa9, 0x90, 0x2e, 0x42, 0x58}, b[6] = {0x94, 0xa9, 0x90, 0x2e, 0x42, 0x59};
    const uint64_t na = speak::own_number(a), nb = speak::own_number(b);
    CHECK(na == speak::own_number(a), "not the same twice");
    CHECK(na != nb, "two chips, one number");
    CHECK((na & speak::WHAT_BITS) == 0 && (na & ~secplus2::FIXED_MAX) == 0 && na != 0, "%010llx", (unsigned long long)na);
    const uint64_t second = speak::own_number(a, 1);
    CHECK(speak::own_number(a, 0) == na, "the first door's number is the bench board's");
    CHECK(second != na && second == speak::own_number(a, 1), "the second door has a number of its own, every time");
    CHECK((second & speak::WHAT_BITS) == 0 && (second & ~secplus2::FIXED_MAX) == 0 && second != 0, "%010llx", (unsigned long long)second);
}

static void what_it_says() {
    printf("the door is press and let go on one count, the light and learning one message each\n");
    speak::Message m[2];
    const uint64_t who = 0x123456789aull & ~speak::WHAT_BITS;
    CHECK(speak::messages(speak::DOOR, who, m) == 2, "door");
    CHECK(m[0].data == 0x01018082u && m[1].data == 0x00018092u && m[0].next_count && !m[1].next_count, "door's two");
    CHECK((m[0].fixed & speak::WHAT_BITS) == (2ull << 22) && (m[0].fixed & ~speak::WHAT_BITS) == who, "door's number");
    CHECK(speak::messages(speak::LIGHT, who, m) == 1 && m[0].data == 0x00008192u && (m[0].fixed >> 22 & 3) == 2, "light");
    CHECK(speak::messages(speak::LEARN, who, m) == 1 && m[0].data == 0x00009280u && (m[0].fixed >> 22 & 3) == 3, "learn");
    CHECK(speak::messages(speak::LIGHT, who | speak::WHAT_BITS, m) == 1 && (m[0].fixed >> 22 & 3) == 2, "a caller's stray bits got through");
}

static void it_writes_a_frame_the_codec_reads_back() {
    printf("each message is a whole frame, read back as written\n");
    speak::Message m[2];
    speak::messages(speak::DOOR, 0x00aa55aa00ull, m);
    for (int i = 0; i < 2; i++) {
        uint8_t frame[secplus2::FRAME];
        secplus2::encode({41000u, m[i].fixed, m[i].data}, frame);
        secplus2::Message back{};
        CHECK(secplus2::decode(frame, back) == secplus2::OK && back.rolling == 41000u && back.fixed == m[i].fixed && back.data == m[i].data, "message %d", i);
    }
}

int main() {
    its_own_number();
    what_it_says();
    it_writes_a_frame_the_codec_reads_back();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
