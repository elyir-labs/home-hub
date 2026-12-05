// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/way_in_rules.h on the Mac: no Wi-Fi is taken without a press, and the board and the hub
// agree to the letter on what they say to each other.
//
//     c++ -std=c++17 -O1 -o /tmp/way_in test_way_in_native.cpp && /tmp/way_in
#include "main/way_in_rules.h"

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

using namespace way_in;

static Details said(const std::string &body) { return details(body.data(), body.size()); }

static void the_gate_is_shut_until_a_press() {
    printf("the gate is shut until a press, open for two minutes after one, then shut again\n");
    Gate g;
    CHECK(!g.open(0), "open before anybody pressed");
    CHECK(!g.open(10 * 60000), "open after ten minutes of nobody pressing");
    CHECK(g.press(true, 1000), "a press at an open door did not count");
    CHECK(g.open(1000), "shut at the moment of the press");
    CHECK(g.open(1000 + 119999), "shut before the two minutes were up");
    CHECK(!g.open(1000 + 120000), "still open at two minutes");
    CHECK(!g.open(1000 + 60000), "an old press came back to life");
}

static void a_second_press_starts_the_two_minutes_again() {
    printf("a second press starts the two minutes again\n");
    Gate g;
    g.press(true, 0);
    g.press(true, 100000);
    CHECK(g.open(150000), "the second press did not move the two minutes");
    CHECK(!g.open(220000), "open two minutes after the second press");
    CHECK(g.press(true, 300000) && g.open(300001), "a press after the gate shut did not open it");
}

static void a_press_at_a_shut_door_is_nothing() {
    printf("a press while the board is not asking to be let in opens nothing\n");
    Gate g;
    CHECK(!g.press(false, 0), "a press counted with the door shut");
    CHECK(!g.open(1), "the gate opened for a press nobody was waiting for");
}

static void the_gate_outlives_a_long_time_awake() {
    printf("fifty days awake is not a press\n");
    Gate g;
    const uint64_t days = 50ull * 24 * 60 * 60 * 1000;
    g.press(true, 5);
    CHECK(!g.open(days), "a press from fifty days ago still counted");
    CHECK(g.press(true, days) && g.open(days + 1000) && !g.open(days + OPEN_FOR_MS), "the gate past where 32 bits end");
}

static void what_the_hub_hears_about_the_press() {
    printf("asked about the press: waiting, then pressed; a rhythm is answered and not kept\n");
    CHECK(!strcmp(press_answer("?", 1, false), "waiting"), "before a press");
    CHECK(!strcmp(press_answer("?", 1, true), "pressed"), "after a press");
    CHECK(!strcmp(press_answer("", 0, false), "waiting"), "asked nothing, gate shut");
    CHECK(!strcmp(press_answer("rhythm", 6, false), "ok"), "asked for a rhythm");
    CHECK(!strcmp(press_answer("rhythms", 7, false), "waiting"), "nearly a rhythm is a question");
}

static void the_hub_says_where_it_is() {
    printf("the four things the hub says are kept, and the answer is ok\n");
    const Details d = said("mhost=hub\nmuser=things\nmpass=a secret\nbase=garage\n");
    CHECK(!strcmp(d.mhost, "hub") && !strcmp(d.muser, "things") && !strcmp(d.mpass, "a secret") && !strcmp(d.base, "garage"),
          "kept '%s' '%s' '%s' '%s'", d.mhost, d.muser, d.mpass, d.base);
    CHECK(d.got == (Details::MHOST | Details::MUSER | Details::MPASS | Details::BASE), "got %d", d.got);
    CHECK(!strcmp(d.answer(), "ok"), "answered %s", d.answer());
    const Details one = said("mhost=10.1.2.3");
    CHECK(!strcmp(one.mhost, "10.1.2.3") && one.got == Details::MHOST && !strcmp(one.answer(), "ok"),
          "one line with no end: '%s', %s", one.mhost, one.answer());
}

static void a_key_it_does_not_keep_is_said_so() {
    printf("a key the board does not keep makes the answer partial, and the rest is still kept\n");
    const Details d = said("mhost=hub\ncolor=red\n");
    CHECK(!strcmp(d.answer(), "partial"), "answered %s", d.answer());
    CHECK(!strcmp(d.mhost, "hub") && d.taken == 1 && d.refused == 1, "kept '%s', %d taken, %d refused", d.mhost, d.taken, d.refused);
    CHECK(!strcmp(said("mhosts=hub\n").answer(), "partial"), "a longer key passed for mhost");
    CHECK(!strcmp(said("mhos=hub\n").answer(), "partial"), "a shorter key passed for mhost");
    CHECK(!strcmp(said("MHOST=hub\n").answer(), "partial"), "keys are as the hub writes them");
}

static void nothing_said_is_empty() {
    printf("nothing said is empty, and so is a body with no line of ours in it\n");
    CHECK(!strcmp(said("").answer(), "empty"), "an empty body: %s", said("").answer());
    CHECK(!strcmp(said("\n\n").answer(), "empty"), "blank lines");
    CHECK(!strcmp(said("hello\n=nothing\n").answer(), "empty"), "lines with no key");
}

static void a_value_may_hold_anything_but_a_line_end() {
    printf("a value is everything after the first =, and may be nothing\n");
    const Details d = said("mpass=a=b==c\nmuser=\nmhost=hub.example.com\n");
    CHECK(!strcmp(d.mpass, "a=b==c"), "a password with = in it: '%s'", d.mpass);
    CHECK((d.got & Details::MUSER) && !d.muser[0], "a broker with no user name");
    CHECK(!strcmp(d.answer(), "ok"), "answered %s", d.answer());
    const Details twice = said("mhost=old\nmhost=new\n");
    CHECK(!strcmp(twice.mhost, "new"), "said twice, the last one is kept: '%s'", twice.mhost);
}

static void too_long_is_refused_not_cut() {
    printf("a value too long to keep is refused, never cut short\n");
    const Details fits = said("mhost=" + std::string(63, 'h') + "\nmpass=" + std::string(127, 'p') + "\nbase=" + std::string(31, 'b'));
    CHECK(strlen(fits.mhost) == 63 && strlen(fits.mpass) == 127 && strlen(fits.base) == 31 && !strcmp(fits.answer(), "ok"),
          "the longest that fit: %zu %zu %zu, %s", strlen(fits.mhost), strlen(fits.mpass), strlen(fits.base), fits.answer());
    const Details d = said("mhost=" + std::string(64, 'h') + "\nmuser=things\n");
    CHECK(!d.mhost[0] && !(d.got & Details::MHOST), "kept part of a name too long: '%s'", d.mhost);
    CHECK(!strcmp(d.muser, "things") && !strcmp(d.answer(), "partial"), "answered %s", d.answer());
    CHECK(!strcmp(said("mpass=" + std::string(128, 'p')).answer(), "partial"), "a password too long");
    CHECK(!strcmp(said("muser=" + std::string(64, 'u')).answer(), "partial"), "a user name too long");
    CHECK(!strcmp(said("base=" + std::string(32, 'b')).answer(), "partial"), "a base too long");
    CHECK(!strcmp(said(std::string("mpass=a\0b", 9)).answer(), "partial"), "a value with a zero byte in it");
}

static void the_name_it_is_found_by() {
    printf("the board is found as PROV_GD_ and the end of its own address\n");
    const uint8_t mac[6] = {0x34, 0x85, 0x18, 0x0A, 0xBC, 0x0F};
    char out[15];
    const int n = name(out, sizeof(out), mac);
    CHECK(!strcmp(out, "PROV_GD_0abc0f") && n == 14, "named '%s' (%d)", out, n);
    CHECK(!strncmp(out, "PROV_", 5), "the hub looks for PROV_");
    // The name goes in the scan response, alone: two bytes of header and the name, of 31.
    CHECK(n + 2 <= 31, "the name does not fit a scan response");
}

static void where_each_thing_is_asked() {
    printf("each characteristic is the service with its own number at bytes 12 and 13\n");
    auto text = [](const uint8_t u[16]) {
        char s[37];
        snprintf(s, sizeof(s), "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x", u[15], u[14], u[13],
                 u[12], u[11], u[10], u[9], u[8], u[7], u[6], u[5], u[4], u[3], u[2], u[1], u[0]);
        return std::string(s);
    };
    CHECK(text(SERVICE) == "1775244d-6b43-439b-877c-060f2d9bed07", "the service is %s", text(SERVICE).c_str());
    uint8_t u[16];
    characteristic(u, 0xFF52);
    CHECK(text(u) == "1775ff52-6b43-439b-877c-060f2d9bed07", "prov-config is at %s", text(u).c_str());
    // brain/hub/strip_door.py, ENDPOINTS: the hub's own table, which this one has to be.
    const struct { const char *name; uint16_t id; } hub[] = {
        {"prov-session", 0xFF51}, {"prov-config", 0xFF52}, {"proto-ver", 0xFF53}, {"hub", 0xFF54}, {"press", 0xFF55}};
    for (const auto &h : hub)
        CHECK(endpoint_name(h.id) && !strcmp(endpoint_name(h.id), h.name), "the hub asks %s at %04x", h.name, h.id);
    CHECK(ENDPOINT_COUNT == 7 && !strcmp(endpoint_name(0xFF4F), "prov-ctrl") && !strcmp(endpoint_name(0xFF50), "prov-scan"),
          "the two the hub does not use are still there for a client that does");
    CHECK(!endpoint_name(0xFF56), "an eighth endpoint");
    CHECK(!strcmp(endpoint_name(PRESS_ID), "press"), "the one that rings is press");
}

int main() {
    the_gate_is_shut_until_a_press();
    a_second_press_starts_the_two_minutes_again();
    a_press_at_a_shut_door_is_nothing();
    the_gate_outlives_a_long_time_awake();
    what_the_hub_hears_about_the_press();
    the_hub_says_where_it_is();
    a_key_it_does_not_keep_is_said_so();
    nothing_said_is_empty();
    a_value_may_hold_anything_but_a_line_end();
    too_long_is_refused_not_cut();
    the_name_it_is_found_by();
    where_each_thing_is_asked();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
