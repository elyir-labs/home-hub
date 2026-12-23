// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/contact.h on the Mac: a door whose opener only has a button, against a pretend one.
//
//     c++ -std=c++17 -O1 -o /tmp/contact test_contact_native.cpp && /tmp/contact
//
// The pretend opener behaves as the shop's GDO-6V4 was measured to: a press moves a still door,
// stops a moving one, and the press after a stop goes back the other way. What it cannot stand in
// for is a real door's timing, or a remote pressed at the worst moment; the last test presses a
// remote at random and holds the rules that must survive it.
#include "main/contact.h"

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

static const uint32_t STEP = 10, TRAVEL = 12000;

// Position runs from 0, closed, to TRAVEL, open, one for each millisecond of travel. Each switch
// makes a little before the limit, as contact.h asks of the installation.
struct Opener {
    int32_t at = 0;
    int dir = 0, last = -1;
    bool dead = false;
    int presses = 0;

    void press() {
        presses++;
        if (dead) return;
        if (dir != 0) { last = dir; dir = 0; }
        else if (at <= 0) dir = 1;
        else if (at >= (int32_t)TRAVEL) dir = -1;
        else dir = -last;
    }
    void step() {
        at += dir * (int32_t)STEP;
        if (at <= 0) { at = 0; if (dir < 0) { last = dir; dir = 0; } }
        if (at >= (int32_t)TRAVEL) { at = TRAVEL; if (dir > 0) { last = dir; dir = 0; } }
    }
    bool closed_made() const { return at <= 400; }
    bool open_made() const { return at >= (int32_t)TRAVEL - 400; }
};

// The board and the opener, wired together, with what the rules need remembered about each press.
struct Bench {
    Door door;
    Opener opener;
    uint32_t now = 0xffffe000u;  // close to wrapping, so every scene crosses it
    bool was_contact = false;
    uint32_t rose_at = 0, fell_at = 0, warn_since = 0;
    bool fell = false, was_warn = false;
    bool both = false, unplugged = false;

    void run(uint32_t ms) {
        for (uint32_t t = 0; t < ms; t += STEP) {
            now += STEP;
            opener.step();
            const State before = door.state;
            const bool c = both || (!unplugged && opener.closed_made());
            const bool o = both || (!unplugged && opener.open_made());
            door.tick(c, o, now);
            if (door.contact && !was_contact) {
                CHECK(before != STARTING && before != FAULT && before != LOST, "pressed while %s", word(before));
                if (before == OPEN || before == STOPPED)
                    CHECK(was_warn && now - warn_since >= door.cfg.warn_for, "pressed from %s after %u ms of warning", word(before),
                          was_warn ? now - warn_since : 0);
                if (fell) CHECK(now - fell_at >= door.cfg.press_gap, "pressed %u ms after the last press", now - fell_at);
                rose_at = now;
                opener.press();
            }
            if (!door.contact && was_contact) {
                CHECK(now - rose_at == door.cfg.press_for, "a press lasted %u ms", now - rose_at);
                fell_at = now;
                fell = true;
            }
            was_contact = door.contact;
            heard();
        }
    }
    void heard() {
        if (door.warn && !was_warn) warn_since = now;
        was_warn = door.warn;
    }
    // A stop is pressed from inside ask(), between ticks, so the opener is told here.
    Answer ask(Ask what) {
        const State before = door.state;
        const bool had = door.contact;
        Answer a = door.ask(what, now);
        if (door.contact && !had) {
            CHECK(a == DOING, "the contact closed on an answer of %s", word(a));
            CHECK(before == CLOSED || before == OPENING || before == CLOSING, "pressed at once from %s", word(before));
            if (fell) CHECK(now - fell_at >= door.cfg.press_gap, "pressed %u ms after the last press", now - fell_at);
            rose_at = now;
            was_contact = true;
            opener.press();
        }
        heard();
        return a;
    }
    Bench(bool beam = true, int32_t start = 0) {
        door.cfg.beam = beam;
        opener.at = start;
        run(500);
    }
};

static void a_restart_presses_nothing() {
    printf("a board that starts, wherever the door is, presses nothing by itself\n");
    for (int32_t start : {0, 3000, (int32_t)TRAVEL}) {
        Bench b(true, start);
        b.run(120000);
        CHECK(b.opener.presses == 0, "started at %d and pressed %d times", start, b.opener.presses);
    }
    Door d;
    CHECK(d.ask(ASK_OPEN, 0) == NOT_YET && !d.contact, "an ask before the switches were read was taken");
}

static void it_opens_and_closes() {
    printf("opened with one press; closed after the warning, which lasts until it is shut\n");
    Bench b;
    CHECK(b.door.state == CLOSED, "starts %s", word(b.door.state));
    CHECK(b.ask(ASK_OPEN) == DOING, "open refused");
    CHECK(b.ask(ASK_OPEN) == BUSY || b.door.state == OPENING, "a second open was pressed");
    b.run(2000);
    CHECK(b.door.state == OPENING && !b.door.warn, "after two seconds: %s", word(b.door.state));
    CHECK(b.ask(ASK_OPEN) == ALREADY && b.ask(ASK_CLOSE) == MOVING, "asks while opening");
    b.run(TRAVEL);
    CHECK(b.door.state == OPEN && b.opener.presses == 1, "%s after %d presses", word(b.door.state), b.opener.presses);

    CHECK(b.ask(ASK_CLOSE) == WARNING && b.door.warn, "close did not start the warning");
    CHECK(b.ask(ASK_CLOSE) == ALREADY, "a second close during the warning");
    b.run(b.door.cfg.warn_for - 100);
    CHECK(b.opener.presses == 1 && b.door.warn, "pressed before the warning was over");
    b.run(3000);
    CHECK(b.opener.presses == 2 && b.door.state == CLOSING && b.door.warn, "%s, warn %d", word(b.door.state), b.door.warn);
    b.run(TRAVEL);
    CHECK(b.door.state == CLOSED && !b.door.warn && !b.door.stuck, "%s, warn %d", word(b.door.state), b.door.warn);
    CHECK(b.ask(ASK_CLOSE) == ALREADY && b.opener.presses == 2, "closing a closed door pressed");
}

static void no_beam_no_close() {
    printf("a door with no safety beam is opened and never closed from here\n");
    Bench b(false, TRAVEL);
    CHECK(b.door.state == OPEN, "starts %s", word(b.door.state));
    CHECK(b.ask(ASK_CLOSE) == NO_BEAM && !b.door.warn, "close was taken");
    b.run(10000);
    CHECK(b.opener.presses == 0, "pressed");
}

static void the_warning_is_called_off() {
    printf("during the warning: stop or open calls it off, and so does somebody else's remote\n");
    for (Ask what : {ASK_STOP, ASK_OPEN}) {
        Bench b(true, TRAVEL);
        b.ask(ASK_CLOSE);
        b.run(2000);
        CHECK(b.ask(what) == CANCELED && !b.door.warn, "not called off");
        b.run(10000);
        CHECK(b.opener.presses == 0 && b.door.state == OPEN, "pressed anyway");
    }
    Bench b(true, TRAVEL);
    b.ask(ASK_CLOSE);
    b.run(2000);
    b.opener.press();  // the remote in the car
    b.run(8000);
    CHECK(b.opener.presses == 1 && !b.door.warn, "the board pressed a door already closing (it would have stopped it)");
    b.run(TRAVEL);
    CHECK(b.door.state == CLOSED, "%s", word(b.door.state));
}

static void stop_never_starts_a_door() {
    printf("stop presses a moving door and no other\n");
    Bench b;
    CHECK(b.ask(ASK_STOP) == NOT_MOVING, "stop on a closed door");
    b.ask(ASK_OPEN);
    b.run(5000);
    CHECK(b.ask(ASK_STOP) == DOING && b.door.state == STOPPED, "stop while opening");
    b.run(5000);
    CHECK(b.opener.dir == 0 && b.opener.presses == 2 && b.door.state == STOPPED, "the door did not stop");
    CHECK(b.ask(ASK_STOP) == NOT_MOVING && b.opener.presses == 2, "stop on a stopped door");

    // Its next press closes it, so opening further is refused and closing is warned.
    CHECK(b.ask(ASK_OPEN) == WRONG_WAY, "open on a door whose next press closes it");
    CHECK(b.ask(ASK_CLOSE) == WARNING, "close refused");
    b.run(b.door.cfg.warn_for + 1000);
    CHECK(b.door.state == CLOSING && b.door.warn, "%s", word(b.door.state));
    b.run(3000);
    CHECK(b.ask(ASK_STOP) == DOING, "stop while closing");
    b.run(3000);
    CHECK(b.ask(ASK_CLOSE) == WRONG_WAY, "close on a door whose next press opens it");
    CHECK(b.ask(ASK_OPEN) == WARNING, "a half-way door was opened without a warning");
    b.run(b.door.cfg.warn_for + TRAVEL);
    CHECK(b.door.state == OPEN && !b.door.warn, "%s", word(b.door.state));
    CHECK(b.ask(ASK_STOP) == NOT_MOVING, "stop on an open door");
}

static void a_door_found_half_way_is_left_alone() {
    printf("a door found between the switches is not pressed until somebody moves it to an end\n");
    Bench b(true, 5000);
    CHECK(b.door.state == LOST, "starts %s", word(b.door.state));
    for (Ask what : {ASK_OPEN, ASK_CLOSE}) CHECK(b.ask(what) == CANT_TELL, "an ask was taken");
    CHECK(b.ask(ASK_STOP) == NOT_MOVING, "stop was taken");
    b.run(5000);
    CHECK(b.opener.presses == 0, "pressed");
    b.opener.press();
    b.run(TRAVEL);
    CHECK(b.door.state == OPEN || b.door.state == CLOSED, "%s", word(b.door.state));
    CHECK(b.ask(b.door.state == OPEN ? ASK_CLOSE : ASK_OPEN) != CANT_TELL, "still lost at an end");
}

static void a_door_that_stops_unseen_is_lost() {
    printf("a door that left an end and never reached the other is lost, not still moving\n");
    Bench b;
    b.ask(ASK_OPEN);
    b.run(4000);
    b.opener.press();  // stopped from the car
    b.run(b.door.cfg.travel_max);
    CHECK(b.door.state == LOST, "%s", word(b.door.state));
    CHECK(b.ask(ASK_STOP) == NOT_MOVING && b.ask(ASK_CLOSE) == CANT_TELL, "an ask was taken");
}

static void bad_switches_are_a_fault() {
    printf("both switches made is a fault; a bounce is not a reading; a cut wire is a lost door\n");
    Bench b(true, TRAVEL);
    b.ask(ASK_CLOSE);
    b.run(1000);
    b.both = true;
    b.run(1000);
    CHECK(b.door.state == FAULT && !b.door.warn, "%s, warn %d", word(b.door.state), b.door.warn);
    CHECK(b.ask(ASK_CLOSE) == SENSORS && b.ask(ASK_OPEN) == SENSORS && b.ask(ASK_STOP) == SENSORS, "an ask was taken");
    b.run(10000);
    CHECK(b.opener.presses == 0, "pressed");
    b.both = false;
    b.run(1000);
    CHECK(b.door.state == OPEN, "%s", word(b.door.state));

    b.unplugged = true;
    b.run(b.door.cfg.settle - 2 * STEP);
    b.unplugged = false;
    b.run(1000);
    CHECK(b.door.state == OPEN, "a bounce was read: %s", word(b.door.state));

    b.unplugged = true;
    b.run(b.door.cfg.travel_max + 1000);
    CHECK(b.door.state == LOST, "%s", word(b.door.state));
    CHECK(b.ask(ASK_CLOSE) == CANT_TELL && b.opener.presses == 0, "an ask was taken");
}

static void a_press_that_moves_nothing_is_said() {
    printf("a press the opener ignores is reported and not repeated\n");
    Bench b;
    b.opener.dead = true;
    b.ask(ASK_OPEN);
    b.run(3000);
    CHECK(!b.door.stuck, "said too soon");
    b.run(10000);
    CHECK(b.door.stuck && b.door.state == CLOSED && b.opener.presses == 1, "stuck %d, %d presses", b.door.stuck, b.opener.presses);
    b.opener.dead = false;
    CHECK(b.ask(ASK_OPEN) == DOING && !b.door.stuck, "the next ask was refused");
    b.run(TRAVEL);
    CHECK(b.door.state == OPEN, "%s", word(b.door.state));
}

static void the_rules_hold_under_anything() {
    printf("random asks, with a remote pressed at random: the rules in run() hold throughout\n");
    uint64_t x = 0x9e3779b97f4a7c15ull;
    auto next = [&x]() {
        x ^= x << 13; x ^= x >> 7; x ^= x << 17;
        return (uint32_t)(x >> 32);
    };
    int pressed = 0, canceled = 0, refused = 0;
    for (int house = 0; house < 40; house++) {
        Bench b(house % 4 != 0, (int32_t)(next() % (TRAVEL + 1)) / 10 * 10);
        for (int n = 0; n < 400; n++) {
            b.run(next() % 9000);
            const uint32_t r = next() % 10;
            if (r == 0) b.opener.press();
            else if (r == 1) b.both = !b.both;
            else {
                Answer a = b.ask((Ask)(next() % 3));
                if (a == DOING || a == WARNING) pressed++;
                else if (a == CANCELED) canceled++;
                else refused++;
                if (!b.door.cfg.beam) CHECK(!(b.door.warn && b.door.state == OPEN), "a door with no beam is being closed");
            }
        }
    }
    printf("  (%d taken, %d called off, %d refused)\n", pressed, canceled, refused);
    CHECK(pressed > 500 && canceled > 20 && refused > 500, "the mix did not exercise it");
}

int main() {
    a_restart_presses_nothing();
    it_opens_and_closes();
    no_beam_no_close();
    the_warning_is_called_off();
    stop_never_starts_a_door();
    a_door_found_half_way_is_left_alone();
    a_door_that_stops_unseen_is_lost();
    bad_switches_are_a_fault();
    a_press_that_moves_nothing_is_said();
    the_rules_hold_under_anything();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
