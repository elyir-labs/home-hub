// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/proof.h on the Mac: what the board must have seen before it may be told a door closes.
//
//     c++ -std=c++17 -O1 -o /tmp/proof test_proof_native.cpp && /tmp/proof
//
// The door's states are fed by hand, in the order contact.h produces them.
#include "main/proof.h"

#include <initializer_list>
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

using namespace contact;

static void feed(proof::Seen &seen, std::initializer_list<State> states, bool pressing = false) {
    for (State s : states)
        for (int n = 0; n < 3; n++) seen.feed(s, pressing);
}

static void a_whole_setup() {
    printf("shut, open, shut again, then turned back while closing: the door may be told it closes\n");
    proof::Seen seen;
    feed(seen, {STARTING, CLOSED});
    CHECK(seen.shut && !seen.open && !seen.again && !seen.may_close(), "after shut");
    feed(seen, {OPENING, OPEN});
    CHECK(seen.shut && seen.open && !seen.again, "after open");
    feed(seen, {CLOSING, CLOSED});
    CHECK(seen.again && !seen.stopped && !seen.may_close(), "after shut again");
    feed(seen, {OPENING, OPEN, CLOSING, OPEN});
    CHECK(seen.stopped && seen.may_close(), "after turning back");
}

static void it_can_start_from_open() {
    printf("a door found open is watched the other way round\n");
    proof::Seen seen;
    feed(seen, {OPEN, CLOSING, CLOSED});
    CHECK(seen.open && seen.shut && !seen.again, "one way is not there and back");
    feed(seen, {OPENING, OPEN});
    CHECK(seen.again, "open, shut, open is there and back");
}

static void a_close_that_finishes_proves_nothing() {
    printf("a door that closes all the way has not been seen to stop\n");
    proof::Seen seen;
    feed(seen, {CLOSED, OPENING, OPEN, CLOSING, CLOSED, OPENING, OPEN, CLOSING, CLOSED, OPENING, OPEN});
    CHECK(seen.again && !seen.stopped && !seen.may_close(), "stopped %d", seen.stopped);
}

static void the_boards_own_press_spoils_the_run() {
    printf("turned back by the board's own press is not turned back by its safety sensors\n");
    proof::Seen seen;
    feed(seen, {CLOSED, OPENING, OPEN, CLOSING, CLOSED, OPENING, OPEN});
    feed(seen, {CLOSING});
    feed(seen, {CLOSING}, true);   // the board presses stop
    feed(seen, {STOPPED, OPENING, OPEN});
    CHECK(!seen.stopped, "the board's own stop counted");

    // The press that starts a close is made at the open switch, and does not spoil the close it starts.
    feed(seen, {OPEN}, true);
    feed(seen, {CLOSING, OPEN});
    CHECK(seen.stopped, "a close the board started, turned back by the door, did not count");
}

static void a_door_lost_sight_of_proves_nothing() {
    printf("a door that stops part way and is found open later was not seen to turn back\n");
    proof::Seen seen;
    feed(seen, {CLOSED, OPENING, OPEN, CLOSING, CLOSED, OPENING, OPEN});
    feed(seen, {CLOSING, LOST, OPEN});
    CHECK(!seen.stopped, "counted through lost");
    feed(seen, {CLOSING, FAULT, OPEN});
    CHECK(!seen.stopped, "counted through a fault");
    feed(seen, {OPENING, OPEN});
    CHECK(!seen.stopped, "an opening counted as turning back");
}

static void every_tick_is_needed() {
    printf("the door may not be told it closes with any one tick missing\n");
    proof::Seen seen;
    feed(seen, {OPEN, CLOSING, OPEN});
    CHECK(seen.stopped && !seen.shut && !seen.may_close(), "turned back, never seen shut");
    feed(seen, {CLOSING, CLOSED});
    CHECK(seen.shut && !seen.again && !seen.may_close(), "never seen there and back");
    feed(seen, {OPENING, OPEN});
    CHECK(seen.may_close(), "all four");
    seen.forget();
    CHECK(!seen.shut && !seen.open && !seen.again && !seen.stopped && !seen.may_close(), "forgetting kept something");
}

int main() {
    a_whole_setup();
    it_can_start_from_open();
    a_close_that_finishes_proves_nothing();
    the_boards_own_press_spoils_the_run();
    a_door_lost_sight_of_proves_nothing();
    every_tick_is_needed();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
