// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/heard.h on the Mac: an opener's four words for its door, and everything that is not one.
//
//     c++ -std=c++17 -O1 -o /tmp/heard test_heard_native.cpp && /tmp/heard
//
// The data here is what one door sent; the numbers of who sent it are made up, since the real ones
// are a house's own. The one that matters is the second: the wall button's light message ends in
// the digit that means shut.
#include "main/heard.h"
#include "main/said.h"

#include <stdio.h>
#include <string>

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

using contact::State;

static bool is(uint32_t data, State want) {
    State got = contact::FAULT;
    return heard::door({1, 0x1234567890ull, data}, got) && got == want;
}

static bool nothing(uint32_t data) {
    State got = contact::FAULT;
    return !heard::door({1, 0x1234567890ull, data}, got) && got == contact::FAULT;
}

static void the_four_words() {
    printf("the opener's four words, with the bits around them as they were heard to vary\n");
    for (uint32_t d : {0x60428181u, 0x20468181u, 0x604681c1u, 0x606081a1u}) CHECK(is(d, contact::OPEN), "%08x is not open", d);
    for (uint32_t d : {0x604281b2u, 0x606081b2u, 0x60408192u}) CHECK(is(d, contact::CLOSED), "%08x is not shut", d);
    for (uint32_t d : {0x604281d4u, 0x605281c4u}) CHECK(is(d, contact::OPENING), "%08x is not opening", d);
    CHECK(is(0x604281c5u, contact::CLOSING), "closing");
}

static void the_wall_button_is_not_the_door() {
    printf("nothing the wall button says moves the door on the panel\n");
    CHECK(nothing(0x00008192u), "the light button was read as a door that is shut");
    CHECK(nothing(0x01018082u) && nothing(0x00018092u), "the door button was read as a door's state");
    CHECK(nothing(0x000084e0u), "the opener's other message was read as a door's state");
    CHECK(nothing(0x0900a131u), "a message at power-up was read as a door's state");
}

static void an_unknown_digit_is_not_a_state() {
    printf("a last digit that is not one of the four leaves the door as it was\n");
    for (uint32_t digit : {0u, 3u, 6u, 7u, 8u, 9u, 0xau, 0xfu}) CHECK(nothing(0x60428180u | digit), "digit %x was read", digit);
}

static void any_word_of_the_openers_answers_a_press() {
    printf("an opener's word about its door answers a press, even one the four do not cover; the wall button's never does\n");
    for (uint32_t d : {0x604281b2u, 0x604281d4u, 0x60428183u, 0x20468187u}) CHECK(heard::opener({1, 2, d}), "%08x", d);
    for (uint32_t d : {0x00008192u, 0x01018082u, 0x00018092u, 0x000084e0u}) CHECK(!heard::opener({1, 2, d}), "%08x", d);
}

static void it_reaches_the_house_in_the_houses_words() {
    printf("what was heard is said to the house as a door's state, and a silent wire as not known\n");
    State s = contact::STARTING;
    CHECK(std::string(said::state(s)) == "None", "nothing heard yet is said as %s", said::state(s));
    heard::door({1, 2, 0x604281b2u}, s);
    CHECK(std::string(said::state(s)) == "closed", "shut is said as %s", said::state(s));
    heard::door({1, 2, 0x604281d4u}, s);
    CHECK(std::string(said::state(s)) == "opening", "opening is said as %s", said::state(s));
    heard::door({1, 2, 0x00008192u}, s);
    CHECK(std::string(said::state(s)) == "opening", "a light press changed the door to %s", said::state(s));
}

int main() {
    the_four_words();
    the_wall_button_is_not_the_door();
    an_unknown_digit_is_not_a_state();
    any_word_of_the_openers_answers_a_press();
    it_reaches_the_house_in_the_houses_words();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
