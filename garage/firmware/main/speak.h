// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What a wall button of ours says to a LiftMaster opener: who it is, its own counter, and the three
// things one door's wall button was heard to say (README.md, "What one door was heard to say").
//
// IT IS ITS OWN WALL BUTTON, NEVER A COPY OF THE HOUSE'S. Speaking with the house's wall button's
// number would mean running its counter ahead of the real one, and the opener would then turn the
// real button away. So the board has a number of its own, made from its chip, and the opener has to
// learn it the way it learns any new wall button.
//
// TWO BITS OF WHAT THE CODEC CALLS THE FIXED CODE ARE PART OF WHAT IS SAID, not of who says it:
// bits 23 and 22 were heard as 0, 2 and 3 from one speaker, with the rest of its number unchanged.
// So a speaker's own number has them clear, and each thing it says sets them.
//
// What each says, as heard from one wall button (2 December 2026):
//   DOOR    two messages on one count: 01018082, then 00018092. Press and let go, it seems.
//   LIGHT   one message: 00008192.
//   LEARN   one message, sent twice by that button while its opener was learning it: 00009280.
// UNCONFIRMED that an opener takes any of these from a number it has not learned, or that LEARN is
// how it learns one. That is what the bench is for.
//
// The counter only goes forward and is never reused: it is kept by the caller (speak.cpp keeps it
// in flash), and every message here takes the next one.
//
// Free of ESP-IDF, so test_speak_native.cpp holds it on the Mac.
#pragma once

#include <stdint.h>

#include "secplus2.h"

namespace speak {

constexpr uint64_t WHAT_BITS = 3ull << 22;

enum Say : uint8_t { DOOR, LIGHT, LEARN };

// A number of its own from the chip's six bytes, never zero, with the two bits that say what is said
// left clear. A wall unit for two doors is a wall button to each opener, with a number for each:
// the first door's is the one a bench board had, so an opener that learned it keeps it.
static inline uint64_t own_number(const uint8_t mac[6], int door = 0) {
    uint64_t h = 1469598103934665603ull;   // FNV-1a: the same chip always makes the same number
    for (int i = 0; i < 6; i++) h = (h ^ mac[i]) * 1099511628211ull;
    if (door) h = (h ^ (uint8_t)door) * 1099511628211ull;
    uint64_t n = (h ^ (h >> 40)) & secplus2::FIXED_MAX & ~WHAT_BITS;
    return n ? n : 1;
}

struct Message {
    uint64_t fixed;
    uint32_t data;
    bool next_count;   // this message takes the next count; false shares the one before
};

// Up to two messages for one thing said. Returns how many.
static inline int messages(Say say, uint64_t who, Message out[2]) {
    who &= ~WHAT_BITS;
    switch (say) {
        case DOOR:
            out[0] = {who | (2ull << 22), 0x01018082u, true};
            out[1] = {who | (2ull << 22), 0x00018092u, false};
            return 2;
        case LIGHT: out[0] = {who | (2ull << 22), 0x00008192u, true}; return 1;
        case LEARN: out[0] = {who | (3ull << 22), 0x00009280u, true}; return 1;
    }
    return 0;
}

static inline const char *word(Say s) { return s == DOOR ? "the door button" : s == LIGHT ? "the light button" : "learn me"; }

}  // namespace speak
