// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/trial.h on the Mac.
//
//     c++ -std=c++17 -O1 -o /tmp/trial test_trial_native.cpp && /tmp/trial
//
// This exists because an SP803E keeps a bootloader we did not build, and a new image that cannot tell
// which kind it has either never proves itself or proves itself twice.
#include "main/trial.h"

#include <stdio.h>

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

static const uint32_t VALID = 0x2;

int main() {
    using trial::Kind;
    CHECK(trial::of(trial::PENDING_VERIFY, true, false) == Kind::bootloader, "a pending image is the bootloader's trial");
    CHECK(trial::of(trial::PENDING_VERIFY, false, false) == Kind::bootloader, "even if nvs forgot what was tried");
    CHECK(trial::of(trial::NEW, true, false) == Kind::ours, "still new after a restart into it: a bootloader that takes nothing back");
    CHECK(trial::of(trial::NEW, false, false) == Kind::none, "new but not what we restarted into is not a trial");
    CHECK(trial::of(VALID, true, false) == Kind::none, "an image already confirmed is not on trial");
    CHECK(trial::of(trial::UNDEFINED, false, true) == Kind::first, "the mover's first image is on trial with the mover to go back to");
    CHECK(trial::of(trial::UNDEFINED, false, false) == Kind::none, "undefined with no mover behind it is a plain image");
    CHECK(trial::of(VALID, false, true) == Kind::none, "the first image, once it has proved itself, is not on trial again");
    CHECK(trial::of(trial::NEW, true, true) == Kind::ours, "an update over the first image is an ordinary trial");
    CHECK(!trial::give_up(1) && !trial::give_up(2), "one power cut during a trial is not a failure");
    CHECK(trial::give_up(trial::BOOTS), "a crash loop is given up on");
    CHECK(trial::give_up(255), "and stays given up on");
    CHECK(trial::UNDEFINED == 0xFFFFFFFFu, "undefined is the erased word, as ESP-IDF has it");
    printf(failures ? "%d failed\n" : "ok\n", failures);
    return failures ? 1 : 0;
}
