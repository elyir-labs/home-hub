// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/keys.h on the Mac: a door key is found in the dark, answers a press, and says when nobody did.
//
//     c++ -std=c++17 -O1 -o /tmp/keys test_keys_native.cpp && /tmp/keys
#include "main/keys.h"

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

static void found_in_the_dark() {
    printf("at rest a key is low and warm, or dark when the house said so\n");
    keys::Door d;
    CHECK(d.shown(true, 1000) == keys::FIND, "find");
    CHECK(d.shown(false, 1000) == keys::DARK, "dark");
    CHECK(d.may_press(0), "the first press is taken at once");
}

static void a_press_answered() {
    printf("a press is bright for a moment, then the light to find it by, when the opener answers\n");
    keys::Door d;
    d.sent(10000, true);
    CHECK(d.shown(true, 10100) == keys::SENT, "sent");
    d.answered();
    CHECK(d.shown(true, 10800) == keys::FIND, "back to find");
    CHECK(d.shown(true, 14000) == keys::FIND, "not lost: it was answered");
}

static void a_press_unanswered() {
    printf("a door press nobody answers is red, for a while, then the key rests again\n");
    keys::Door d;
    d.sent(10000, true);
    CHECK(d.shown(true, 12999) != keys::LOST, "not yet");
    CHECK(d.shown(true, 13000) == keys::LOST, "lost at three seconds");
    CHECK(d.shown(true, 17999) == keys::LOST, "still");
    CHECK(d.shown(true, 18000) == keys::FIND, "rests after five");
    CHECK(d.shown(false, 19000) == keys::DARK, "and the house's switch still holds");
}

static void the_light_is_not_judged() {
    printf("a light press is never called lost: its answer is not known on the wire\n");
    keys::Door d;
    d.sent(0, false);
    CHECK(d.shown(true, 100) == keys::SENT, "sent");
    CHECK(d.shown(true, 10000) == keys::FIND, "never lost");
}

static void could_not_say_it() {
    printf("a press that could not go out at all is red at once\n");
    keys::Door d;
    d.failed(500);
    CHECK(d.shown(true, 500) == keys::LOST, "lost");
}

static void not_twice_at_once() {
    printf("a key is not taken again within its rest, so a bounce is not a second press\n");
    keys::Door d;
    d.sent(1000, true);
    CHECK(!d.may_press(1300), "a bounce");
    CHECK(d.may_press(1700), "a real second press");
}

static void colors() {
    printf("setup speaks over the light to find it by, a press over setup, the hold over all\n");
    const light::Config cfg;
    const light::Rgb find = light::color(light::FIND, 0, cfg), red = light::color(light::HOLD, 0, cfg);
    CHECK(keys::color(keys::FIND, light::FIND, 0) == find, "find");
    CHECK(keys::color(keys::FIND, light::DARK, 0) == (light::Rgb{0, 0, 0}), "the house turned it off");
    CHECK(keys::color(keys::FIND, light::GOOD, 0) == light::color(light::GOOD, 0, cfg), "setup's green");
    CHECK(keys::color(keys::LOST, light::GOOD, 0) == red, "a lost press over setup");
    const light::Rgb sent = keys::color(keys::SENT, light::NEW, 0);
    CHECK(sent != light::color(light::NEW, 0, cfg) && sent.r > find.r, "a sent press over setup, and brighter");
    CHECK(keys::color(keys::SENT, light::HOLD, 0) == red, "the hold over a press");
    CHECK(keys::lock_color(false) == (light::Rgb{0, 0, 0}), "unlocked is dark");
    const light::Rgb lk = keys::lock_color(true);
    CHECK(lk.r > 0 && lk.g > 0 && lk.b == 0, "locked is amber, an emitter's");
}

int main() {
    found_in_the_dark();
    a_press_answered();
    a_press_unanswered();
    the_light_is_not_judged();
    could_not_say_it();
    not_twice_at_once();
    colors();
    if (failures) {
        printf("%d failed\n", failures);
        return 1;
    }
    printf("all passed\n");
    return 0;
}
