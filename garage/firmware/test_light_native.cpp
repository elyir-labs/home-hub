// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/light.h on the Mac: what the board's one light says, and that trouble is never hidden.
//
//     c++ -std=c++17 -O1 -o /tmp/light test_light_native.cpp && /tmp/light
#include "main/light.h"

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

using namespace light;
static const uint32_t MIN = 60000;

static void a_board_being_set_up() {
    printf("new is white, joining is amber, then green for a minute and a light to find it by\n");
    Lamp l;
    CHECK(l.what(false, false, false, 0) == NEW, "a board in no house");
    CHECK(l.what(true, false, false, 1000) == JOINING, "let in, not at the hub yet");
    CHECK(l.what(true, false, false, 9 * MIN) == JOINING, "a board that has never reached the hub is still joining, not in trouble");
    CHECK(l.what(true, true, false, 10 * MIN) == GOOD, "arrived");
    CHECK(l.what(true, true, false, 10 * MIN + 59000) == GOOD, "the minute is not up");
    CHECK(l.what(true, true, false, 11 * MIN) == FIND, "after the minute: %s", word(l.what(true, true, false, 11 * MIN)));
}

static void the_house_can_turn_the_light_off() {
    printf("with the light to find it by turned off, working is dark and nothing else changes\n");
    Lamp l;
    l.find = false;
    CHECK(l.what(false, false, false, 0) == NEW && l.what(true, false, false, 1) == JOINING, "setting up is still said");
    CHECK(l.what(true, true, false, 2) == GOOD, "green is still said");
    CHECK(l.what(true, true, false, 2 * MIN) == DARK, "working is not dark");
    l.what(true, false, false, 3 * MIN);
    CHECK(l.what(true, false, false, 9 * MIN) == TROUBLE, "trouble was turned off with it");
    CHECK(l.what(true, false, true, 9 * MIN) == HOLD, "the hold was turned off with it");
}

static void trouble_always_wins() {
    printf("five minutes without the hub is amber, over the light to find it by; a blip is nothing\n");
    Lamp l;
    l.what(true, true, false, 0);
    CHECK(l.what(true, true, false, 2 * MIN) == FIND, "settled");
    CHECK(l.what(true, false, false, 2 * MIN + 1000) == FIND, "a second without the hub changed the light");
    CHECK(l.what(true, false, false, 6 * MIN + 59000) == FIND, "not five minutes yet");
    CHECK(l.what(true, false, false, 7 * MIN + 1000) == TROUBLE, "five minutes");
    CHECK(l.what(true, false, false, 600 * MIN) == TROUBLE, "it stopped saying so");
    CHECK(l.what(true, true, false, 601 * MIN) == GOOD, "back: green again");
    CHECK(l.what(true, true, false, 603 * MIN) == FIND, "and settled again");
}

static void a_press_asks_how_it_is() {
    printf("a press lights it for a minute, whatever the house's switch says\n");
    Lamp l;
    l.find = false;
    l.what(true, true, false, 0);
    CHECK(l.what(true, true, false, 5 * MIN) == DARK, "dark");
    l.press(5 * MIN);
    CHECK(l.what(true, true, false, 5 * MIN + 1) == GOOD && l.what(true, true, false, 5 * MIN + 59000) == GOOD, "a press on a working board is green");
    CHECK(l.what(true, true, false, 6 * MIN + 1) == DARK, "and dark again after the minute");
    l.what(true, false, false, 7 * MIN);
    l.press(8 * MIN);
    CHECK(l.what(true, false, false, 8 * MIN + 1) == JOINING, "a press on a board that has lost the hub must not be green");
}

static void the_hold_is_red_over_everything() {
    printf("held is red, whatever else is true\n");
    Lamp l;
    CHECK(l.what(false, false, true, 0) == HOLD && l.what(true, true, true, 1) == HOLD && l.what(true, false, true, 99 * MIN) == HOLD, "hold");
}

static void the_colors_are_an_emitters() {
    printf("each color keeps the channels it does not need at or near zero, and steady ones stay steady\n");
    for (uint32_t t = 0; t < 10000; t += 7) {
        Rgb g = color(GOOD, t), f = color(FIND, t), h = color(HOLD, t), a = color(TROUBLE, t), j = color(JOINING, t), n = color(NEW, t);
        CHECK(g == color(GOOD, 0) && f == color(FIND, 0) && h == color(HOLD, 0), "a steady color moved at %u", t);
        CHECK(g.r == 0 && g.g > g.b * 2, "green is %u,%u,%u", g.r, g.g, g.b);
        CHECK(h.b == 0 && h.g * 10 < h.r, "red is %u,%u,%u", h.r, h.g, h.b);
        CHECK(a.b == 0 && j.b == 0 && f.b <= 1, "amber or warm has blue in it");
        CHECK(n.r == n.g && n.g == n.b && n.r > 0, "the breath is not white, or goes out: %u,%u,%u", n.r, n.g, n.b);
    }
    Rgb d = color(DARK, 5);
    CHECK(d.r == 0 && d.g == 0 && d.b == 0, "dark is lit");
    CHECK(color(FIND, 0).r * 4 < color(GOOD, 0).g, "the light to find it by is as bright as green");
    int changes = 0;
    Rgb last = color(NEW, 0);
    for (uint32_t t = 1; t < 4000; t++) { Rgb c = color(NEW, t); if (c != last) { changes++; last = c; } }
    CHECK(changes <= 32, "the breath changes %d times in a breath: it is written each time", changes);
}

int main() {
    a_board_being_set_up();
    the_house_can_turn_the_light_off();
    trouble_always_wins();
    a_press_asks_how_it_is();
    the_hold_is_red_over_everything();
    the_colors_are_an_emitters();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
